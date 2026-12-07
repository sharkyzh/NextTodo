import { useEffect, useState, type FormEvent } from "react";
import type {
  UserDto,
  WorkspaceMemberDto,
  WorkspaceRole,
  WorkspaceSummaryDto,
} from "@contracts/api";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { Avatar } from "@/components/ui/Avatar";
import { useToast } from "@/components/ui/ToastProvider";

export type TeamModalTab = "general" | "members" | "create" | "join";

interface TeamSettingsModalProps {
  open: boolean;
  initialTab: TeamModalTab;
  user: UserDto;
  workspace: WorkspaceSummaryDto;
  members: WorkspaceMemberDto[];
  onClose: () => void;
  onWorkspaceUpdated: (ws: WorkspaceSummaryDto) => void;
  onWorkspaceCreatedOrJoined: (ws: WorkspaceSummaryDto) => void;
  onLeftWorkspace: (leftWorkspaceId: string) => void;
  onRefreshWorkspaces?: () => Promise<void>;
  onMembersChanged: (removedUserId?: string) => Promise<void>;
}

export function TeamSettingsModal({
  open,
  initialTab,
  user,
  workspace,
  members,
  onClose,
  onWorkspaceUpdated,
  onWorkspaceCreatedOrJoined,
  onLeftWorkspace,
  onRefreshWorkspaces,
  onMembersChanged,
}: TeamSettingsModalProps) {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<TeamModalTab>(initialTab);
  const [workspaceName, setWorkspaceName] = useState(workspace.name);
  const [newTeamName, setNewTeamName] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = workspace.role === "admin";

  // Reset active tab & modal forms only when modal opens or initialTab changes
  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setNewTeamName("");
      setInviteInput("");
      setError(null);
      setCopied(false);
    }
  }, [open, initialTab]);

  // Keep workspace name input synced with workspace.name without resetting active tab
  useEffect(() => {
    setWorkspaceName(workspace.name);
  }, [workspace.name, open]);

  if (!open) return null;

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const trimmed = workspaceName.trim();
    if (trimmed.length < 2) {
      setError("Workspace name must be at least 2 characters.");
      return;
    }
    setError(null);
    setBusyKey("rename");
    try {
      const updated = await api.workspaces.update(workspace.id, {
        name: trimmed,
      });
      onWorkspaceUpdated(updated);
      pushToast({ title: "Workspace renamed", tone: "success" });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyInvite = async () => {
    if (!workspace.inviteCode) return;
    try {
      await navigator.clipboard.writeText(workspace.inviteCode);
      setCopied(true);
      pushToast({ title: "Invite code copied", tone: "success" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({
        title: "Copy failed",
        description: workspace.inviteCode,
        tone: "info",
      });
    }
  };

  const handleRegenerateInvite = async () => {
    if (!isAdmin) return;
    setError(null);
    setBusyKey("regen");
    try {
      const { inviteCode } = await api.workspaces.regenerateInviteCode(
        workspace.id,
      );
      onWorkspaceUpdated({ ...workspace, inviteCode });
      pushToast({
        title: "Invite code regenerated",
        description: "Previous invite codes are no longer valid.",
        tone: "success",
      });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRoleToggle = async (member: WorkspaceMemberDto) => {
    if (!isAdmin) return;
    const nextRole: WorkspaceRole =
      member.role === "admin" ? "member" : "admin";
    setError(null);
    setBusyKey(`role-${member.userId}`);
    try {
      await api.members.updateRole(workspace.id, member.userId, {
        role: nextRole,
      });
      await Promise.all([onRefreshWorkspaces?.(), onMembersChanged()]);
      pushToast({
        title: `${member.displayName} is now ${nextRole}`,
        tone: "success",
      });
    } catch (err) {
      const msg = getErrorMessage(err);
      setError(msg);
      pushToast({ title: "Could not update role", description: msg, tone: "error" });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMemberDto) => {
    const isSelf = member.userId === user.id;
    if (!isAdmin && !isSelf) return;
    setError(null);
    setBusyKey(`remove-${member.userId}`);
    try {
      await api.members.remove(workspace.id, member.userId);
      if (isSelf) {
        pushToast({ title: `Left ${workspace.name}`, tone: "info" });
        onLeftWorkspace(workspace.id);
        onClose();
      } else {
        await Promise.all([
          onRefreshWorkspaces?.(),
          onMembersChanged(member.userId),
        ]);
        pushToast({
          title: `Removed ${member.displayName}`,
          description: "Their assigned tasks have been unassigned.",
          tone: "info",
        });
      }
    } catch (err) {
      const msg = getErrorMessage(err);
      setError(msg);
      pushToast({
        title: isSelf ? "Cannot leave workspace" : "Cannot remove member",
        description: msg,
        tone: "error",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newTeamName.trim();
    if (trimmed.length < 2) {
      setError("Team name must be at least 2 characters.");
      return;
    }
    setError(null);
    setBusyKey("create");
    try {
      const created = await api.workspaces.create({ name: trimmed });
      onWorkspaceCreatedOrJoined(created);
      pushToast({ title: `Created "${created.name}"`, tone: "success" });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleJoinWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    const code = inviteInput.trim().toUpperCase();
    if (code.length < 4) {
      setError("Enter a valid invite code.");
      return;
    }
    setError(null);
    setBusyKey("join");
    try {
      const joined = await api.workspaces.join({ inviteCode: code });
      onWorkspaceCreatedOrJoined(joined);
      pushToast({ title: `Joined "${joined.name}"`, tone: "success" });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Team & Workspace Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-scale-in flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Team & Workspaces
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {workspace.name} ·{" "}
              <span className="capitalize">{workspace.role}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-5 py-2">
          {(
            [
              { id: "general", label: "Workspace", icon: KeyRound },
              { id: "members", label: `Members (${members.length})`, icon: Users },
              { id: "create", label: "Create Team", icon: Plus },
              { id: "join", label: "Join Team", icon: UserPlus },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/25 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {tab === "general" && (
            <div className="space-y-5">
              {/* Rename workspace */}
              <form onSubmit={handleRename} className="space-y-2">
                <label
                  htmlFor="workspace-name-input"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Workspace name
                </label>
                <div className="flex gap-2">
                  <input
                    id="workspace-name-input"
                    type="text"
                    value={workspaceName}
                    disabled={!isAdmin || busyKey === "rename"}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
                  />
                  {isAdmin && (
                    <button
                      type="submit"
                      disabled={
                        busyKey === "rename" ||
                        workspaceName.trim() === workspace.name
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      {busyKey === "rename" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Save
                    </button>
                  )}
                </div>
                {!isAdmin && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Only workspace admins can rename this team.
                  </p>
                )}
              </form>

              {/* Invite code (Admin only) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Team Invite Code
                  </span>
                  {isAdmin && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      <Shield className="h-2.5 w-2.5" />
                      Admin
                    </span>
                  )}
                </div>

                {isAdmin && workspace.inviteCode ? (
                  <div className="mt-2.5 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <code
                        data-testid="workspace-invite-code"
                        className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm font-semibold tracking-widest text-[var(--text-primary)]"
                      >
                        {workspace.inviteCode}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyInvite}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        {copied ? (
                          <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copied ? "Copied" : "Copy"}
                      </button>
                      <button
                        type="button"
                        onClick={handleRegenerateInvite}
                        disabled={busyKey === "regen"}
                        title="Regenerate invite code"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${busyKey === "regen" ? "animate-spin" : ""}`}
                        />
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Share this code with teammates so they can join{" "}
                      {workspace.name}.
                    </p>
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    Invite codes are only visible to workspace admins. Ask an
                    admin to invite new teammates.
                  </p>
                )}
              </div>

              {/* Leave workspace */}
              <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] p-4">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Leave workspace
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Your assigned tasks in this team will be unassigned.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyKey === `remove-${user.id}`}
                  onClick={() => {
                    const selfMember = members.find(
                      (m) => m.userId === user.id,
                    ) ?? {
                      userId: user.id,
                      email: user.email,
                      displayName: user.displayName,
                      avatarColor: user.avatarColor,
                      role: workspace.role,
                      joinedAt: user.createdAt,
                    };
                    void handleRemoveMember(selfMember);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Leave
                </button>
              </div>
            </div>
          )}

          {tab === "members" && (
            <div className="space-y-2">
              {members.map((member) => {
                const isSelf = member.userId === user.id;
                const roleBusy = busyKey === `role-${member.userId}`;
                const removeBusy = busyKey === `remove-${member.userId}`;

                return (
                  <div
                    key={member.userId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar
                        name={member.displayName}
                        color={member.avatarColor}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {member.displayName}
                          </span>
                          {isSelf && (
                            <span className="rounded bg-[var(--bg-hover)] px-1.5 py-0.25 text-[10px] text-[var(--text-muted)]">
                              You
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-[var(--text-muted)]">
                          {member.email}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          member.role === "admin"
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {member.role}
                      </span>

                      {isAdmin && (
                        <button
                          type="button"
                          disabled={roleBusy}
                          onClick={() => void handleRoleToggle(member)}
                          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                        >
                          {roleBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : member.role === "admin" ? (
                            "Make member"
                          ) : (
                            "Make admin"
                          )}
                        </button>
                      )}

                      {(isAdmin || isSelf) && (
                        <button
                          type="button"
                          disabled={removeBusy}
                          title={isSelf ? "Leave workspace" : "Remove member"}
                          aria-label={
                            isSelf
                              ? "Leave workspace"
                              : `Remove ${member.displayName}`
                          }
                          onClick={() => void handleRemoveMember(member)}
                          className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-50"
                        >
                          {removeBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "create" && (
            <form onSubmit={handleCreateWorkspace} className="space-y-4">
              <div>
                <label
                  htmlFor="new-team-name"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  New team workspace name
                </label>
                <input
                  id="new-team-name"
                  type="text"
                  autoFocus
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="e.g. Design Systems, Product Ops"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                  You will be created as an Admin and get a shareable invite
                  code immediately.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "create"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busyKey === "create" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Create team
                </button>
              </div>
            </form>
          )}

          {tab === "join" && (
            <form onSubmit={handleJoinWorkspace} className="space-y-4">
              <div>
                <label
                  htmlFor="join-invite-code"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Team invite code
                </label>
                <input
                  id="join-invite-code"
                  type="text"
                  autoFocus
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                  placeholder="Enter 10-character code"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm uppercase tracking-wider text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                  Ask a team admin for their invite code to join their
                  workspace.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "join"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busyKey === "join" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Join team
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
