'use strict';

const User = require('../models/User');
const { issueTokenPair, verifyRefreshToken } = require('../services/tokenService');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');
const logger = require('../utils/logger');

// ── POST /api/v1/auth/register ─────────────────────────────────────────────
const register = asyncHandler(async (req, res) => {
  const { email, password, displayName } = req.body;

  const existing = await User.findOne({ email });
  if (existing) throw ApiError.conflict('An account with this email already exists');

  // passwordHash field triggers bcrypt in the pre-save hook
  const user = await User.create({ email, passwordHash: password, displayName });

  const { accessToken, refreshToken } = issueTokenPair(user);

  // Persist refresh token hash (store plaintext for now; hash in production upgrade)
  user.refreshToken = refreshToken;
  await user.save({ validateBeforeSave: false });

  logger.info(`New user registered: ${user._id} (${email})`);

  return sendSuccess(
    res,
    { user: user.toSafeObject(), accessToken, refreshToken },
    { message: 'Account created successfully', statusCode: 201 },
  );
});

// ── POST /api/v1/auth/login ────────────────────────────────────────────────
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select('+passwordHash +refreshToken');
  if (!user) throw ApiError.unauthorized('Invalid email or password');
  if (!user.isActive) throw ApiError.unauthorized('Account is deactivated');
  if (user.isSuspended) throw ApiError.forbidden('Account is suspended');

  const isMatch = await user.comparePassword(password);
  if (!isMatch) throw ApiError.unauthorized('Invalid email or password');

  const { accessToken, refreshToken } = issueTokenPair(user);

  user.refreshToken = refreshToken;
  await user.save({ validateBeforeSave: false });

  logger.info(`User logged in: ${user._id}`);

  return sendSuccess(res, { user: user.toSafeObject(), accessToken, refreshToken });
});

// ── POST /api/v1/auth/refresh ─────────────────────────────────────────────
const refresh = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) throw ApiError.badRequest('Refresh token required');

  const decoded = verifyRefreshToken(refreshToken);

  const user = await User.findById(decoded.sub).select('+refreshToken');
  if (!user || user.refreshToken !== refreshToken) {
    throw ApiError.unauthorized('Refresh token is invalid or has been revoked');
  }

  const { accessToken, refreshToken: newRefreshToken } = issueTokenPair(user);

  // Rotate refresh token
  user.refreshToken = newRefreshToken;
  await user.save({ validateBeforeSave: false });

  return sendSuccess(res, { accessToken, refreshToken: newRefreshToken });
});

// ── POST /api/v1/auth/logout ───────────────────────────────────────────────
const logout = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('+refreshToken');
  if (user) {
    user.refreshToken = null;
    await user.save({ validateBeforeSave: false });
  }
  return sendSuccess(res, null, { message: 'Logged out successfully' });
});

module.exports = { register, login, refresh, logout };
