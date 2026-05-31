'use strict';

const MatchResult = require('../models/MatchResult');
const { generateMatches } = require('../services/matchEngine');
const notificationService = require('../services/notificationService');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');

// ── GET /api/v1/matches ───────────────────────────────────────────────────
// Returns the user's most recent batch of match results (or generates fresh ones)
const getMatches = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  // Check for a recent batch (within 1 hour)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const existing = await MatchResult.find({
    requestingUser: userId,
    generatedAt: { $gte: oneHourAgo },
  })
    .populate('matchedUser', 'displayName avatarUrl bio skillsOffered skillsSought trustScore completedExchangeCount weeklyAvailability')
    .sort({ finalScore: -1 })
    .lean();

  if (existing.length) {
    return sendSuccess(res, existing, {
      message: 'Matches retrieved from cache',
      meta: { count: existing.length, fromCache: true },
    });
  }

  // No recent batch — generate fresh
  const matches = await generateMatches(userId.toString());

  // Populate matched user details for response
  const populated = await MatchResult.find({
    requestingUser: userId,
    batchId: matches[0]?.batchId,
  })
    .populate('matchedUser', 'displayName avatarUrl bio skillsOffered skillsSought trustScore completedExchangeCount weeklyAvailability')
    .sort({ finalScore: -1 })
    .lean();

  // Notify for top 3 new matches
  for (const match of populated.slice(0, 3)) {
    await notificationService.notifyNewMatch(userId, match);
  }

  return sendSuccess(res, populated, {
    message: 'Fresh matches generated',
    meta: { count: populated.length, fromCache: false },
  });
});

// ── POST /api/v1/matches/refresh ──────────────────────────────────────────
// Force-regenerate matches regardless of cache
const refreshMatches = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const matches = await generateMatches(userId.toString());

  const populated = await MatchResult.find({
    requestingUser: userId,
    batchId: matches[0]?.batchId,
  })
    .populate('matchedUser', 'displayName avatarUrl bio skillsOffered skillsSought trustScore completedExchangeCount weeklyAvailability')
    .sort({ finalScore: -1 })
    .lean();

  return sendSuccess(res, populated, {
    message: 'Matches refreshed',
    meta: { count: populated.length, fromCache: false },
  });
});

// ── GET /api/v1/matches/:id/explain ───────────────────────────────────────
// FR04: Return the full explanation for a specific match
const explainMatch = asyncHandler(async (req, res) => {
  const match = await MatchResult.findOne({
    _id: req.params.id,
    requestingUser: req.user._id,
  })
    .populate('matchedUser', 'displayName avatarUrl bio skillsOffered skillsSought trustScore weeklyAvailability')
    .lean();

  if (!match) throw ApiError.notFound('Match result');

  return sendSuccess(res, {
    explanation: match.explanation,
    scores: {
      content: match.contentScore,
      collaborative: match.collabScore,
      final: match.finalScore,
      alphaUsed: match.alphaUsed,
    },
    overlappingOfferedSkills: match.overlappingOfferedSkills,
    overlappingReciprocatedSkills: match.overlappingReciprocatedSkills,
    matchedUser: match.matchedUser,
  });
});

// ── PATCH /api/v1/matches/:id/dismiss ────────────────────────────────────
const dismissMatch = asyncHandler(async (req, res) => {
  const match = await MatchResult.findOneAndUpdate(
    { _id: req.params.id, requestingUser: req.user._id },
    { wasActedOn: true, actionType: 'dismissed' },
    { new: true },
  );
  if (!match) throw ApiError.notFound('Match result');
  return sendSuccess(res, null, { message: 'Match dismissed' });
});

module.exports = { getMatches, refreshMatches, explainMatch, dismissMatch };
