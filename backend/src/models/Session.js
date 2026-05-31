'use strict';

const mongoose = require('mongoose');

const SESSION_STATUS = Object.freeze({
  SCHEDULED: 'scheduled',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  NO_SHOW: 'no_show',
});

const sessionSchema = new mongoose.Schema(
  {
    swapRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SwapRequest',
      required: true,
      unique: true,
    },
    userA: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userB: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true, min: 15, max: 240, default: 60 },
    timezone: { type: String, default: 'UTC' },

    // External meeting link (user-provided or future video integration hook)
    meetingLink: { type: String, default: null },

    status: {
      type: String,
      enum: Object.values(SESSION_STATUS),
      default: SESSION_STATUS.SCHEDULED,
      index: true,
    },

    // Who confirmed the session (both must confirm for status → in_progress)
    confirmedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],

    notes: { type: String, trim: true, maxlength: 1000, default: '' },

    // Populated after session ends — links to two Review documents
    reviews: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Review' }],

    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
  },
);

sessionSchema.index({ userA: 1, scheduledAt: -1 });
sessionSchema.index({ userB: 1, scheduledAt: -1 });
sessionSchema.index({ scheduledAt: 1, status: 1 });

module.exports = mongoose.model('Session', sessionSchema);
module.exports.SESSION_STATUS = SESSION_STATUS;
