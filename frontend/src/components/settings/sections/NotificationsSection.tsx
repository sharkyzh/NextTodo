import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Info,
  Monitor,
  ShieldAlert,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type DesktopNotificationPermission =
  | NotificationPermission
  | "insecure"
  | "unsupported";

export function readLiveDesktopNotificationPermission(): DesktopNotificationPermission {
  if (typeof window === "undefined") return "unsupported";
  if (window.isSecureContext === false) return "insecure";
  return typeof window.Notification?.requestPermission === "function"
    ? window.Notification.permission
    : "unsupported";
}

interface NotificationsSectionProps {
  desktopEnabled: boolean;
  desktopSupported: boolean;
  desktopPermission: DesktopNotificationPermission;
  completionSoundEnabled?: boolean;
  unreadNotifications: number;
  onToggleDesktop?: () => Promise<void>;
  onChangeCompletionSound?: (enabled: boolean) => void;
  onOpenNotifications?: () => void;
  onDesktopPermissionChange?: (permission: DesktopNotificationPermission) => void;
}

export function NotificationsSection({
  desktopEnabled,
  desktopSupported,
  desktopPermission,
  completionSoundEnabled = true,
  unreadNotifications,
  onToggleDesktop,
  onChangeCompletionSound,
  onOpenNotifications,
  onDesktopPermissionChange,
}: NotificationsSectionProps) {
  const { t } = useI18n();
  const { pushToast } = useToast();

  const isActive = desktopEnabled && desktopPermission === "granted";
  const toggleDisabled =
    !onToggleDesktop || !desktopSupported || desktopPermission === "denied";

  const statusMeta = (() => {
    switch (desktopPermission) {
      case "granted":
        return {
          icon: CheckCircle2,
          badgeVariant: "brand" as const,
          label: t("settings.notifications.status.granted"),
          help: isActive
            ? t("settings.notifications.help.grantedActive")
            : t("settings.notifications.help.grantedPaused"),
          iconClass: "text-success",
        };
      case "denied":
        return {
          icon: ShieldAlert,
          badgeVariant: "destructive" as const,
          label: t("settings.notifications.status.denied"),
          help: t("settings.notifications.help.denied"),
          iconClass: "text-destructive",
        };
      case "insecure":
        return {
          icon: AlertTriangle,
          badgeVariant: "outline" as const,
          label: t("settings.notifications.status.insecure"),
          help: t("settings.notifications.help.insecure"),
          iconClass: "text-warning",
        };
      case "unsupported":
        return {
          icon: BellOff,
          badgeVariant: "muted" as const,
          label: t("settings.notifications.status.unsupported"),
          help: t("settings.notifications.help.unsupported"),
          iconClass: "text-muted-foreground",
        };
      default:
        return {
          icon: Info,
          badgeVariant: "secondary" as const,
          label: t("settings.notifications.status.default"),
          help: t("settings.notifications.help.default"),
          iconClass: "text-primary",
        };
    }
  })();

  const StatusIcon = statusMeta.icon;

  const handleSendTestNotification = () => {
    if (!isActive || typeof window === "undefined") return;
    const livePermission = readLiveDesktopNotificationPermission();
    if (livePermission !== desktopPermission) {
      onDesktopPermissionChange?.(livePermission);
    }
    if (livePermission !== "granted") {
      pushToast({
        title: t("settings.notifications.testFailedToast"),
        tone: "error",
      });
      return;
    }
    try {
      new window.Notification(t("settings.notifications.testNotifTitle"), {
        body: t("settings.notifications.testNotifBody"),
      });
      pushToast({
        title: t("settings.notifications.testSentToast"),
        tone: "success",
      });
    } catch {
      pushToast({
        title: t("settings.notifications.testFailedToast"),
        tone: "error",
      });
    }
  };

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {t("settings.notifications.title")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("settings.notifications.description")}
          </p>
        </div>
        <Badge
          variant="outline"
          className="gap-1 px-2.5 py-0.5 text-[11px] font-medium"
        >
          <Monitor className="h-3 w-3" />
          {t("settings.scope.browser")}
        </Badge>
      </div>

      {onChangeCompletionSound && (
        <div data-glass-surface="settings-card" className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                completionSoundEnabled
                  ? "border-primary/30 bg-brand-soft text-primary"
                  : "border-border bg-sidebar text-muted-foreground",
              )}
            >
              <Volume2 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <Label
                htmlFor="settings-completion-sound-switch"
                className="cursor-pointer text-sm font-medium text-foreground"
              >
                {t("settings.notifications.completionSoundTitle")}
              </Label>
              <p
                id="settings-completion-sound-description"
                className="mt-0.5 text-xs text-muted-foreground"
              >
                {t("settings.notifications.completionSoundDescription")}
              </p>
            </div>
          </div>
          <Switch
            id="settings-completion-sound-switch"
            aria-describedby="settings-completion-sound-description"
            checked={completionSoundEnabled}
            onCheckedChange={onChangeCompletionSound}
          />
        </div>
      )}

      {/* Desktop Notification Toggle Row */}
      <div className="space-y-4">
        <div data-glass-surface="settings-card" className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                isActive
                  ? "border-primary/30 bg-brand-soft text-primary"
                  : "border-border bg-sidebar text-muted-foreground",
              )}
            >
              {isActive ? (
                <BellRing className="h-4 w-4" />
              ) : (
                <BellOff className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <Label
                htmlFor="settings-desktop-notifications-switch"
                className="cursor-pointer text-sm font-medium text-foreground"
              >
                {t("settings.notifications.desktopToggleTitle")}
              </Label>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("settings.notifications.desktopToggleDesc")}
              </p>
            </div>
          </div>
          <Switch
            id="settings-desktop-notifications-switch"
            checked={isActive}
            disabled={toggleDisabled}
            onCheckedChange={() => {
              void onToggleDesktop?.();
            }}
          />
        </div>

        {/* Browser Permission Diagnostics Card */}
        <div
          data-testid="notification-permission-card"
          data-permission={desktopPermission}
          className="rounded-xl border border-border bg-sidebar/60 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <StatusIcon className={cn("h-4 w-4 shrink-0", statusMeta.iconClass)} />
              <span>{t("settings.notifications.statusLabel")}</span>
            </div>
            <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-text-secondary">
            {statusMeta.help}
          </p>
        </div>

        {/* Send Test Notification Row */}
        <div data-glass-surface="settings-card" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">
              {t("settings.notifications.testTitle")}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("settings.notifications.testDesc")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!isActive}
            onClick={handleSendTestNotification}
          >
            <BellRing className="h-3.5 w-3.5" />
            {t("settings.notifications.sendTest")}
          </Button>
        </div>
      </div>

      <Separator />

      {/* Notification Center Quick Link */}
      <div data-glass-surface="settings-card" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-sidebar text-primary"
          >
            <Bell className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-foreground">
                {t("settings.notifications.centerTitle")}
              </span>
              {unreadNotifications > 0 && (
                <Badge variant="brand" className="tabular-nums font-semibold">
                  {t("notifications.unreadCount", {
                    count: unreadNotifications,
                  })}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {unreadNotifications > 0
                ? t("settings.notifications.centerDescUnread", {
                    count: unreadNotifications,
                  })
                : t("settings.notifications.centerDescEmpty")}
            </p>
          </div>
        </div>
        {onOpenNotifications && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenNotifications}
          >
            {t("settings.notifications.openCenter")}
          </Button>
        )}
      </div>
    </div>
  );
}
