import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  UserDto,
  WorkspaceMemberDto,
  WorkspaceRole,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { TeamUsage, useSiteAccess } from "@/components/admin/SiteAccess";
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  Check,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/ToastProvider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  isFocusableLiveElement,
  resolveFocusTarget,
  type FocusTargetResolver,
} from "@/lib/focusRestore";
import { useI18n } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";
import type { SettingsSectionId } from "@/components/settings/settingsNav";
import { PushNotifications } from "@/components/settings/sections/PushNotifications";

export type TeamModalTab = "general" | "members" | "create" | "join";

interface TeamSettingsModalProps {
  open: boolean;
  initialTab: TeamModalTab;
  user: UserDto;
  workspace: WorkspaceSummaryDto;
  members: WorkspaceMemberDto[];
  returnFocusTo?: FocusTargetResolver;
  onClose: () => void;
  onWorkspaceUpdated: (ws: WorkspaceSummaryDto) => void;
  onWorkspaceCreatedOrJoined: (ws: WorkspaceSummaryDto) => void;
  onLeftWorkspace: (leftWorkspaceId: string) => void;
  onRefreshWorkspaces?: () => Promise<void>;
  onMembersChanged: (removedUserId?: string) => Promise<void>;
  onOpenSettings?: (section?: SettingsSectionId) => void;
  onSettingsFocus?: () => void;
}

export function TeamSettingsModal({
  open,
  initialTab,
  user,
  workspace,
  members,
  returnFocusTo,
  onClose,
  onWorkspaceUpdated,
  onWorkspaceCreatedOrJoined,
  onLeftWorkspace,
  onRefreshWorkspaces,
  onMembersChanged,
  onOpenSettings,
  onSettingsFocus,
}: TeamSettingsModalProps) {
  const { teamCreated, atCapacity } = useSiteAccess();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<TeamModalTab | "push">(initialTab);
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
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const suppressCloseFocusRef = useRef(false);
  const pendingSettingsFocusRef = useRef(false);

  if (open && !wasOpenRef.current) {
    suppressCloseFocusRef.current = false;
    pendingSettingsFocusRef.current = false;
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    openerRef.current = isFocusableLiveElement(active) ? active : null;
  }
  wasOpenRef.current = open;

  const isAdmin = workspace.role === "admin";
  const pendingRemovalMember =
    pendingRemovalUserId !== null
      ? (members.find((m) => m.userId === pendingRemovalUserId) ?? null)
      : null;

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
      teamCreated?.(created.id);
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
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
      >
        <DialogContent
          aria-label={t("teamModal.dialogAria")}
          onCloseAutoFocus={(event) => {
            if (suppressCloseFocusRef.current) {
              suppressCloseFocusRef.current = false;
              const shouldFocusSettings = pendingSettingsFocusRef.current;
              pendingSettingsFocusRef.current = false;
              event.preventDefault();
              if (shouldFocusSettings) {
                onSettingsFocus?.();
              }
              return;
            }
            const target = resolveFocusTarget([
              returnFocusTo,
              openerRef.current,
            ]);
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          className="flex max-h-[85vh] max-w-lg flex-col gap-0 overflow-hidden p-0"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <DialogHeader>
              <DialogTitle>{t("teamModal.title")}</DialogTitle>
              <DialogDescription>
                {workspace.name} · {getWorkspaceRoleLabel(workspace.role, locale)}
              </DialogDescription>
            </DialogHeader>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label={t("common.closeModal")}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <Tabs
            value={tab === "push" && !isAdmin ? "general" : tab}
            onValueChange={(next) => {
              if (next !== "general" && next !== "members" && next !== "create" && next !== "join" && next !== "push") return;
              setTab(next);
              setError(null);
              setPendingRemovalUserId(null);
            }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="border-b border-border px-5">
              <TabsList className="underline-tabs w-full justify-start rounded-none bg-transparent p-0">
                <TabsTrigger value="general" className="shrink-0">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{t("teamModal.tabGeneral")}</span>
                </TabsTrigger>
                <TabsTrigger value="members" className="shrink-0">
                  <Users className="h-3.5 w-3.5" />
                  <span>
                    {t("teamModal.tabMembers", { count: members.length })}
                  </span>
                </TabsTrigger>
                {isAdmin && (
                  <TabsTrigger value="push" className="shrink-0">
                    <Bell className="h-3.5 w-3.5" />
                    <span>{t("push.team")}</span>
                  </TabsTrigger>
                )}
                <TabsTrigger value="create" className="shrink-0">
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t("teamModal.tabCreate")}</span>
                </TabsTrigger>
                <TabsTrigger value="join" className="shrink-0">
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{t("teamModal.tabJoin")}</span>
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {error && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-danger-text"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <TabsContent value="general" className="space-y-5">
                {/* Rename workspace */}
                <form onSubmit={handleRename} className="space-y-2">
                  <Label htmlFor="workspace-name-input">
                    {t("teamModal.workspaceNameLabel")}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="workspace-name-input"
                      type="text"
                      value={workspaceName}
                      disabled={!isAdmin || busyKey === "rename"}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      className="h-8 flex-1"
                    />
                    {isAdmin && (
                      <Button
                        type="submit"
                        disabled={
                          busyKey === "rename" ||
                          workspaceName.trim() === workspace.name
                        }
                      >
                        {busyKey === "rename" && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        {t("common.save")}
                      </Button>
                    )}
                  </div>
                  {!isAdmin && (
                    <p className="text-[11px] text-muted-foreground">
                      {t("teamModal.onlyAdminsRename")}
                    </p>
                  )}
                </form>

                {/* Personal preferences note -> Settings link */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-sidebar/55 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-2 text-xs text-text-secondary">
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>{t("teamModal.personalPrefsNote")}</span>
                  </div>
                  {onOpenSettings && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        suppressCloseFocusRef.current = true;
                        pendingSettingsFocusRef.current = true;
                        onClose();
                        onOpenSettings("appearance");
                      }}
                      className="shrink-0"
                    >
                      <span>{t("teamModal.openSettingsLink")}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </Button>
                  )}
                </div>

                {/* Invite code (Admin only) */}
                <div className="rounded-xl border border-border bg-background p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      {t("teamModal.inviteCodeTitle")}
                    </span>
                    {isAdmin && (
                      <Badge variant="brand">
                        <Shield className="h-2.5 w-2.5" />
                        {t("roles.admin")}
                      </Badge>
                    )}
                  </div>

                  {isAdmin && workspace.inviteCode ? (
                    <div className="mt-2.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <code
                          data-testid="workspace-invite-code"
                          className="flex-1 rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm font-semibold tracking-widest text-foreground"
                        >
                          {workspace.inviteCode}
                        </code>
                        <Button
                          variant="outline"
                          onClick={() => void handleCopyInvite()}
                          className="h-9"
                        >
                          {copied ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copied ? t("common.copied") : t("common.copy")}
                        </Button>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="outline"
                              size="icon"
                              onClick={() => void handleRegenerateInvite()}
                              disabled={busyKey === "regen"}
                              aria-label={t("teamModal.regenerateInviteTitle")}
                              className="h-9 w-9 text-text-secondary hover:text-foreground"
                            >
                              <RefreshCw
                                className={cn(
                                  "h-3.5 w-3.5",
                                  busyKey === "regen" && "animate-spin",
                                )}
                              />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            {t("teamModal.regenerateInviteTitle")}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {t("teamModal.inviteShareHint", {
                          name: workspace.name,
                        })}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {t("teamModal.inviteAdminsOnly")}
                    </p>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-4">
                    <div>
                      <div className="text-xs font-medium text-foreground">
                        {t("teamModal.leaveWorkspace")}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {t("teamModal.leaveWorkspaceDesc")}
                      </div>
                    </div>
                    <Button
                      variant="destructive-outline"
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
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      {t("teamModal.leave")}
                    </Button>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="members" className="space-y-2">
                {members.map((member) => {
                  const isSelf = member.userId === user.id;
                  const roleBusy = busyKey === `role-${member.userId}`;
                  const removeBusy = busyKey === `remove-${member.userId}`;

                  return (
                    <div
                      key={member.userId}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar
                          name={member.displayName}
                          color={member.avatarColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-foreground">
                              {member.displayName}
                            </span>
                            {isSelf && (
                              <Badge variant="muted" className="rounded px-1.5 py-0">
                                {t("teamModal.youBadge")}
                              </Badge>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {member.email}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            member.role === "admin" ? "brand" : "secondary"
                          }
                          className="font-semibold"
                        >
                          {getWorkspaceRoleLabel(member.role, locale)}
                        </Badge>

                        {isAdmin && (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={roleBusy}
                            onClick={() => void handleRoleToggle(member)}
                            className="h-7 px-2 text-[11px] font-normal text-text-secondary hover:text-foreground"
                          >
                            {roleBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : member.role === "admin" ? (
                              t("teamModal.makeMember")
                            ) : (
                              t("teamModal.makeAdmin")
                            )}
                          </Button>
                        )}

                        {isAdmin && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                disabled={isSelf || removeBusy}
                                aria-label={t("teamModal.removeMemberAria", {
                                  name: member.displayName,
                                })}
                                onClick={(event) => {
                                  removeMemberTriggerRef.current =
                                    event.currentTarget;
                                  setPendingRemovalUserId(member.userId);
                                }}
                                className="text-muted-foreground enabled:hover:bg-destructive-soft enabled:hover:text-danger-text"
                              >
                                {removeBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {t("teamModal.removeMemberTitle")}
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    </div>
                  );
                })}
              </TabsContent>

              {isAdmin && (
                <TabsContent value="push">
                  <PushNotifications key={`${user.id}:${workspace.id}`} workspace={workspace} scope="team" />
                </TabsContent>
              )}

              <TabsContent value="create">
                <form onSubmit={handleCreateWorkspace} className="space-y-4">
                  <TeamUsage />
                  <div className="space-y-1.5">
                    <Label htmlFor="new-team-name">
                      {t("teamModal.newTeamNameLabel")}
                    </Label>
                    <Input
                      id="new-team-name"
                      type="text"
                      autoFocus
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder={t("teamModal.newTeamNamePlaceholder")}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {t("teamModal.newTeamHint")}
                    </p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose}>
                      {t("common.cancel")}
                    </Button>
                    <Button type="submit" disabled={atCapacity || busyKey === "create"}>
                      {busyKey === "create" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {t("teamModal.createTeam")}
                    </Button>
                  </div>
                </form>
              </TabsContent>

              <TabsContent value="join">
                <form onSubmit={handleJoinWorkspace} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="join-invite-code">
                      {t("teamModal.joinCodeLabel")}
                    </Label>
                    <Input
                      id="join-invite-code"
                      type="text"
                      autoFocus
                      value={inviteInput}
                      onChange={(e) =>
                        setInviteInput(e.target.value.toUpperCase())
                      }
                      placeholder={t("teamModal.joinCodePlaceholder")}
                      className="font-mono uppercase tracking-wider"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {t("teamModal.joinHint")}
                    </p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose}>
                      {t("common.cancel")}
                    </Button>
                    <Button type="submit" disabled={busyKey === "join"}>
                      {busyKey === "join" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {t("teamModal.joinTeam")}
                    </Button>
                  </div>
                </form>
              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(pendingRemovalMember)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPendingRemovalUserId(null);
          }
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            if (isFocusableLiveElement(removeMemberTriggerRef.current)) {
              e.preventDefault();
              removeMemberTriggerRef.current.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("teamModal.removeMemberDialogTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingRemovalMember
                ? t("teamModal.removeMemberPrompt", {
                    name: pendingRemovalMember.displayName,
                  })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingRemovalMember) {
                  void handleRemoveMember(pendingRemovalMember);
                }
              }}
            >
              {t("teamModal.confirmRemoveMember")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
