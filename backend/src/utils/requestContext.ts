/**
 * backend/src/utils/requestContext.ts
 *
 * AsyncLocalStorage context for propagating X-Request-Id across async service & logger calls.
 */
import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContextStore {
  requestId: string;
}

export const requestContext = new AsyncLocalStorage<RequestContextStore>();

export function getRequestId(): string | undefined {
  return requestContext.getStore()?.requestId;
}
