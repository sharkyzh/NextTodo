import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { useI18n } from "@/lib/i18n";

export type ToastTone = "info" | "success" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => string | number;
  dismissToast: (id?: string | number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();

  const dismissToast = useCallback((id?: string | number) => {
    toast.dismiss(id);
  }, []);

  const pushToast = useCallback((input: ToastInput) => {
    const tone: ToastTone = input.tone ?? "info";
    const duration =
      input.durationMs !== undefined
        ? input.durationMs <= 0
          ? Number.POSITIVE_INFINITY
          : input.durationMs
        : tone === "error"
          ? 5500
          : 4200;
    const options = {
      description: input.description,
      duration,
      action: input.action
        ? {
            label: input.action.label,
            onClick: () => {
              input.action?.onClick();
            },
          }
        : undefined,
    };

    if (tone === "success") {
      return toast.success(input.title, options);
    }
    if (tone === "error") {
      return toast.error(input.title, options);
    }
    return toast.info(input.title, options);
  }, []);

  const value = useMemo(
    () => ({ pushToast, dismissToast }),
    [pushToast, dismissToast],
  );

  const toasterElement = (
    <Toaster
      containerAriaLabel={t("common.notificationsRegionAria")}
      toastOptions={{
        closeButtonAriaLabel: t("common.dismissNotification"),
      }}
    />
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {typeof document !== "undefined" && document.body
        ? createPortal(toasterElement, document.body)
        : toasterElement}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}
