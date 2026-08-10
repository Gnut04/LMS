/**
 * backend/tests/helpers/globalSetup.ts
 * Runs ONCE before all tests — connects to test database
 */
import mongoose from 'mongoose';

export default async function globalSetup(): Promise<void> {
  const uri = process.env['MONGODB_URI_TEST'] ?? 'mongodb://localhost:27017/lms_test';
  await mongoose.connect(uri, { dbName: 'lms_test' });
}
