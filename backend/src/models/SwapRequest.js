'use strict';

const mongoose = require('mongoose');

// ── Swap request status FSM ────────────────────────────────────────────────
// DRAFT → PENDING → ACCEPTED → COMPLETED → REVIEWED
//                └→ DECLINED
//                └→ CANCELLED
const SWAP_STATUS = Object.freeze({
  DRAFT: 'draft',
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  CANCELLED: 'cancelled',
  COMPLETED: 'completed',
  REVIEWED: 'reviewed',
});

// Valid transitions: key = current state, value = allowed next states
const VALID_TRANSITIONS = {
  draft: ['pending', 'cancelled'],
  pending: ['accepted', 'declined', 'cancelled'],
  accepted: ['completed', 'cancelled'],
  declined: [],
  cancelled: [],
  completed: ['reviewed'],
  reviewed: [],
};

const swapRequestSchema = new mongoose.Schema(
  {
    initiator: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // The skill the initiator offers to teach
    offeredSkillName: { type: String, required: true, trim: true, maxlength: 80 },
    offeredSkillCategory: { type: String, trim: true },

    // The skill the initiator wants to learn (receiver teaches)
    soughtSkillName: { type: String, required: true, trim: true, maxlength: 80 },
    soughtSkillCategory: { type: String, trim: true },

    message: { type: String, trim: true, maxlength: 500, default: '' },

    status: {
      type: String,
      enum: Object.values(SWAP_STATUS),
      default: SWAP_STATUS.DRAFT,
      index: true,
    },

    // Linked match (if request originated from a recommendation)
    matchResultId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MatchResult',
      default: null,
    },

    // Linked session (populated when status → accepted)
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Session',
      default: null,
    },

    // Audit trail
    statusHistory: [
      {
        from: String,
        to: String,
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        reason: String,
        at: { type: Date, default: Date.now },
      },
    ],

    // FR09 — admin flag
    isFlagged: { type: Boolean, default: false },
    flagReason: { type: String, default: null },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
  },
);

// ── Compound index for "all swaps involving user X" ────────────────────────
swapRequestSchema.index({ initiator: 1, status: 1 });
swapRequestSchema.index({ receiver: 1, status: 1 });

// ── Instance method: validate and apply status transition ─────────────────
swapRequestSchema.methods.transitionTo = function (newStatus, changedBy, reason = '') {
  const allowed = VALID_TRANSITIONS[this.status];
  if (!allowed || !allowed.includes(newStatus)) {
    const err = new Error(
      `Invalid transition: ${this.status} → ${newStatus}. Allowed: [${allowed?.join(', ') || 'none'}]`,
    );
    err.statusCode = 422;
    throw err;
  }
  this.statusHistory.push({ from: this.status, to: newStatus, changedBy, reason });
  this.status = newStatus;
  return this;
};

module.exports = mongoose.model('SwapRequest', swapRequestSchema);
module.exports.SWAP_STATUS = SWAP_STATUS;
