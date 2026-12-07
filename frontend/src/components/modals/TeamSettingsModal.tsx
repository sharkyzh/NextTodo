import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  AppLocale,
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
  Languages,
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
import { useI18n } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";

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
  onChangeLocale?: (nextLocale: AppLocale) => void;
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
  onChangeLocale,
}: TeamSettingsModalProps) {
  const { locale, setLocale, t } = useI18n();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<TeamModalTab>(initialTab);
  const [workspaceName, setWorkspaceName] = useState(workspace.name);
  const [newTeamName, setNewTeamName] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemovalUserId, setPendingRemovalUserId] = useState<
    string | null
  >(null);
  const removeMemberTriggerRef = useRef<HTMLButtonElement>(null);
  const removalPromptId = useId();

  const isAdmin = workspace.role === "admin";

  // Reset active tab & modal forms only when modal opens or initialTab changes
  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setNewTeamName("");
      setInviteInput("");
      setError(null);
      setCopied(false);
      setPendingRemovalUserId(null);
    }
  }, [open, initialTab]);

  // Keep workspace name input synced with workspace.name without resetting active tab
  useEffect(() => {
    setWorkspaceName(workspace.name);
  }, [workspace.name, open]);

  if (!open) return null;

  const handleSelectLocale = (nextLocale: AppLocale) => {
    if (onChangeLocale) {
      onChangeLocale(nextLocale);
    } else {
      setLocale(nextLocale);
    }
  };

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const trimmed = workspaceName.trim();
    if (trimmed.length === 0 || trimmed.length > 100) {
      setError(t("teamModal.workspaceNameMinError"));
      return;
    }
    setError(null);
    setBusyKey("rename");
    try {
      const updated = await api.workspaces.update(workspace.id, {
        name: trimmed,
      });
      onWorkspaceUpdated(updated);
      pushToast({ title: t("teamModal.workspaceRenamed"), tone: "success" });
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
      pushToast({ title: t("teamModal.inviteCodeCopied"), tone: "success" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({
        title: t("teamModal.copyFailed"),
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
        title: t("teamModal.inviteRegenerated"),
        description: t("teamModal.inviteRegeneratedDesc"),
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
        title: t("teamModal.memberRoleUpdated", {
          name: member.displayName,
          role: getWorkspaceRoleLabel(nextRole, locale),
        }),
        tone: "success",
      });
    } catch (err) {
      const msg = getErrorMessage(err);
      setError(msg);
      pushToast({
        title: t("teamModal.cannotUpdateRole"),
        description: msg,
        tone: "error",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMemberDto) => {
    if (!isAdmin) return;
    const isSelf = member.userId === user.id;
    setPendingRemovalUserId(null);
    setError(null);
    setBusyKey(`remove-${member.userId}`);
    try {
      await api.members.remove(workspace.id, member.userId);
      if (isSelf) {
        pushToast({
          title: t("teamModal.leftWorkspace", { name: workspace.name }),
          tone: "info",
        });
        onLeftWorkspace(workspace.id);
        onClose();
      } else {
        await Promise.all([
          onRefreshWorkspaces?.(),
          onMembersChanged(member.userId),
        ]);
        pushToast({
          title: t("teamModal.removedMember", { name: member.displayName }),
          description: t("teamModal.removedMemberDesc"),
          tone: "info",
        });
      }
    } catch (err) {
      const msg = getErrorMessage(err);
      setError(msg);
      pushToast({
        title: isSelf
          ? t("teamModal.cannotLeave")
          : t("teamModal.cannotRemoveMember"),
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
    if (trimmed.length === 0 || trimmed.length > 100) {
      setError(t("teamModal.newTeamNameMinError"));
      return;
    }
    setError(null);
    setBusyKey("create");
    try {
      const created = await api.workspaces.create({ name: trimmed });
      onWorkspaceCreatedOrJoined(created);
      pushToast({
        title: t("teamModal.createdWorkspace", { name: created.name }),
        tone: "success",
      });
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
      setError(t("teamModal.joinCodeInvalid"));
      return;
    }
    setError(null);
    setBusyKey("join");
    try {
      const joined = await api.workspaces.join({ inviteCode: code });
      onWorkspaceCreatedOrJoined(joined);
      pushToast({
        title: t("app.joinedWorkspace", { name: joined.name }),
        tone: "success",
      });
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
      aria-label={t("teamModal.dialogAria")}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-scale-in flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t("teamModal.title")}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {workspace.name} · {getWorkspaceRoleLabel(workspace.role, locale)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.closeModal")}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-5 py-2">
          {(
            [
              { id: "general", label: t("teamModal.tabGeneral"), icon: KeyRound },
              {
                id: "members",
                label: t("teamModal.tabMembers", { count: members.length }),
                icon: Users,
              },
              { id: "create", label: t("teamModal.tabCreate"), icon: Plus },
              { id: "join", label: t("teamModal.tabJoin"), icon: UserPlus },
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
                  setPendingRemovalUserId(null);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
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
                  {t("teamModal.workspaceNameLabel")}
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
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      {busyKey === "rename" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {t("common.save")}
                    </button>
                  )}
                </div>
                {!isAdmin && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t("teamModal.onlyAdminsRename")}
                  </p>
                )}
              </form>

              {/* Personal Language Preference (visible to both Admins and Members) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Languages className="h-4 w-4 text-[var(--accent)]" />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {t("teamModal.languageTitle")}
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label={t("teamModal.languageGroupAria")}
                    className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={locale === "zh-CN"}
                      onClick={() => handleSelectLocale("zh-CN")}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                        locale === "zh-CN"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t("language.zhCN")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={locale === "en"}
                      onClick={() => handleSelectLocale("en")}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                        locale === "en"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t("language.en")}
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  {t("language.syncHint")}
                </p>
              </div>

              {/* Invite code (Admin only) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {t("teamModal.inviteCodeTitle")}
                  </span>
                  {isAdmin && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                      <Shield className="h-2.5 w-2.5" />
                      {t("roles.admin")}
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
                        {copied ? t("common.copied") : t("common.copy")}
                      </button>
                      <button
                        type="button"
                        onClick={handleRegenerateInvite}
                        disabled={busyKey === "regen"}
                        title={t("teamModal.regenerateInviteTitle")}
                        aria-label={t("teamModal.regenerateInviteTitle")}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${busyKey === "regen" ? "animate-spin" : ""}`}
                        />
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {t("teamModal.inviteShareHint", { name: workspace.name })}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    {t("teamModal.inviteAdminsOnly")}
                  </p>
                )}
              </div>

              {isAdmin && (
                <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] p-4">
                  <div>
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      {t("teamModal.leaveWorkspace")}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {t("teamModal.leaveWorkspaceDesc")}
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
                    {t("teamModal.leave")}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === "members" && (
            <div className="space-y-2">
              {members.map((member) => {
                const isSelf = member.userId === user.id;
                const roleBusy = busyKey === `role-${member.userId}`;
                const removeBusy = busyKey === `remove-${member.userId}`;
                const confirmRemoval =
                  isAdmin && !isSelf && pendingRemovalUserId === member.userId;

                return (
                  <div
                    key={member.userId}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5"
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
                              {t("teamModal.youBadge")}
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
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          member.role === "admin"
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {getWorkspaceRoleLabel(member.role, locale)}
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
                            t("teamModal.makeMember")
                          ) : (
                            t("teamModal.makeAdmin")
                          )}
                        </button>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          disabled={isSelf || removeBusy}
                          title={t("teamModal.removeMemberTitle")}
                          aria-label={t("teamModal.removeMemberAria", {
                            name: member.displayName,
                          })}
                          aria-expanded={isSelf ? undefined : confirmRemoval}
                          onClick={(event) => {
                            removeMemberTriggerRef.current = event.currentTarget;
                            setPendingRemovalUserId(member.userId);
                          }}
                          className="rounded-md p-1.5 text-[var(--text-muted)] enabled:hover:bg-[var(--danger-soft)] enabled:hover:text-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {removeBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    {confirmRemoval && (
                      <div
                        role="group"
                        aria-labelledby={removalPromptId}
                        className="col-span-2 space-y-2 border-t border-[var(--border-subtle)] pt-2.5"
                      >
                        <p id={removalPromptId} className="break-words text-xs text-[var(--text-primary)]">
                          {t("teamModal.removeMemberPrompt", {
                            name: member.displayName,
                          })}
                        </p>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            autoFocus
                            onClick={() => {
                              setPendingRemovalUserId(null);
                              removeMemberTriggerRef.current?.focus();
                            }}
                            className="rounded-md px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          >
                            {t("common.cancel")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveMember(member)}
                            className="rounded-md border border-red-500/30 px-2.5 py-1.5 text-xs font-medium text-[var(--danger)] hover:border-[var(--danger)]"
                          >
                            {t("teamModal.confirmRemoveMember")}
                          </button>
                        </div>
                      </div>
                    )}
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
                  {t("teamModal.newTeamNameLabel")}
                </label>
                <input
                  id="new-team-name"
                  type="text"
                  autoFocus
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder={t("teamModal.newTeamNamePlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                  {t("teamModal.newTeamHint")}
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "create"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busyKey === "create" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {t("teamModal.createTeam")}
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
                  {t("teamModal.joinCodeLabel")}
                </label>
                <input
                  id="join-invite-code"
                  type="text"
                  autoFocus
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                  placeholder={t("teamModal.joinCodePlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm uppercase tracking-wider text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                  {t("teamModal.joinHint")}
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "join"}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busyKey === "join" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {t("teamModal.joinTeam")}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
