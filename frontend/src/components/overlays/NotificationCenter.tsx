import { useEffect, useRef, useState } from "react";
import {
  Dialog as DialogPrimitive,
  VisuallyHidden,
} from "radix-ui";
import type { NotificationDto } from "@contracts/api";
import {
  AlarmClock,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  UserCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatRelativeTime } from "@/lib/dates";
import {
  isFocusableLiveElement,
  resolveFocusTarget,
  restoreFocusIfLost,
  type FocusTargetResolver,
} from "@/lib/focusRestore";
import { formatNotificationContent, useI18n } from "@/lib/i18n";
import { isSonnerToastEvent } from "@/lib/radix";
import { useIsDesktop } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

interface NotificationCenterProps {
  open: boolean;
  notifications: NotificationDto[];
  unreadCount: number;
  desktopEnabled: boolean;
  desktopSupported: boolean;
  desktopPermission: NotificationPermission | "insecure" | "unsupported";
  anchorEl?: HTMLElement | null;
  sidebarCollapsedDesktop?: boolean;
  returnFocusTo?: FocusTargetResolver;
  onClose: () => void;
  onToggleDesktop: () => Promise<void>;
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onJumpToTask: (notification: NotificationDto) => Promise<void>;
  onSnoozeNotificationTask: (
    taskId: string,
    minutes: number,
  ) => Promise<void>;
}

export function NotificationCenter({
  open,
  notifications,
  unreadCount,
  desktopEnabled,
  desktopSupported,
  desktopPermission,
  anchorEl = null,
  sidebarCollapsedDesktop = false,
  returnFocusTo,
  onClose,
  onToggleDesktop,
  onMarkRead,
  onMarkAllRead,
  onJumpToTask,
  onSnoozeNotificationTask,
}: NotificationCenterProps) {
  const { locale, t } = useI18n();
  const isDesktopViewport = useIsDesktop();
  const [showRead, setShowRead] = useState(false);
  const visibleNotifications = notifications.filter(
    (item) => item.isRead === showRead,
  );
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const isOpenRef = useRef(open);
  isOpenRef.current = open;
  const skipRestoreFocusRef = useRef(false);

  if (open && !wasOpenRef.current) {
    skipRestoreFocusRef.current = false;
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    openerRef.current = isFocusableLiveElement(active) ? active : null;
  }
  wasOpenRef.current = open;

  const useAnchoredPopover = Boolean(
    anchorEl &&
      anchorEl.isConnected &&
      !sidebarCollapsedDesktop &&
      isDesktopViewport,
  );

  const prevUseAnchoredPopoverRef = useRef(useAnchoredPopover);
  const suppressOutsideCloseRef = useRef(false);
  if (open && prevUseAnchoredPopoverRef.current !== useAnchoredPopover) {
    suppressOutsideCloseRef.current = true;
  }
  prevUseAnchoredPopoverRef.current = useAnchoredPopover;

  useEffect(() => {
    if (!suppressOutsideCloseRef.current) return;
    const rafId = window.requestAnimationFrame(() => {
      suppressOutsideCloseRef.current = false;
    });
    const timerId = window.setTimeout(() => {
      suppressOutsideCloseRef.current = false;
    }, 60);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [useAnchoredPopover, open]);

  const handleCloseAutoFocus = (event: Event) => {
    if (isOpenRef.current) {
      // Unmounting one presentation layer during a live Popover <-> Sheet switch
      // while NotificationCenter stays open must not steal focus outside.
      event.preventDefault();
      return;
    }
    if (skipRestoreFocusRef.current) {
      skipRestoreFocusRef.current = false;
      event.preventDefault();
      return;
    }
    const target = resolveFocusTarget([
      returnFocusTo,
      useAnchoredPopover ? anchorEl : null,
      openerRef.current,
      anchorEl,
    ]);
    if (target) {
      event.preventDefault();
      target.focus({ preventScroll: true });
    }
  };

  const handleJump = (item: NotificationDto) => {
    if (item.taskId) {
      skipRestoreFocusRef.current = true;
    }
    void Promise.resolve(onJumpToTask(item))
      .catch(() => {
        // Error notification is handled by caller; restore focus below if no dialog took over.
      })
      .finally(() => {
        if (item.taskId && !isOpenRef.current) {
          restoreFocusIfLost([
            returnFocusTo,
            useAnchoredPopover ? anchorEl : null,
            openerRef.current,
            anchorEl,
          ]);
        }
      });
  };

  const panelBody = (
    <div className="flex max-h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">
            {t("notifications.title")}
          </h2>
          {unreadCount > 0 && (
            <Badge variant="brand" className="tabular-nums font-semibold">
              {t("notifications.unreadCount", { count: unreadCount })}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1">
          {unreadCount > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => void onMarkAllRead()}
                  className="text-primary hover:bg-brand-soft hover:text-primary"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  {t("notifications.allRead")}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("notifications.markAllReadTitle")}</TooltipContent>
            </Tooltip>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label={t("notifications.closeAria")}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Separator />

      {/* Desktop notifications bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 bg-sidebar px-4 py-2 text-xs">
        <div className="flex shrink-0 items-center gap-1.5 text-text-secondary">
          {desktopEnabled && desktopPermission === "granted" ? (
            <BellRing className="h-3.5 w-3.5 text-primary" />
          ) : (
            <BellOff className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          <span>{t("notifications.desktopAlerts")}</span>
        </div>

        {!desktopSupported ? (
          <span className="text-right text-[11px] text-muted-foreground">
            {t(
              desktopPermission === "insecure"
                ? "notifications.secureContextRequired"
                : "notifications.unsupported",
            )}
          </span>
        ) : desktopPermission === "denied" ? (
          <span className="text-right text-[11px] text-destructive">
            {t("notifications.blockedInBrowser")}
          </span>
        ) : (
          <Button
            type="button"
            variant={
              desktopEnabled && desktopPermission === "granted"
                ? "default"
                : "outline"
            }
            size="xs"
            onClick={() => void onToggleDesktop()}
            className="rounded-full px-2.5"
          >
            {desktopEnabled && desktopPermission === "granted"
              ? t("notifications.enabled")
              : t("notifications.enable")}
          </Button>
        )}
      </div>

      <Separator />

      <div
        role="group"
        aria-label={t("notifications.filterAria")}
        className="mx-4 my-2 grid shrink-0 grid-cols-2 gap-1 rounded-lg bg-muted p-1"
      >
        <Button
          type="button"
          variant={showRead ? "ghost" : "outline"}
          size="sm"
          aria-pressed={!showRead}
          onClick={() => setShowRead(false)}
        >
          {t("notifications.filterUnread")}
        </Button>
        <Button
          type="button"
          variant={showRead ? "outline" : "ghost"}
          size="sm"
          aria-pressed={showRead}
          onClick={() => setShowRead(true)}
        >
          {t("notifications.filterRead")}
        </Button>
      </div>

      {/* List */}
      <div
        key={showRead ? "read" : "unread"}
        className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain"
      >
        {visibleNotifications.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Bell className="mx-auto mb-2 h-6 w-6 text-muted-foreground opacity-60" />
            <p className="text-xs font-medium text-foreground">
              {t(
                showRead ? "notifications.emptyReadTitle" : "notifications.emptyTitle",
              )}
            </p>
            {!showRead && notifications.length === 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {t("notifications.emptyDesc")}
              </p>
            )}
          </div>
        ) : (
          visibleNotifications.map((item) => {
            const Icon =
              item.type === "reminder_due" ? AlarmClock : UserCheck;
            const content = formatNotificationContent(item, t);
            return (
              <div
                key={item.id}
                className={cn(
                  "px-4 py-3 transition-colors",
                  item.isRead ? "bg-card opacity-75" : "bg-brand-soft/45",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={cn(
                      "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                      item.type === "reminder_due"
                        ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                        : "bg-brand-soft text-primary",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="relative">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleJump(item)}
                          className={cn(
                            "text-left text-xs font-semibold text-foreground transition-colors hover:text-primary",
                            item.taskId &&
                              "cursor-pointer after:absolute after:inset-0 after:rounded-sm focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring/50",
                          )}
                        >
                          {content.title}
                        </button>
                        <span className="tabular-nums shrink-0 text-[10px] text-muted-foreground">
                          {formatRelativeTime(item.createdAt, undefined, locale)}
                        </span>
                      </div>

                      <p className="mt-0.5 text-xs text-text-secondary">
                        {content.message}
                      </p>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {item.taskId && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleJump(item)}
                          className="h-6 px-2 text-[11px] text-primary hover:text-primary"
                        >
                          {t("notifications.openTask")}
                        </Button>
                      )}

                      {item.type === "reminder_due" && item.taskId && (
                        <>
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                              void onSnoozeNotificationTask(item.taskId!, 15)
                            }
                            className="h-6 px-2 text-[11px] font-normal text-text-secondary"
                          >
                            {t("notifications.snooze15m")}
                          </Button>
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                              void onSnoozeNotificationTask(item.taskId!, 60)
                            }
                            className="h-6 px-2 text-[11px] font-normal text-text-secondary"
                          >
                            {t("notifications.snooze1h")}
                          </Button>
                        </>
                      )}

                      {!item.isRead && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => void onMarkRead(item.id)}
                              className="ml-auto h-6 gap-0.5 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              <Check className="h-3 w-3" />
                              {t("notifications.read")}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            {t("notifications.markReadTitle")}
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  if (useAnchoredPopover && anchorEl) {
    return (
      <Popover
        open={open}
        modal={false}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
      >
        <PopoverAnchor virtualRef={{ current: anchorEl }} />
        <PopoverContent
          side="right"
          align="end"
          sideOffset={12}
          collisionPadding={12}
          aria-label={t("notifications.dialogAria")}
          onPointerDownOutside={(event) => {
            if (isSonnerToastEvent(event) || suppressOutsideCloseRef.current) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            if (isSonnerToastEvent(event) || suppressOutsideCloseRef.current) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            if (isSonnerToastEvent(event) || suppressOutsideCloseRef.current) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={handleCloseAutoFocus}
          className="flex max-h-[75vh] w-[360px] flex-col overflow-hidden rounded-2xl p-0"
        >
          {panelBody}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <DialogPrimitive.Root
      open={open}
      modal={false}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]"
        />
        <DialogPrimitive.Content
          aria-label={t("notifications.dialogAria")}
          aria-describedby={undefined}
          onPointerDownOutside={(event) => {
            if (isSonnerToastEvent(event) || suppressOutsideCloseRef.current) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            if (isSonnerToastEvent(event) || suppressOutsideCloseRef.current) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            if (isSonnerToastEvent(event) || suppressOutsideCloseRef.current) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={handleCloseAutoFocus}
          className="fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-sm flex-col overflow-hidden rounded-l-2xl border-l border-border bg-card text-card-foreground shadow-[var(--shadow-lg)] outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
        >
          <VisuallyHidden.Root>
            <DialogPrimitive.Title>
              {t("notifications.dialogAria")}
            </DialogPrimitive.Title>
          </VisuallyHidden.Root>
          {panelBody}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
