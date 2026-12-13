/**
 * backend/tests/helpers/globalTeardown.ts
 * Runs ONCE after all tests — disconnects and shuts down temporary mongod if started by globalSetup
 */
import fs from 'fs';
import mongoose from 'mongoose';

export default async function globalTeardown(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }

  const mongodProcess = (globalThis as any).__JEST_MONGOD_PROCESS__;
  if (mongodProcess && !mongodProcess.killed) {
    mongodProcess.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
  }

  const tempDbPath = (globalThis as any).__JEST_MONGOD_DBPATH__;
  if (tempDbPath && fs.existsSync(tempDbPath)) {
    try {
      fs.rmSync(tempDbPath, { recursive: true, force: true });
    } catch {
      // Ignore cleanup lock if Windows releases file handle slightly later
    }
  }
}
