'use strict';

const User = require('../models/User');
const SwapRequest = require('../models/SwapRequest');
const Session = require('../models/Session');
const Review = require('../models/Review');
const Report = require('../models/Report');
const { sendSuccess, asyncHandler, ApiError } = require('../utils/apiHelpers');

// ── GET /api/v1/admin/metrics ─────────────────────────────────────────────
const getMetrics = asyncHandler(async (_req, res) => {
  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    totalSwaps,
    completedSwaps,
    totalSessions,
    completedSessions,
    totalReviews,
    openReports,
    avgTrustScore,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true, isSuspended: false }),
    User.countDocuments({ isSuspended: true }),
    SwapRequest.countDocuments(),
    SwapRequest.countDocuments({ status: 'completed' }),
    Session.countDocuments(),
    Session.countDocuments({ status: 'completed' }),
    Review.countDocuments(),
    Report.countDocuments({ status: 'open' }),
    User.aggregate([{ $group: { _id: null, avg: { $avg: '$trustScore' } } }]),
  ]);

  // New users in last 7 days
  const last7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const newUsersThisWeek = await User.countDocuments({ createdAt: { $gte: last7Days } });

  return sendSuccess(res, {
    users: { total: totalUsers, active: activeUsers, suspended: suspendedUsers, newThisWeek: newUsersThisWeek },
    swaps: { total: totalSwaps, completed: completedSwaps, completionRate: totalSwaps ? ((completedSwaps / totalSwaps) * 100).toFixed(1) + '%' : '0%' },
    sessions: { total: totalSessions, completed: completedSessions },
    community: {
      totalReviews,
      openReports,
      avgTrustScore: avgTrustScore[0]?.avg?.toFixed(2) || 0,
    },
  });
});

// ── GET /api/v1/admin/users ───────────────────────────────────────────────
const listUsers = asyncHandler(async (req, res) => {
  const { search, role, isSuspended, page = 1, limit = 20 } = req.query;
  const query = {};
  if (role) query.role = role;
  if (isSuspended !== undefined) query.isSuspended = isSuspended === 'true';
  if (search) {
    const regex = new RegExp(search, 'i');
    query.$or = [{ email: regex }, { displayName: regex }];
  }

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 100);

  const [users, total] = await Promise.all([
    User.find(query)
      .select('-passwordHash -refreshToken')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    User.countDocuments(query),
  ]);

  return sendSuccess(res, users, {
    meta: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
  });
});

// ── PATCH /api/v1/admin/users/:id/suspend ────────────────────────────────
const suspendUser = asyncHandler(async (req, res) => {
  const { reason, suspend = true } = req.body;
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User');
  if (user.role === 'admin') throw ApiError.forbidden('Cannot suspend an admin user');

  user.isSuspended = Boolean(suspend);
  user.suspensionReason = suspend ? (reason || 'Suspended by admin') : null;
  await user.save();

  return sendSuccess(res, user.toSafeObject(), {
    message: suspend ? 'User suspended' : 'User unsuspended',
  });
});

// ── PATCH /api/v1/admin/users/:id/role ───────────────────────────────────
const changeRole = asyncHandler(async (req, res) => {
  const { role } = req.body;
  if (!['user', 'admin'].includes(role)) throw ApiError.badRequest('Invalid role');

  const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true });
  if (!user) throw ApiError.notFound('User');
  return sendSuccess(res, user.toSafeObject(), { message: `Role changed to ${role}` });
});

// ── DELETE /api/v1/admin/users/:id ────────────────────────────────────────
// Soft delete — deactivates account and anonymises PII
const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User');

  // Pseudonymise (NFR07)
  user.isActive = false;
  user.email = `deleted_${user._id}@anonymised.local`;
  user.displayName = `Deleted User`;
  user.bio = '';
  user.avatarUrl = null;
  user.pseudonym = `user_${user._id.toString().slice(-6)}`;
  user.refreshToken = null;
  await user.save({ validateBeforeSave: false });

  return sendSuccess(res, null, { message: 'User account deactivated and anonymised' });
});

// ── GET /api/v1/admin/swaps ───────────────────────────────────────────────
const listAllSwaps = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const query = {};
  if (status) query.status = status;

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 50);

  const [swaps, total] = await Promise.all([
    SwapRequest.find(query)
      .populate('initiator', 'displayName email')
      .populate('receiver', 'displayName email')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    SwapRequest.countDocuments(query),
  ]);

  return sendSuccess(res, swaps, {
    meta: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
  });
});

// ── PATCH /api/v1/admin/reviews/:id/flag ─────────────────────────────────
const flagReview = asyncHandler(async (req, res) => {
  const { flagged = true } = req.body;
  const review = await Review.findByIdAndUpdate(
    req.params.id,
    { isFlagged: flagged },
    { new: true },
  );
  if (!review) throw ApiError.notFound('Review');
  return sendSuccess(res, review, { message: `Review ${flagged ? 'flagged' : 'unflagged'}` });
});

module.exports = {
  getMetrics,
  listUsers,
  suspendUser,
  changeRole,
  deleteUser,
  listAllSwaps,
  flagReview,
};
