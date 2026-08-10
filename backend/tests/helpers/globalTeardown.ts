/**
 * backend/tests/helpers/globalTeardown.ts
 * Runs ONCE after all tests — disconnects from test database
 */
import mongoose from 'mongoose';

export default async function globalTeardown(): Promise<void> {
  await mongoose.connection.close();
}
