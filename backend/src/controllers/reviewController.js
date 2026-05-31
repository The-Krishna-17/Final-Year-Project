'use strict';

const Review = require('../models/Review');
const Session = require('../models/Session');
const { SESSION_STATUS } = require('../models/Session');
const SwapRequest = require('../models/SwapRequest');
const { SWAP_STATUS } = require('../models/SwapRequest');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');

// ── POST /api/v1/reviews ──────────────────────────────────────────────────
const createReview = asyncHandler(async (req, res) => {
  const { sessionId, starRating, comment, skillTagsHighlighted, isPublic = true } = req.body;

  const session = await Session.findById(sessionId);
  if (!session) throw ApiError.notFound('Session');
  if (session.status !== SESSION_STATUS.COMPLETED) {
    throw ApiError.badRequest('Reviews can only be submitted for completed sessions');
  }

  // Reviewer must be a participant
  const isParticipant =
    session.userA.equals(req.user._id) || session.userB.equals(req.user._id);
  if (!isParticipant) throw ApiError.forbidden();

  // Reviewee is the other participant
  const revieweeId = session.userA.equals(req.user._id) ? session.userB : session.userA;

  // Unique index on (session, reviewer) prevents duplicates
  const review = await Review.create({
    session: sessionId,
    reviewer: req.user._id,
    reviewee: revieweeId,
    starRating,
    comment: comment || '',
    skillTagsHighlighted: skillTagsHighlighted || [],
    isPublic,
  });

  // Add review reference to session
  await Session.findByIdAndUpdate(sessionId, { $push: { reviews: review._id } });

  // If both participants have reviewed → mark swap as reviewed
  const reviewCount = await Review.countDocuments({ session: sessionId });
  if (reviewCount >= 2) {
    await SwapRequest.findByIdAndUpdate(session.swapRequest, {
      status: SWAP_STATUS.REVIEWED,
      $push: {
        statusHistory: {
          from: SWAP_STATUS.COMPLETED,
          to: SWAP_STATUS.REVIEWED,
          changedBy: req.user._id,
        },
      },
    });
  }

  await review.populate('reviewer', 'displayName avatarUrl');
  await review.populate('reviewee', 'displayName avatarUrl');

  return sendSuccess(res, review, { message: 'Review submitted', statusCode: 201 });
});

// ── GET /api/v1/reviews/:id ───────────────────────────────────────────────
const getReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id)
    .populate('reviewer', 'displayName avatarUrl')
    .populate('reviewee', 'displayName avatarUrl')
    .populate('session', 'scheduledAt durationMinutes');

  if (!review) throw ApiError.notFound('Review');
  return sendSuccess(res, review);
});

// ── PATCH /api/v1/reviews/:id ─────────────────────────────────────────────
// Only the reviewer can edit within 48 hours
const updateReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw ApiError.notFound('Review');
  if (!review.reviewer.equals(req.user._id)) throw ApiError.forbidden();

  const hoursSince = (Date.now() - review.createdAt) / (1000 * 60 * 60);
  if (hoursSince > 48) throw ApiError.badRequest('Reviews can only be edited within 48 hours');

  const allowed = ['starRating', 'comment', 'skillTagsHighlighted', 'isPublic'];
  allowed.forEach((field) => {
    if (req.body[field] !== undefined) review[field] = req.body[field];
  });

  await review.save();
  await review.populate('reviewer', 'displayName avatarUrl');

  return sendSuccess(res, review, { message: 'Review updated' });
});

module.exports = { createReview, getReview, updateReview };
