import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "./cn";
import { IconButton } from "./Button";

export type ToastTone = "info" | "success" | "error";

export interface ToastMessage {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
  setToastHost: (el: HTMLElement | null) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_STYLES: Record<ToastTone, { border: string; icon: typeof Info; iconColor: string }> = {
  info: {
    border: "border-[var(--line)]",
    icon: Info,
    iconColor: "text-[var(--action)]",
  },
  success: {
    border: "border-[var(--success-border)]",
    icon: CheckCircle2,
    iconColor: "text-[var(--success-ink)]",
  },
  error: {
    border: "border-[var(--error-border)]",
    icon: AlertCircle,
    iconColor: "text-[var(--error-ink)]",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [toastHost, setToastHost] = useState<HTMLElement | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-1), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4000);
  }, []);

  const toastCards = toasts.map((toast) => {
    const style = TOAST_STYLES[toast.tone];
    const Icon = style.icon;
    return (
      <div
        key={toast.id}
        role="status"
        className={cn(
          "pointer-events-auto flex items-start gap-2.5 rounded-[var(--radius-panel)] border bg-[var(--panel)] px-3 py-2.5 shadow-[var(--shadow-overlay)] sm:max-w-md",
          style.border
        )}
      >
        <Icon size={17} className={cn("mt-0.5 shrink-0", style.iconColor)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-[18px] font-semibold text-[var(--ink)]">{toast.title}</p>
          {toast.description && (
            <p className="mt-0.5 text-[12px] leading-[17px] text-[var(--muted)]">
              {toast.description}
            </p>
          )}
        </div>
        <IconButton
          label="Dismiss notification"
          icon={<X size={15} />}
          onClick={() => dismissToast(toast.id)}
        />
      </div>
    );
  });

  const hostedRegion = toastHost
    ? createPortal(
        toasts.length > 0 ? (
          <div
            aria-live="polite"
            aria-label="Notifications"
            className="mx-auto flex w-full max-w-[1440px] flex-col items-stretch gap-2 px-4 pt-2 sm:items-end"
          >
            {toastCards}
          </div>
        ) : null,
        toastHost
      )
    : null;

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast, setToastHost }}>
      {children}
      {hostedRegion}
      {!toastHost && (
        <div
          aria-live="polite"
          aria-label="Notifications"
          className="pointer-events-none fixed top-3 right-3 left-3 z-50 flex flex-col gap-2 sm:left-auto sm:w-full sm:max-w-sm"
        >
          {toastCards}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return ctx;
}

export function useOptionalToastHost(): ((el: HTMLElement | null) => void) | null {
  const ctx = useContext(ToastContext);
  return ctx?.setToastHost ?? null;
}
