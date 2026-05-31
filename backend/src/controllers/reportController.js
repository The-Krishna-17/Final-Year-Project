'use strict';

const Report = require('../models/Report');
const { REPORT_STATUS } = require('../models/Report');
const User = require('../models/User');
const { ApiError, sendSuccess, asyncHandler } = require('../utils/apiHelpers');

// ── POST /api/v1/reports ──────────────────────────────────────────────────
const createReport = asyncHandler(async (req, res) => {
  const { reportedUserId, relatedSwapId, reason, description } = req.body;

  if (reportedUserId === req.user._id.toString()) {
    throw ApiError.badRequest('You cannot report yourself');
  }

  // Rate-limit: max 3 open reports per reporter
  const openCount = await Report.countDocuments({
    reporter: req.user._id,
    status: REPORT_STATUS.OPEN,
  });
  if (openCount >= 3) {
    throw ApiError.tooMany('You have too many open reports. Please wait for existing ones to be resolved.');
  }

  const report = await Report.create({
    reporter: req.user._id,
    reportedUser: reportedUserId,
    relatedSwap: relatedSwapId || null,
    reason,
    description,
  });

  // Increment report count on reported user
  await User.findByIdAndUpdate(reportedUserId, { $inc: { reportCount: 1 } });

  return sendSuccess(res, report, { message: 'Report submitted', statusCode: 201 });
});

// ── GET /api/v1/reports (admin only) ─────────────────────────────────────
const listReports = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const query = {};
  if (status) query.status = status;

  const pageNum = Math.max(parseInt(page, 10), 1);
  const limitNum = Math.min(parseInt(limit, 10), 50);

  const [reports, total] = await Promise.all([
    Report.find(query)
      .populate('reporter', 'displayName email')
      .populate('reportedUser', 'displayName email reportCount')
      .populate('relatedSwap', 'offeredSkillName soughtSkillName status')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
    Report.countDocuments(query),
  ]);

  return sendSuccess(res, reports, {
    meta: { page: pageNum, limit: limitNum, total, pages: Math.ceil(total / limitNum) },
  });
});

// ── PATCH /api/v1/reports/:id (admin only) ────────────────────────────────
const updateReport = asyncHandler(async (req, res) => {
  const { status, adminNotes } = req.body;

  const report = await Report.findById(req.params.id);
  if (!report) throw ApiError.notFound('Report');

  if (status) report.status = status;
  if (adminNotes !== undefined) report.adminNotes = adminNotes;

  if ([REPORT_STATUS.RESOLVED, REPORT_STATUS.DISMISSED].includes(status)) {
    report.resolvedBy = req.user._id;
    report.resolvedAt = new Date();
  }

  await report.save();
  return sendSuccess(res, report, { message: 'Report updated' });
});

// ── GET /api/v1/reports/my ────────────────────────────────────────────────
const myReports = asyncHandler(async (req, res) => {
  const reports = await Report.find({ reporter: req.user._id })
    .populate('reportedUser', 'displayName')
    .sort({ createdAt: -1 })
    .lean();
  return sendSuccess(res, reports);
});

module.exports = { createReport, listReports, updateReport, myReports };
