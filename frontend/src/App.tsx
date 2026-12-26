import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_LOCALE,
  type AppLocale,
  type AuthResponse,
  type ChangePasswordRequest,
  type ThemeMode,
  type UpdateProfileRequest,
  type UpdateUserPreferencesRequest,
  type UserDto,
  type WorkspaceSummaryDto,
} from "@contracts/api";
import {
  Check,
  Languages,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Sun,
  UserPlus,
} from "lucide-react";
import { api } from "@/api/endpoints";
import {
  advanceAuthSessionGeneration,
  ApiError,
  getErrorMessage,
  isAbortError,
  setUnauthorizedHandler,
} from "@/api/client";
import {
  I18nProvider,
  translate,
  useI18n,
} from "@/lib/i18n";
import {
  extractUserPreferences,
  writeStoredWorkspacePreferences,
  type SyncedUserPreferences,
} from "@/lib/preferences";
import { truncateUtf16Safe } from "@/lib/taskMeta";
import {
  getNextThemeMode,
  ThemeProvider,
  useTheme,
} from "@/lib/theme";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AuthView } from "@/components/auth/AuthView";
import { McpAuthorization } from "@/components/auth/McpAuthorization";
import { useInviteLink } from "@/components/auth/useInviteLink";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { SiteContext, SiteNotice, TeamUsage, type SiteAccess } from "@/components/admin/SiteAccess";
import {
  ensureHistoryIndex,
  getHistoryIndex,
  isAdminPath,
  isUnmodifiedPrimaryClick,
  pushHistoryState,
  replaceHistoryState,
  SHEET_FROM_LIST_KEY,
  SHEET_LIST_PATH_KEY,
  syncHistoryIndex,
  withHistoryIndex,
} from "@/components/admin/adminRoutes";

const AdminPage = lazy(() => import("@/components/admin/AdminPage"));

const LAST_WORKSPACE_KEY = "nexttodo_workspace_id";

type PrefKey = keyof SyncedUserPreferences;
type PrefEditSeqMap = Record<PrefKey, number>;

const SYNCED_PREF_KEYS: readonly PrefKey[] = [
  "locale",
  "themeMode",
  "themePalette",
  "liquidGlassEnabled",
  "taskDetailsPlacement",
  "taskDetailsWidth",
  "listDensity",
  "defaultView",
];

function createZeroPrefEditSeqs(): PrefEditSeqMap {
  return {
    locale: 0,
    themeMode: 0,
    themePalette: 0,
    liquidGlassEnabled: 0,
    taskDetailsPlacement: 0,
    taskDetailsWidth: 0,
    listDensity: 0,
    defaultView: 0,
  };
}

function assignPrefField<K extends keyof SyncedUserPreferences>(
  target: Partial<SyncedUserPreferences>,
  key: K,
  value: SyncedUserPreferences[K],
): void {
  target[key] = value;
}

function stripSheetOriginState(state: unknown): Record<string, unknown> | null {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    return null;
  }
  const next = { ...(state as Record<string, unknown>) };
  delete next[SHEET_FROM_LIST_KEY];
  delete next[SHEET_LIST_PATH_KEY];
  return next;
}

function readStoredWorkspaceId(): string | null {
  try {
    return window.localStorage.getItem(LAST_WORKSPACE_KEY);
  } catch {
    return null;
  }
}

function writeStoredWorkspaceId(id: string): void {
  try {
    window.localStorage.setItem(LAST_WORKSPACE_KEY, id);
  } catch {
    // ignore storage errors
  }
}

function clearStoredWorkspaceId(): void {
  try {
    window.localStorage.removeItem(LAST_WORKSPACE_KEY);
  } catch {
    // ignore storage errors
  }
}

function formatPreferencesSaveErrorDescription(
  err: unknown,
  toastLocale: AppLocale,
  isLocaleOnly: boolean,
): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "NETWORK_ERROR":
        return translate(toastLocale, "language.saveErrorNetwork");
      case "VALIDATION_ERROR":
        return translate(
          toastLocale,
          isLocaleOnly
            ? "language.saveErrorValidation"
            : "settings.preferencesSaveErrorValidation",
        );
      case "CSRF_HEADER_MISSING":
        return translate(toastLocale, "language.saveErrorCsrf");
      default:
        return translate(
          toastLocale,
          isLocaleOnly
            ? "language.saveErrorGeneric"
            : "settings.preferencesSaveErrorGeneric",
        );
    }
  }
  return translate(
    toastLocale,
    isLocaleOnly
      ? "language.saveErrorGeneric"
      : "settings.preferencesSaveErrorGeneric",
  );
}

function formatLogoutErrorDescription(
  err: unknown,
  toastLocale: AppLocale,
): string {
  if (err instanceof ApiError) {
    if (err.code === "NETWORK_ERROR") {
      return translate(toastLocale, "language.saveErrorNetwork");
    }
    if (err.code === "CSRF_HEADER_MISSING") {
      return translate(toastLocale, "language.saveErrorCsrf");
    }
    if ((err.code.startsWith("HTTP_") || err.status >= 500) && err.status > 0) {
      return translate(toastLocale, "http.requestFailedStatus", {
        status: err.status,
      });
    }
  }
  return translate(toastLocale, "toast.logoutFailedDesc");
}

function AppLoadingScreen() {
  const { t } = useI18n();
  return (
    <div
      role="status"
      data-glass-canvas="root"
      className="flex min-h-screen flex-col items-center justify-center bg-background text-text-secondary"
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[var(--shadow-sm)]">
        <Check className="h-5 w-5 stroke-[2.75]" aria-hidden="true" />
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
        {t("app.loading")}
      </div>
    </div>
  );
}

function AppContent() {
  const { locale, setLocale, t } = useI18n();
  const { theme, setTheme, setPalette, setLiquidGlass, hydrateTheme } = useTheme();
  const { pushToast } = useToast();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [user, setUser] = useState<UserDto | null>(null);
  const [site, setSite] = useState<SiteAccess>({});
  const [workspaces, setWorkspaces] = useState<WorkspaceSummaryDto[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    null,
  );
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [creatingStarter, setCreatingStarter] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [joiningStarter, setJoiningStarter] = useState(false);
  const [locationState, setLocationState] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  }));

  const isMountedRef = useRef(true);
  const authSessionGenRef = useRef(0);
  const userRef = useRef<UserDto | null>(null);
  userRef.current = user;
  const localeRef = useRef<AppLocale>(locale);
  localeRef.current = locale;
  const themeModeRef = useRef<ThemeMode>(theme);
  themeModeRef.current = theme;
  const loggingOutRef = useRef(false);
  const confirmedPrefsRef = useRef<SyncedUserPreferences | null>(null);
  const desiredPrefsRef = useRef<SyncedUserPreferences | null>(null);
  const dirtyPrefKeysRef = useRef<Set<PrefKey>>(new Set());
  const prefEditSeqRef = useRef<PrefEditSeqMap>(createZeroPrefEditSeqs());
  const profileFieldSeqRef = useRef({ username: 0, displayName: 0, avatarColor: 0 });
  const profileConfirmedSeqRef = useRef({ username: 0, displayName: 0, avatarColor: 0 });
  const prefSyncInFlightRef = useRef(false);
  const prefSyncLoopGenRef = useRef<number | null>(null);
  const prefAbortControllerRef = useRef<AbortController | null>(null);
  const inFlightAccountCookieWritesRef = useRef<Set<Promise<unknown>>>(
    new Set(),
  );
  const workspacesRef = useRef<WorkspaceSummaryDto[]>([]);
  workspacesRef.current = workspaces;
  const activeWorkspaceIdRef = useRef<string | null>(null);
  activeWorkspaceIdRef.current = activeWorkspaceId;
  const silentRefreshSeqRef = useRef(0);
  const workspaceStateEpochRef = useRef(0);
  const currentLocationRef = useRef<{
    pathname: string;
    search: string;
    hash: string;
    fullPath: string;
    historyIdx: number;
  }>({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    fullPath: `${window.location.pathname}${window.location.search}${window.location.hash}`,
    historyIdx: getHistoryIndex(window.history.state) ?? 0,
  });
  const popstateGuardRef = useRef<((proceed: () => void) => boolean) | null>(null);
  const pendingHistoryRestoreRef = useRef<{
    expectedIdx: number | null;
    expectedUrl: string;
  } | null>(null);
  const bypassGuardOnceRef = useRef(false);

  const registerPopstateGuard = useCallback(
    (guard: ((proceed: () => void) => boolean) | null) => {
      popstateGuardRef.current = guard;
    },
    [],
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      advanceAuthSessionGeneration();
      silentRefreshSeqRef.current += 1;
      prefAbortControllerRef.current?.abort();
      prefAbortControllerRef.current = null;
    };
  }, []);

  const navigatePath = useCallback(
    (path: string, replace = false, extraState?: Record<string, unknown>) => {
      pendingHistoryRestoreRef.current = null;
      bypassGuardOnceRef.current = false;

      const target = new URL(path, window.location.origin);
      const nextPathname = target.pathname;
      const nextSearch = target.search;
      const nextHash = target.hash;
      const nextUrl = `${nextPathname}${nextSearch}${nextHash}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      let nextIdx: number;
      if (nextUrl !== currentUrl) {
        if (replace) {
          const baseState =
            extraState !== undefined
              ? extraState
              : stripSheetOriginState(window.history.state);
          nextIdx = replaceHistoryState(baseState, nextUrl);
        } else {
          nextIdx = pushHistoryState(extraState ?? null, nextUrl);
        }
      } else if (extraState !== undefined) {
        nextIdx = replaceHistoryState(extraState, nextUrl);
      } else {
        nextIdx = ensureHistoryIndex();
      }
      currentLocationRef.current = {
        pathname: nextPathname,
        search: nextSearch,
        hash: nextHash,
        fullPath: nextUrl,
        historyIdx: nextIdx,
      };
      setLocationState((prevLoc) =>
        prevLoc.pathname === nextPathname &&
        prevLoc.search === nextSearch &&
        prevLoc.hash === nextHash
          ? prevLoc
          : { pathname: nextPathname, search: nextSearch, hash: nextHash },
      );
    },
    [],
  );

  useEffect(() => {
    const initialIdx = ensureHistoryIndex();
    const initialFullPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    currentLocationRef.current = {
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash,
      fullPath: initialFullPath,
      historyIdx: initialIdx,
    };

    const handlePopstate = () => {
      const targetPathname = window.location.pathname;
      const targetSearch = window.location.search;
      const targetHash = window.location.hash;
      const targetFullPath = `${targetPathname}${targetSearch}${targetHash}`;
      const targetIdx = getHistoryIndex(window.history.state);

      const pendingRestore = pendingHistoryRestoreRef.current;
      if (pendingRestore) {
        pendingHistoryRestoreRef.current = null;
        const matchesRestore =
          pendingRestore.expectedUrl === targetFullPath &&
          (pendingRestore.expectedIdx === null ||
            targetIdx === pendingRestore.expectedIdx);
        if (matchesRestore) {
          const restoredIdx =
            targetIdx ?? pendingRestore.expectedIdx ?? ensureHistoryIndex();
          syncHistoryIndex(restoredIdx);
          currentLocationRef.current = {
            pathname: targetPathname,
            search: targetSearch,
            hash: targetHash,
            fullPath: targetFullPath,
            historyIdx: restoredIdx,
          };
          setLocationState((prevLoc) =>
            prevLoc.pathname === targetPathname &&
            prevLoc.search === targetSearch &&
            prevLoc.hash === targetHash
              ? prevLoc
              : {
                  pathname: targetPathname,
                  search: targetSearch,
                  hash: targetHash,
                },
          );
          return;
        }
      }

      const prev = currentLocationRef.current;
      const bypass = bypassGuardOnceRef.current;
      bypassGuardOnceRef.current = false;

      const routeChanged =
        targetPathname !== prev.pathname || targetSearch !== prev.search;
      const guard = popstateGuardRef.current;

      if (!bypass && routeChanged && guard) {
        const delta = targetIdx !== null ? prev.historyIdx - targetIdx : 0;
        const proceed = () => {
          if (delta !== 0) {
            bypassGuardOnceRef.current = true;
            window.history.go(-delta);
          } else {
            navigatePath(targetFullPath);
          }
        };

        if (guard(proceed)) {
          if (delta !== 0) {
            pendingHistoryRestoreRef.current = {
              expectedIdx: prev.historyIdx,
              expectedUrl: prev.fullPath,
            };
            window.history.go(delta);
          } else {
            window.history.pushState(
              withHistoryIndex(null, prev.historyIdx),
              "",
              prev.fullPath,
            );
            syncHistoryIndex(prev.historyIdx);
          }
          setLocationState((prevLoc) =>
            prevLoc.pathname === prev.pathname &&
            prevLoc.search === prev.search &&
            prevLoc.hash === prev.hash
              ? prevLoc
              : {
                  pathname: prev.pathname,
                  search: prev.search,
                  hash: prev.hash,
                },
          );
          return;
        }
      }

      const resolvedIdx = targetIdx ?? ensureHistoryIndex();
      syncHistoryIndex(resolvedIdx);
      currentLocationRef.current = {
        pathname: targetPathname,
        search: targetSearch,
        hash: targetHash,
        fullPath: targetFullPath,
        historyIdx: resolvedIdx,
      };
      setLocationState((prevLoc) =>
        prevLoc.pathname === targetPathname &&
        prevLoc.search === targetSearch &&
        prevLoc.hash === targetHash
          ? prevLoc
          : {
              pathname: targetPathname,
              search: targetSearch,
              hash: targetHash,
            },
      );
    };

    window.addEventListener("popstate", handlePopstate);
    return () => window.removeEventListener("popstate", handlePopstate);
  }, [navigatePath]);

  const waitForPendingAccountCookieWrites = useCallback(async () => {
    while (inFlightAccountCookieWritesRef.current.size > 0) {
      await Promise.allSettled([...inFlightAccountCookieWritesRef.current]);
    }
  }, []);

  const applyLocalPreferences = useCallback(
    (patch: UpdateUserPreferencesRequest) => {
      if (patch.locale !== undefined && patch.locale !== localeRef.current) {
        localeRef.current = patch.locale;
        setLocale(patch.locale);
      }
      if (patch.themeMode !== undefined) {
        themeModeRef.current = patch.themeMode;
        setTheme(patch.themeMode);
      }
      if (patch.themePalette !== undefined) {
        setPalette(patch.themePalette);
      }
      if (patch.liquidGlassEnabled !== undefined) {
        setLiquidGlass(patch.liquidGlassEnabled);
      }
      writeStoredWorkspacePreferences(patch);
    },
    [setLocale, setTheme, setPalette, setLiquidGlass],
  );

  const hasPendingDirtyPreferences = useCallback(() => {
    const confirmed = confirmedPrefsRef.current;
    const desired = desiredPrefsRef.current;
    if (!confirmed || !desired) return false;
    for (const key of SYNCED_PREF_KEYS) {
      if (!dirtyPrefKeysRef.current.has(key)) continue;
      if (desired[key] === confirmed[key]) {
        dirtyPrefKeysRef.current.delete(key);
        continue;
      }
      return true;
    }
    return false;
  }, []);

  const abortPendingPreferenceSync = useCallback(() => {
    authSessionGenRef.current = advanceAuthSessionGeneration();
    silentRefreshSeqRef.current += 1;
    workspaceStateEpochRef.current += 1;
    desiredPrefsRef.current = null;
    dirtyPrefKeysRef.current.clear();
    prefEditSeqRef.current = createZeroPrefEditSeqs();
    profileFieldSeqRef.current = { username: 0, displayName: 0, avatarColor: 0 };
    profileConfirmedSeqRef.current = { username: 0, displayName: 0, avatarColor: 0 };
    prefAbortControllerRef.current?.abort();
    prefAbortControllerRef.current = null;
    prefSyncInFlightRef.current = false;
    prefSyncLoopGenRef.current = null;
  }, []);

  const clearAuthSession = useCallback(
    (expired: boolean) => {
      abortPendingPreferenceSync();
      confirmedPrefsRef.current = null;
      userRef.current = null;
      setUser(null);
      setSite({});
      workspacesRef.current = [];
      setWorkspaces([]);
      activeWorkspaceIdRef.current = null;
      setActiveWorkspaceId(null);
      setInviteCodeInput("");
      setCreatingStarter(false);
      setJoiningStarter(false);
      setSessionExpired(expired);
    },
    [abortPendingPreferenceSync],
  );

  const applyAuth = useCallback(
    (auth: AuthResponse) => {
      abortPendingPreferenceSync();
      setInviteCodeInput("");
      setCreatingStarter(false);
      setJoiningStarter(false);
      const confirmed = extractUserPreferences(auth.user);
      confirmedPrefsRef.current = confirmed;
      desiredPrefsRef.current = { ...confirmed };

      const normalizedUser: UserDto = { ...auth.user, ...confirmed };
      userRef.current = normalizedUser;
      setUser(normalizedUser);
      const { adminRole, createLimit, createdCount, announcement, popup } = auth;
      setSite({ adminRole, createLimit, createdCount, announcement, popup });
      workspacesRef.current = auth.workspaces;
      setWorkspaces(auth.workspaces);
      setSessionExpired(false);

      localeRef.current = confirmed.locale;
      setLocale(confirmed.locale);
      themeModeRef.current = confirmed.themeMode;
      hydrateTheme(
        confirmed.themeMode,
        confirmed.themePalette,
        confirmed.liquidGlassEnabled,
      );
      writeStoredWorkspacePreferences(confirmed);

      const storedId = readStoredWorkspaceId();
      const matched = auth.workspaces.find((w) => w.id === storedId);
      const chosen = matched ?? auth.workspaces[0] ?? null;
      activeWorkspaceIdRef.current = chosen ? chosen.id : null;
      setActiveWorkspaceId(chosen ? chosen.id : null);
      if (chosen) {
        writeStoredWorkspaceId(chosen.id);
      } else {
        clearStoredWorkspaceId();
      }
    },
    [abortPendingPreferenceSync, setLocale, hydrateTheme],
  );

  const refreshMeSilently = useCallback(async () => {
    if (!userRef.current || loggingOutRef.current) return;
    const sessionGen = authSessionGenRef.current;
    const expectedUserId = userRef.current.id;
    const seq = ++silentRefreshSeqRef.current;
    const wsEpoch = workspaceStateEpochRef.current;
    try {
      const me = await api.auth.me();
      if (
        !isMountedRef.current ||
        loggingOutRef.current ||
        authSessionGenRef.current !== sessionGen ||
        silentRefreshSeqRef.current !== seq ||
        userRef.current?.id !== expectedUserId
      ) {
        return;
      }
      if (me.user.id !== expectedUserId) {
        applyAuth(me);
        return;
      }
      const workspacesStale = workspaceStateEpochRef.current !== wsEpoch;
      const { adminRole, createLimit, createdCount, announcement, popup } = me;
      setSite((current) => ({
        adminRole,
        createLimit,
        createdCount: workspacesStale ? current.createdCount : createdCount,
        announcement,
        popup,
      }));
      if (workspacesStale) {
        return;
      }
      workspacesRef.current = me.workspaces;
      setWorkspaces(me.workspaces);
      const currentId = activeWorkspaceIdRef.current;
      if (me.workspaces.length === 0) {
        activeWorkspaceIdRef.current = null;
        setActiveWorkspaceId(null);
        clearStoredWorkspaceId();
      } else if (!currentId || !me.workspaces.some((w) => w.id === currentId)) {
        const storedId = readStoredWorkspaceId();
        const chosen =
          me.workspaces.find((w) => w.id === storedId) ?? me.workspaces[0];
        activeWorkspaceIdRef.current = chosen.id;
        setActiveWorkspaceId(chosen.id);
        writeStoredWorkspaceId(chosen.id);
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        isMountedRef.current &&
        !loggingOutRef.current &&
        authSessionGenRef.current === sessionGen &&
        silentRefreshSeqRef.current === seq &&
        userRef.current?.id === expectedUserId
      ) {
        clearAuthSession(true);
      }
      // Keep current workspace state on other transient refresh failures
    }
  }, [applyAuth, clearAuthSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (!isMountedRef.current || loggingOutRef.current) {
        return;
      }
      clearAuthSession(true);
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuthSession]);

  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      try {
        const me = await api.auth.me();
        if (mounted) {
          applyAuth(me);
        }
      } catch {
        // Not signed in yet
      } finally {
        if (mounted) {
          setBootstrapping(false);
        }
      }
    };
    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [applyAuth]);

  const flushPreferenceSync = useCallback(async () => {
    if (
      !userRef.current ||
      loggingOutRef.current ||
      !confirmedPrefsRef.current ||
      !desiredPrefsRef.current
    ) {
      return;
    }

    if (
      prefSyncInFlightRef.current &&
      prefSyncLoopGenRef.current === authSessionGenRef.current
    ) {
      return;
    }

    const sessionGen = authSessionGenRef.current;
    const expectedUserId = userRef.current.id;
    prefSyncInFlightRef.current = true;
    prefSyncLoopGenRef.current = sessionGen;
    let activeController: AbortController | null = null;

    try {
      while (
        isMountedRef.current &&
        authSessionGenRef.current === sessionGen &&
        !loggingOutRef.current &&
        confirmedPrefsRef.current !== null &&
        desiredPrefsRef.current !== null
      ) {
        const delta: UpdateUserPreferencesRequest = {};
        const sentSeqs: Partial<PrefEditSeqMap> = {};
        for (const key of SYNCED_PREF_KEYS) {
          if (!dirtyPrefKeysRef.current.has(key)) continue;
          const desiredVal = desiredPrefsRef.current[key];
          const confirmedVal = confirmedPrefsRef.current[key];
          if (desiredVal === confirmedVal) {
            dirtyPrefKeysRef.current.delete(key);
            continue;
          }
          assignPrefField(delta, key, desiredVal);
          sentSeqs[key] = prefEditSeqRef.current[key];
        }
        const deltaKeys = Object.keys(delta) as PrefKey[];
        if (deltaKeys.length === 0) {
          break;
        }

        const controller = new AbortController();
        activeController = controller;
        prefAbortControllerRef.current = controller;

        try {
          const updatedUser = await api.auth.updatePreferences(delta, {
            signal: controller.signal,
            skipAuthExpired: true,
          });

          if (
            !isMountedRef.current ||
            authSessionGenRef.current !== sessionGen ||
            userRef.current?.id !== expectedUserId ||
            desiredPrefsRef.current === null
          ) {
            break;
          }

          const confirmed = extractUserPreferences(updatedUser);
          confirmedPrefsRef.current = confirmed;

          const serverAdoptPatch: UpdateUserPreferencesRequest = {};
          for (const key of SYNCED_PREF_KEYS) {
            const wasSent = Object.prototype.hasOwnProperty.call(sentSeqs, key);
            const isDirty = dirtyPrefKeysRef.current.has(key);
            const currentSeq = prefEditSeqRef.current[key];

            if (wasSent) {
              if (currentSeq === sentSeqs[key]) {
                // Sent field was not edited again while in flight: mark clean & adopt confirmed value
                dirtyPrefKeysRef.current.delete(key);
                const serverValue = confirmed[key];
                const prevDesired = desiredPrefsRef.current[key];
                assignPrefField(desiredPrefsRef.current, key, serverValue);
                if (serverValue !== prevDesired) {
                  assignPrefField(serverAdoptPatch, key, serverValue);
                }
              } else if (desiredPrefsRef.current[key] === confirmed[key]) {
                dirtyPrefKeysRef.current.delete(key);
              }
            } else if (!isDirty) {
              // Unedited field: adopt latest confirmed server value (e.g. saved on another device)
              const serverValue = confirmed[key];
              const prevDesired = desiredPrefsRef.current[key];
              assignPrefField(desiredPrefsRef.current, key, serverValue);
              if (serverValue !== prevDesired) {
                assignPrefField(serverAdoptPatch, key, serverValue);
              }
            } else if (desiredPrefsRef.current[key] === confirmed[key]) {
              dirtyPrefKeysRef.current.delete(key);
            }
          }

          if (Object.keys(serverAdoptPatch).length > 0) {
            applyLocalPreferences(serverAdoptPatch);
          }

          // Merge confirmed and pending preferences onto the existing user.
          const nextPrefs: SyncedUserPreferences = {
            ...desiredPrefsRef.current,
          };
          if (userRef.current && userRef.current.id === expectedUserId) {
            userRef.current = {
              ...userRef.current,
              ...nextPrefs,
            };
          }
          setUser((prev) =>
            prev && prev.id === expectedUserId ? { ...prev, ...nextPrefs } : prev,
          );
        } catch (err) {
          if (
            !isMountedRef.current ||
            isAbortError(err) ||
            authSessionGenRef.current !== sessionGen
          ) {
            break;
          }

          if (err instanceof ApiError && err.status === 401) {
            if (
              authSessionGenRef.current === sessionGen &&
              userRef.current?.id === expectedUserId &&
              !loggingOutRef.current
            ) {
              clearAuthSession(true);
            }
            break;
          }

          const confirmed = confirmedPrefsRef.current;
          const desired = desiredPrefsRef.current;
          if (!confirmed || !desired) {
            break;
          }

          const rollbackPatch: UpdateUserPreferencesRequest = {};
          for (const key of deltaKeys) {
            if (prefEditSeqRef.current[key] === sentSeqs[key]) {
              dirtyPrefKeysRef.current.delete(key);
              const confirmedValue = confirmed[key];
              assignPrefField(desired, key, confirmedValue);
              assignPrefField(rollbackPatch, key, confirmedValue);
            }
          }

          const rolledBackKeys = Object.keys(rollbackPatch) as PrefKey[];

          if (rolledBackKeys.length > 0) {
            applyLocalPreferences(rollbackPatch);
            if (userRef.current && userRef.current.id === expectedUserId) {
              userRef.current = {
                ...userRef.current,
                ...rollbackPatch,
              };
            }
            setUser((prev) =>
              prev && prev.id === expectedUserId
                ? { ...prev, ...rollbackPatch }
                : prev,
            );

            const toastLocale = desired.locale ?? DEFAULT_LOCALE;
            const isLocaleOnly =
              rolledBackKeys.length === 1 && rollbackPatch.locale !== undefined;
            pushToast({
              title: translate(
                toastLocale,
                isLocaleOnly
                  ? "language.saveError"
                  : "settings.preferencesSaveError",
              ),
              description: formatPreferencesSaveErrorDescription(
                err,
                toastLocale,
                isLocaleOnly,
              ),
              tone: "error",
            });
          }

          if (hasPendingDirtyPreferences()) {
            continue;
          }
          break;
        }
      }
    } finally {
      if (
        activeController &&
        prefAbortControllerRef.current === activeController
      ) {
        prefAbortControllerRef.current = null;
      }
      if (prefSyncLoopGenRef.current === sessionGen) {
        prefSyncInFlightRef.current = false;
        prefSyncLoopGenRef.current = null;
      }
    }
  }, [
    applyLocalPreferences,
    clearAuthSession,
    hasPendingDirtyPreferences,
    pushToast,
  ]);

  const handleUpdatePreferences = useCallback(
    (patch: UpdateUserPreferencesRequest): boolean => {
      if (!userRef.current || loggingOutRef.current) {
        return false;
      }

      const currentConfirmed =
        confirmedPrefsRef.current ?? extractUserPreferences(userRef.current);
      if (!confirmedPrefsRef.current) {
        confirmedPrefsRef.current = currentConfirmed;
      }
      const currentDesired = desiredPrefsRef.current ?? { ...currentConfirmed };
      const sanitizedPatch: UpdateUserPreferencesRequest = {};

      for (const key of SYNCED_PREF_KEYS) {
        const nextValue = patch[key];
        if (nextValue !== undefined) {
          assignPrefField(sanitizedPatch, key, nextValue);
          assignPrefField(currentDesired, key, nextValue);
          dirtyPrefKeysRef.current.add(key);
          prefEditSeqRef.current[key] += 1;
        }
      }

      if (Object.keys(sanitizedPatch).length === 0) {
        return false;
      }

      desiredPrefsRef.current = currentDesired;
      applyLocalPreferences(sanitizedPatch);

      const expectedUserId = userRef.current.id;
      userRef.current = {
        ...userRef.current,
        ...sanitizedPatch,
      };
      setUser((prev) =>
        prev && prev.id === expectedUserId
          ? { ...prev, ...sanitizedPatch }
          : prev,
      );

      void flushPreferenceSync();
      return true;
    },
    [applyLocalPreferences, flushPreferenceSync],
  );

  const handleChangeLocale = useCallback(
    (nextLocale: AppLocale) => {
      handleUpdatePreferences({ locale: nextLocale });
    },
    [handleUpdatePreferences],
  );

  const handleToggleLocale = useCallback(() => {
    const next: AppLocale = localeRef.current === "zh-CN" ? "en" : "zh-CN";
    handleUpdatePreferences({ locale: next });
  }, [handleUpdatePreferences]);

  const handleCycleTheme = useCallback(() => {
    const nextMode = getNextThemeMode(themeModeRef.current);
    handleUpdatePreferences({ themeMode: nextMode });
  }, [handleUpdatePreferences]);

  const handleToggleLiquidGlass = useCallback(() => {
    const enabled = desiredPrefsRef.current?.liquidGlassEnabled
      ?? userRef.current?.liquidGlassEnabled;
    handleUpdatePreferences({ liquidGlassEnabled: !enabled });
  }, [handleUpdatePreferences]);

  const handleUserUpdated = useCallback((updatedUser: UserDto) => {
    // Merge ONLY profile fields onto existing user; never touch confirmedPrefsRef / desiredPrefsRef
    const profilePatch = {
      username: updatedUser.username,
      displayName: updatedUser.displayName,
      avatarColor: updatedUser.avatarColor,
    };
    if (userRef.current && userRef.current.id === updatedUser.id) {
      userRef.current = {
        ...userRef.current,
        ...profilePatch,
      };
    }
    setUser((prev) =>
      prev && prev.id === updatedUser.id ? { ...prev, ...profilePatch } : prev,
    );
  }, []);

  const handleUpdateProfile = useCallback(
    async (patch: UpdateProfileRequest): Promise<UserDto> => {
      if (loggingOutRef.current || !userRef.current) {
        throw new DOMException("Session is no longer active", "AbortError");
      }

      const sessionGen = authSessionGenRef.current;
      const expectedUserId = userRef.current.id;
      const sentUsernameSeq =
        patch.username !== undefined ? ++profileFieldSeqRef.current.username : null;
      const sentDisplayNameSeq =
        patch.displayName !== undefined
          ? ++profileFieldSeqRef.current.displayName
          : null;
      const sentAvatarColorSeq =
        patch.avatarColor !== undefined
          ? ++profileFieldSeqRef.current.avatarColor
          : null;

      let finishTrackedWrite!: () => void;
      const trackedWrite = new Promise<void>((resolve) => {
        finishTrackedWrite = resolve;
      });
      inFlightAccountCookieWritesRef.current.add(trackedWrite);

      try {
        const updatedUser = await api.auth.updateProfile(patch, {
          skipAuthExpired: true,
        });
        if (
          !isMountedRef.current ||
          authSessionGenRef.current !== sessionGen ||
          userRef.current?.id !== expectedUserId
        ) {
          throw new DOMException("Stale profile update ignored", "AbortError");
        }

        const profilePatch: Partial<Pick<UserDto, keyof UpdateProfileRequest>> =
          {};
        if (
          sentUsernameSeq !== null &&
          sentUsernameSeq > profileConfirmedSeqRef.current.username
        ) {
          profileConfirmedSeqRef.current.username = sentUsernameSeq;
          profilePatch.username = updatedUser.username;
        }
        if (
          sentDisplayNameSeq !== null &&
          sentDisplayNameSeq > profileConfirmedSeqRef.current.displayName
        ) {
          profileConfirmedSeqRef.current.displayName = sentDisplayNameSeq;
          profilePatch.displayName = updatedUser.displayName;
        }
        if (
          sentAvatarColorSeq !== null &&
          sentAvatarColorSeq > profileConfirmedSeqRef.current.avatarColor
        ) {
          profileConfirmedSeqRef.current.avatarColor = sentAvatarColorSeq;
          profilePatch.avatarColor = updatedUser.avatarColor;
        }

        const nextUser: UserDto = {
          ...userRef.current,
          ...profilePatch,
        };
        userRef.current = nextUser;
        setUser((prev) =>
          prev && prev.id === expectedUserId
            ? { ...prev, ...profilePatch }
            : prev,
        );
        return nextUser;
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 401 &&
          isMountedRef.current &&
          authSessionGenRef.current === sessionGen &&
          userRef.current?.id === expectedUserId &&
          !loggingOutRef.current
        ) {
          clearAuthSession(true);
        }
        throw err;
      } finally {
        inFlightAccountCookieWritesRef.current.delete(trackedWrite);
        finishTrackedWrite();
      }
    },
    [clearAuthSession],
  );

  const handleChangePassword = useCallback(
    async (body: ChangePasswordRequest): Promise<void> => {
      if (loggingOutRef.current || !userRef.current) {
        throw new DOMException("Session is no longer active", "AbortError");
      }

      const sessionGen = authSessionGenRef.current;
      const expectedUserId = userRef.current.id;

      let finishTrackedWrite!: () => void;
      const trackedWrite = new Promise<void>((resolve) => {
        finishTrackedWrite = resolve;
      });
      inFlightAccountCookieWritesRef.current.add(trackedWrite);

      try {
        await api.auth.changePassword(body, {
          skipAuthExpired: true,
        });
        if (
          !isMountedRef.current ||
          authSessionGenRef.current !== sessionGen ||
          userRef.current?.id !== expectedUserId
        ) {
          throw new DOMException("Stale password update ignored", "AbortError");
        }
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 401 &&
          isMountedRef.current &&
          authSessionGenRef.current === sessionGen &&
          userRef.current?.id === expectedUserId &&
          !loggingOutRef.current
        ) {
          clearAuthSession(true);
        }
        throw err;
      } finally {
        inFlightAccountCookieWritesRef.current.delete(trackedWrite);
        finishTrackedWrite();
      }
    },
    [clearAuthSession],
  );

  const handleSelectWorkspace = useCallback((id: string) => {
    setActiveWorkspaceId(id);
    writeStoredWorkspaceId(id);
  }, []);

  const handleWorkspaceUpdated = useCallback((updated: WorkspaceSummaryDto) => {
    workspaceStateEpochRef.current += 1;
    const nextList = workspacesRef.current.map((w) =>
      w.id === updated.id ? updated : w,
    );
    workspacesRef.current = nextList;
    setWorkspaces(nextList);
  }, []);

  const handleWorkspaceCreatedOrJoined = useCallback(
    (ws: WorkspaceSummaryDto) => {
      workspaceStateEpochRef.current += 1;
      const exists = workspacesRef.current.some((item) => item.id === ws.id);
      const nextList = exists
        ? workspacesRef.current.map((item) => (item.id === ws.id ? ws : item))
        : [...workspacesRef.current, ws];
      workspacesRef.current = nextList;
      setWorkspaces(nextList);
      activeWorkspaceIdRef.current = ws.id;
      setActiveWorkspaceId(ws.id);
      writeStoredWorkspaceId(ws.id);
    },
    [],
  );

  const handleLeftWorkspace = useCallback((leftId: string) => {
    workspaceStateEpochRef.current += 1;
    const remaining = workspacesRef.current.filter((w) => w.id !== leftId);
    const next = remaining[0] ?? null;
    workspacesRef.current = remaining;
    setWorkspaces(remaining);
    activeWorkspaceIdRef.current = next ? next.id : null;
    setActiveWorkspaceId(next ? next.id : null);
    if (next) {
      writeStoredWorkspaceId(next.id);
    } else {
      clearStoredWorkspaceId();
    }
  }, []);

  const handleRefreshWorkspaces = useCallback(async () => {
    if (!userRef.current || loggingOutRef.current) return;
    const sessionGen = authSessionGenRef.current;
    const expectedUserId = userRef.current.id;
    const wsEpoch = ++workspaceStateEpochRef.current;
    try {
      const res = await api.workspaces.list();
      if (
        !isMountedRef.current ||
        loggingOutRef.current ||
        authSessionGenRef.current !== sessionGen ||
        userRef.current?.id !== expectedUserId ||
        workspaceStateEpochRef.current !== wsEpoch
      ) {
        return;
      }
      const nextList = res.items;
      workspacesRef.current = nextList;
      setWorkspaces(nextList);
      if (nextList.length === 0) {
        activeWorkspaceIdRef.current = null;
        setActiveWorkspaceId(null);
        clearStoredWorkspaceId();
        return;
      }
      const currentId = activeWorkspaceIdRef.current;
      if (!currentId || !nextList.some((w) => w.id === currentId)) {
        const fallbackId = nextList[0].id;
        activeWorkspaceIdRef.current = fallbackId;
        setActiveWorkspaceId(fallbackId);
        writeStoredWorkspaceId(fallbackId);
      }
    } catch {
      // keep existing workspace list on transient failure
    }
  }, []);

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setLoggingOut(true);

    const sessionGenAtLogout = authSessionGenRef.current;

    try {
      // Wait for any in-flight profile/password cookie-writing requests to finish
      // so their Set-Cookie arrives strictly BEFORE /api/auth/logout clears the cookie.
      await waitForPendingAccountCookieWrites();
      if (!isMountedRef.current) return;

      await api.auth.logout();
      if (!isMountedRef.current) return;
      clearAuthSession(false);
    } catch (err) {
      if (!isMountedRef.current) return;
      if (err instanceof ApiError && err.status === 401) {
        clearAuthSession(false);
        return;
      }

      // Logout failed (cookie may still be live on server): keep user signed in
      // and allow any in-flight preferences PATCH to complete naturally without calling /auth/me.
      const toastLocale = localeRef.current;
      pushToast({
        title: translate(toastLocale, "toast.logoutFailed"),
        description: formatLogoutErrorDescription(err, toastLocale),
        tone: "error",
      });

      loggingOutRef.current = false;
      setLoggingOut(false);

      // If an earlier PATCH finished while logout was in flight and newer desired preferences
      // are still waiting, resume syncing them now that loggingOutRef is false.
      if (
        authSessionGenRef.current === sessionGenAtLogout &&
        !prefSyncInFlightRef.current &&
        hasPendingDirtyPreferences()
      ) {
        void flushPreferenceSync();
      }
      return;
    } finally {
      loggingOutRef.current = false;
      if (isMountedRef.current) {
        setLoggingOut(false);
      }
    }
  }, [
    clearAuthSession,
    flushPreferenceSync,
    hasPendingDirtyPreferences,
    pushToast,
    waitForPendingAccountCookieWrites,
  ]);

  const handleCreateStarterWorkspace = async () => {
    if (!userRef.current || loggingOutRef.current || creatingStarter) return;
    const sessionGen = authSessionGenRef.current;
    const expectedUserId = userRef.current.id;
    setCreatingStarter(true);
    try {
      const trimmedDisplayName = user?.displayName?.trim();
      const rawStarterName = trimmedDisplayName
        ? t("app.starterWorkspaceNamed", { name: trimmedDisplayName })
        : t("app.starterWorkspaceDefault");
      const starterName =
        truncateUtf16Safe(rawStarterName, 100) ||
        t("app.starterWorkspaceDefault");
      const created = await api.workspaces.create({
        name: starterName,
      });
      if (
        !isMountedRef.current ||
        loggingOutRef.current ||
        authSessionGenRef.current !== sessionGen ||
        userRef.current?.id !== expectedUserId
      ) {
        return;
      }
      teamCreated(created.id);
      handleWorkspaceCreatedOrJoined(created);
    } catch (err) {
      if (
        !isMountedRef.current ||
        loggingOutRef.current ||
        authSessionGenRef.current !== sessionGen ||
        userRef.current?.id !== expectedUserId
      ) {
        return;
      }
      pushToast({
        title: t("app.createWorkspaceError"),
        description: getErrorMessage(err),
        tone: "error",
      });
    } finally {
      if (
        isMountedRef.current &&
        authSessionGenRef.current === sessionGen &&
        userRef.current?.id === expectedUserId
      ) {
        setCreatingStarter(false);
      }
    }
  };

  const handleJoinStarterWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    const code = inviteCodeInput.trim().toUpperCase();
    if (
      !userRef.current ||
      loggingOutRef.current ||
      code.length < 4 ||
      joiningStarter
    ) {
      return;
    }
    const sessionGen = authSessionGenRef.current;
    const expectedUserId = userRef.current.id;
    setJoiningStarter(true);
    try {
      const joined = await api.workspaces.join({ inviteCode: code });
      if (
        !isMountedRef.current ||
        loggingOutRef.current ||
        authSessionGenRef.current !== sessionGen ||
        userRef.current?.id !== expectedUserId
      ) {
        return;
      }
      setInviteCodeInput("");
      handleWorkspaceCreatedOrJoined(joined);
      pushToast({
        title: t("app.joinedWorkspace", { name: joined.name }),
        tone: "success",
      });
    } catch (err) {
      if (
        !isMountedRef.current ||
        loggingOutRef.current ||
        authSessionGenRef.current !== sessionGen ||
        userRef.current?.id !== expectedUserId
      ) {
        return;
      }
      pushToast({
        title: t("app.joinWorkspaceError"),
        description: getErrorMessage(err),
        tone: "error",
      });
    } finally {
      if (
        isMountedRef.current &&
        authSessionGenRef.current === sessionGen &&
        userRef.current?.id === expectedUserId
      ) {
        setJoiningStarter(false);
      }
    }
  };

  function teamCreated(workspaceId?: string) {
    workspaceStateEpochRef.current += 1;
    if (
      workspaceId &&
      workspacesRef.current.some((item) => item.id === workspaceId)
    ) {
      return;
    }
    setSite((current) => ({ ...current, createdCount: (current.createdCount ?? 0) + 1 }));
  }

  const admin = Boolean(site.adminRole && site.adminRole !== "none");
  const isInAdminRoute = Boolean(user && admin && isAdminPath(locationState.pathname));
  const wasInAdminRouteRef = useRef(false);

  useEffect(() => {
    const wasInAdmin = wasInAdminRouteRef.current;
    wasInAdminRouteRef.current = isInAdminRoute;
    if (wasInAdmin && !isInAdminRoute && user && !loggingOutRef.current) {
      void refreshMeSilently();
    }
  }, [isInAdminRoute, user, refreshMeSilently]);

  const authorizing = locationState.pathname === "/mcp/authorize";
  const invite = useInviteLink(
    authorizing ? "" : locationState.hash, navigatePath, bootstrapping ? undefined : user?.id ?? null,
    handleSelectWorkspace, handleWorkspaceCreatedOrJoined,
  );

  if (bootstrapping || invite.loading) {
    return <AppLoadingScreen />;
  }

  if (authorizing && window.self !== window.top) {
    return <p role="alert" className="p-4 text-danger-text">{t("mcp.oauth.invalid")}</p>;
  }

  if (invite.error || (user && invite.invitation)) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-4">
        <Card className="w-full max-w-sm gap-4 p-6">
          <UserPlus className="size-6 text-primary" />
          <h1 className="text-lg font-semibold wrap-anywhere">
            {invite.invitation ? t("invite.team", { name: invite.invitation.name }) : t("app.joinWorkspaceError")}
          </h1>
          {invite.error ? (
            <p role="alert" className="text-sm wrap-anywhere text-danger-text">{invite.error}</p>
          ) : (
            <p className="text-sm wrap-anywhere text-muted-foreground">{t("invite.confirm", { email: user?.email ?? "" })}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={invite.joining} onClick={invite.dismiss}>{t("common.cancel")}</Button>
            {invite.error ? (
              invite.retry && <Button onClick={invite.retry}>{t("common.retry")}</Button>
            ) : (
              <Button disabled={invite.joining} onClick={() => void invite.join()}>
                {invite.joining && <Loader2 className="size-4 animate-spin" />}
                {t("teamModal.joinTeam")}
              </Button>
            )}
          </div>
        </Card>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthView
        invitation={invite.invitation}
        onAuthenticated={applyAuth}
        beforeAuthenticate={waitForPendingAccountCookieWrites}
        sessionNotice={sessionExpired ? t("app.sessionExpired") : authorizing ? t("mcp.oauth.login") : null}
      />
    );
  }

  if (authorizing) {
    return (
      <McpAuthorization key={`${user.id}:${locationState.hash}`} hash={locationState.hash}
        user={user} workspaces={workspaces} onExit={() => navigatePath("/", true)} />
    );
  }

  if (isInAdminRoute) {
    return (
      <Suspense fallback={<AppLoadingScreen />}>
        <AdminPage
          key={user.id}
          user={user}
          workspaces={workspaces}
          pathname={locationState.pathname}
          search={locationState.search}
          onNavigatePath={navigatePath}
          onRegisterPopstateGuard={registerPopstateGuard}
          onSelectWorkspace={handleSelectWorkspace}
          onUpdatePreferences={handleUpdatePreferences}
          onLogout={() => void handleLogout()}
        />
      </Suspense>
    );
  }

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  if (!activeWorkspace) {
    const ThemeIcon =
      theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
    const themeLabel = t(`theme.${theme}`);
    const switchLocaleLabel =
      locale === "zh-CN" ? t("language.switchToEn") : t("language.switchToZh");

    return (
      <div
        data-glass-canvas="root"
        className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center"
      >
        <div className="absolute right-5 top-5 flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={loggingOut}
                onClick={handleToggleLocale}
                aria-label={switchLocaleLabel}
                className="text-text-secondary hover:text-foreground"
              >
                <Languages className="h-3.5 w-3.5" />
                <span>
                  {locale === "zh-CN"
                    ? t("language.shortZh")
                    : t("language.shortEn")}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{switchLocaleLabel}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                disabled={loggingOut}
                onClick={handleCycleTheme}
                aria-label={t("theme.switchAria", { theme: themeLabel })}
                className="text-text-secondary hover:text-foreground"
              >
                <ThemeIcon className="h-3.5 w-3.5" />
                <span>{themeLabel}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("theme.title", { theme: themeLabel })}</TooltipContent>
          </Tooltip>
        </div>

        <Card data-glass-surface="auth-card" className="w-full max-w-sm p-6">
          <SiteContext.Provider value={site}>
            <SiteNotice userId={user.id} />
          </SiteContext.Provider>
          {admin && (
            <a
              href="/admin"
              onClick={(event) => {
                if (isUnmodifiedPrimaryClick(event)) {
                  event.preventDefault();
                  navigatePath("/admin");
                }
              }}
              className="mb-3 block text-sm text-primary hover:underline"
            >
              {t("admin.title")}
            </a>
          )}
          <h1 className="text-base font-semibold text-foreground">
            {t("app.noWorkspacesTitle")}
          </h1>
          {site.createLimit !== 0 && <p className="mt-1.5 text-xs text-text-secondary">
            {t("app.noWorkspacesDesc")}
          </p>}
          <SiteContext.Provider value={site}><TeamUsage /></SiteContext.Provider>
          <Button
            type="button"
            disabled={creatingStarter || (site.createLimit !== undefined && site.createLimit >= 0 && (site.createdCount ?? 0) >= site.createLimit)}
            onClick={() => void handleCreateStarterWorkspace()}
            className="mt-4 w-full"
          >
            {creatingStarter ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {t("app.createWorkspace")}
          </Button>

          <form
            onSubmit={handleJoinStarterWorkspace}
            className="mt-4 border-t border-border pt-4 text-left"
          >
            <Label
              htmlFor="starter-invite-code"
              className="mb-1.5 block text-[11px]"
            >
              {t("app.joinByInviteCode")}
            </Label>
            <div className="flex gap-2">
              <Input
                id="starter-invite-code"
                type="text"
                value={inviteCodeInput}
                onChange={(e) =>
                  setInviteCodeInput(e.target.value.toUpperCase())
                }
                placeholder={t("app.enterInviteCode")}
                className="h-8 min-w-0 flex-1 px-2.5 font-mono text-xs uppercase tracking-wider placeholder:font-sans placeholder:normal-case placeholder:tracking-normal"
              />
              <Button
                type="submit"
                variant="outline"
                size="default"
                disabled={inviteCodeInput.trim().length < 4 || joiningStarter}
                className="shrink-0"
              >
                {joiningStarter ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                {t("app.join")}
              </Button>
            </div>
          </form>

          <div className="mt-4 border-t border-border pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
              className="text-muted-foreground hover:text-danger-text"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t("app.signOut")}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <SiteContext.Provider value={{ ...site, teamCreated, navigatePath }}>
    <WorkspaceShell
      key={`${user.id}:${activeWorkspace.id}`}
      user={user}
      workspaces={workspaces}
      activeWorkspace={activeWorkspace}
      onSelectWorkspace={handleSelectWorkspace}
      onWorkspaceUpdated={handleWorkspaceUpdated}
      onWorkspaceCreatedOrJoined={handleWorkspaceCreatedOrJoined}
      onLeftWorkspace={handleLeftWorkspace}
      onRefreshWorkspaces={handleRefreshWorkspaces}
      onChangeLocale={handleChangeLocale}
      onToggleLocale={handleToggleLocale}
      onUpdatePreferences={handleUpdatePreferences}
      onCycleTheme={handleCycleTheme}
      onToggleLiquidGlass={handleToggleLiquidGlass}
      onUpdateProfile={handleUpdateProfile}
      onChangePassword={handleChangePassword}
      onUserUpdated={handleUserUpdated}
      onLogout={() => void handleLogout()}
    />
    </SiteContext.Provider>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <TooltipProvider delayDuration={300}>
          <ToastProvider>
            <AppContent />
          </ToastProvider>
        </TooltipProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}

export default App;
