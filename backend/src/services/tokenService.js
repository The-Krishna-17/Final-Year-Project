'use strict';

const jwt = require('jsonwebtoken');
const { ApiError } = require('../utils/apiHelpers');

const {
  JWT_SECRET,
  JWT_EXPIRES_IN = '15m',
  JWT_REFRESH_SECRET,
  JWT_REFRESH_EXPIRES_IN = '7d',
} = process.env;

// ── Generate access token ──────────────────────────────────────────────────
const generateAccessToken = (payload) => {
  if (!JWT_SECRET) throw new Error('JWT_SECRET not configured');
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
    algorithm: 'HS256',
  });
};

// ── Generate refresh token ─────────────────────────────────────────────────
const generateRefreshToken = (payload) => {
  if (!JWT_REFRESH_SECRET) throw new Error('JWT_REFRESH_SECRET not configured');
  return jwt.sign(payload, JWT_REFRESH_SECRET, {
    expiresIn: JWT_REFRESH_EXPIRES_IN,
    algorithm: 'HS256',
  });
};

// ── Verify access token ────────────────────────────────────────────────────
const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw ApiError.unauthorized('Access token expired');
    throw ApiError.unauthorized('Invalid access token');
  }
};

// ── Verify refresh token ───────────────────────────────────────────────────
const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw ApiError.unauthorized('Refresh token expired');
    throw ApiError.unauthorized('Invalid refresh token');
  }
};

// ── Build both tokens for a user ───────────────────────────────────────────
const issueTokenPair = (user) => {
  const payload = {
    sub: user._id.toString(),
    email: user.email,
    role: user.role,
  };
  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken({ sub: payload.sub }),
  };
};

module.exports = { generateAccessToken, generateRefreshToken, verifyAccessToken, verifyRefreshToken, issueTokenPair };
