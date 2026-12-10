import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastOptions {
  /** Overrides the auto-dismiss delay; `0` keeps the toast until dismissed. */
  durationMs?: number;
  /** Sticky toasts never auto-dismiss and are never evicted by newer toasts. */
  sticky?: boolean;
}

export interface ToastItem {
  id: number;
  variant: ToastVariant;
  title: string;
  description?: string;
  sticky: boolean;
}

interface ToastContextValue {
  pushToast: (
    variant: ToastVariant,
    title: string,
    description?: string,
    options?: ToastOptions,
  ) => void;
  success: (title: string, description?: string, options?: ToastOptions) => void;
  error: (title: string, description?: string, options?: ToastOptions) => void;
  info: (title: string, description?: string, options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const MAX_TRANSIENT_TOASTS = 5;
const TRANSIENT_DURATION_MS = 3500;

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; iconColor: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    container: 'border-ok/40 bg-surface-2 text-fg',
    iconColor: 'text-ok',
    Icon: CheckCircle2,
  },
  error: {
    container: 'border-err/50 bg-surface-2 text-fg',
    iconColor: 'text-err',
    Icon: AlertCircle,
  },
  info: {
    container: 'border-brand/40 bg-surface-2 text-fg',
    iconColor: 'text-brand',
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef(new Map<number, number>());

  const clearTimer = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const pushToast = useCallback(
    (
      variant: ToastVariant,
      title: string,
      description?: string,
      options?: ToastOptions,
    ) => {
      const id = nextIdRef.current++;
      // Errors stay until dismissed so a persistent failure never goes quiet.
      const sticky = options?.sticky ?? variant === 'error';
      const durationMs =
        options?.durationMs ?? (sticky ? 0 : TRANSIENT_DURATION_MS);

      setToasts((prev) => {
        const next: ToastItem[] = [...prev, { id, variant, title, description, sticky }];
        const keep = new Set(
          next
            .filter((item) => !item.sticky)
            .slice(-MAX_TRANSIENT_TOASTS)
            .map((item) => item.id),
        );
        return next.filter((item) => item.sticky || keep.has(item.id));
      });

      if (durationMs > 0) {
        timersRef.current.set(
          id,
          window.setTimeout(() => dismiss(id), durationMs),
        );
      }
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      pushToast,
      success: (title, description, options) =>
        pushToast('success', title, description, options),
      error: (title, description, options) =>
        pushToast('error', title, description, options),
      info: (title, description, options) =>
        pushToast('info', title, description, options),
    }),
    [pushToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((item) => {
          const { container, iconColor, Icon } = VARIANT_STYLES[item.variant];
          return (
            <div
              key={item.id}
              role={item.variant === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex items-start gap-3 rounded-sm border px-4 py-3 ${container}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug">{item.title}</p>
                {item.description ? (
                  <p className="mt-1 text-xs text-fg-3 break-words">
                    {item.description}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-fg-3 hover:bg-surface-5 hover:text-fg-2 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return ctx;
}
