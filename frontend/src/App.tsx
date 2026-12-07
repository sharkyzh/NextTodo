import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  AuthResponse,
  UserDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { Check, Loader2, LogOut, Plus, UserPlus } from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage, setUnauthorizedHandler } from "@/api/client";
import { ThemeProvider } from "@/lib/theme";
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

function AppContent() {
  const { pushToast } = useToast();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [user, setUser] = useState<UserDto | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummaryDto[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    null,
  );
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [creatingStarter, setCreatingStarter] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [joiningStarter, setJoiningStarter] = useState(false);

  const workspacesRef = useRef<WorkspaceSummaryDto[]>([]);
  workspacesRef.current = workspaces;
  const activeWorkspaceIdRef = useRef<string | null>(null);
  activeWorkspaceIdRef.current = activeWorkspaceId;

  const applyAuth = useCallback((auth: AuthResponse) => {
    setUser(auth.user);
    setWorkspaces(auth.workspaces);
    setSessionNotice(null);

    const storedId = readStoredWorkspaceId();
    const matched = auth.workspaces.find((w) => w.id === storedId);
    const chosen = matched ?? auth.workspaces[0] ?? null;
    setActiveWorkspaceId(chosen ? chosen.id : null);
    if (chosen) {
      writeStoredWorkspaceId(chosen.id);
    } else {
      clearStoredWorkspaceId();
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setWorkspaces([]);
      setActiveWorkspaceId(null);
      setSessionNotice("Your session expired. Please sign in again.");
    });
    return () => setUnauthorizedHandler(null);
  }, []);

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
    try {
      await api.auth.logout();
    } catch {
      // clear client session regardless
    }
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setSessionNotice(null);
  }, []);

  const handleCreateStarterWorkspace = async () => {
    setCreatingStarter(true);
    try {
      const created = await api.workspaces.create({
        name: `${user?.displayName ?? "My"} Workspace`,
      });
      handleWorkspaceCreatedOrJoined(created);
    } catch (err) {
      pushToast({
        title: "Could not create workspace",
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
      pushToast({ title: `Joined "${joined.name}"`, tone: "success" });
    } catch (err) {
      pushToast({
        title: "Could not join workspace",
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
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-[var(--shadow-sm)]">
          <Check className="h-5 w-5 stroke-[2.75]" />
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading NextTodo...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView onAuthenticated={applyAuth} sessionNotice={sessionNotice} />
    );
  }

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  if (!activeWorkspace) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 text-center">
        <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-md)]">
          <h1 className="text-base font-semibold text-[var(--text-primary)]">
            No workspaces yet
          </h1>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            Create a fresh team workspace or join an existing team with an
            invite code.
          </p>
          <button
            type="button"
            disabled={creatingStarter}
            onClick={() => void handleCreateStarterWorkspace()}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {creatingStarter ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Create workspace
          </button>

          <form
            onSubmit={handleJoinStarterWorkspace}
            className="mt-4 border-t border-[var(--border-subtle)] pt-4 text-left"
          >
            <label
              htmlFor="starter-invite-code"
              className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Join by invite code
            </label>
            <div className="flex gap-2">
              <input
                id="starter-invite-code"
                type="text"
                value={inviteCodeInput}
                onChange={(e) =>
                  setInviteCodeInput(e.target.value.toUpperCase())
                }
                placeholder="Enter invite code"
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
                Join
              </button>
            </div>
          </form>

          <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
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
      onLogout={() => void handleLogout()}
    />
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
