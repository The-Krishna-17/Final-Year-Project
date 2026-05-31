"use strict";

require("dotenv").config();

const http = require("http");
const createApp = require("./app");
const { connectDB, disconnectDB } = require("./config/database");
const { initSocket } = require("./socket/index");
const logger = require("./utils/logger");


const PORT = parseInt(process.env.PORT, 10) || 5000;

// ── Validate required env vars before starting ─────────────────────────────
const REQUIRED_ENV = ["MONGO_URI", "JWT_SECRET", "JWT_REFRESH_SECRET"];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  logger.error(`Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const bootstrap = async () => {
  // 1. Connect to MongoDB
  await connectDB();

  // 2. Create Express app
  const app = createApp();

  // 3. Create HTTP server
  const server = http.createServer(app);

  // 4. Attach Socket.io
  initSocket(server);

  // 5. Start listening
  server.listen(PORT, () => {
    logger.info(
      `SkillXchange API running on port ${PORT} [${process.env.NODE_ENV || "development"}]`,
    );
    logger.info(`Health check: http://localhost:${PORT}/health`);
  });

  // ── Graceful shutdown ────────────────────────────────────────────────────
  const shutdown = async (signal) => {
    logger.info(`${signal} received — gracefully shutting down...`);
    server.close(async () => {
      await disconnectDB();
      logger.info("Server closed. Goodbye.");
      process.exit(0);
    });

    // Force exit after 10 seconds if graceful shutdown stalls
    setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, 10_000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  // ── Unhandled promise rejections ─────────────────────────────────────────
  process.on("unhandledRejection", (reason, promise) => {
    logger.error(`Unhandled rejection at: ${promise} — reason: ${reason}`);
  });

  process.on("uncaughtException", (err) => {
    logger.error(`Uncaught exception: ${err.message}`, { stack: err.stack });
    process.exit(1);
  });
};

bootstrap();
