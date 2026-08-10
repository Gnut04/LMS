/**
 * frontend/src/components/ui/ToastContainer.tsx
 *
 * Hiển thị Toast Notification trượt êm ái ở chính giữa phía trên màn hình.
 */

import { useToastStore, type ToastType } from '@/store/toast.store';
import { 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle, 
  Info, 
  X 
} from 'lucide-react';

const icons: Record<ToastType, typeof Info> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  info: Info,
};

const styles: Record<ToastType, string> = {
  success: 'bg-emerald-950/95 text-emerald-100 border-emerald-500/40 shadow-emerald-950/50',
  warning: 'bg-amber-950/95 text-amber-100 border-amber-500/40 shadow-amber-950/50',
  error: 'bg-red-950/95 text-red-100 border-red-500/40 shadow-red-950/50',
  info: 'bg-slate-900/95 text-slate-100 border-slate-700/80 shadow-slate-950/50',
};

const iconColors: Record<ToastType, string> = {
  success: 'text-emerald-400',
  warning: 'text-amber-400',
  error: 'text-red-400',
  info: 'text-blue-400',
};

export function ToastContainer() {
  const { toasts, removeToast } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[99999] flex flex-col items-center gap-2.5 pointer-events-none max-w-lg w-[90vw] sm:w-auto">
      {toasts.map((item) => {
        const Icon = icons[item.type];
        return (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-center justify-between gap-3.5 px-4 sm:px-5 py-3 rounded-2xl border shadow-2xl backdrop-blur-md transition-all duration-300 animate-in slide-in-from-top-4 fade-in ${styles[item.type]}`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Icon className={`w-5 h-5 shrink-0 ${iconColors[item.type]}`} />
              <p className="text-xs sm:text-sm font-semibold leading-snug">
                {item.message}
              </p>
            </div>

            <button
              onClick={() => removeToast(item.id)}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors shrink-0 ml-1"
              title="Đóng thông báo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
