import { X } from 'lucide-preact';

export interface ToastState {
  message: string;
  kind: 'info' | 'error';
}

export function Toast({ toast, onDismiss }: { toast: ToastState | null; onDismiss(): void }) {
  if (!toast) return null;
  return (
    <div
      id="toast"
      class="toast"
      role={toast.kind === 'error' ? 'alert' : 'status'}
      aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      data-kind={toast.kind}
    >
      <span id="toast-message">{toast.message}</span>
      <button id="toast-dismiss" type="button" aria-label="Dismiss notification" onClick={onDismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
