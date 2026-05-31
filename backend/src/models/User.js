"use strict";

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

// ── Embedded skill entry sub-document ──────────────────────────────────────
const skillEntrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    category: {
      type: String,
      enum: [
        "programming",
        "design",
        "language",
        "music_arts",
        "business_finance",
        "data_ai",
        "other",
      ],
      default: "other",
    },
    proficiency: {
      type: String,
      enum: ["beginner", "intermediate", "advanced", "expert"],
      required: true,
    },
    tags: [{ type: String, trim: true, maxlength: 30 }],
    description: { type: String, trim: true, maxlength: 300 },
  },
  { _id: true },
);

// ── Availability slot sub-document ─────────────────────────────────────────
const availabilitySlotSchema = new mongoose.Schema(
  {
    dayOfWeek: {
      type: String,
      enum: [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
      ],
      required: true,
    },
    startTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    }, // HH:MM
    endTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    timezone: { type: String, default: "UTC", maxlength: 50 },
  },
  { _id: false },
);

// ── Main user schema ────────────────────────────────────────────────────────
const userSchema = new mongoose.Schema(
  {
    // Auth fields (FR01)
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Invalid email format"],
      index: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // never returned in queries unless explicitly requested
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
    isActive: { type: Boolean, default: true },
    isSuspended: { type: Boolean, default: false },
    suspensionReason: { type: String, default: null },

    // Profile fields (FR02)
    displayName: {
      type: String,
      required: [true, "Display name is required"],
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    avatarUrl: { type: String, default: null },
    bio: { type: String, trim: true, maxlength: 500, default: "" },

    // Skill profile (FR02)
    skillsOffered: { type: [skillEntrySchema], default: [] },
    skillsSought: { type: [skillEntrySchema], default: [] },
    weeklyAvailability: { type: [availabilitySlotSchema], default: [] },

    // Onboarding quiz results — cold-start seed data
    onboardingCompleted: { type: Boolean, default: false },
    onboardingResponses: { type: mongoose.Schema.Types.Mixed, default: null },

    // Trust & community (FR08)
    trustScore: { type: Number, default: 0, min: 0, max: 5 },
    totalReviewsReceived: { type: Number, default: 0 },
    completedExchangeCount: { type: Number, default: 0 },
    skillVerificationBadges: [{ type: String, trim: true }],

    // Refresh token storage (one active refresh token per user)
    refreshToken: { type: String, default: null, select: false },

    // For reporting (FR09)
    reportCount: { type: Number, default: 0 },

    // Privacy — pseudonymised in exports (NFR07)
    pseudonym: { type: String, default: null },
  },
  {
    timestamps: true, // adds createdAt, updatedAt
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true },
  },
);

// ── Indexes ─────────────────────────────────────────────────────────────────
userSchema.index({ "skillsOffered.category": 1 });
userSchema.index({ "skillsSought.category": 1 });
userSchema.index({ trustScore: -1 });
userSchema.index({ createdAt: -1 });

// ── Virtual: public profile (strips sensitive fields) ──────────────────────
userSchema.virtual("publicProfile").get(function () {
  return {
    id: this._id,
    displayName: this.displayName,
    avatarUrl: this.avatarUrl,
    bio: this.bio,
    skillsOffered: this.skillsOffered,
    skillsSought: this.skillsSought,
    weeklyAvailability: this.weeklyAvailability,
    trustScore: this.trustScore,
    totalReviewsReceived: this.totalReviewsReceived,
    completedExchangeCount: this.completedExchangeCount,
    skillVerificationBadges: this.skillVerificationBadges,
    onboardingCompleted: this.onboardingCompleted,
    createdAt: this.createdAt,
  };
});

// ── Pre-save: hash password ─────────────────────────────────────────────────
userSchema.pre("save", async function () {
  if (!this.isModified("passwordHash")) return;

  const rounds = parseInt(process.env.BCRYPT_ROUNDS, 10) || 12;
  this.passwordHash = await bcrypt.hash(this.passwordHash, rounds);
});

// ── Instance method: compare password ──────────────────────────────────────
userSchema.methods.comparePassword = async function (plaintext) {
  return bcrypt.compare(plaintext, this.passwordHash);
};

// ── Instance method: safe JSON (no tokens, no hash) ───────────────────────
userSchema.methods.toSafeObject = function () {
  const obj = this.toObject({ virtuals: true });
  delete obj.passwordHash;
  delete obj.refreshToken;
  delete obj.__v;
  return obj;
};

module.exports = mongoose.model("User", userSchema);
