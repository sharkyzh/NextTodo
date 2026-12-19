import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  HardDrive,
  ListChecks,
  Loader2,
  Mail,
  Palette,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import type { AdminActions, AdminSnapshot, UpdateUserPreferencesRequest } from "@contracts/api";
import { ApiError, getErrorMessage, isAbortError } from "@/api/client";
import { api } from "@/api/endpoints";
import { AppHeader, AppMain, AppShell } from "@/components/AppShell";
import { AppearanceSection } from "@/components/settings/sections/AppearanceSection";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n, type TranslateFn } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  AdminContext,
  ConfirmDialog,
  Details,
  FilterToolbar,
  PaginationBar,
  SearchField,
  StatusBadge,
  Table,
  size,
  useAdmin,
  type AdminNavigateOptions,
} from "./AdminControls";
import { AdminNavigation, type AdminAccount, type Section } from "./AdminNavigation";
import {
  buildLogsCsv,
  buildLogsJson,
  downloadTextFile,
  formatLogAction,
  formatLogDetail,
  type ExportLogRow,
  type LogCategory,
} from "./adminLogFormat";
import {
  buildAdminPath,
  isSheetOpenedFromList,
  isUnmodifiedPrimaryClick,
  parseAdminLocation,
  SHEET_FROM_LIST_KEY,
  SHEET_LIST_PATH_KEY,
} from "./adminRoutes";
import { Applications, UsersView } from "./AdminUsers";
import { TeamsView } from "./AdminTeams";
import { AdminSettings } from "./AdminSettings";
import { AdminUpdates } from "./AdminUpdates";

const LOGS_PAGE_SIZE = 25;

export default function AdminPage({
  pathname,
  search,
  onNavigatePath,
  onRegisterPopstateGuard,
  onUpdatePreferences,
  ...account
}: AdminAccount & {
  pathname: string;
  search: string;
  onNavigatePath: (path: string, replace?: boolean, state?: Record<string, unknown>) => void;
  onRegisterPopstateGuard?: (guard: ((proceed: () => void) => boolean) | null) => void;
  onUpdatePreferences: (patch: UpdateUserPreferencesRequest) => void;
}) {
  const { user } = account;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { t } = useI18n();
  const { pushToast } = useToast();

  const location = useMemo(
    () => parseAdminLocation(pathname, search),
    [pathname, search],
  );

  const [data, setData] = useState<AdminSnapshot>();
  const hasDataRef = useRef(false);
  hasDataRef.current = Boolean(data);
  const [fetchedAt, setFetchedAt] = useState<string>("");
  const [error, setError] = useState("");
  const [reloadError, setReloadError] = useState("");
  const [denied, setDenied] = useState(false);
  const [loadBusy, setLoadBusy] = useState(true);
  const [mutationBusy, setMutationBusy] = useState(false);
  const mutationBusyRef = useRef(false);
  const busy = loadBusy || mutationBusy;
  const [revision, setRevision] = useState(0);
  const [settingsResetVersion, setSettingsResetVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const mountedRef = useRef(true);
  const activeUserIdRef = useRef(user.id);
  activeUserIdRef.current = user.id;
  const loadSeqRef = useRef(0);
  const accessRevokedRef = useRef(false);
  const accessEpochRef = useRef(0);
  const activeLoadControllerRef = useRef<AbortController | null>(null);
  const seedTokenRef = useRef(0);

  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [logSearchSeed, setLogSearchSeed] = useState<{ query: string; token: number } | null>(
    null,
  );
  const [listSearchSeed, setListSearchSeed] = useState<{
    section: "users" | "teams";
    query: string;
    token: number;
  } | null>(null);
  const [settingsAnchor, setSettingsAnchor] = useState<{ id: string; seq: number }>({
    id: "",
    seq: 0,
  });

  const byId = useMemo(() => new Map(data?.users.map((item) => [item.id, item])), [data]);
  const teamsById = useMemo(() => new Map(data?.teams.map((item) => [item.id, item])), [data]);
  const current = byId.get(user.id);
  const canViewSettings = current?.role === "root" || current?.role === "auditor";
  const { selectedId } = location;
  const hidden =
    (location.section === "settings" && !canViewSettings) ||
    (location.section === "updates" && current?.role !== "root");
  const section = hidden ? "overview" : location.section;
  const canonicalPath = hidden && current ? buildAdminPath("overview") : location.canonicalPath;
  const pending = data?.users.filter((item) => item.status === "pending").length ?? 0;

  useEffect(() => {
    if (`${pathname}${search}` !== canonicalPath) {
      onNavigatePath(canonicalPath, true);
    }
  }, [pathname, search, canonicalPath, onNavigatePath]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      activeLoadControllerRef.current?.abort();
      activeLoadControllerRef.current = null;
    };
  }, []);

  const handleSetDirty = useCallback((changed: boolean) => {
    dirtyRef.current = changed;
    setDirty(changed);
  }, []);

  const invalidateAdminAccess = useCallback(
    (kind: "denied" | "maintenance", message?: string) => {
      accessRevokedRef.current = true;
      accessEpochRef.current += 1;
      loadSeqRef.current += 1;
      activeLoadControllerRef.current?.abort();
      activeLoadControllerRef.current = null;
      hasDataRef.current = false;
      setData(undefined);
      setReloadError("");
      handleSetDirty(false);
      setPendingAction(null);
      setLoadBusy(false);
      mutationBusyRef.current = false;
      setMutationBusy(false);
      if (kind === "denied") {
        setDenied(true);
        setError("");
      } else {
        setDenied(false);
        setError(message || t("auth.maintenance"));
      }
    },
    [handleSetDirty, t],
  );

  const triggerManualReload = useCallback(() => {
    accessRevokedRef.current = false;
    setRevision((value) => value + 1);
  }, []);

  const loadSnapshot = useCallback(
    async (options: {
      mode: "initial-or-refresh" | "post-save" | "background";
      expectedUserId?: string;
      expectedAccessEpoch?: number;
      setBusyState?: boolean;
    }) => {
      const expectedUserId = options.expectedUserId ?? activeUserIdRef.current;
      const expectedAccessEpoch = options.expectedAccessEpoch ?? accessEpochRef.current;
      if (
        !mountedRef.current ||
        accessRevokedRef.current ||
        accessEpochRef.current !== expectedAccessEpoch ||
        activeUserIdRef.current !== expectedUserId
      ) {
        return false;
      }

      activeLoadControllerRef.current?.abort();
      const controller = new AbortController();
      activeLoadControllerRef.current = controller;
      const seq = ++loadSeqRef.current;

      if (options.setBusyState) {
        setLoadBusy(true);
        setError("");
      }

      try {
        const fresh = await api.admin.load(controller.signal);
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          accessRevokedRef.current ||
          accessEpochRef.current !== expectedAccessEpoch ||
          activeUserIdRef.current !== expectedUserId ||
          loadSeqRef.current !== seq
        ) {
          return false;
        }
        hasDataRef.current = true;
        setData(fresh);
        setFetchedAt(new Date().toISOString());
        setDenied(false);
        setError("");
        setReloadError("");
        return true;
      } catch (err) {
        if (
          controller.signal.aborted ||
          isAbortError(err) ||
          !mountedRef.current ||
          accessRevokedRef.current ||
          accessEpochRef.current !== expectedAccessEpoch ||
          activeUserIdRef.current !== expectedUserId ||
          loadSeqRef.current !== seq
        ) {
          return false;
        }
        if (err instanceof ApiError && err.status === 401) {
          return false;
        }
        if (err instanceof ApiError && err.status === 403) {
          if (err.code === "ADMIN_REQUIRED" || err.code === "FORBIDDEN") {
            invalidateAdminAccess("denied");
            return false;
          }
          if (err.code === "MAINTENANCE") {
            invalidateAdminAccess("maintenance", getErrorMessage(err));
            return false;
          }
        }

        if (hasDataRef.current) {
          setReloadError(
            options.mode === "initial-or-refresh"
              ? getErrorMessage(err)
              : t("admin.reloadFailed"),
          );
        } else {
          setDenied(false);
          setError(getErrorMessage(err));
        }
        return false;
      } finally {
        if (activeLoadControllerRef.current === controller) {
          activeLoadControllerRef.current = null;
        }
        if (mountedRef.current && loadSeqRef.current === seq) {
          setLoadBusy(false);
        }
      }
    },
    [invalidateAdminAccess, t],
  );

  useEffect(() => {
    void loadSnapshot({
      mode: "initial-or-refresh",
      expectedUserId: activeUserIdRef.current,
      expectedAccessEpoch: accessEpochRef.current,
      setBusyState: true,
    });
    return () => {
      activeLoadControllerRef.current?.abort();
      activeLoadControllerRef.current = null;
    };
  }, [revision, loadSnapshot]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!onRegisterPopstateGuard) return;
    onRegisterPopstateGuard((proceed) => {
      if (!dirtyRef.current) return false;
      setPendingAction(() => proceed);
      return true;
    });
    return () => onRegisterPopstateGuard(null);
  }, [onRegisterPopstateGuard]);

  const guardAction = useCallback((action: () => void) => {
    if (dirtyRef.current) {
      setPendingAction(() => action);
      return;
    }
    action();
  }, []);

  const reload = useCallback(async () => {
    await loadSnapshot({
      mode: "background",
      expectedUserId: activeUserIdRef.current,
      expectedAccessEpoch: accessEpochRef.current,
      setBusyState: false,
    });
  }, [loadSnapshot]);

  const testMail = useCallback(
    async (to: string) => {
      const startedUserId = activeUserIdRef.current;
      const startedAccessEpoch = accessEpochRef.current;
      if (!mountedRef.current || accessRevokedRef.current) {
        return false;
      }
      try {
        await api.admin.testMail({ to });
        if (
          !mountedRef.current ||
          accessRevokedRef.current ||
          accessEpochRef.current !== startedAccessEpoch ||
          activeUserIdRef.current !== startedUserId
        ) {
          return false;
        }
        pushToast({ title: t("admin.testMailSent", { email: to }), tone: "success" });
        await loadSnapshot({
          mode: "background",
          expectedUserId: startedUserId,
          expectedAccessEpoch: startedAccessEpoch,
          setBusyState: false,
        });
        return true;
      } catch (err) {
        if (
          !mountedRef.current ||
          accessRevokedRef.current ||
          accessEpochRef.current !== startedAccessEpoch ||
          activeUserIdRef.current !== startedUserId
        ) {
          return false;
        }
        if (err instanceof ApiError && err.status === 401) {
          return false;
        }
        pushToast({ title: getErrorMessage(err), tone: "error" });
        if (err instanceof ApiError && err.status === 403) {
          if (err.code === "ADMIN_REQUIRED" || err.code === "FORBIDDEN") {
            invalidateAdminAccess("denied");
            return false;
          }
          if (err.code === "MAINTENANCE") {
            invalidateAdminAccess("maintenance", getErrorMessage(err));
            return false;
          }
        }
        if (
          !mountedRef.current ||
          accessRevokedRef.current ||
          accessEpochRef.current !== startedAccessEpoch ||
          activeUserIdRef.current !== startedUserId
        ) {
          return false;
        }
        await loadSnapshot({
          mode: "background",
          expectedUserId: startedUserId,
          expectedAccessEpoch: startedAccessEpoch,
          setBusyState: false,
        });
        return false;
      }
    },
    [invalidateAdminAccess, loadSnapshot, pushToast, t],
  );

  async function save<K extends keyof AdminActions>(
    action: K,
    body: AdminActions[K],
    options?: { onCommitted?: () => void },
  ) {
    if (busy || mutationBusyRef.current || accessRevokedRef.current) return false;
    const startedUserId = activeUserIdRef.current;
    const startedAccessEpoch = accessEpochRef.current;
    mutationBusyRef.current = true;
    setMutationBusy(true);
    try {
      await api.admin.save(action, body);
      if (
        !mountedRef.current ||
        accessRevokedRef.current ||
        accessEpochRef.current !== startedAccessEpoch ||
        activeUserIdRef.current !== startedUserId
      ) {
        return false;
      }
      if (action === "settings") {
        const committed = { ...(body as AdminActions["settings"]) };
        setData((prev) => (prev ? { ...prev, settings: committed } : prev));
      } else if (action === "smtp") {
        const smtpBody = body as AdminActions["smtp"];
        setData((prev) =>
          prev
            ? {
                ...prev,
                smtp: {
                  host: smtpBody.host,
                  port: smtpBody.port,
                  from: smtpBody.from,
                  user: smtpBody.user ?? null,
                  passwordConfigured:
                    Boolean(smtpBody.password) || prev.smtp.passwordConfigured,
                },
              }
            : prev,
        );
      }
      options?.onCommitted?.();
      const reloaded = await loadSnapshot({
        mode: "post-save",
        expectedUserId: startedUserId,
        expectedAccessEpoch: startedAccessEpoch,
        setBusyState: false,
      });
      if (
        reloaded &&
        mountedRef.current &&
        !accessRevokedRef.current &&
        accessEpochRef.current === startedAccessEpoch &&
        activeUserIdRef.current === startedUserId
      ) {
        pushToast({ title: t("admin.saved"), tone: "success" });
      }
      return true;
    } catch (err) {
      if (
        !mountedRef.current ||
        accessRevokedRef.current ||
        accessEpochRef.current !== startedAccessEpoch ||
        activeUserIdRef.current !== startedUserId
      ) {
        return false;
      }
      if (err instanceof ApiError && err.status === 401) {
        return false;
      }
      pushToast({ title: getErrorMessage(err), tone: "error" });
      if (err instanceof ApiError && err.status === 403) {
        if (err.code === "ADMIN_REQUIRED" || err.code === "FORBIDDEN") {
          invalidateAdminAccess("denied");
        } else if (err.code === "MAINTENANCE") {
          invalidateAdminAccess("maintenance", getErrorMessage(err));
        }
      }
      return false;
    } finally {
      if (
        mountedRef.current &&
        activeUserIdRef.current === startedUserId &&
        accessEpochRef.current === startedAccessEpoch
      ) {
        mutationBusyRef.current = false;
        setMutationBusy(false);
      }
    }
  }

  const navigate = useCallback(
    (
      next: Section,
      id = "",
      options?: AdminNavigateOptions,
      onExecuted?: () => void,
    ) => {
      if (busy) return;
      const run = () => {
        if (options?.logFilter !== undefined) {
          seedTokenRef.current += 1;
          setLogSearchSeed({ query: options.logFilter, token: seedTokenRef.current });
        } else if (next === "logs") {
          setLogSearchSeed(null);
        }
        if (options?.query !== undefined && (next === "users" || next === "teams")) {
          seedTokenRef.current += 1;
          setListSearchSeed({
            section: next,
            query: options.query,
            token: seedTokenRef.current,
          });
        } else if (next === "users" || next === "teams") {
          setListSearchSeed((prev) => (prev?.section === next ? null : prev));
        }
        if (options?.anchor) {
          setSettingsAnchor((prev) => ({ id: options.anchor ?? "", seq: prev.seq + 1 }));
        }
        const sheetState =
          next === section &&
          Boolean(id) &&
          !selectedId &&
          (next === "users" || next === "teams")
            ? {
                [SHEET_FROM_LIST_KEY]: true,
                [SHEET_LIST_PATH_KEY]: buildAdminPath(next),
              }
            : undefined;
        onNavigatePath(buildAdminPath(next, id), false, sheetState);
        onExecuted?.();
      };
      if (next !== section) {
        guardAction(run);
      } else {
        run();
      }
    },
    [busy, section, selectedId, onNavigatePath, guardAction],
  );

  const handleSelectEntity = useCallback(
    (nextId: string) => {
      if (nextId === selectedId) return;
      const listPath = buildAdminPath(section);
      if (nextId) {
        const state =
          !selectedId && (section === "users" || section === "teams")
            ? { [SHEET_FROM_LIST_KEY]: true, [SHEET_LIST_PATH_KEY]: listPath }
            : undefined;
        onNavigatePath(buildAdminPath(section, nextId), false, state);
        return;
      }

      if (isSheetOpenedFromList(window.history.state, listPath)) {
        window.history.back();
      } else {
        onNavigatePath(listPath, true);
      }
    },
    [section, selectedId, onNavigatePath],
  );

  const allowed = !denied && Boolean(current && current.role !== "none");

  useEffect(() => {
    if (!data || !allowed || !selectedId) return;
    if (section === "users" && !byId.has(selectedId)) {
      onNavigatePath(buildAdminPath("users"), true);
    } else if (section === "teams" && !teamsById.has(selectedId)) {
      onNavigatePath(buildAdminPath("teams"), true);
    }
  }, [data, allowed, section, selectedId, byId, teamsById, onNavigatePath]);

  const consumeLogFilterSeed = useCallback((token: number) => {
    setLogSearchSeed((prev) => (prev && prev.token === token ? null : prev));
  }, []);

  const consumeListSearchSeed = useCallback((token: number) => {
    setListSearchSeed((prev) => (prev && prev.token === token ? null : prev));
  }, []);

  const exitAdmin = useCallback(() => {
    onNavigatePath("/", false);
  }, [onNavigatePath]);

  const count =
    allowed && data && (section === "users" || section === "teams" || section === "logs")
      ? data[section].length
      : undefined;

  return (
    <AppShell>
      <AdminNavigation
        {...account}
        section={section}
        current={current}
        canViewSettings={canViewSettings}
        data={allowed ? data : undefined}
        pending={allowed ? pending : 0}
        busy={busy}
        isDirty={dirty}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCollapse={() => setCollapsed(true)}
        onCloseMobile={() => setMobileOpen(false)}
        onNavigate={navigate}
        onExitAdmin={exitAdmin}
        onGuardAction={guardAction}
        onUpdatePreferences={onUpdatePreferences}
      />
      <AppMain>
        <AppHeader
          title={t(`admin.${section}`)}
          count={count}
          showMobileDescription={section === "overview"}
          description={
            <>
              {current?.role === "auditor" && `${t("admin.readOnly")} · `}
              {t(`admin.${section}Description`)}
            </>
          }
          sidebarCollapsedDesktop={collapsed}
          onExpandDesktopSidebar={() => setCollapsed(false)}
          onOpenMobileSidebar={() => setMobileOpen(true)}
          actions={
            <div className="flex items-center gap-1 md:col-span-2 md:gap-2">
              <Dialog>
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="max-md:size-11"
                    aria-label={t("settings.nav.appearance")}
                    title={t("settings.nav.appearance")}
                  >
                    <Palette className="size-4" />
                  </Button>
                </DialogTrigger>
                <DialogContent
                  showCloseButton
                  closeLabel={t("common.close")}
                  aria-describedby={undefined}
                  className="block max-h-[90dvh] max-w-3xl overflow-y-auto pr-10"
                >
                  <DialogTitle className="sr-only">{t("settings.nav.appearance")}</DialogTitle>
                  <AppearanceSection
                    onChangeLocale={(locale) => onUpdatePreferences({ locale })}
                    onChangeThemeMode={(themeMode) => onUpdatePreferences({ themeMode })}
                    onChangeThemePalette={(themePalette) => onUpdatePreferences({ themePalette })}
                    onChangeLiquidGlass={(liquidGlassEnabled) =>
                      onUpdatePreferences({ liquidGlassEnabled })
                    }
                  />
                </DialogContent>
              </Dialog>
              <Button
                variant="outline"
                disabled={busy}
                title={t("admin.refresh")}
                aria-label={t("admin.refresh")}
                className="max-md:size-11 max-md:p-0"
                onClick={() => guardAction(triggerManualReload)}
              >
                <RefreshCw className={busy ? "size-4 motion-safe:animate-spin" : "size-4"} />
                <span className="hidden md:inline">{t("admin.refresh")}</span>
              </Button>
              <Button asChild variant="glass" className="max-md:size-11 max-md:p-0">
                <a
                  href="/"
                  aria-label={t("admin.back")}
                  title={t("admin.back")}
                  onClick={(event) => {
                    if (!isUnmodifiedPrimaryClick(event)) return;
                    event.preventDefault();
                    guardAction(exitAdmin);
                  }}
                >
                  <ArrowLeft className="size-4" />
                  <span className="hidden md:inline">{t("admin.back")}</span>
                </a>
              </Button>
            </div>
          }
        />

        {allowed && data?.settings.maintenance && (
          <div
            role="status"
            data-glass-surface="admin-warning-banner"
            className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-warning/35 bg-warning/12 px-4 py-2 text-xs text-foreground sm:px-6"
          >
            <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
            <span className="font-semibold">{t("admin.maintenanceBannerTitle")}</span>
            <span className="text-text-secondary">{t("admin.maintenanceHelp")}</span>
            {current?.role === "root" && section !== "settings" && (
              <Button
                variant="outline"
                size="xs"
                className="ml-auto"
                onClick={() => navigate("settings", "", { anchor: "maintenance" })}
              >
                {t("admin.maintenanceManage")}
              </Button>
            )}
          </div>
        )}

        <div
          key={section}
          data-admin-scroll={section}
          className={cn(
            "flex-1 overflow-y-auto px-4 pb-4 [scrollbar-gutter:stable] sm:px-6 md:pb-6",
            section === "settings" ? "relative" : "pt-4 md:pt-6",
          )}
        >
          <div className="mx-auto max-w-6xl">
            {reloadError && data && (
              <div
                role="alert"
                data-glass-surface="admin-warning-banner"
                className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground"
              >
                <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                <span className="min-w-0 flex-1">{reloadError}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => guardAction(triggerManualReload)}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {t("admin.refresh")}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("common.dismissNotification")}
                  onClick={() => setReloadError("")}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            )}

            {denied ? (
              <AdminDeniedCard onExitAdmin={exitAdmin} />
            ) : error && !data ? (
              <Card
                role="alert"
                className="mx-auto my-8 max-w-md rounded-xl p-6 text-center shadow-[var(--shadow-sm)]"
              >
                <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-destructive-soft text-danger-text">
                  <AlertTriangle className="size-5" aria-hidden="true" />
                </div>
                <h2 className="text-base font-semibold text-foreground">
                  {t("admin.loadFailedTitle")}
                </h2>
                <p className="mt-1.5 text-sm text-text-secondary wrap-anywhere">{error}</p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <Button
                    disabled={busy}
                    onClick={triggerManualReload}
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    {t("common.retry")}
                  </Button>
                  <Button asChild variant="outline">
                    <a
                      href="/"
                      onClick={(event) => {
                        if (!isUnmodifiedPrimaryClick(event)) return;
                        event.preventDefault();
                        exitAdmin();
                      }}
                    >
                      <ArrowLeft className="size-3.5" aria-hidden="true" />
                      {t("admin.back")}
                    </a>
                  </Button>
                </div>
              </Card>
            ) : !data ? (
              <AdminLoadingSkeleton />
            ) : !allowed || !current ? (
              <AdminDeniedCard onExitAdmin={exitAdmin} />
            ) : (
              <AdminContext.Provider
                key={current.role}
                value={{
                  data,
                  current,
                  byId,
                  teamsById,
                  busy,
                  save,
                  reload,
                  testMail,
                  navigate: (next, id, options) => navigate(next, id, options),
                }}
              >
                {section === "overview" && (
                  <Overview pending={pending} review={() => navigate("review")} />
                )}
                {section === "review" && <Applications />}
                {section === "users" && (
                  <UsersView
                    selected={selectedId}
                    onSelect={handleSelectEntity}
                    initialQuerySeed={
                      listSearchSeed?.section === "users" ? listSearchSeed : null
                    }
                    onConsumeInitialQuery={consumeListSearchSeed}
                  />
                )}
                {section === "teams" && (
                  <TeamsView
                    selected={selectedId}
                    onSelect={handleSelectEntity}
                    initialQuerySeed={
                      listSearchSeed?.section === "teams" ? listSearchSeed : null
                    }
                    onConsumeInitialQuery={consumeListSearchSeed}
                  />
                )}
                {section === "settings" && (
                  <AdminSettings
                    resetVersion={revision + settingsResetVersion}
                    onDirty={handleSetDirty}
                    scrollToAnchor={settingsAnchor}
                  />
                )}
                {section === "diagnostics" && <Diagnostics fetchedAt={fetchedAt} />}
                {section === "updates" && <AdminUpdates />}
                {section === "logs" && (
                  <ActivityLog
                    initialFilterSeed={logSearchSeed}
                    onConsumeInitialFilter={consumeLogFilterSeed}
                  />
                )}
              </AdminContext.Provider>
            )}
          </div>
        </div>
      </AppMain>

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        title={t("admin.discardTitle")}
        description={t("admin.discardDesc")}
        confirmLabel={t("admin.discardConfirm")}
        danger
        onConfirm={() => {
          const action = pendingAction;
          setPendingAction(null);
          setSettingsResetVersion((value) => value + 1);
          handleSetDirty(false);
          action?.();
        }}
      />
    </AppShell>
  );
}

function AdminDeniedCard({ onExitAdmin }: { onExitAdmin: () => void }) {
  const { t } = useI18n();
  return (
    <Card
      role="alert"
      className="mx-auto my-8 max-w-md rounded-xl p-6 text-center shadow-[var(--shadow-sm)]"
    >
      <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-destructive-soft text-danger-text">
        <ShieldAlert className="size-5" aria-hidden="true" />
      </div>
      <h2 className="text-base font-semibold text-foreground">{t("admin.deniedTitle")}</h2>
      <p className="mt-1.5 text-sm text-text-secondary">{t("admin.denied")}</p>
      <Button asChild variant="outline" className="mt-4">
        <a
          href="/"
          onClick={(event) => {
            if (!isUnmodifiedPrimaryClick(event)) return;
            event.preventDefault();
            onExitAdmin();
          }}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t("admin.back")}
        </a>
      </Button>
    </Card>
  );
}

function AdminLoadingSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" className="space-y-5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
        <span>{t("app.loading")}</span>
      </div>
      <Card className="h-12 rounded-xl shadow-[var(--shadow-sm)] motion-safe:animate-pulse" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="space-y-2.5 rounded-xl p-4 shadow-[var(--shadow-sm)]">
            <div className="h-3.5 w-20 rounded bg-muted motion-safe:animate-pulse" />
            <div className="h-7 w-16 rounded bg-muted motion-safe:animate-pulse" />
            <div className="h-3 w-32 rounded bg-muted/70 motion-safe:animate-pulse" />
          </Card>
        ))}
      </div>
      <Card className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)]">
        <div className="h-4 w-36 rounded bg-muted motion-safe:animate-pulse" />
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="h-36 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
          <div className="h-36 rounded-lg bg-muted/60 motion-safe:animate-pulse" />
        </div>
      </Card>
    </div>
  );
}

function Overview({ pending, review }: { pending: number; review: () => void }) {
  const {
    data: { users, teams, trend, diagnostics, settings },
    t,
    limit,
    navigate,
  } = useAdmin();

  const [trendRange, setTrendRange] = useState<"7" | "14" | "30">("30");
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);

  const visibleTrend = useMemo(
    () => trend.slice(-Number(trendRange)),
    [trend, trendRange],
  );
  const activeDate =
    hoveredDate ??
    (pinnedDate && visibleTrend.some((d) => d.date === pinnedDate) ? pinnedDate : null) ??
    visibleTrend.at(-1)?.date ??
    null;
  const activeDay = visibleTrend.find((d) => d.date === activeDate) ?? visibleTrend.at(-1);

  const activeUsersCount = users.filter((u) => u.status === "active").length;
  const disabledUsersCount = users.filter((u) => u.status === "disabled").length;
  const rejectedUsersCount = users.filter((u) => u.status === "rejected").length;

  const activeTeamsCount = teams.filter((team) => !team.disabled).length;
  const disabledTeamsCount = teams.filter((team) => team.disabled).length;

  const totalTasks = teams.reduce((sum, team) => sum + team.taskCount, 0);
  const tasks30d = trend.reduce((sum, item) => sum + item.tasks, 0);

  const used = teams.reduce((sum, item) => sum + item.bytes, 0);
  const isUnlimitedStorage = settings.totalMb < 0;
  const isZeroQuota = settings.totalMb === 0;
  const showStorageBar = settings.totalMb > 0 || (isZeroQuota && used > 0);
  const percent =
    settings.totalMb > 0
      ? (100 * used) / (settings.totalMb * 1_000_000)
      : isZeroQuota && used > 0
        ? 100
        : 0;
  const storageWarning =
    settings.totalMb > 0
      ? percent >= settings.warningPercent
      : isZeroQuota && used > 0;

  const topStorageTeams = useMemo(
    () =>
      teams
        .filter((team) => team.bytes > 0)
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 5),
    [teams],
  );
  const topTeamMaxBytes = topStorageTeams[0]?.bytes ?? 1;

  const reversedTrend = useMemo(() => [...visibleTrend].reverse(), [visibleTrend]);
  const visibleUsersSum = visibleTrend.reduce((sum, item) => sum + item.users, 0);
  const visibleTasksSum = visibleTrend.reduce((sum, item) => sum + item.tasks, 0);

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={review}
        data-glass-surface={pending > 0 ? "admin-warning-banner" : "admin-banner"}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl border px-4 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2",
          pending > 0
            ? "border-warning/45 bg-warning/10 py-3 text-foreground hover:border-warning/75"
            : "border-border bg-card/70 py-2 text-text-secondary hover:border-input hover:text-foreground",
        )}
      >
        {pending > 0 ? (
          <ClipboardCheck className="size-5 shrink-0 text-warning" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
        )}
        <span className={cn(pending > 0 ? "font-medium" : "text-xs font-medium")}>
          {pending ? t("admin.reviewCount", { count: pending }) : t("admin.reviewClear")}
        </span>
        <span className={cn("ml-auto text-xs font-medium", pending > 0 ? "text-warning-text" : "text-primary")}>
          {t("admin.view")}
        </span>
        <ArrowRight
          className={cn("size-4 shrink-0", pending > 0 ? "text-warning-text" : "text-primary")}
          aria-hidden="true"
        />
      </button>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => navigate("users")}
          className="group rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2"
        >
          <Card className="h-full rounded-xl p-4 shadow-[var(--shadow-sm)] transition-colors group-hover:border-primary/40">
            <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
                  <Users className="size-3.5" />
                </span>
                <span className="font-medium">{t("admin.kpiActiveUsers")}</span>
              </div>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
              {activeUsersCount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {t("admin.kpiUsersBreakdown", {
                total: users.length,
                pending,
                disabled: disabledUsersCount,
                rejected: rejectedUsersCount,
              })}
            </p>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => navigate("teams")}
          className="group rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2"
        >
          <Card className="h-full rounded-xl p-4 shadow-[var(--shadow-sm)] transition-colors group-hover:border-primary/40">
            <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
                  <Building2 className="size-3.5" />
                </span>
                <span className="font-medium">{t("admin.kpiActiveTeams")}</span>
              </div>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
              {activeTeamsCount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {t("admin.kpiTeamsBreakdown", {
                total: teams.length,
                disabled: disabledTeamsCount,
              })}
            </p>
          </Card>
        </button>

        <Card
          data-glass-surface="admin-task-count"
          className="h-full rounded-xl p-4 shadow-[var(--shadow-sm)] transition-colors hover:border-primary/40"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-info-soft text-info-text">
                <ListChecks className="size-3.5" />
              </span>
              <span className="font-medium">{t("admin.kpiTotalTasks")}</span>
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
            {totalTasks.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {t("admin.kpiTasks30d", { count: tasks30d })}
          </p>
        </Card>

        <button
          type="button"
          onClick={() => navigate("diagnostics")}
          className="group rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2"
        >
          <Card className="h-full rounded-xl p-4 shadow-[var(--shadow-sm)] transition-colors group-hover:border-primary/40">
            <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-lg",
                    diagnostics.healthy
                      ? "bg-success-soft text-success-text"
                      : "bg-destructive-soft text-danger-text",
                  )}
                >
                  <Activity className="size-3.5" />
                </span>
                <span className="font-medium">{t("admin.health")}</span>
              </div>
              <ArrowUpRight
                className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                aria-hidden="true"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "text-xl font-semibold tracking-tight",
                  diagnostics.healthy ? "text-foreground" : "text-danger-text",
                )}
              >
                {t(diagnostics.healthy ? "admin.healthy" : "admin.unhealthy")}
              </span>
              {settings.maintenance && (
                <StatusBadge tone="warning">{t("admin.maintenance")}</StatusBadge>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("admin.mail")} · {t(diagnostics.mailConfigured ? "admin.ready" : "admin.notReady")}
            </p>
          </Card>
        </button>
      </div>

      <Card className="space-y-5 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="size-4 text-primary" aria-hidden="true" />
            {t("admin.trend")}
          </h2>
          <div
            role="radiogroup"
            aria-label={t("admin.trendRangeAria")}
            data-glass-surface="admin-pill-bar"
            className="inline-grid grid-cols-3"
          >
            {(["7", "14", "30"] as const).map((days, index, list) => {
              const active = trendRange === days;
              return (
                <button
                  key={days}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setTrendRange(days)}
                  onKeyDown={(event) => {
                    let nextIdx: number | null = null;
                    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                      nextIdx = (index + 1) % list.length;
                    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                      nextIdx = (index - 1 + list.length) % list.length;
                    }
                    if (nextIdx !== null) {
                      event.preventDefault();
                      setTrendRange(list[nextIdx]);
                      event.currentTarget.parentElement
                        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                        [nextIdx]?.focus();
                    }
                  }}
                  className="h-7 rounded-md px-2.5 text-xs whitespace-nowrap forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 max-md:h-11"
                >
                  {t("admin.trendDays", { days })}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 sm:gap-10">
          {(["users", "tasks"] as const).map((key) => {
            const actualPeak = Math.max(0, ...visibleTrend.map((day) => day[key]));
            const scalePeak = Math.max(1, actualPeak);
            const sum = visibleTrend.reduce((acc, item) => acc + item[key], 0);
            return (
              <div key={key} className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-text-secondary">{t(`admin.${key}`)}</span>
                  <div className="flex items-center gap-2">
                    {activeDay && (
                      <span className="rounded-md bg-muted/80 px-2 py-0.5 text-xs text-foreground tabular-nums">
                        {activeDay.date} · {activeDay[key]}
                      </span>
                    )}
                    <Badge variant="brand" className="text-xs tabular-nums">
                      +{sum}
                    </Badge>
                  </div>
                </div>
                <div className="relative pt-4">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 right-0 left-0 flex items-center gap-2 text-[10px] text-muted-foreground tabular-nums"
                  >
                    <span>{t("admin.trendPeak", { value: actualPeak })}</span>
                    <span className="h-px flex-1 border-t border-dashed border-border" />
                  </div>
                  <div
                    className="flex h-32 items-end justify-around gap-0.5 border-b border-border bg-linear-to-t from-muted/50 to-transparent pt-2"
                    onMouseLeave={() => setHoveredDate(null)}
                  >
                    {visibleTrend.map((day) => {
                      const isActive = activeDay?.date === day.date;
                      const val = day[key];
                      const barHeight = val > 0 ? `${Math.max((val / scalePeak) * 100, 6)}%` : "2px";
                      return (
                        <button
                          key={day.date}
                          type="button"
                          aria-label={`${day.date}: ${val}`}
                          aria-pressed={isActive}
                          title={`${day.date} · ${val}`}
                          onMouseEnter={() => setHoveredDate(day.date)}
                          onFocus={() => setHoveredDate(day.date)}
                          onClick={() => setPinnedDate(day.date)}
                          className={cn(
                            "group flex h-full max-w-8 min-w-0 flex-1 flex-col justify-end rounded-t-sm px-px outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                            isActive && "bg-primary/8",
                          )}
                        >
                          <span
                            style={{ height: barHeight }}
                            className={cn(
                              "block w-full rounded-t-sm transition-opacity",
                              val > 0
                                ? isActive
                                  ? "bg-primary opacity-100"
                                  : "bg-primary opacity-70 group-hover:opacity-100"
                                : isActive
                                  ? "bg-primary/60"
                                  : "bg-border/80 group-hover:bg-primary/50",
                            )}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="mt-2 flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span>{visibleTrend[0]?.date.slice(5, 10)}</span>
                  <span>{visibleTrend.at(-1)?.date.slice(5, 10)}</span>
                </p>
              </div>
            );
          })}
        </div>

        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer text-xs font-medium text-text-secondary hover:text-primary">
            {t("admin.trendDetails")}
          </summary>
          <div className="mt-3">
            <Table
              headers={[t("admin.time"), t("admin.users"), t("admin.tasks")]}
              rows={[
                ...reversedTrend.map((day) => ({
                  key: day.date,
                  cells: [day.date, day.users, day.tasks],
                })),
                {
                  key: "__total__",
                  selected: true,
                  cells: [
                    <span className="font-semibold">{t("admin.total")}</span>,
                    <span className="font-semibold">{visibleUsersSum}</span>,
                    <span className="font-semibold">{visibleTasksSum}</span>,
                  ],
                },
              ]}
            />
          </div>
        </details>
      </Card>

      <Card className="space-y-4 rounded-xl p-4 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <h2 className="flex items-center gap-2 font-semibold">
            <HardDrive className="size-4 text-primary" aria-hidden="true" />
            {t("admin.storage")}
          </h2>
          <span className="tabular-nums">
            {size(used)} / {isUnlimitedStorage ? limit(-1) : settings.totalMb + " MB"}
          </span>
        </div>

        {showStorageBar && (
          <div className="flex items-center gap-3">
            <div
              role="progressbar"
              aria-label={t("admin.storage")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(Math.min(percent, 100))}
              className="h-2 flex-1 overflow-hidden rounded-full bg-muted forced-colors:border"
            >
              <div
                className={
                  "h-full rounded-full forced-colors:bg-[Highlight] " +
                  (storageWarning ? "bg-destructive" : "bg-primary")
                }
                style={{ width: Math.min(percent, 100) + "%" }}
              />
            </div>
            <span className="text-xs tabular-nums">{percent.toFixed(1)}%</span>
          </div>
        )}

        {isZeroQuota && used === 0 && (
          <p className="text-xs text-text-secondary">{t("admin.storageZeroNote")}</p>
        )}
        {storageWarning && <p className="text-sm text-danger-text">{t("admin.storageWarning")}</p>}

        {topStorageTeams.length > 0 && (
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-xs font-semibold text-text-secondary">
              {t("admin.topStorageTeams")}
            </h3>
            <div className="space-y-1.5">
              {topStorageTeams.map((team) => {
                const widthPct = Math.max(4, Math.round((team.bytes / topTeamMaxBytes) * 100));
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => navigate("teams", team.id)}
                    className="group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground group-hover:text-primary">
                      {team.name}
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted sm:block"
                    >
                      <span
                        className="block h-full rounded-full bg-primary/75"
                        style={{ width: `${widthPct}%` }}
                      />
                    </span>
                    <span className="shrink-0 text-text-secondary tabular-nums">
                      {size(team.bytes)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function formatUptime(seconds: number, t: TranslateFn): string {
  const safe = Math.max(0, Math.floor(seconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (days > 0) {
    return t("admin.daysHours", { days, hours, minutes });
  }
  return t("admin.hours", { hours: Math.floor(safe / 3600), minutes });
}

function Diagnostics({ fetchedAt }: { fetchedAt: string }) {
  const {
    data: { diagnostics: system, settings },
    current,
    root,
    busy,
    testMail,
    t,
    date,
  } = useAdmin();
  const [recipient, setRecipient] = useState(() =>
    current.email.includes("@") ? current.email : "",
  );
  const [sending, setSending] = useState(false);
  const diagMountedRef = useRef(true);

  useEffect(() => {
    diagMountedRef.current = true;
    return () => {
      diagMountedRef.current = false;
    };
  }, []);

  async function handleTestMail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const to = recipient.trim();
    if (!to || sending || busy) return;
    setSending(true);
    try {
      await testMail(to);
    } finally {
      if (diagMountedRef.current) {
        setSending(false);
      }
    }
  }

  const walBytes = system.databaseWalBytes ?? 0;

  return (
    <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
      <Card className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Activity className="size-4 text-primary" aria-hidden="true" />
            {t("admin.health")}
          </h2>
          <StatusBadge tone={system.healthy ? "success" : "danger"}>
            {t(system.healthy ? "admin.healthy" : "admin.unhealthy")}
          </StatusBadge>
        </div>
        <Details
          items={[
            [
              t("admin.maintenance"),
              <StatusBadge tone={settings.maintenance ? "warning" : "success"}>
                {t(settings.maintenance ? "admin.maintenanceOn" : "admin.maintenanceOff")}
              </StatusBadge>,
            ],
            [t("admin.version"), system.version],
            [t("admin.schemaVersion"), system.schemaVersion],
            [t("admin.uptime"), formatUptime(system.uptimeSeconds, t)],
            [t("admin.snapshotTime"), date(system.generatedAt ?? (fetchedAt || null))],
          ]}
        />
      </Card>

      <Card className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Database className="size-4 text-primary" aria-hidden="true" />
            {t("admin.storageAndBackup")}
          </h2>
        </div>
        <Details
          items={[
            [t("admin.dbBytes"), size(system.databaseBytes)],
            ...(walBytes > 0 ? [[t("admin.dbWalBytes"), size(walBytes)] as [string, string]] : []),
            [t("admin.attachmentBytes"), size(system.attachmentBytes)],
            [t("admin.backup"), date(system.lastBackupAt)],
          ]}
        />
        {!system.lastBackupAt && (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-text-secondary">
            {t("admin.backupMarkerHint")}
          </p>
        )}
      </Card>

      <Card className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6 md:col-span-2">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Mail className="size-4 text-primary" aria-hidden="true" />
            {t("admin.mail")}
          </h2>
          <StatusBadge tone={system.mailConfigured ? "success" : "warning"}>
            {t(system.mailConfigured ? "admin.ready" : "admin.notReady")}
          </StatusBadge>
        </div>

        {!system.mailConfigured ? (
          <p className="text-xs text-text-secondary">{t("admin.mailConfigHint")}</p>
        ) : root ? (
          <form onSubmit={handleTestMail} className="space-y-3">
            <div>
              <h3 className="text-sm font-medium text-foreground">{t("admin.testMailTitle")}</h3>
              <p className="mt-0.5 text-xs text-text-secondary">{t("admin.testMailDesc")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="email"
                required
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                aria-label={t("admin.testMailRecipient")}
                placeholder={t("admin.testMailPlaceholder")}
                disabled={sending || busy}
                className="min-w-0 flex-1 bg-background sm:max-w-sm"
              />
              <Button type="submit" disabled={sending || busy || !recipient.trim()}>
                {sending ? (
                  <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-3.5" aria-hidden="true" />
                )}
                {t(sending ? "admin.testMailSending" : "admin.testMailSend")}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-text-secondary">{t("admin.readOnly")}</p>
        )}
      </Card>
    </div>
  );
}

function ActivityLog({
  initialFilterSeed,
  onConsumeInitialFilter,
}: {
  initialFilterSeed: { query: string; token: number } | null;
  onConsumeInitialFilter: (token: number) => void;
}) {
  const {
    data: { logs, diagnostics },
    byId,
    teamsById,
    name,
    date,
    t,
    navigate,
  } = useAdmin();
  const [query, setQuery] = useState(() => initialFilterSeed?.query ?? "");
  const [category, setCategory] = useState<"all" | Exclude<LogCategory, "other">>("all");
  const [actor, setActor] = useState("all");
  const [page, setPage] = useState(1);
  const lastConsumedTokenRef = useRef<number | null>(initialFilterSeed?.token ?? null);

  useEffect(() => {
    if (!initialFilterSeed) return;
    if (lastConsumedTokenRef.current !== initialFilterSeed.token) {
      lastConsumedTokenRef.current = initialFilterSeed.token;
      setQuery(initialFilterSeed.query);
      setPage(1);
    }
    onConsumeInitialFilter(initialFilterSeed.token);
  }, [initialFilterSeed, onConsumeInitialFilter]);

  const actors = useMemo(() => {
    const ids = new Set<string>();
    for (const log of logs) {
      if (log.actorId) ids.add(log.actorId);
    }
    return [...ids].map((id) => ({ id, label: name(id) }));
  }, [logs, name]);

  const formatHelpers = useMemo(
    () => ({
      t,
      resolveName: (id: string) => teamsById.get(id)?.name ?? name(id),
      formatDate: date,
    }),
    [t, teamsById, name, date],
  );

  const enrichedLogs = useMemo(
    () =>
      logs.map((log, index) => {
        const actionInfo = formatLogAction(log.action, t);
        const actorName = name(log.actorId);
        const targetTeam = teamsById.get(log.target);
        const targetUser = byId.get(log.target);
        const targetLabel = targetTeam?.name ?? targetUser?.displayName ?? log.target;
        const formattedDetail = formatLogDetail(log, formatHelpers);
        return {
          key: `${log.at}-${index}`,
          log,
          actionInfo,
          actorName,
          targetTeam,
          targetUser,
          targetLabel,
          formattedDetail,
          formattedTime: date(log.at),
        };
      }),
    [logs, t, name, teamsById, byId, formatHelpers, date],
  );

  const term = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      enrichedLogs.filter((item) => {
        if (category !== "all" && item.actionInfo.category !== category) return false;
        if (actor !== "all" && item.log.actorId !== actor) return false;
        if (!term) return true;
        const haystack = [
          item.actorName,
          item.log.actorId,
          item.actionInfo.label,
          item.log.action,
          item.targetLabel,
          item.targetUser?.email ?? "",
          item.log.target,
          item.formattedDetail,
          item.log.detail,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(term);
      }),
    [enrichedLogs, category, actor, term],
  );

  const hasFilters = Boolean(query.trim() || category !== "all" || actor !== "all");
  const totalPages = Math.max(1, Math.ceil(filtered.length / LOGS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * LOGS_PAGE_SIZE,
    safePage * LOGS_PAGE_SIZE,
  );

  function toExportRows(): ExportLogRow[] {
    return filtered.map((item) => ({
      time: item.log.at,
      actor: item.actorName,
      action: item.actionInfo.label,
      actionCode: item.log.action,
      target: item.targetLabel,
      detail: item.formattedDetail,
      rawDetail: item.log.detail,
    }));
  }

  function handleExportCsv() {
    const csv = buildLogsCsv(toExportRows(), [
      t("admin.time"),
      t("admin.actor"),
      t("admin.action"),
      t("admin.target"),
      t("admin.detail"),
    ]);
    downloadTextFile(
      csv,
      `nexttodo-admin-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      "text/csv;charset=utf-8",
    );
  }

  function handleExportJson() {
    const json = buildLogsJson(toExportRows());
    downloadTextFile(
      json,
      `nexttodo-admin-logs-${new Date().toISOString().slice(0, 10)}.json`,
      "application/json;charset=utf-8",
    );
  }

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setActor("all");
    setPage(1);
  }

  return (
    <div className="space-y-3">
      <FilterToolbar>
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
            placeholder={t("admin.searchLogs")}
            ariaLabel={t("admin.searchLogs")}
            className="min-w-[200px]"
          />
          <Select
            value={category}
            onValueChange={(value) => {
              setCategory(value as typeof category);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.logCategoryFilter")} className="h-9 w-36 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              {(["settings", "review", "user", "team", "mail"] as const).map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {t(`admin.logCategory.${cat}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={actor}
            onValueChange={(value) => {
              setActor(value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.logActorFilter")} className="h-9 w-40 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              {actors.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {t("admin.resetFilters")}
            </Button>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={filtered.length === 0}
              onClick={handleExportCsv}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {t("admin.exportCsv")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={filtered.length === 0}
              onClick={handleExportJson}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {t("admin.exportJson")}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
          <span className="tabular-nums">
            {t("admin.filteredCount", { filtered: filtered.length, total: logs.length })}
          </span>
          {typeof diagnostics.totalLogsCount === "number" &&
            diagnostics.totalLogsCount > logs.length && (
              <span className="tabular-nums">
                {t("admin.logsTruncated", {
                  shown: logs.length,
                  total: diagnostics.totalLogsCount,
                })}
              </span>
            )}
        </div>
      </FilterToolbar>

      <Table
        headers={[
          t("admin.time"),
          t("admin.actor"),
          t("admin.action"),
          t("admin.target"),
          { label: t("admin.detail"), mobileFullWidth: true },
        ]}
        empty={
          hasFilters ? (
            <div className="space-y-2">
              <p>{t("admin.emptyFiltered")}</p>
              <Button variant="outline" size="sm" onClick={resetFilters}>
                {t("admin.resetFilters")}
              </Button>
            </div>
          ) : undefined
        }
        rows={pageItems.map((item) => {
          const badgeTone =
            item.actionInfo.tone === "success"
              ? "success"
              : item.actionInfo.tone === "warning"
                ? "warning"
                : item.actionInfo.tone === "danger"
                  ? "danger"
                  : null;
          return {
            key: item.key,
            cells: [
              <span className="text-xs text-text-secondary whitespace-nowrap">
                {item.formattedTime}
              </span>,
              <span className="font-medium">{item.actorName}</span>,
              badgeTone ? (
                <StatusBadge tone={badgeTone}>{item.actionInfo.label}</StatusBadge>
              ) : (
                <Badge
                  variant={item.actionInfo.variant}
                  className="max-w-full text-xs whitespace-normal"
                >
                  {item.actionInfo.label}
                </Badge>
              ),
              item.targetTeam ? (
                <button
                  type="button"
                  onClick={() => navigate("teams", item.targetTeam!.id)}
                  className="rounded text-left font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.targetTeam.name}
                </button>
              ) : item.targetUser ? (
                <button
                  type="button"
                  onClick={() => navigate("users", item.targetUser!.id)}
                  className="rounded text-left font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.targetUser.displayName}
                </button>
              ) : (
                <span>{item.targetLabel || "—"}</span>
              ),
              <span className="block text-xs text-text-secondary whitespace-pre-wrap md:min-w-44">
                {item.formattedDetail}
              </span>,
            ],
          };
        })}
      />

      <PaginationBar
        page={safePage}
        pageSize={LOGS_PAGE_SIZE}
        total={filtered.length}
        onPageChange={setPage}
      />
    </div>
  );
}
