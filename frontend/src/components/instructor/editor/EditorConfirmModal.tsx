import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import type { EditorConfirmState } from './editor.types';

interface EditorConfirmModalProps {
  confirmState: EditorConfirmState | null;
  onClose: () => void;
}

export function EditorConfirmModal({ confirmState, onClose }: EditorConfirmModalProps) {
  if (!confirmState) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-bold text-base text-slate-900">{confirmState.title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          {confirmState.description}
        </p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="rounded-xl text-xs font-semibold text-slate-600"
          >
            Quay lại
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={confirmState.onConfirm}
            className={`rounded-xl text-xs font-semibold text-white ${
              confirmState.variant === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : confirmState.variant === 'warning'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {confirmState.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
