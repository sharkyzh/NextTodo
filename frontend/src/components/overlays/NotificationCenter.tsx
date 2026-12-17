import { useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { NotificationDto } from "@contracts/api";
import {
  AlarmClock,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  MessageSquare,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

const filterButtonClassName =
  "-mb-px h-11 cursor-pointer rounded-none border-b-2 border-transparent px-2 text-sm text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:ring-inset aria-pressed:border-primary aria-pressed:text-primary";

interface NotificationCenterProps {
  open: boolean;
  notifications: NotificationDto[];
  unreadCount: number;
  desktopEnabled: boolean;
  desktopSupported: boolean;
  desktopPermission: NotificationPermission | "insecure" | "unsupported";
  workspaceContainer?: HTMLElement | null;
  returnFocusTo?: FocusTargetResolver;
  onClose: () => void;
  onToggleDesktop: () => Promise<void>;
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onClearRead: () => Promise<void>;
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
  workspaceContainer,
  returnFocusTo,
  onClose,
  onToggleDesktop,
  onMarkRead,
  onMarkAllRead,
  onClearRead,
  onJumpToTask,
  onSnoozeNotificationTask,
}: NotificationCenterProps) {
  const { locale, t } = useI18n();
  const [showRead, setShowRead] = useState(false);
  const [clearingRead, setClearingRead] = useState(false);
  const [clearReadDialogOpen, setClearReadDialogOpen] = useState(false);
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

  const handleOpenAutoFocus = (event: Event) => {
    if (event.currentTarget instanceof HTMLElement) {
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
    }
  };

  const handleCloseAutoFocus = (event: Event) => {
    if (isOpenRef.current) {
      event.preventDefault();
      return;
    }
    if (skipRestoreFocusRef.current) {
      skipRestoreFocusRef.current = false;
      event.preventDefault();
      return;
    }
    const target = resolveFocusTarget([returnFocusTo, openerRef.current]);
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
          restoreFocusIfLost([returnFocusTo, openerRef.current]);
        }
      });
  };

  const panelBody = (
    <div className="flex max-h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 lg:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <DialogPrimitive.Title className="text-lg font-semibold tracking-tight text-foreground">
            {t("notifications.dialogAria")}
          </DialogPrimitive.Title>
          {unreadCount > 0 && (
            <Badge variant="brand" className="tabular-nums px-2 text-xs font-medium">
              {t("notifications.unreadCount", { count: unreadCount })}
            </Badge>
          )}
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="-mr-1 cursor-pointer max-lg:size-11"
          onClick={onClose}
          aria-label={t("notifications.closeAria")}
        >
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 lg:px-5">
        <div
          role="group"
          aria-label={t("notifications.filterAria")}
          className="flex items-center gap-3"
        >
          <Button
            variant="ghost"
            size="md"
            aria-label={t("notifications.filterUnread")}
            aria-pressed={!showRead}
            className={filterButtonClassName}
            onClick={() => setShowRead(false)}
          >
            {t("notifications.unreadLabel")}
          </Button>
          <Button
            variant="ghost"
            size="md"
            aria-label={t("notifications.filterRead")}
            aria-pressed={showRead}
            className={filterButtonClassName}
            onClick={() => setShowRead(true)}
          >
            {t("notifications.readLabel")}
          </Button>
        </div>
        {showRead ? (
          <AlertDialog open={clearReadDialogOpen} onOpenChange={setClearReadDialogOpen}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-disabled={clearingRead}
                onClick={(event) => {
                  if (clearingRead) event.preventDefault();
                }}
                className="cursor-pointer aria-disabled:cursor-wait aria-disabled:opacity-60 max-lg:h-11"
              >
                <Trash2 className="size-3.5" />
                {t("notifications.clearRead")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("notifications.clearRead")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("notifications.clearReadDescription")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={async () => {
                    setClearingRead(true);
                    try {
                      await onClearRead();
                    } finally {
                      setClearingRead(false);
                    }
                  }}
                >
                  {t("notifications.clearReadConfirm")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : unreadCount > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onMarkAllRead()}
                className="cursor-pointer max-lg:h-11"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t("notifications.allRead")}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("notifications.markAllReadTitle")}</TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* List */}
      <div
        key={showRead ? "read" : "unread"}
        className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain"
      >
        {visibleNotifications.length === 0 ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center px-6 py-8 text-center">
            <div className="mb-3 grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
              <Bell className="size-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {t(
                showRead ? "notifications.emptyReadTitle" : "notifications.emptyTitle",
              )}
            </p>
            {!showRead && notifications.length === 0 && (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("notifications.emptyDesc")}
              </p>
            )}
          </div>
        ) : (
          visibleNotifications.map((item) => {
            const Icon =
              item.type === "reminder_due" ? AlarmClock : item.type === "task_comment" ? MessageSquare : UserCheck;
            const content = formatNotificationContent(item, t);
            return (
              <div key={item.id} className="px-4 py-3 lg:px-5">
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                      item.type === "reminder_due"
                        ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                        : "bg-brand-soft text-primary",
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="relative">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleJump(item)}
                          className={cn(
                            "min-w-0 wrap-anywhere text-left text-sm leading-5 font-semibold text-foreground transition-colors",
                            item.taskId &&
                              "cursor-pointer after:absolute after:inset-0 after:rounded-sm hover:text-primary focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring/50",
                          )}
                        >
                          {content.title}
                        </button>
                        <span className="tabular-nums flex shrink-0 items-center gap-1.5 text-xs leading-5 text-muted-foreground">
                          {!item.isRead && (
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
                          )}
                          {formatRelativeTime(item.createdAt, undefined, locale)}
                        </span>
                      </div>

                      <p className="mt-0.5 wrap-anywhere text-sm leading-5 text-text-secondary">
                        {content.message}
                      </p>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5">
                      {item.taskId && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleJump(item)}
                          className="cursor-pointer px-2 text-primary hover:text-primary max-lg:h-11"
                        >
                          {t("notifications.openTask")}
                        </Button>
                      )}

                      {item.type === "reminder_due" && item.taskId && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void onSnoozeNotificationTask(item.taskId!, 15)
                            }
                            className="cursor-pointer px-2 font-normal max-lg:h-11"
                          >
                            {t("notifications.snooze15m")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void onSnoozeNotificationTask(item.taskId!, 60)
                            }
                            className="cursor-pointer px-2 font-normal max-lg:h-11"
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
                                size="sm"
                              onClick={() => void onMarkRead(item.id)}
                                className="ml-auto cursor-pointer gap-1 px-2 text-muted-foreground hover:text-foreground max-lg:h-11"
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

      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/35 px-4 py-2 text-xs lg:px-5">
        <div className="flex shrink-0 items-center gap-2 font-medium text-text-secondary">
          {desktopEnabled && desktopPermission === "granted" ? (
            <BellRing className="size-4 text-primary" aria-hidden="true" />
          ) : (
            <BellOff className="size-4 text-muted-foreground" aria-hidden="true" />
          )}
          <span>{t("notifications.desktopAlerts")}</span>
        </div>

        {!desktopSupported ? (
          <span className="text-right leading-relaxed text-muted-foreground">
            {t(
              desktopPermission === "insecure"
                ? "notifications.secureContextRequired"
                : "notifications.unsupported",
            )}
          </span>
        ) : desktopPermission === "denied" ? (
          <span className="text-right leading-relaxed text-destructive">
            {t("notifications.blockedInBrowser")}
          </span>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={desktopEnabled && desktopPermission === "granted"}
            onClick={() => void onToggleDesktop()}
            className="cursor-pointer text-primary hover:text-primary max-lg:h-11"
          >
            {desktopEnabled && desktopPermission === "granted"
              ? t("notifications.enabled")
              : t("notifications.enable")}
          </Button>
        )}
      </footer>
    </div>
  );

  return (
    <DialogPrimitive.Root
      open={open}
      modal={false}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogPrimitive.Portal container={workspaceContainer}>
        <div
          aria-hidden="true"
          data-glass-surface="notification-overlay"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] lg:bg-black/[0.12] lg:backdrop-blur-none dark:lg:bg-black/35"
        />
        <DialogPrimitive.Content
          data-glass-surface="notification-panel"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (clearReadDialogOpen) {
              event.preventDefault();
              setClearReadDialogOpen(false);
            }
          }}
          onInteractOutside={(event) => {
            if (isSonnerToastEvent(event)) {
              event.preventDefault();
            }
          }}
          onOpenAutoFocus={handleOpenAutoFocus}
          onCloseAutoFocus={handleCloseAutoFocus}
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-sm flex-col overflow-hidden rounded-l-2xl border-l border-border bg-card text-card-foreground shadow-[var(--shadow-lg)] outline-none",
            "lg:absolute lg:inset-0 lg:m-auto lg:w-[calc(100%-3rem)] lg:max-w-[30rem] lg:max-h-[calc(100%-3rem)] lg:rounded-2xl lg:border",
            notifications.length > 0 ? "lg:h-[34rem]" : "lg:h-fit",
            "motion-safe:data-[state=open]:animate-in motion-safe:data-[state=closed]:animate-out max-lg:data-[state=closed]:slide-out-to-right max-lg:data-[state=open]:slide-in-from-right",
            "lg:data-[state=closed]:fade-out-0 lg:data-[state=open]:fade-in-0 lg:data-[state=closed]:zoom-out-95 lg:data-[state=open]:zoom-in-95",
          )}
        >
          {panelBody}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
