"use strict";

const { Router } = require("express");
const { body, query } = require("express-validator");
const userController = require("../controllers/userController");
const { authenticate, selfOrAdmin } = require("../middleware/auth");
const { validate } = require("../middleware/errorHandler");

const router = Router();

// All user routes require authentication
router.use(authenticate);

// ── GET /api/v1/users/search ──────────────────────────────────────────────
router.get(
  "/search",
  [
    query("skill").optional().isString().trim(),
    query("category").optional().isString(),
    query("minTrust").optional().isFloat({ min: 0, max: 5 }),
    query("page").optional().isInt({ min: 1 }),
    query("limit").optional().isInt({ min: 1, max: 50 }),
  ],
  validate,
  userController.searchUsers,
);

// ── GET /api/v1/users/:id/profile ────────────────────────────────────────
router.get("/:id/profile", userController.getProfile);

// ── PUT /api/v1/users/:id/profile ────────────────────────────────────────
router.put(
  "/:id/profile",
  selfOrAdmin("id"),
  [
    body("displayName").optional().trim().isLength({ min: 2, max: 50 }),
    body("bio").optional().trim().isLength({ max: 500 }),
    body("avatarUrl")
      .optional()
      .isURL()
      .withMessage("Avatar must be a valid URL"),
  ],
  validate,
  userController.updateProfile,
);

// ── GET/PATCH /api/v1/users/:id/skills ───────────────────────────────────
router.get("/:id/skills", userController.getSkills);
router.patch(
  "/:id/skills",
  selfOrAdmin("id"),
  [
    body("skillsOffered").optional().isArray(),
    body("skillsOffered.*.name")
      .optional()
      .isString()
      .trim()
      .isLength({ max: 80 }),
    body("skillsOffered.*.proficiency")
      .optional()
      .isIn(["beginner", "intermediate", "advanced", "expert"]),
    body("skillsSought").optional().isArray(),
    body("skillsSought.*.name")
      .optional()
      .isString()
      .trim()
      .isLength({ max: 80 }),
  ],
  validate,
  userController.updateSkills,
);

// ── POST /api/v1/users/:id/onboarding ────────────────────────────────────
router.post(
  "/:id/onboarding",
  selfOrAdmin("id"),
  [
    body("skillsOffered")
      .isArray()
      .withMessage("skillsOffered must be an array"),
    body("skillsSought").isArray().withMessage("skillsSought must be an array"),
  ],
  validate,
  userController.completeOnboarding,
);

// ── GET /api/v1/users/:id/reviews ────────────────────────────────────────
router.get("/:id/reviews", userController.getUserReviews);

module.exports = router;
