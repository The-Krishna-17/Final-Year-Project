"use strict";

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const {
  matchRouter,
  swapRouter,
  sessionRouter,
  reviewRouter,
  notificationRouter,
  reportRouter,
} = require("./routes/index");
const authRouter = require("./routes/auth");
const userRouter = require("./routes/users");
const adminRouter = require("./routes/admin");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const logger = require("./utils/logger");
const swaggerUi = require("swagger-ui-express");
const swaggerFile = require("./swagger-output.json");

const createApp = () => {
  const app = express();

  // ── Security headers (NFR03) ─────────────────────────────────────────
  app.use(helmet());
  app.disable("x-powered-by");

  // Swagger ui docs route
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerFile));

  // ── CORS ─────────────────────────────────────────────────────────────
  const allowedOrigins = (
    process.env.CORS_ORIGINS || "http://localhost:3000"
  ).split(",");
  app.use(
    cors({
      origin: (origin, cb) => {
        // Allow requests with no origin (e.g. mobile apps, Postman)
        if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
        cb(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );

  // ── Body parsers ──────────────────────────────────────────────────────
  app.use(express.json({ limit: "10kb" }));
  app.use(express.urlencoded({ extended: true, limit: "10kb" }));

  // ── HTTP request logging ──────────────────────────────────────────────
  if (process.env.NODE_ENV !== "test") {
    app.use(morgan("combined", { stream: logger.stream }));
  }

  // ── Global rate limiter (NFR06) ───────────────────────────────────────
  const globalLimiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000,
    max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: "Too many requests, please try again later",
      code: "RATE_LIMITED",
    },
  });
  app.use("/api", globalLimiter);

  // ── Stricter limiter for auth endpoints ───────────────────────────────
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: {
      success: false,
      message: "Too many auth attempts",
      code: "RATE_LIMITED",
    },
  });
  app.use("/api/v1/auth", authLimiter);

  // ── Health check (no auth, no rate limit) ─────────────────────────────
  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "skillxchange-api",
      version: "1.0.0",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  // ── API routes ────────────────────────────────────────────────────────
  const API = "/api/v1";
  app.use(`${API}/auth`, authRouter);
  app.use(`${API}/users`, userRouter);
  app.use(`${API}/matches`, matchRouter);
  app.use(`${API}/swaps`, swapRouter);
  app.use(`${API}/sessions`, sessionRouter);
  app.use(`${API}/reviews`, reviewRouter);
  app.use(`${API}/notifications`, notificationRouter);
  app.use(`${API}/reports`, reportRouter);
  app.use(`${API}/admin`, adminRouter);

  // ── 404 + global error handler ────────────────────────────────────────
  app.use(notFound);
  app.use(errorHandler);

  return app;
};

module.exports = createApp;
