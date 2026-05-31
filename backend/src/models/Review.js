'use strict';

const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Session',
      required: true,
      index: true,
    },
    reviewer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    reviewee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // Star rating 1-5 (FR08)
    starRating: { type: Number, required: true, min: 1, max: 5 },

    // Qualitative feedback text
    comment: { type: String, trim: true, maxlength: 1000, default: '' },

    // Skill tags the reviewer highlights
    skillTagsHighlighted: [{ type: String, trim: true, maxlength: 40 }],

    // Whether this review is publicly visible on the reviewee's profile
    isPublic: { type: Boolean, default: true },

    // FR09: flagged by admin
    isFlagged: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
  },
);

// One review per reviewer per session (prevent double-reviewing)
reviewSchema.index({ session: 1, reviewer: 1 }, { unique: true });
reviewSchema.index({ reviewee: 1, createdAt: -1 });

// ── Post-save: update reviewee's aggregate trust score ────────────────────
reviewSchema.post('save', async function () {
  try {
    const User = mongoose.model('User');
    const [agg] = await mongoose.model('Review').aggregate([
      { $match: { reviewee: this.reviewee } },
      {
        $group: {
          _id: '$reviewee',
          avgRating: { $avg: '$starRating' },
          count: { $sum: 1 },
        },
      },
    ]);
    if (agg) {
      await User.findByIdAndUpdate(this.reviewee, {
        trustScore: Math.round(agg.avgRating * 100) / 100,
        totalReviewsReceived: agg.count,
      });
    }
  } catch (err) {
    // Non-critical — trust score will self-correct on next review
    require('../utils/logger').error(`Trust score recalc failed: ${err.message}`);
  }
});

module.exports = mongoose.model('Review', reviewSchema);
