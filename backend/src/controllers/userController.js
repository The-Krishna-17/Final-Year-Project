'use strict';

const User = require('../models/User');
const Review = require('../models/Review');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');

// ── GET /api/v1/users/:id/profile ─────────────────────────────────────────
const getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user || !user.isActive) throw ApiError.notFound('User');
  return sendSuccess(res, user.publicProfile);
});

// ── PUT /api/v1/users/:id/profile ─────────────────────────────────────────
const updateProfile = asyncHandler(async (req, res) => {
  const allowed = ['displayName', 'bio', 'avatarUrl', 'weeklyAvailability'];
  const updates = {};
  allowed.forEach((field) => {
    if (req.body[field] !== undefined) updates[field] = req.body[field];
  });

  const user = await User.findByIdAndUpdate(
    req.params.id,
    { $set: updates },
    { new: true, runValidators: true },
  );
  if (!user) throw ApiError.notFound('User');
  return sendSuccess(res, user.publicProfile, { message: 'Profile updated' });
});

// ── GET /api/v1/users/:id/skills ──────────────────────────────────────────
const getSkills = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('skillsOffered skillsSought displayName');
  if (!user) throw ApiError.notFound('User');
  return sendSuccess(res, {
    skillsOffered: user.skillsOffered,
    skillsSought: user.skillsSought,
  });
});

// ── PATCH /api/v1/users/:id/skills ────────────────────────────────────────
const updateSkills = asyncHandler(async (req, res) => {
  const { skillsOffered, skillsSought } = req.body;
  const updates = {};
  if (skillsOffered !== undefined) updates.skillsOffered = skillsOffered;
  if (skillsSought !== undefined) updates.skillsSought = skillsSought;

  const user = await User.findByIdAndUpdate(
    req.params.id,
    { $set: updates },
    { new: true, runValidators: true },
  );
  if (!user) throw ApiError.notFound('User');
  return sendSuccess(res, {
    skillsOffered: user.skillsOffered,
    skillsSought: user.skillsSought,
  }, { message: 'Skills updated' });
});

// ── POST /api/v1/users/:id/onboarding ────────────────────────────────────
const completeOnboarding = asyncHandler(async (req, res) => {
  const { responses, skillsOffered, skillsSought, weeklyAvailability } = req.body;

  const user = await User.findByIdAndUpdate(
    req.params.id,
    {
      $set: {
        onboardingCompleted: true,
        onboardingResponses: responses || {},
        ...(skillsOffered && { skillsOffered }),
        ...(skillsSought && { skillsSought }),
        ...(weeklyAvailability && { weeklyAvailability }),
      },
    },
    { new: true, runValidators: true },
  );
  if (!user) throw ApiError.notFound('User');
  return sendSuccess(res, user.publicProfile, { message: 'Onboarding completed' });
});

// ── GET /api/v1/users/:id/reviews ─────────────────────────────────────────
const getUserReviews = asyncHandler(async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);
  const skip = (page - 1) * limit;

  const [reviews, total] = await Promise.all([
    Review.find({ reviewee: req.params.id, isPublic: true, isFlagged: false })
      .populate('reviewer', 'displayName avatarUrl')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Review.countDocuments({ reviewee: req.params.id, isPublic: true }),
  ]);

  return sendSuccess(res, reviews, {
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

// ── GET /api/v1/users/search ──────────────────────────────────────────────
const searchUsers = asyncHandler(async (req, res) => {
  const { skill, category, minTrust = 0, page = 1, limit = 20 } = req.query;
  const query = { isActive: true, isSuspended: false };

  if (skill) {
    const regex = new RegExp(skill, 'i');
    query.$or = [
      { 'skillsOffered.name': regex },
      { 'skillsSought.name': regex },
    ];
  }
  if (category) {
    query['skillsOffered.category'] = category;
  }
  if (minTrust) {
    query.trustScore = { $gte: parseFloat(minTrust) };
  }

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 50);
  const skip = (pageNum - 1) * limitNum;

  const [users, total] = await Promise.all([
    User.find(query)
      .select('displayName avatarUrl bio skillsOffered skillsSought trustScore completedExchangeCount')
      .sort({ trustScore: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    User.countDocuments(query),
  ]);

  return sendSuccess(res, users, {
    meta: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
  });
});

module.exports = {
  getProfile,
  updateProfile,
  getSkills,
  updateSkills,
  completeOnboarding,
  getUserReviews,
  searchUsers,
};
