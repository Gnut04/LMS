/**
 * backend/tests/helpers/globalSetup.ts
 * Runs ONCE before all tests — verifies test DB isolation and starts isolated mongod if needed.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import net from 'net';
import { spawn, ChildProcess } from 'child_process';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { assertSafeTestMongoUri } from './testDb';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function isPortOpen(host: string, port: number, timeoutMs = 1000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.connect(port, host);
  });
}

async function waitForPort(host: string, port: number, maxWaitMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (await isPortOpen(host, port, 500)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for mongod on ${host}:${port}`);
}

export default async function globalSetup(): Promise<void> {
  process.env['NODE_ENV'] = 'test';

  // Đảm bảo có MONGODB_URI_TEST mặc định trỏ vào lms_test (tuyệt đối không fallback về lms_dev)
  if (!process.env['MONGODB_URI_TEST']) {
    process.env['MONGODB_URI_TEST'] = 'mongodb://127.0.0.1:27017/lms_test';
  }

  let { uri, dbName } = assertSafeTestMongoUri(process.env['MONGODB_URI_TEST']);
  const parsed = new URL(uri);
  const host = parsed.hostname || '127.0.0.1';
  const port = Number(parsed.port || 27017);

  const reachable = await isPortOpen(host, port, 1200);

  if (!reachable) {
    // Khởi chạy mongod cô lập trên port test 27018 với thư mục tạm riêng, không đụng vào lms_dev
    const mongodExe = 'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe';
    if (!fs.existsSync(mongodExe)) {
      throw new Error(
        `MongoDB is not running on ${host}:${port} and mongod.exe was not found at ${mongodExe}`
      );
    }

    const testPort = 27018;
    const tempDbPath = path.join(os.tmpdir(), 'lms_jest_mongod_test');
    fs.mkdirSync(tempDbPath, { recursive: true });

    const mongodProcess: ChildProcess = spawn(
      mongodExe,
      ['--dbpath', tempDbPath, '--port', String(testPort), '--bind_ip', '127.0.0.1'],
      { stdio: 'ignore', detached: false }
    );

    (globalThis as any).__JEST_MONGOD_PROCESS__ = mongodProcess;
    (globalThis as any).__JEST_MONGOD_DBPATH__ = tempDbPath;

    await waitForPort('127.0.0.1', testPort, 15000);

    uri = `mongodb://127.0.0.1:${testPort}/lms_test`;
    process.env['MONGODB_URI_TEST'] = uri;
    dbName = 'lms_test';
  }

  // Xác minh lại URI an toàn trước khi connect
  assertSafeTestMongoUri(uri);
  await mongoose.connect(uri, { dbName });
  await mongoose.connection.close();
}
