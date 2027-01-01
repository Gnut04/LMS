/**
 * frontend/src/hooks/useHighlightTarget.ts
 *
 * Hook dùng chung cho cơ chế Notification Deep-Linking kiểu Facebook:
 * - Chờ dữ liệu sẵn sàng (`isReady`), tìm phần tử `[data-highlight-id="..."]`
 * - Cuộn mượt tới giữa màn hình (không bị sticky header che nhờ scroll-margin-top)
 * - Kích hoạt hiệu ứng highlight trong 4 giây rồi tự tắt mượt mà
 * - Hỗ trợ kích hoạt lại qua `nonce` (khi người dùng bấm lại cùng 1 thông báo)
 */

import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from '@/store/toast.store';

export function escapeSelectorValue(val: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(val);
  }
  return val.replace(/["\\#.:;?+*^$[\](){}|/]/g, '\\$&');
}

export interface UseHighlightTargetOptions {
  nonce?: number;
  hasMorePages?: boolean;
  durationMs?: number;
  notFoundMessage?: string;
  silentNotFound?: boolean;
}

export function useHighlightTarget(
  targetId: string | null | undefined,
  isReady: boolean,
  options?: UseHighlightTargetOptions
): { highlightedId: string | null } {
  const location = useLocation();
  const stateNonce = (location.state as { highlightNonce?: number } | null)?.highlightNonce ?? 0;
  const effectiveNonce = options?.nonce ?? stateNonce;
  const durationMs = options?.durationMs ?? 4000;
  const hasMorePages = options?.hasMorePages ?? false;
  const silentNotFound = options?.silentNotFound ?? false;
  const notFoundMessage =
    options?.notFoundMessage ?? 'Nội dung liên quan có thể đã bị xóa hoặc không còn tồn tại.';

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const lastHandledKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!targetId || !isReady) return;

    const runKey = `${targetId}::${effectiveNonce}`;
    if (lastHandledKeyRef.current === runKey) return;

    let cancelled = false;
    let frameId = 0;
    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const maxAttempts = 12;

    const tryFindAndHighlight = () => {
      if (cancelled) return;
      const safeVal = escapeSelectorValue(targetId);
      const el = document.querySelector<HTMLElement>(`[data-highlight-id="${safeVal}"]`);

      if (el) {
        lastHandledKeyRef.current = runKey;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedId(targetId);
        clearTimer = setTimeout(() => {
          if (!cancelled) {
            setHighlightedId((prev) => (prev === targetId ? null : prev));
          }
        }, durationMs);
        return;
      }

      attempts += 1;
      if (attempts < maxAttempts) {
        frameId = requestAnimationFrame(tryFindAndHighlight);
      } else {
        lastHandledKeyRef.current = runKey;
        if (!silentNotFound && !hasMorePages) {
          toast.info(notFoundMessage);
        }
      }
    };

    frameId = requestAnimationFrame(tryFindAndHighlight);

    return () => {
      cancelled = true;
      if (frameId) cancelAnimationFrame(frameId);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [targetId, isReady, effectiveNonce, durationMs, hasMorePages, silentNotFound, notFoundMessage]);

  return { highlightedId };
}
