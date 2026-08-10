/**
 * backend/src/config/database.ts
 *
 * WHY this file exists:
 * - Centralize all MongoDB connection logic
 * - Handle connection events (disconnect, error, reconnect)
 * - Graceful shutdown on SIGINT/SIGTERM
 * - Singleton pattern: one connection shared across the app
 *
 * HOW it works:
 * - Called once in server.ts before app.listen()
 * - Mongoose maintains a connection pool internally
 * - If connection fails → throws error → server.ts catches → process.exit(1)
 */

import mongoose from 'mongoose';
import { env, isTest } from './env';
import { logger } from '../utils/logger';

export const connectDatabase = async (): Promise<void> => {
  const uri = isTest ? (env.MONGODB_URI_TEST ?? env.MONGODB_URI) : env.MONGODB_URI;

  try {
    await mongoose.connect(uri, {
      // Database name is taken from URI

      // Connection pool settings
      maxPoolSize: 10,       // Max concurrent connections
      serverSelectionTimeoutMS: 5000, // Fail fast if MongoDB unavailable
      socketTimeoutMS: 45000,
    });

    logger.info(`✅ MongoDB connected: ${uri.replace(/\/\/.*@/, '//***@')}`);
  } catch (error) {
    logger.error('❌ MongoDB connection failed:', error);
    throw error; // Propagate to server.ts → app won't start
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  await mongoose.connection.close();
  logger.info('MongoDB connection closed');
};

// ─── Connection Event Listeners ───────────────────────────────────────────────

mongoose.connection.on('disconnected', () => {
  logger.warn('⚠️  MongoDB disconnected — attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  logger.info('✅ MongoDB reconnected');
});

mongoose.connection.on('error', (error: Error) => {
  // Log error but don't crash — mongoose will attempt reconnection
  logger.error('MongoDB error:', { message: error.message });
});

// ─── Graceful Shutdown ────────────────────────────────────────────────────────

const gracefulShutdown = async (signal: string): Promise<void> => {
  logger.info(`${signal} received — closing MongoDB connection...`);
  await mongoose.connection.close();
  logger.info('MongoDB connection closed gracefully');
  process.exit(0);
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
