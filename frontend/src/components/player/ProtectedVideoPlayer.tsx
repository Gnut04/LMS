import React, { useEffect, useRef, useState, useCallback } from 'react';
import type Hls from 'hls.js';
import { sectionService } from '@/services/section.service';
import { useAuthStore } from '@/store/auth.store';
import { Maximize2, Minimize2, RefreshCw, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ProtectedVideoPlayerProps {
  lessonId: string;
  lessonTitle: string;
  fallbackVideoUrl?: string;
  poster?: string;
  userEmail?: string;
  userId?: string;
  initialPosition?: number;
  onProgressUpdate?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
}

// 9 vị trí an toàn nằm gọn trong vùng hiển thị của video (không bao giờ tràn ra ngoài)
const WATERMARK_POSITIONS: Array<{ top: string; left: string }> = [
  { top: '10%', left: '8%' },
  { top: '12%', left: '58%' },
  { top: '28%', left: '15%' },
  { top: '32%', left: '62%' },
  { top: '50%', left: '10%' },
  { top: '52%', left: '56%' },
  { top: '70%', left: '14%' },
  { top: '74%', left: '60%' },
  { top: '18%', left: '36%' },
];

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const ProtectedVideoPlayer: React.FC<ProtectedVideoPlayerProps> = ({
  lessonId,
  lessonTitle,
  fallbackVideoUrl,
  poster,
  userEmail,
  userId,
  initialPosition = 0,
  onProgressUpdate,
  onEnded,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const { isAuthenticated, accessToken, isAuthInitializing } = useAuthStore();

  // Giữ thời gian đang xem khi làm mới Signed Token hoặc khôi phục từ tiến trình đã lưu
  const resumeTimeRef = useRef<number>(initialPosition || 0);
  const hasRestoredInitialRef = useRef<boolean>(false);
  const lastSavedTimeRef = useRef<number>(0);
  const lastSaveTimestampRef = useRef<number>(0);
  const refreshTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef<number>(0);

  const [streamUrl, setStreamUrl] = useState<string>('');
  const [streamType, setStreamType] = useState<'hls' | 'video' | 'external'>('video');
  const [isLoadingStream, setIsLoadingStream] = useState<boolean>(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // State cho Dynamic Watermark
  const [posIndex, setPosIndex] = useState<number>(0);
  const [clockText, setClockText] = useState<string>(() => formatClock(new Date()));

  const shortUserId = userId ? userId.slice(-6) : 'guest';
  const watermarkIdentity = `${userEmail || 'guest@lms.edu.vn'} | ID: ${shortUserId}`;

  // 1. Đồng hồ thời gian thực trên Watermark (mỗi 1 giây)
  useEffect(() => {
    const clockInterval = window.setInterval(() => {
      setClockText(formatClock(new Date()));
    }, 1000);
    return () => window.clearInterval(clockInterval);
  }, []);

  // 2. Tự động đổi vị trí Watermark ngẫu nhiên mỗi 8 giây
  useEffect(() => {
    const moveInterval = window.setInterval(() => {
      setPosIndex((prev) => {
        let next = Math.floor(Math.random() * WATERMARK_POSITIONS.length);
        if (next === prev) {
          next = (prev + 1) % WATERMARK_POSITIONS.length;
        }
        return next;
      });
    }, 8000);
    return () => window.clearInterval(moveInterval);
  }, []);

  // 3. Cập nhật initialPosition khi đổi bài học
  useEffect(() => {
    hasRestoredInitialRef.current = false;
    resumeTimeRef.current = initialPosition > 0 ? initialPosition : 0;
    lastSavedTimeRef.current = initialPosition > 0 ? initialPosition : 0;
  }, [lessonId, initialPosition]);

  // 4. Hàm lưu tiến trình xem có throttle
  const saveProgressSafely = useCallback(
    (force = false) => {
      const video = videoRef.current;
      if (!video || !onProgressUpdate) return;

      const currentTime = Math.floor(video.currentTime || 0);
      const duration = Math.floor(video.duration || 0);
      if (currentTime <= 0) return;

      resumeTimeRef.current = currentTime;
      const now = Date.now();
      const timeDiff = Math.abs(currentTime - lastSavedTimeRef.current);

      if (force || (now - lastSaveTimestampRef.current >= 12000 && timeDiff >= 3)) {
        lastSavedTimeRef.current = currentTime;
        lastSaveTimestampRef.current = now;
        onProgressUpdate(currentTime, duration);
      }
    },
    [onProgressUpdate]
  );

  // 5. Lấy hoặc làm mới Signed Stream URL (15 phút) từ Backend
  const fetchSignedStream = useCallback(
    async (preserveCurrentPosition = false) => {
      if (!lessonId) return;

      if (preserveCurrentPosition && videoRef.current && videoRef.current.currentTime > 0) {
        resumeTimeRef.current = videoRef.current.currentTime;
      }

      if (!preserveCurrentPosition) {
        setIsLoadingStream(true);
      }
      setStreamError(null);

      try {
        const res = await sectionService.getLessonStreamInfo(lessonId);
        const info = res?.data;
        if (!info || !info.streamUrl) {
          throw new Error('Không nhận được đường dẫn phát hợp lệ');
        }

        setStreamUrl(info.streamUrl);
        setStreamType(info.streamType);
        retryCountRef.current = 0;

        // Đặt lịch tự động làm mới Signed Token trước khi hết hạn 90 giây
        if (refreshTimerRef.current) {
          window.clearTimeout(refreshTimerRef.current);
        }
        const timeUntilExpiryMs = info.expiresAt - Date.now();
        const refreshDelayMs = Math.max(60 * 1000, timeUntilExpiryMs - 90 * 1000);
        refreshTimerRef.current = window.setTimeout(() => {
          fetchSignedStream(true);
        }, refreshDelayMs);
      } catch (err: any) {
        const msg =
          err?.error ||
          err?.message ||
          'Không thể cấp quyền phát video cho bài học này. Vui lòng kiểm tra trạng thái đăng ký.';
        setStreamError(msg);
      } finally {
        setIsLoadingStream(false);
      }
    },
    [lessonId]
  );

  useEffect(() => {
    if (isAuthInitializing || (isAuthenticated && !accessToken)) {
      return;
    }
    fetchSignedStream(false);
    return () => {
      if (refreshTimerRef.current) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, [fetchSignedStream, isAuthInitializing, isAuthenticated, accessToken]);

  // 6. Khởi tạo HLS.js (lazy-loaded động) hoặc Native HLS / MP4 Stream và dọn dẹp chống Memory Leak
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !streamUrl) return;

    let cancelled = false;
    const wasPlaying = !video.paused && !video.ended;
    const isHlsSource =
      streamType === 'hls' || streamUrl.toLowerCase().split('?')[0].endsWith('.m3u8');

    // Dọn dẹp HLS instance cũ trước khi gắn nguồn mới
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const restorePlaybackTime = () => {
      const targetTime = resumeTimeRef.current;
      if (targetTime > 0 && video.duration && targetTime < video.duration - 2) {
        try {
          video.currentTime = targetTime;
        } catch {
          // Bỏ qua nếu trình duyệt chưa sẵn sàng seek
        }
      }
      hasRestoredInitialRef.current = true;
      if (wasPlaying) {
        video.play().catch(() => {});
      }
    };

    if (isHlsSource) {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari hỗ trợ Native HLS — không cần tải hls.js
        video.src = streamUrl;
        video.addEventListener('loadedmetadata', restorePlaybackTime, { once: true });
      } else {
        (async () => {
          try {
            const { default: HlsCtor } = await import('hls.js');
            if (cancelled) return;

            if (!HlsCtor.isSupported()) {
              setStreamError('Trình duyệt của bạn không hỗ trợ phát định dạng HLS.');
              return;
            }

            const hls = new HlsCtor({
              enableWorker: true,
              lowLatencyMode: false,
              xhrSetup: (xhr) => {
                xhr.withCredentials = true;
                const currentToken = useAuthStore.getState().accessToken;
                if (currentToken) {
                  xhr.setRequestHeader('Authorization', `Bearer ${currentToken}`);
                }
              },
            });

            hlsRef.current = hls;
            hls.loadSource(streamUrl);
            hls.attachMedia(video);

            hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
              if (cancelled) return;
              restorePlaybackTime();
              video.play().catch(() => {});
            });

            hls.on(HlsCtor.Events.ERROR, (_event, data) => {
              if (cancelled) return;
              if (data.fatal) {
                switch (data.type) {
                  case HlsCtor.ErrorTypes.NETWORK_ERROR: {
                    const status = data.response?.code;
                    // Nếu Signed Token hết hạn (403/401), tự động xin token mới và giữ nguyên vị trí xem
                    if ((status === 403 || status === 401) && retryCountRef.current < 2) {
                      retryCountRef.current += 1;
                      fetchSignedStream(true);
                    } else if (retryCountRef.current < 3) {
                      retryCountRef.current += 1;
                      hls.startLoad();
                    } else {
                      hls.destroy();
                      setStreamError('Kết nối phát video bị gián đoạn. Vui lòng bấm Thử lại.');
                    }
                    break;
                  }
                  case HlsCtor.ErrorTypes.MEDIA_ERROR:
                    hls.recoverMediaError();
                    break;
                  default:
                    hls.destroy();
                    setStreamError('Không thể giải mã luồng video bài giảng.');
                    break;
                }
              }
            });
          } catch {
            if (!cancelled) {
              setStreamError('Không thể nạp trình phát video HLS. Vui lòng thử tải lại trang.');
            }
          }
        })();
      }
    } else {
      // MP4 / WebM với HTTP 206 Partial Content
      video.src = streamUrl;
      video.addEventListener('loadedmetadata', restorePlaybackTime, { once: true });
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl, streamType, fetchSignedStream]);

  // 7. Lưu tiến trình trước khi unmount hoặc đóng tab
  useEffect(() => {
    const handleBeforeUnload = () => {
      saveProgressSafely(true);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      saveProgressSafely(true);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [saveProgressSafely]);

  // 8. Chặn tổ hợp phím Ctrl+S / Cmd+S khi đang xem video
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, []);

  // 9. Quản lý Fullscreen trên Container (đảm bảo Watermark luôn hiển thị trong Fullscreen)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const fsElement =
        document.fullscreenElement || (document as any).webkitFullscreenElement;

      // Nếu trình duyệt tự đưa riêng thẻ <video> vào fullscreen thay vì container,
      // chuyển ngay sang containerRef để không làm mất Watermark
      if (fsElement && fsElement === videoRef.current && containerRef.current) {
        document.exitFullscreen?.().catch(() => {});
        containerRef.current.requestFullscreen?.().catch(() => {});
        return;
      }

      setIsFullscreen(Boolean(fsElement));
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleContainerFullscreen = async () => {
    const container = containerRef.current;
    if (!container) return;

    try {
      const fsElement =
        document.fullscreenElement || (document as any).webkitFullscreenElement;
      if (!fsElement) {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if ((container as any).webkitRequestFullscreen) {
          (container as any).webkitRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          (document as any).webkitExitFullscreen();
        }
      }
    } catch {
      // Bỏ qua nếu trình duyệt chặn thao tác
    }
  };

  const handleVideoError = () => {
    // Nếu đang xem MP4 mà Signed Token 15 phút vừa hết hạn, tự động làm mới token 1 lần
    if (retryCountRef.current < 2) {
      retryCountRef.current += 1;
      fetchSignedStream(true);
      return;
    }
    if (fallbackVideoUrl && streamUrl !== fallbackVideoUrl) {
      return;
    }
    setStreamError('Không thể tải luồng phát video hoặc phiên xem đã hết hạn.');
  };

  if (isLoadingStream && !streamUrl) {
    return (
      <div className="w-full h-full min-h-[380px] flex flex-col items-center justify-center gap-3 text-slate-300 bg-slate-950 select-none">
        <div className="w-8 h-8 border-3 border-blue-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-medium text-slate-400">
          Đang xác thực quyền truy cập và khởi tạo luồng phát bảo mật...
        </span>
      </div>
    );
  }

  if (streamError) {
    return (
      <div className="w-full h-full min-h-[380px] flex flex-col items-center justify-center p-6 text-center bg-slate-950 select-none">
        <div className="max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h4 className="text-sm font-bold text-white">Không thể phát video bài giảng</h4>
            <p className="text-xs text-slate-400 leading-relaxed">{streamError}</p>
          </div>
          <Button
            size="sm"
            onClick={() => {
              retryCountRef.current = 0;
              fetchSignedStream(true);
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Thử tải lại video
          </Button>
        </div>
      </div>
    );
  }

  const currentPos = WATERMARK_POSITIONS[posIndex] || WATERMARK_POSITIONS[0];

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onDoubleClick={(e) => {
        e.preventDefault();
        toggleContainerFullscreen();
      }}
      className="relative w-full h-full flex items-center justify-center bg-slate-950 select-none overflow-hidden group"
    >
      <video
        ref={videoRef}
        controls
        autoPlay
        playsInline
        draggable={false}
        disablePictureInPicture
        controlsList="nodownload noplaybackrate"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onTimeUpdate={() => saveProgressSafely(false)}
        onPause={() => saveProgressSafely(true)}
        onEnded={() => {
          saveProgressSafely(true);
          onEnded?.();
        }}
        onError={handleVideoError}
        poster={poster}
        title={lessonTitle}
        className={`w-full h-full object-contain ${isFullscreen ? 'max-h-screen' : 'max-h-[70vh]'}`}
      >
        Trình duyệt của bạn không hỗ trợ phát video HTML5.
      </video>

      {/* ── Dynamic Watermark chống quay màn hình & chia sẻ trái phép ── */}
      <div
        aria-hidden="true"
        style={{
          top: currentPos.top,
          left: currentPos.left,
          transition: 'top 1.2s ease-in-out, left 1.2s ease-in-out',
        }}
        className="pointer-events-none select-none absolute z-20 px-2.5 py-1 rounded-md bg-slate-950/30 text-white/35 font-mono text-[11px] sm:text-xs tracking-wide whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
      >
        {watermarkIdentity} | {clockText}
      </div>

      {/* ── Nút Toàn màn hình giữ nguyên lớp phủ Watermark ── */}
      <button
        type="button"
        onClick={toggleContainerFullscreen}
        title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình bảo mật'}
        className="absolute top-3 right-3 z-30 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity bg-slate-900/80 hover:bg-slate-900 text-slate-200 border border-slate-700/80 rounded-lg p-2 shadow-md"
      >
        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
      </button>
    </div>
  );
};
