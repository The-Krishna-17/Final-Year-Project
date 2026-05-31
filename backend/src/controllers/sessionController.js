'use strict';

const Session = require('../models/Session');
const { SESSION_STATUS } = require('../models/Session');
const SwapRequest = require('../models/SwapRequest');
const { SWAP_STATUS } = require('../models/SwapRequest');
const notificationService = require('../services/notificationService');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');

const POPULATE_USERS = 'displayName avatarUrl trustScore';

// ── POST /api/v1/sessions ─────────────────────────────────────────────────
const createSession = asyncHandler(async (req, res) => {
  const { swapRequestId, scheduledAt, durationMinutes, timezone, meetingLink, notes } = req.body;

  const swap = await SwapRequest.findById(swapRequestId);
  if (!swap) throw ApiError.notFound('Swap request');
  if (swap.status !== SWAP_STATUS.ACCEPTED) {
    throw ApiError.badRequest('Session can only be created for an accepted swap request');
  }
  if (swap.session) {
    throw ApiError.conflict('A session already exists for this swap request');
  }

  // Only participants can schedule
  const isParticipant =
    swap.initiator.equals(req.user._id) || swap.receiver.equals(req.user._id);
  if (!isParticipant) throw ApiError.forbidden();

  const scheduledDate = new Date(scheduledAt);
  if (scheduledDate <= new Date()) {
    throw ApiError.badRequest('Session must be scheduled in the future');
  }

  const session = await Session.create({
    swapRequest: swapRequestId,
    userA: swap.initiator,
    userB: swap.receiver,
    scheduledAt: scheduledDate,
    durationMinutes: durationMinutes || 60,
    timezone: timezone || 'UTC',
    meetingLink: meetingLink || null,
    notes: notes || '',
  });

  // Link session back to swap
  swap.session = session._id;
  await swap.save();

  await session.populate([
    { path: 'userA', select: POPULATE_USERS },
    { path: 'userB', select: POPULATE_USERS },
  ]);

  // Remind both participants (FR10)
  await notificationService.notifySessionReminder(swap.initiator, session);
  await notificationService.notifySessionReminder(swap.receiver, session);

  return sendSuccess(res, session, { message: 'Session scheduled', statusCode: 201 });
});

// ── GET /api/v1/sessions/:id ──────────────────────────────────────────────
const getSession = asyncHandler(async (req, res) => {
  const session = await Session.findById(req.params.id)
    .populate('userA', POPULATE_USERS)
    .populate('userB', POPULATE_USERS)
    .populate({ path: 'swapRequest', select: 'offeredSkillName soughtSkillName status' })
    .populate({ path: 'reviews', populate: { path: 'reviewer', select: 'displayName avatarUrl' } });

  if (!session) throw ApiError.notFound('Session');

  const isParticipant =
    session.userA._id.equals(req.user._id) || session.userB._id.equals(req.user._id);
  if (!isParticipant && req.user.role !== 'admin') throw ApiError.forbidden();

  return sendSuccess(res, session);
});

// ── GET /api/v1/sessions (list for current user) ─────────────────────────
const listSessions = asyncHandler(async (req, res) => {
  const { status, upcoming, page = 1, limit = 20 } = req.query;
  const userId = req.user._id;
  const query = { $or: [{ userA: userId }, { userB: userId }] };

  if (status) query.status = status;
  if (upcoming === 'true') {
    query.scheduledAt = { $gte: new Date() };
    query.status = SESSION_STATUS.SCHEDULED;
  }

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 50);

  const [sessions, total] = await Promise.all([
    Session.find(query)
      .populate('userA', POPULATE_USERS)
      .populate('userB', POPULATE_USERS)
      .sort({ scheduledAt: 1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Session.countDocuments(query),
  ]);

  return sendSuccess(res, sessions, {
    meta: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
  });
});

// ── PATCH /api/v1/sessions/:id ────────────────────────────────────────────
const updateSession = asyncHandler(async (req, res) => {
  const { scheduledAt, durationMinutes, meetingLink, notes, status } = req.body;

  const session = await Session.findById(req.params.id);
  if (!session) throw ApiError.notFound('Session');

  const isParticipant =
    session.userA.equals(req.user._id) || session.userB.equals(req.user._id);
  if (!isParticipant && req.user.role !== 'admin') throw ApiError.forbidden();

  if (scheduledAt) session.scheduledAt = new Date(scheduledAt);
  if (durationMinutes) session.durationMinutes = durationMinutes;
  if (meetingLink !== undefined) session.meetingLink = meetingLink;
  if (notes !== undefined) session.notes = notes;

  if (status && status !== session.status) {
    const allowed = {
      [SESSION_STATUS.SCHEDULED]: [SESSION_STATUS.IN_PROGRESS, SESSION_STATUS.CANCELLED],
      [SESSION_STATUS.IN_PROGRESS]: [SESSION_STATUS.COMPLETED, SESSION_STATUS.NO_SHOW],
    };
    const allowedNext = allowed[session.status] || [];
    if (!allowedNext.includes(status)) {
      throw ApiError.badRequest(`Cannot transition session from ${session.status} to ${status}`);
    }
    session.status = status;
    if (status === SESSION_STATUS.COMPLETED) {
      session.completedAt = new Date();

      // Update swap to completed and increment exchange counts
      await SwapRequest.findByIdAndUpdate(session.swapRequest, {
        status: SWAP_STATUS.COMPLETED,
        $push: {
          statusHistory: { from: SWAP_STATUS.ACCEPTED, to: SWAP_STATUS.COMPLETED, changedBy: req.user._id },
        },
      });

      const User = require('../models/User');
      await User.updateMany(
        { _id: { $in: [session.userA, session.userB] } },
        { $inc: { completedExchangeCount: 1 } },
      );

      // Request feedback from both participants (FR10)
      await notificationService.notifyFeedbackRequest(session.userA, session);
      await notificationService.notifyFeedbackRequest(session.userB, session);
    }
  }

  await session.save();
  await session.populate([
    { path: 'userA', select: POPULATE_USERS },
    { path: 'userB', select: POPULATE_USERS },
  ]);

  return sendSuccess(res, session, { message: 'Session updated' });
});

// ── POST /api/v1/sessions/:id/confirm ────────────────────────────────────
const confirmSession = asyncHandler(async (req, res) => {
  const session = await Session.findById(req.params.id);
  if (!session) throw ApiError.notFound('Session');

  const isParticipant =
    session.userA.equals(req.user._id) || session.userB.equals(req.user._id);
  if (!isParticipant) throw ApiError.forbidden();

  if (!session.confirmedBy.some((id) => id.equals(req.user._id))) {
    session.confirmedBy.push(req.user._id);
  }

  // Both confirmed → move to in_progress
  if (session.confirmedBy.length === 2) {
    session.status = SESSION_STATUS.IN_PROGRESS;
  }

  await session.save();
  return sendSuccess(res, session, {
    message: session.status === SESSION_STATUS.IN_PROGRESS
      ? 'Session confirmed by both parties — session is now in progress'
      : 'Session confirmed — waiting for other participant',
  });
});

module.exports = { createSession, getSession, listSessions, updateSession, confirmSession };
