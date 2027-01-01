/**
 * backend/src/server.ts
 *
 * HTTP Server Entry Point
 *
 * Responsibilities:
 * 1. Connect to MongoDB
 * 2. Start Express HTTP server
 * 3. Handle process-level errors (uncaughtException, unhandledRejection)
 *
 * WHY handle uncaughtException and unhandledRejection?
 * - uncaughtException: thrown errors that nobody caught (e.g., throw in setTimeout)
 * - unhandledRejection: rejected Promises that nobody handled
 * - Without handlers: Node.js prints a warning but continues running in a bad state
 * - With handlers: we log the error and exit gracefully → process manager (PM2/Docker) restarts
 *
 * IMPORTANT: server.ts should NOT be imported in tests
 * → Tests import app.ts directly
 */

import http from 'http';
import app, { setServerShuttingDown } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { logger } from './utils/logger';

let activeServer: http.Server | null = null;
let isShuttingDown = false;

const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  setServerShuttingDown(true);
  logger.info(`🛑 ${signal} received — draining HTTP connections before shutdown...`);

  const forceTimer = setTimeout(() => {
    logger.error('⏱️ Graceful shutdown timed out — forcing exit');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    if (activeServer) {
      await new Promise<void>((resolve, reject) => {
        activeServer!.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await disconnectDatabase();
    clearTimeout(forceTimer);
    logger.info('✅ Graceful shutdown complete');
    process.exit(exitCode);
  } catch (err) {
    logger.error('❌ Error during graceful shutdown:', err);
    process.exit(1);
  }
};

const startServer = async (): Promise<void> => {
  try {
    logger.info('🔌 Connecting to MongoDB...');
    await connectDatabase();

    const server = app.listen(env.PORT, () => {
      logger.info('');
      logger.info('🚀 LMS Backend started successfully');
      logger.info(`   Environment : ${env.NODE_ENV}`);
      logger.info(`   Port        : ${env.PORT}`);
      logger.info(`   Health      : http://localhost:${env.PORT}/health`);
      logger.info(`   API         : http://localhost:${env.PORT}/api/v1`);
      logger.info('');
    });

    activeServer = server;

    server.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        logger.error(`❌ Port ${env.PORT} is already in use`);
      } else {
        logger.error('Server error:', error);
      }
      process.exit(1);
    });
  } catch (error) {
    logger.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

process.on('SIGINT', () => void shutdown('SIGINT', 0));
process.on('SIGTERM', () => void shutdown('SIGTERM', 0));

process.on('uncaughtException', (error: Error) => {
  logger.error('💥 Uncaught Exception — shutting down', {
    message: error.message,
    stack: error.stack,
  });
  void shutdown('uncaughtException', 1);
});

process.on('unhandledRejection', (reason: unknown) => {
  logger.error('💥 Unhandled Promise Rejection — shutting down', { reason });
  void shutdown('unhandledRejection', 1);
});

void startServer();
