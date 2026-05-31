'use strict';

const Notification = require('../models/Notification');
const { sendSuccess, asyncHandler } = require('../utils/apiHelpers');

// ── GET /api/v1/notifications ─────────────────────────────────────────────
const listNotifications = asyncHandler(async (req, res) => {
  const { unreadOnly, page = 1, limit = 30 } = req.query;
  const query = { recipient: req.user._id };
  if (unreadOnly === 'true') query.isRead = false;

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 100);

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(query)
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Notification.countDocuments(query),
    Notification.countDocuments({ recipient: req.user._id, isRead: false }),
  ]);

  return sendSuccess(res, notifications, {
    meta: { page: pageNum, limit: limitNum, total, unreadCount, pages: Math.ceil(total / limitNum) },
  });
});

// ── PATCH /api/v1/notifications/:id/read ─────────────────────────────────
const markRead = asyncHandler(async (req, res) => {
  await Notification.findOneAndUpdate(
    { _id: req.params.id, recipient: req.user._id },
    { isRead: true, readAt: new Date() },
  );
  return sendSuccess(res, null, { message: 'Notification marked as read' });
});

// ── PATCH /api/v1/notifications/read-all ─────────────────────────────────
const markAllRead = asyncHandler(async (req, res) => {
  const { modifiedCount } = await Notification.updateMany(
    { recipient: req.user._id, isRead: false },
    { isRead: true, readAt: new Date() },
  );
  return sendSuccess(res, { updatedCount: modifiedCount }, { message: 'All notifications marked as read' });
});

// ── DELETE /api/v1/notifications/:id ─────────────────────────────────────
const deleteNotification = asyncHandler(async (req, res) => {
  await Notification.findOneAndDelete({ _id: req.params.id, recipient: req.user._id });
  return sendSuccess(res, null, { message: 'Notification deleted' });
});

module.exports = { listNotifications, markRead, markAllRead, deleteNotification };
