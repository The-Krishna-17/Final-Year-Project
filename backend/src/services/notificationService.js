'use strict';

const Notification = require('../models/Notification');
const { NOTIFICATION_TYPES } = require('../models/Notification');
const logger = require('../utils/logger');

// io is injected once at app startup from socket initialisation
let _io = null;
const setIO = (io) => { _io = io; };

// ── Core: create a notification and optionally push via Socket.io ──────────
const createNotification = async ({ recipient, type, title, message, resourceType = null, resourceId = null }) => {
  try {
    const notification = await Notification.create({
      recipient,
      type,
      title,
      message,
      resourceType,
      resourceId,
    });

    // Push real-time delivery if the socket server is up and user is connected
    if (_io) {
      const delivered = _io
        .to(`user:${recipient.toString()}`)
        .emit('notification', {
          id: notification._id,
          type,
          title,
          message,
          resourceType,
          resourceId,
          createdAt: notification.createdAt,
        });

      if (delivered) {
        await Notification.findByIdAndUpdate(notification._id, { deliveredViaSocket: true });
      }
    }

    return notification;
  } catch (err) {
    // Non-critical — log but do not interrupt the calling request
    logger.error(`Failed to create notification: ${err.message}`);
    return null;
  }
};

// ── Typed notification builders ────────────────────────────────────────────
const notifyNewMatch = (recipientId, matchData) =>
  createNotification({
    recipient: recipientId,
    type: NOTIFICATION_TYPES.NEW_MATCH,
    title: 'New skill match found!',
    message: matchData.explanation,
    resourceType: 'match',
    resourceId: matchData._id,
  });

const notifySwapRequestReceived = (recipientId, swap, senderName) =>
  createNotification({
    recipient: recipientId,
    type: NOTIFICATION_TYPES.SWAP_REQUEST_RECEIVED,
    title: 'New swap request',
    message: `${senderName} wants to exchange ${swap.offeredSkillName} for ${swap.soughtSkillName}`,
    resourceType: 'swap',
    resourceId: swap._id,
  });

const notifySwapStatusChanged = (recipientId, swap, newStatus) =>
  createNotification({
    recipient: recipientId,
    type: NOTIFICATION_TYPES.SWAP_STATUS_CHANGED,
    title: 'Swap request updated',
    message: `Your swap request status changed to: ${newStatus}`,
    resourceType: 'swap',
    resourceId: swap._id,
  });

const notifySessionReminder = (recipientId, session) =>
  createNotification({
    recipient: recipientId,
    type: NOTIFICATION_TYPES.SESSION_REMINDER,
    title: 'Session reminder',
    message: `Your skill exchange session starts in 1 hour`,
    resourceType: 'session',
    resourceId: session._id,
  });

const notifyFeedbackRequest = (recipientId, session) =>
  createNotification({
    recipient: recipientId,
    type: NOTIFICATION_TYPES.FEEDBACK_REQUEST,
    title: 'How did your session go?',
    message: 'Please take a moment to rate and review your skill exchange session.',
    resourceType: 'session',
    resourceId: session._id,
  });

module.exports = {
  setIO,
  createNotification,
  notifyNewMatch,
  notifySwapRequestReceived,
  notifySwapStatusChanged,
  notifySessionReminder,
  notifyFeedbackRequest,
};
