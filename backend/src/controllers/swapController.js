'use strict';

const SwapRequest = require('../models/SwapRequest');
const { SWAP_STATUS } = require('../models/SwapRequest');
const MatchResult = require('../models/MatchResult');
const notificationService = require('../services/notificationService');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');

const POPULATE_USERS = 'displayName avatarUrl skillsOffered skillsSought trustScore';

// ── POST /api/v1/swaps ────────────────────────────────────────────────────
const createSwap = asyncHandler(async (req, res) => {
  const {
    receiverId,
    offeredSkillName,
    offeredSkillCategory,
    soughtSkillName,
    soughtSkillCategory,
    message,
    matchResultId,
  } = req.body;

  if (receiverId === req.user._id.toString()) {
    throw ApiError.badRequest('You cannot send a swap request to yourself');
  }

  // Prevent duplicate pending requests between same pair
  const duplicate = await SwapRequest.findOne({
    initiator: req.user._id,
    receiver: receiverId,
    status: { $in: [SWAP_STATUS.DRAFT, SWAP_STATUS.PENDING] },
  });
  if (duplicate) {
    throw ApiError.conflict('You already have a pending swap request with this user');
  }

  const swap = await SwapRequest.create({
    initiator: req.user._id,
    receiver: receiverId,
    offeredSkillName,
    offeredSkillCategory,
    soughtSkillName,
    soughtSkillCategory,
    message,
    matchResultId: matchResultId || null,
    status: SWAP_STATUS.PENDING, // create directly as pending (skip draft for UX)
    statusHistory: [{ from: 'draft', to: 'pending', changedBy: req.user._id, reason: 'Initial submission' }],
  });

  // Mark the originating match as acted on
  if (matchResultId) {
    await MatchResult.findByIdAndUpdate(matchResultId, {
      wasActedOn: true,
      actionType: 'swap_request_sent',
    });
  }

  await swap.populate([
    { path: 'initiator', select: POPULATE_USERS },
    { path: 'receiver', select: POPULATE_USERS },
  ]);

  // Notify receiver (FR10)
  await notificationService.notifySwapRequestReceived(
    receiverId,
    swap,
    req.user.displayName,
  );

  return sendSuccess(res, swap, { message: 'Swap request sent', statusCode: 201 });
});

// ── GET /api/v1/swaps ─────────────────────────────────────────────────────
const listSwaps = asyncHandler(async (req, res) => {
  const { status, role, page = 1, limit = 20 } = req.query;
  const userId = req.user._id;

  const query = {};
  if (role === 'initiator') query.initiator = userId;
  else if (role === 'receiver') query.receiver = userId;
  else query.$or = [{ initiator: userId }, { receiver: userId }];

  if (status) query.status = status;

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 50);
  const skip = (pageNum - 1) * limitNum;

  const [swaps, total] = await Promise.all([
    SwapRequest.find(query)
      .populate('initiator', POPULATE_USERS)
      .populate('receiver', POPULATE_USERS)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    SwapRequest.countDocuments(query),
  ]);

  return sendSuccess(res, swaps, {
    meta: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
  });
});

// ── GET /api/v1/swaps/:id ─────────────────────────────────────────────────
const getSwap = asyncHandler(async (req, res) => {
  const swap = await SwapRequest.findById(req.params.id)
    .populate('initiator', POPULATE_USERS)
    .populate('receiver', POPULATE_USERS)
    .populate('session');

  if (!swap) throw ApiError.notFound('Swap request');

  // Only participants or admins can view
  const isParticipant =
    swap.initiator._id.equals(req.user._id) || swap.receiver._id.equals(req.user._id);
  if (!isParticipant && req.user.role !== 'admin') throw ApiError.forbidden();

  return sendSuccess(res, swap);
});

// ── PATCH /api/v1/swaps/:id/status ───────────────────────────────────────
const updateSwapStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.body;

  const swap = await SwapRequest.findById(req.params.id);
  if (!swap) throw ApiError.notFound('Swap request');

  const isInitiator = swap.initiator.equals(req.user._id);
  const isReceiver = swap.receiver.equals(req.user._id);
  const isAdmin = req.user.role === 'admin';

  if (!isInitiator && !isReceiver && !isAdmin) throw ApiError.forbidden();

  // Business rules: only the receiver can accept/decline
  if ([SWAP_STATUS.ACCEPTED, SWAP_STATUS.DECLINED].includes(status) && !isReceiver && !isAdmin) {
    throw ApiError.forbidden('Only the request receiver can accept or decline');
  }

  // Only initiator can cancel a pending request
  if (status === SWAP_STATUS.CANCELLED && !isInitiator && !isAdmin) {
    throw ApiError.forbidden('Only the request initiator can cancel');
  }

  swap.transitionTo(status, req.user._id, reason);
  await swap.save();

  await swap.populate([
    { path: 'initiator', select: POPULATE_USERS },
    { path: 'receiver', select: POPULATE_USERS },
  ]);

  // Notify the other party
  const notifyUserId = isInitiator ? swap.receiver._id : swap.initiator._id;
  await notificationService.notifySwapStatusChanged(notifyUserId, swap, status);

  return sendSuccess(res, swap, { message: `Swap request ${status}` });
});

// ── DELETE /api/v1/swaps/:id ─────────────────────────────────────────────
// Only draft requests can be hard-deleted
const deleteSwap = asyncHandler(async (req, res) => {
  const swap = await SwapRequest.findById(req.params.id);
  if (!swap) throw ApiError.notFound('Swap request');

  if (!swap.initiator.equals(req.user._id) && req.user.role !== 'admin') {
    throw ApiError.forbidden();
  }
  if (swap.status !== SWAP_STATUS.DRAFT) {
    throw ApiError.badRequest('Only draft swap requests can be deleted');
  }

  await swap.deleteOne();
  return sendSuccess(res, null, { message: 'Swap request deleted' });
});

module.exports = { createSwap, listSwaps, getSwap, updateSwapStatus, deleteSwap };
