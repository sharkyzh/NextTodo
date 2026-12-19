import { createContext, useContext, useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import type { AuthResponse } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export type SiteAccess = Omit<AuthResponse, "user" | "workspaces">;
export const SiteContext = createContext<
  SiteAccess & {
    teamCreated?: (workspaceId?: string) => void;
    navigatePath?: (path: string, replace?: boolean, state?: Record<string, unknown>) => void;
  }
>({});

export function useSiteAccess() {
  const site = useContext(SiteContext);
  const { createLimit = -1, createdCount = 0, adminRole = "none" } = site;
  return {
    ...site,
    admin: adminRole !== "none",
    atCapacity: createLimit >= 0 && createdCount >= createLimit,
  };
}

export function TeamUsage() {
  const { t } = useI18n();
  const { atCapacity, createLimit, createdCount } = useSiteAccess();
  if (createdCount === undefined || createLimit === undefined) return null;
  return (
    <p className="mt-2 text-xs text-text-secondary">
      {t("admin.teamUsage", { count: createdCount, limit: createLimit < 0 ? t("admin.unlimited") : createLimit })}
      {atCapacity && <span className="mt-1 block">{t("admin.limitReached")}</span>}
    </p>
  );
}

export function SiteNotice({ userId }: { userId: string }) {
  const { announcement, popup } = useSiteAccess();
  const { t } = useI18n();
  const key = "nexttodo_notice_" + userId;
  const [open, setOpen] = useState(() => {
    if (!popup) return false;
    try { return localStorage.getItem(key) !== popup; }
    catch { return true; }
  });
  useEffect(() => {
    if (!popup) {
      setOpen(false);
      return;
    }
    try {
      setOpen(localStorage.getItem(key) !== popup);
    } catch {
      setOpen(true);
    }
  }, [key, popup]);
  function dismiss() {
    setOpen(false);
    try { if (popup) localStorage.setItem(key, popup); }
    catch { /* Private mode may prevent local persistence. */ }
  }
  return (
    <>
      {announcement && (
        <div
          role="status"
          data-glass-surface="site-notice"
          className="flex max-h-28 shrink-0 items-start gap-2.5 overflow-auto border-b border-primary/20 bg-brand-soft/80 px-4 py-2 text-sm text-foreground sm:px-6"
        >
          <Megaphone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere leading-snug">
            {announcement}
          </p>
        </div>
      )}
      {popup && open && (
        <Dialog open onOpenChange={dismiss}>
          <DialogContent>
            <DialogTitle>{t("admin.notice")}</DialogTitle>
            <DialogDescription className="max-h-[60dvh] overflow-auto whitespace-pre-wrap wrap-anywhere">{popup}</DialogDescription>
            <Button className="justify-self-end" onClick={dismiss}>{t("common.close")}</Button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
