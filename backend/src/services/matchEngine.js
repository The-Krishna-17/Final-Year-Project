'use strict';

/**
 * SkillXchange Hybrid Recommendation Engine
 * =========================================
 * Implements a weighted combination of:
 *   1. Content-Based Filtering (CBF) — profile attribute similarity
 *      Primary strategy for new users (cold-start mitigation)
 *   2. Collaborative Filtering (CF) — swap interaction signals
 *      Activated when the requesting user has interaction history
 *
 * Score formula:
 *   finalScore = α * contentScore + (1 - α) * collabScore
 *
 * α is dynamic: starts at 1.0 for new users, decays toward 0.3
 * as completed exchange count grows (max CF influence at 10+ swaps).
 *
 * Evaluation targets (NFR04): Precision ≥ 70%, F1 ≥ 0.65
 */

const { v4: uuidv4 } = require('uuid');
const User = require('../models/User');
const MatchResult = require('../models/MatchResult');
const SwapRequest = require('../models/SwapRequest');
const { SWAP_STATUS } = require('../models/SwapRequest');
const logger = require('../utils/logger');

// ── Constants ──────────────────────────────────────────────────────────────
const MAX_CANDIDATES = 200;   // how many users to consider per run
const RESULTS_LIMIT = 10;      // how many matches to return to the user
const MIN_CONTENT_SCORE = 0.1; // discard obviously irrelevant candidates early

// Proficiency weights: closer levels score higher
const PROFICIENCY_VALUES = { beginner: 1, intermediate: 2, advanced: 3, expert: 4 };

// ── Utility: normalise a skill name for comparison ─────────────────────────
const normalise = (str) =>
  str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s+]/g, '')
    .replace(/\s+/g, ' ');

// ── TF-IDF-inspired token overlap similarity ───────────────────────────────
const tokenSimilarity = (a, b) => {
  const setA = new Set(normalise(a).split(' '));
  const setB = new Set(normalise(b).split(' '));
  const intersection = [...setA].filter((t) => setB.has(t)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union; // Jaccard similarity
};

// ── Check if two skill entries are reciprocal ─────────────────────────────
// Requester offers X, candidate seeks X → and candidate offers Y, requester seeks Y
const computeSkillOverlap = (requesterOffered, requesterSought, candidateOffered, candidateSought) => {
  const overlapsForward = []; // requester can teach candidate
  const overlapsReciprocal = []; // candidate can teach requester

  for (const rOffer of requesterOffered) {
    for (const cSeek of candidateSought) {
      const sim = tokenSimilarity(rOffer.name, cSeek.name);
      if (sim >= 0.5) overlapsForward.push({ skill: rOffer.name, similarity: sim });
    }
  }

  for (const cOffer of candidateOffered) {
    for (const rSeek of requesterSought) {
      const sim = tokenSimilarity(cOffer.name, rSeek.name);
      if (sim >= 0.5) overlapsReciprocal.push({ skill: cOffer.name, similarity: sim });
    }
  }

  return { overlapsForward, overlapsReciprocal };
};

// ── Proficiency compatibility score ───────────────────────────────────────
// A learner benefits most from someone slightly ahead; teaching someone much lower is OK
const proficiencyCompatibility = (teacherProf, learnerProf) => {
  const t = PROFICIENCY_VALUES[teacherProf] || 2;
  const l = PROFICIENCY_VALUES[learnerProf] || 2;
  const diff = t - l;
  if (diff >= 1 && diff <= 2) return 1.0;  // ideal teacher-learner gap
  if (diff === 0) return 0.8;              // peers — still useful
  if (diff > 2) return 0.6;               // big gap — can work
  return 0.4;                             // learner ahead of teacher
};

// ── Availability overlap score ─────────────────────────────────────────────
const availabilityOverlap = (slotsA, slotsB) => {
  if (!slotsA.length || !slotsB.length) return 0.5; // neutral if either not set
  const daysA = new Set(slotsA.map((s) => s.dayOfWeek));
  const daysB = new Set(slotsB.map((s) => s.dayOfWeek));
  const shared = [...daysA].filter((d) => daysB.has(d)).length;
  return Math.min(shared / Math.min(daysA.size, daysB.size, 3), 1.0);
};

// ── Content-Based Filter score (0-1) ──────────────────────────────────────
const computeContentScore = (requester, candidate) => {
  const { overlapsForward, overlapsReciprocal } = computeSkillOverlap(
    requester.skillsOffered,
    requester.skillsSought,
    candidate.skillsOffered,
    candidate.skillsSought,
  );

  if (!overlapsForward.length && !overlapsReciprocal.length) return 0;

  const fwdScore =
    overlapsForward.reduce((acc, o) => acc + o.similarity, 0) /
    Math.max(requester.skillsOffered.length, 1);

  const recScore =
    overlapsReciprocal.reduce((acc, o) => acc + o.similarity, 0) /
    Math.max(requester.skillsSought.length, 1);

  // Both directions needed for a true barter match → geometric mean
  const reciprocity = Math.sqrt(fwdScore * recScore);

  // Proficiency compatibility — sample first overlapping pair
  let profScore = 0.7;
  if (overlapsReciprocal.length) {
    const matchedCandidateSkill = candidate.skillsOffered.find((s) =>
      overlapsReciprocal.some((o) => tokenSimilarity(o.skill, s.name) >= 0.5),
    );
    const matchedRequesterSeek = requester.skillsSought.find((s) =>
      overlapsReciprocal.some((o) => tokenSimilarity(o.skill, s.name) >= 0.5),
    );
    if (matchedCandidateSkill && matchedRequesterSeek) {
      profScore = proficiencyCompatibility(
        matchedCandidateSkill.proficiency,
        matchedRequesterSeek.proficiency,
      );
    }
  }

  const avail = availabilityOverlap(
    requester.weeklyAvailability,
    candidate.weeklyAvailability,
  );

  // Trust bonus: candidates with higher trust get a small boost
  const trustBonus = (candidate.trustScore || 0) / 5 * 0.1;

  const raw = reciprocity * 0.60 + profScore * 0.20 + avail * 0.15 + trustBonus;
  return Math.min(raw, 1.0);
};

// ── Collaborative Filter score (0-1) ──────────────────────────────────────
// Uses completed swap history: if similar users swapped with the candidate, score up
const computeCollabScore = async (requesterId, candidateId, peerInteractions) => {
  if (!peerInteractions || peerInteractions.size === 0) return 0;

  // Count how many peer users also swapped with candidate
  const supportingPeers = peerInteractions.get(candidateId.toString()) || 0;
  const totalPeers = peerInteractions.size;

  // Normalised: proportion of similar users who engaged with this candidate
  return Math.min(supportingPeers / Math.max(totalPeers * 0.3, 1), 1.0);
};

// ── Build peer interaction map for CF ─────────────────────────────────────
const buildPeerInteractions = async (requesterId, requesterSkillCategories) => {
  // Find users who share at least one skill category with requester
  const similarUsers = await User.find({
    _id: { $ne: requesterId },
    isActive: true,
    isSuspended: false,
    'skillsOffered.category': { $in: requesterSkillCategories },
  })
    .select('_id')
    .limit(100)
    .lean();

  if (!similarUsers.length) return new Map();

  const peerIds = similarUsers.map((u) => u._id);

  // What did these similar users successfully swap with?
  const completedSwaps = await SwapRequest.find({
    $or: [
      { initiator: { $in: peerIds }, status: SWAP_STATUS.COMPLETED },
      { receiver: { $in: peerIds }, status: SWAP_STATUS.COMPLETED },
    ],
  })
    .select('initiator receiver')
    .lean();

  // Build: candidateId → supportingPeerCount
  const map = new Map();
  for (const swap of completedSwaps) {
    const partnerId = peerIds.some((id) => id.equals(swap.initiator))
      ? swap.receiver.toString()
      : swap.initiator.toString();

    map.set(partnerId, (map.get(partnerId) || 0) + 1);
  }
  return map;
};

// ── Dynamic alpha: more history → less CBF, more CF ──────────────────────
const computeAlpha = (completedExchangeCount) => {
  if (completedExchangeCount === 0) return 1.0;   // pure CBF for new users
  if (completedExchangeCount >= 10) return 0.3;  // 70% CF for experienced users
  return 1.0 - (completedExchangeCount / 10) * 0.7;
};

// ── FR04: Build human-readable explanation string ─────────────────────────
const buildExplanation = (requester, candidate, overlapsForward, overlapsReciprocal, alpha) => {
  const parts = [];

  if (overlapsForward.length) {
    const skillNames = [...new Set(overlapsForward.map((o) => o.skill))].slice(0, 2).join(', ');
    parts.push(`You can teach ${candidate.displayName}: ${skillNames}`);
  }

  if (overlapsReciprocal.length) {
    const skillNames = [...new Set(overlapsReciprocal.map((o) => o.skill))].slice(0, 2).join(', ');
    parts.push(`${candidate.displayName} can teach you: ${skillNames}`);
  }

  if (candidate.trustScore >= 4) {
    parts.push(`highly rated by the community (${candidate.trustScore.toFixed(1)}/5)`);
  }

  if (alpha < 0.6) {
    parts.push('recommended based on successful swaps by users like you');
  }

  return parts.join(' · ') || 'Skills and availability align for a mutual exchange';
};

// ── Main engine entry point ────────────────────────────────────────────────
/**
 * @param {string} requesterId - ObjectId of the user requesting matches
 * @returns {Promise<Array>} - Array of MatchResult documents (not yet persisted)
 */
const generateMatches = async (requesterId) => {
  const requester = await User.findById(requesterId).lean();
  if (!requester) throw new Error('Requester not found');
  if (!requester.skillsOffered.length || !requester.skillsSought.length) {
    return []; // Cannot match without a complete skill profile
  }

  const alpha = computeAlpha(requester.completedExchangeCount);
  const isNewUser = requester.completedExchangeCount === 0;

  logger.info(`MatchEngine: user=${requesterId} completedSwaps=${requester.completedExchangeCount} alpha=${alpha.toFixed(2)} mode=${isNewUser ? 'CBF' : 'hybrid'}`);

  // ── Pull candidate pool ───────────────────────────────────────────────
  const requesterSkillCategories = [
    ...new Set([
      ...requester.skillsOffered.map((s) => s.category),
      ...requester.skillsSought.map((s) => s.category),
    ]),
  ];

  const candidates = await User.find({
    _id: { $ne: requesterId },
    isActive: true,
    isSuspended: false,
    $or: [
      { 'skillsOffered.category': { $in: requesterSkillCategories } },
      { 'skillsSought.category': { $in: requesterSkillCategories } },
    ],
  })
    .select('_id displayName skillsOffered skillsSought weeklyAvailability trustScore completedExchangeCount')
    .limit(MAX_CANDIDATES)
    .lean();

  // ── Exclude users already in an active swap ──────────────────────────
  const activeSwaps = await SwapRequest.find({
    $or: [{ initiator: requesterId }, { receiver: requesterId }],
    status: { $in: [SWAP_STATUS.PENDING, SWAP_STATUS.ACCEPTED] },
  })
    .select('initiator receiver')
    .lean();

  const blockedUserIds = new Set(
    activeSwaps.flatMap((s) => [s.initiator.toString(), s.receiver.toString()]),
  );
  blockedUserIds.delete(requesterId.toString());

  const filteredCandidates = candidates.filter((c) => !blockedUserIds.has(c._id.toString()));

  // ── Build CF peer map (only if user has history) ─────────────────────
  const peerMap = isNewUser ? new Map() : await buildPeerInteractions(requesterId, requesterSkillCategories);

  // ── Score every candidate ─────────────────────────────────────────────
  const batchId = uuidv4();
  const scoredMatches = [];

  for (const candidate of filteredCandidates) {
    const contentScore = computeContentScore(requester, candidate);
    if (contentScore < MIN_CONTENT_SCORE) continue; // early discard

    const collabScore = await computeCollabScore(requesterId, candidate._id, peerMap);
    const finalScore = alpha * contentScore + (1 - alpha) * collabScore;

    const { overlapsForward, overlapsReciprocal } = computeSkillOverlap(
      requester.skillsOffered,
      requester.skillsSought,
      candidate.skillsOffered,
      candidate.skillsSought,
    );

    const explanation = buildExplanation(
      requester,
      candidate,
      overlapsForward,
      overlapsReciprocal,
      alpha,
    );

    scoredMatches.push({
      requestingUser: requesterId,
      matchedUser: candidate._id,
      contentScore: Math.round(contentScore * 1000) / 1000,
      collabScore: Math.round(collabScore * 1000) / 1000,
      finalScore: Math.round(finalScore * 1000) / 1000,
      alphaUsed: Math.round(alpha * 1000) / 1000,
      explanation,
      overlappingOfferedSkills: overlapsForward.map((o) => o.skill),
      overlappingReciprocatedSkills: overlapsReciprocal.map((o) => o.skill),
      batchId,
    });
  }

  // ── Sort descending by finalScore, take top N ─────────────────────────
  scoredMatches.sort((a, b) => b.finalScore - a.finalScore);
  const topMatches = scoredMatches.slice(0, RESULTS_LIMIT);

  // ── Persist to MatchResult collection (TTL 7 days) ───────────────────
  if (topMatches.length) {
    await MatchResult.insertMany(topMatches, { ordered: false });
    logger.info(`MatchEngine: persisted ${topMatches.length} match results for user=${requesterId} batch=${batchId}`);
  }

  return topMatches;
};

module.exports = { generateMatches };
