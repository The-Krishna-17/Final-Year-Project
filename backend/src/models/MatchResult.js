'use strict';

const mongoose = require('mongoose');

const matchResultSchema = new mongoose.Schema(
  {
    requestingUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    matchedUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    // Component scores from the hybrid engine
    contentScore: { type: Number, required: true, min: 0, max: 1 },   // CBF score
    collabScore: { type: Number, required: true, min: 0, max: 1 },     // CF score
    finalScore: { type: Number, required: true, min: 0, max: 1 },     // weighted

    // Alpha used for this match (dynamic, shifts toward CF for experienced users)
    alphaUsed: { type: Number, required: true, min: 0, max: 1 },

    // FR04 — human-readable explanation (e.g. "You offer Python; they seek Python")
    explanation: { type: String, required: true, trim: true, maxlength: 500 },

    // Skill overlap details
    overlappingOfferedSkills: [String],
    overlappingReciprocatedSkills: [String],

    // Whether the requesting user acted on this match
    wasActedOn: { type: Boolean, default: false },
    actionType: {
      type: String,
      enum: ['swap_request_sent', 'dismissed', null],
      default: null,
    },

    // Batch ID — all matches generated in same engine run share this
    batchId: { type: String, index: true },

    generatedAt: { type: Date, default: Date.now, index: true },
  },
  {
    timestamps: false,
    toJSON: { virtuals: true, versionKey: false },
  },
);

// TTL: match results expire after 7 days to keep collection lean
matchResultSchema.index({ generatedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });
matchResultSchema.index({ requestingUser: 1, finalScore: -1 });

module.exports = mongoose.model('MatchResult', matchResultSchema);
