'use strict';

const mongoose = require('mongoose');

const REPORT_REASONS = Object.freeze({
  UNRESPONSIVE: 'unresponsive_partner',
  SKILL_MISREPRESENTATION: 'skill_misrepresentation',
  INAPPROPRIATE_BEHAVIOUR: 'inappropriate_behaviour',
  SPAM: 'spam',
  OTHER: 'other',
});

const REPORT_STATUS = Object.freeze({
  OPEN: 'open',
  UNDER_REVIEW: 'under_review',
  RESOLVED: 'resolved',
  DISMISSED: 'dismissed',
});

const reportSchema = new mongoose.Schema(
  {
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reportedUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    relatedSwap: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SwapRequest',
      default: null,
    },
    reason: {
      type: String,
      enum: Object.values(REPORT_REASONS),
      required: true,
    },
    description: { type: String, trim: true, maxlength: 1000, required: true },
    status: {
      type: String,
      enum: Object.values(REPORT_STATUS),
      default: REPORT_STATUS.OPEN,
      index: true,
    },
    adminNotes: { type: String, trim: true, maxlength: 1000, default: '' },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
  },
);

module.exports = mongoose.model('Report', reportSchema);
module.exports.REPORT_REASONS = REPORT_REASONS;
module.exports.REPORT_STATUS = REPORT_STATUS;
