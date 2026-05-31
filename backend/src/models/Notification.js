'use strict';

const mongoose = require('mongoose');

const NOTIFICATION_TYPES = Object.freeze({
  NEW_MATCH: 'new_match',
  SWAP_REQUEST_RECEIVED: 'swap_request_received',
  SWAP_STATUS_CHANGED: 'swap_status_changed',
  SESSION_REMINDER: 'session_reminder',
  FEEDBACK_REQUEST: 'feedback_request',
  REVIEW_RECEIVED: 'review_received',
  REPORT_RESOLVED: 'report_resolved',
  SYSTEM: 'system',
});

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    message: { type: String, required: true, trim: true, maxlength: 500 },

    // Optional deep link reference
    resourceType: {
      type: String,
      enum: ['match', 'swap', 'session', 'review', 'report', null],
      default: null,
    },
    resourceId: { type: mongoose.Schema.Types.ObjectId, default: null },

    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },

    // Socket.io delivery tracking
    deliveredViaSocket: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
  },
);

// TTL: auto-delete read notifications after 30 days
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 30 * 24 * 60 * 60, partialFilterExpression: { isRead: true } },
);
notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
module.exports.NOTIFICATION_TYPES = NOTIFICATION_TYPES;
