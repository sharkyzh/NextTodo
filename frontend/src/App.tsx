import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_LOCALE,
  type AppLocale,
  type AuthResponse,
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
  ApiError,
  getErrorMessage,
  isAbortError,
  setUnauthorizedHandler,
} from "@/api/client";
import {
  I18nProvider,
  isAppLocale,
  translate,
  useI18n,
} from "@/lib/i18n";
import { truncateUtf16Safe } from "@/lib/taskMeta";
import { ThemeProvider, useTheme } from "@/lib/theme";
import { ToastProvider, useToast } from "@/components/ui/ToastProvider";
import { AuthView } from "@/components/auth/AuthView";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";

const LAST_WORKSPACE_KEY = "nexttodo_workspace_id";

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

function formatLocaleSaveErrorDescription(
  err: unknown,
  rollbackLocale: AppLocale,
): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "NETWORK_ERROR":
        return translate(rollbackLocale, "language.saveErrorNetwork");
      case "VALIDATION_ERROR":
        return translate(rollbackLocale, "language.saveErrorValidation");
      case "CSRF_HEADER_MISSING":
        return translate(rollbackLocale, "language.saveErrorCsrf");
      default:
        return translate(rollbackLocale, "language.saveErrorGeneric");
    }
  }
  return translate(rollbackLocale, "language.saveErrorGeneric");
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

function AppContent() {
  const { locale, setLocale, t } = useI18n();
  const { theme, cycleTheme } = useTheme();
  const { pushToast } = useToast();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [user, setUser] = useState<UserDto | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummaryDto[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    null,
  );
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [creatingStarter, setCreatingStarter] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [joiningStarter, setJoiningStarter] = useState(false);

  const isMountedRef = useRef(true);
  const authSessionGenRef = useRef(0);
  const userRef = useRef<UserDto | null>(null);
  userRef.current = user;
  const localeRef = useRef<AppLocale>(locale);
  localeRef.current = locale;
  const loggingOutRef = useRef(false);
  const confirmedUserLocaleRef = useRef<AppLocale | null>(null);
  const desiredLocaleRef = useRef<AppLocale | null>(null);
  const localeSyncInFlightRef = useRef(false);
  const localeSyncLoopGenRef = useRef<number | null>(null);
  const localeAbortControllerRef = useRef<AbortController | null>(null);
  const workspacesRef = useRef<WorkspaceSummaryDto[]>([]);
  workspacesRef.current = workspaces;
  const activeWorkspaceIdRef = useRef<string | null>(null);
  activeWorkspaceIdRef.current = activeWorkspaceId;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      localeAbortControllerRef.current?.abort();
      localeAbortControllerRef.current = null;
    };
  }, []);

  const abortPendingLocaleSync = useCallback(() => {
    authSessionGenRef.current += 1;
    desiredLocaleRef.current = null;
    localeAbortControllerRef.current?.abort();
    localeAbortControllerRef.current = null;
    localeSyncInFlightRef.current = false;
    localeSyncLoopGenRef.current = null;
  }, []);

  const clearAuthSession = useCallback(
    (expired: boolean) => {
      abortPendingLocaleSync();
      confirmedUserLocaleRef.current = null;
      userRef.current = null;
      setUser(null);
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      setSessionExpired(expired);
    },
    [abortPendingLocaleSync],
  );

  const applyAuth = useCallback(
    (auth: AuthResponse) => {
      abortPendingLocaleSync();
      const confirmedLocale = isAppLocale(auth.user.locale)
        ? auth.user.locale
        : DEFAULT_LOCALE;
      confirmedUserLocaleRef.current = confirmedLocale;
      userRef.current = auth.user;
      setUser(auth.user);
      setWorkspaces(auth.workspaces);
      setSessionExpired(false);

      if (isAppLocale(auth.user.locale)) {
        localeRef.current = auth.user.locale;
        setLocale(auth.user.locale);
      }

      const storedId = readStoredWorkspaceId();
      const matched = auth.workspaces.find((w) => w.id === storedId);
      const chosen = matched ?? auth.workspaces[0] ?? null;
      setActiveWorkspaceId(chosen ? chosen.id : null);
      if (chosen) {
        writeStoredWorkspaceId(chosen.id);
      } else {
        clearStoredWorkspaceId();
      }
    },
    [abortPendingLocaleSync, setLocale],
  );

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

  const handleChangeLocale = useCallback(
    async (nextLocale: AppLocale) => {
      if (!userRef.current || loggingOutRef.current) {
        return;
      }

      desiredLocaleRef.current = nextLocale;
      if (nextLocale !== localeRef.current) {
        localeRef.current = nextLocale;
        setLocale(nextLocale);
      }

      if (
        localeSyncInFlightRef.current &&
        localeSyncLoopGenRef.current === authSessionGenRef.current
      ) {
        return;
      }

      const sessionGen = authSessionGenRef.current;
      const expectedUserId = userRef.current.id;
      localeSyncInFlightRef.current = true;
      localeSyncLoopGenRef.current = sessionGen;
      let activeController: AbortController | null = null;

      try {
        while (
          isMountedRef.current &&
          authSessionGenRef.current === sessionGen &&
          !loggingOutRef.current &&
          desiredLocaleRef.current !== null &&
          desiredLocaleRef.current !== confirmedUserLocaleRef.current
        ) {
          const targetLocale: AppLocale = desiredLocaleRef.current;
          const controller = new AbortController();
          activeController = controller;
          localeAbortControllerRef.current = controller;

          try {
            const updatedUser = await api.auth.updatePreferences(
              { locale: targetLocale },
              { signal: controller.signal, skipAuthExpired: true },
            );

            if (
              !isMountedRef.current ||
              authSessionGenRef.current !== sessionGen ||
              userRef.current?.id !== expectedUserId
            ) {
              break;
            }

            const confirmedLocale: AppLocale = isAppLocale(updatedUser.locale)
              ? updatedUser.locale
              : targetLocale;
            confirmedUserLocaleRef.current = confirmedLocale;
            userRef.current = updatedUser;
            setUser((prev) =>
              prev && prev.id === updatedUser.id ? updatedUser : prev,
            );

            if (desiredLocaleRef.current === targetLocale) {
              desiredLocaleRef.current = confirmedLocale;
              if (confirmedLocale !== localeRef.current) {
                localeRef.current = confirmedLocale;
                setLocale(confirmedLocale);
              }
            }
          } catch (err) {
            if (
              !isMountedRef.current ||
              isAbortError(err) ||
              authSessionGenRef.current !== sessionGen
            ) {
              break;
            }

            if (err instanceof ApiError && err.status === 401) {
              if (authSessionGenRef.current === sessionGen) {
                clearAuthSession(true);
              }
              break;
            }

            if (desiredLocaleRef.current !== targetLocale) {
              continue;
            }

            const rollbackLocale =
              confirmedUserLocaleRef.current ?? DEFAULT_LOCALE;
            desiredLocaleRef.current = rollbackLocale;
            localeRef.current = rollbackLocale;
            setLocale(rollbackLocale);
            pushToast({
              title: translate(rollbackLocale, "language.saveError"),
              description: formatLocaleSaveErrorDescription(
                err,
                rollbackLocale,
              ),
              tone: "error",
            });
            break;
          }
        }
      } finally {
        if (
          activeController &&
          localeAbortControllerRef.current === activeController
        ) {
          localeAbortControllerRef.current = null;
        }
        if (localeSyncLoopGenRef.current === sessionGen) {
          localeSyncInFlightRef.current = false;
          localeSyncLoopGenRef.current = null;
        }
      }
    },
    [setLocale, pushToast, clearAuthSession],
  );

  const handleToggleLocale = useCallback(() => {
    const next: AppLocale = localeRef.current === "zh-CN" ? "en" : "zh-CN";
    void handleChangeLocale(next);
  }, [handleChangeLocale]);

  const handleSelectWorkspace = useCallback((id: string) => {
    setActiveWorkspaceId(id);
    writeStoredWorkspaceId(id);
  }, []);

  const handleWorkspaceUpdated = useCallback((updated: WorkspaceSummaryDto) => {
    setWorkspaces((prev) =>
      prev.map((w) => (w.id === updated.id ? updated : w)),
    );
  }, []);

  const handleWorkspaceCreatedOrJoined = useCallback(
    (ws: WorkspaceSummaryDto) => {
      setWorkspaces((prev) => {
        const exists = prev.some((item) => item.id === ws.id);
        return exists
          ? prev.map((item) => (item.id === ws.id ? ws : item))
          : [...prev, ws];
      });
      setActiveWorkspaceId(ws.id);
      writeStoredWorkspaceId(ws.id);
    },
    [],
  );

  const handleLeftWorkspace = useCallback((leftId: string) => {
    const remaining = workspacesRef.current.filter((w) => w.id !== leftId);
    const next = remaining[0] ?? null;
    setWorkspaces(remaining);
    setActiveWorkspaceId(next ? next.id : null);
    if (next) {
      writeStoredWorkspaceId(next.id);
    } else {
      clearStoredWorkspaceId();
    }
  }, []);

  const handleRefreshWorkspaces = useCallback(async () => {
    try {
      const res = await api.workspaces.list();
      const nextList = res.items;
      setWorkspaces(nextList);
      if (nextList.length === 0) {
        setActiveWorkspaceId(null);
        clearStoredWorkspaceId();
        return;
      }
      const currentId = activeWorkspaceIdRef.current;
      if (!currentId || !nextList.some((w) => w.id === currentId)) {
        const fallbackId = nextList[0].id;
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
      // and allow any in-flight locale PATCH to complete naturally without calling /auth/me.
      const toastLocale = localeRef.current;
      pushToast({
        title: translate(toastLocale, "toast.logoutFailed"),
        description: formatLogoutErrorDescription(err, toastLocale),
        tone: "error",
      });

      loggingOutRef.current = false;
      setLoggingOut(false);

      // If an earlier PATCH finished while logout was in flight and a newer desired locale
      // is still waiting, resume syncing it now that loggingOutRef is false.
      if (
        authSessionGenRef.current === sessionGenAtLogout &&
        !localeSyncInFlightRef.current &&
        desiredLocaleRef.current !== null &&
        desiredLocaleRef.current !== confirmedUserLocaleRef.current
      ) {
        void handleChangeLocale(desiredLocaleRef.current);
      }
      return;
    } finally {
      loggingOutRef.current = false;
      if (isMountedRef.current) {
        setLoggingOut(false);
      }
    }
  }, [clearAuthSession, handleChangeLocale, pushToast]);

  const handleCreateStarterWorkspace = async () => {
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
      handleWorkspaceCreatedOrJoined(created);
    } catch (err) {
      pushToast({
        title: t("app.createWorkspaceError"),
        description: getErrorMessage(err),
        tone: "error",
      });
    } finally {
      setCreatingStarter(false);
    }
  };

  const handleJoinStarterWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    const code = inviteCodeInput.trim().toUpperCase();
    if (code.length < 4 || joiningStarter) return;
    setJoiningStarter(true);
    try {
      const joined = await api.workspaces.join({ inviteCode: code });
      setInviteCodeInput("");
      handleWorkspaceCreatedOrJoined(joined);
      pushToast({
        title: t("app.joinedWorkspace", { name: joined.name }),
        tone: "success",
      });
    } catch (err) {
      pushToast({
        title: t("app.joinWorkspaceError"),
        description: getErrorMessage(err),
        tone: "error",
      });
    } finally {
      setJoiningStarter(false);
    }
  };

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] shadow-[var(--shadow-sm)]">
          <Check className="h-5 w-5 stroke-[2.75]" />
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t("app.loading")}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        onAuthenticated={applyAuth}
        sessionNotice={sessionExpired ? t("app.sessionExpired") : null}
      />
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
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 text-center">
        <div className="absolute right-5 top-5 flex items-center gap-2">
          <button
            type="button"
            disabled={loggingOut}
            onClick={handleToggleLocale}
            title={switchLocaleLabel}
            aria-label={switchLocaleLabel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Languages className="h-3.5 w-3.5" />
            <span>
              {locale === "zh-CN"
                ? t("language.shortZh")
                : t("language.shortEn")}
            </span>
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            title={t("theme.title", { theme: themeLabel })}
            aria-label={t("theme.switchAria", { theme: themeLabel })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ThemeIcon className="h-3.5 w-3.5" />
            <span>{themeLabel}</span>
          </button>
        </div>

        <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)]">
          <h1 className="text-base font-semibold text-[var(--text-primary)]">
            {t("app.noWorkspacesTitle")}
          </h1>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {t("app.noWorkspacesDesc")}
          </p>
          <button
            type="button"
            disabled={creatingStarter}
            onClick={() => void handleCreateStarterWorkspace()}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {creatingStarter ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {t("app.createWorkspace")}
          </button>

          <form
            onSubmit={handleJoinStarterWorkspace}
            className="mt-4 border-t border-[var(--border-subtle)] pt-4 text-left"
          >
            <label
              htmlFor="starter-invite-code"
              className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {t("app.joinByInviteCode")}
            </label>
            <div className="flex gap-2">
              <input
                id="starter-invite-code"
                type="text"
                value={inviteCodeInput}
                onChange={(e) =>
                  setInviteCodeInput(e.target.value.toUpperCase())
                }
                placeholder={t("app.enterInviteCode")}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-xs uppercase tracking-wider text-[var(--text-primary)] placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={inviteCodeInput.trim().length < 4 || joiningStarter}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                {joiningStarter ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                {t("app.join")}
              </button>
            </div>
          </form>

          <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t("app.signOut")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <WorkspaceShell
      key={activeWorkspace.id}
      user={user}
      workspaces={workspaces}
      activeWorkspace={activeWorkspace}
      onSelectWorkspace={handleSelectWorkspace}
      onWorkspaceUpdated={handleWorkspaceUpdated}
      onWorkspaceCreatedOrJoined={handleWorkspaceCreatedOrJoined}
      onLeftWorkspace={handleLeftWorkspace}
      onRefreshWorkspaces={handleRefreshWorkspaces}
      onChangeLocale={(next) => void handleChangeLocale(next)}
      onToggleLocale={handleToggleLocale}
      onLogout={() => void handleLogout()}
    />
  );
}

export function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <ToastProvider>
          <AppContent />
        </ToastProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}

export default App;
