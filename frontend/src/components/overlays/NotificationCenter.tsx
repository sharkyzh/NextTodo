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
import { formatRelativeTime } from "@/lib/dates";
import { formatNotificationContent, useI18n } from "@/lib/i18n";

interface NotificationCenterProps {
  open: boolean;
  notifications: NotificationDto[];
  unreadCount: number;
  desktopEnabled: boolean;
  desktopSupported: boolean;
  desktopPermission: NotificationPermission | "insecure" | "unsupported";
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
  onClose,
  onToggleDesktop,
  onMarkRead,
  onMarkAllRead,
  onJumpToTask,
  onSnoozeNotificationTask,
}: NotificationCenterProps) {
  const { locale, t } = useI18n();

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("notifications.dialogAria")}
      className="fixed inset-0 z-50 flex items-end justify-start bg-black/25 p-3 sm:items-end sm:p-4 lg:pl-[268px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-scale-in flex max-h-[75vh] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t("notifications.title")}
            </h2>
            {unreadCount > 0 && (
              <span className="tabular-nums rounded-full bg-[var(--accent-soft)] px-1.5 py-0.25 text-[10px] font-semibold text-[var(--accent)]">
                {t("notifications.unreadCount", { count: unreadCount })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                title={t("notifications.markAllReadTitle")}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {t("notifications.allRead")}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("notifications.closeAria")}
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Desktop notifications bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 text-xs">
          <div className="flex shrink-0 items-center gap-1.5 text-[var(--text-secondary)]">
            {desktopEnabled && desktopPermission === "granted" ? (
              <BellRing className="h-3.5 w-3.5 text-[var(--accent)]" />
            ) : (
              <BellOff className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            )}
            <span>{t("notifications.desktopAlerts")}</span>
          </div>

          {!desktopSupported ? (
            <span className="text-right text-[11px] text-[var(--text-muted)]">
              {t(
                desktopPermission === "insecure"
                  ? "notifications.secureContextRequired"
                  : "notifications.unsupported",
              )}
            </span>
          ) : desktopPermission === "denied" ? (
            <span className="text-right text-[11px] text-[var(--danger)]">
              {t("notifications.blockedInBrowser")}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void onToggleDesktop()}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                desktopEnabled && desktopPermission === "granted"
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {desktopEnabled && desktopPermission === "granted"
                ? t("notifications.enabled")
                : t("notifications.enable")}
            </button>
          )}
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {notifications.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <Bell className="mx-auto mb-2 h-6 w-6 text-[var(--text-muted)] opacity-60" />
              <p className="text-xs font-medium text-[var(--text-primary)]">
                {t("notifications.emptyTitle")}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {t("notifications.emptyDesc")}
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const Icon =
                item.type === "reminder_due" ? AlarmClock : UserCheck;
              const content = formatNotificationContent(item, t);
              return (
                <div
                  key={item.id}
                  className={`px-4 py-3 transition-colors ${
                    item.isRead
                      ? "bg-[var(--bg-surface)] opacity-75"
                      : "bg-[var(--accent-soft)]/35"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        item.type === "reminder_due"
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : "bg-[var(--accent-soft)] text-[var(--accent)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void onJumpToTask(item)}
                          className="text-left text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent)]"
                        >
                          {content.title}
                        </button>
                        <span className="tabular-nums shrink-0 text-[10px] text-[var(--text-muted)]">
                          {formatRelativeTime(item.createdAt, undefined, locale)}
                        </span>
                      </div>

                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {content.message}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {item.taskId && (
                          <button
                            type="button"
                            onClick={() => void onJumpToTask(item)}
                            className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] ring-1 ring-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                          >
                            {t("notifications.openTask")}
                          </button>
                        )}

                        {item.type === "reminder_due" && item.taskId && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void onSnoozeNotificationTask(item.taskId!, 15)
                              }
                              className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                            >
                              {t("notifications.snooze15m")}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onSnoozeNotificationTask(item.taskId!, 60)
                              }
                              className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] ring-1 ring-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                            >
                              {t("notifications.snooze1h")}
                            </button>
                          </>
                        )}

                        {!item.isRead && (
                          <button
                            type="button"
                            onClick={() => void onMarkRead(item.id)}
                            title={t("notifications.markReadTitle")}
                            className="ml-auto inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            <Check className="h-3 w-3" />
                            {t("notifications.read")}
                          </button>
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
    </div>
  );
}
