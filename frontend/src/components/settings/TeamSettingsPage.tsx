import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  UserDto,
  WorkspaceMemberDto,
  WorkspaceRole,
  WorkspaceSummaryDto,
} from "@contracts/api";
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/ToastProvider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { isFocusableLiveElement } from "@/lib/focusRestore";
import { useI18n } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";
import { AppHeader } from "@/components/AppShell";
import { SettingsCard } from "./SettingsCard";
import { SettingsPane, settingsGridClass, settingsNavClass, settingsNavItemClass } from "./SettingsLayout";
import type { TeamSection } from "./settingsNav";
import { PushNotifications } from "./sections/PushNotifications";

interface TeamSettingsPageProps {
  user: UserDto;
  workspace: WorkspaceSummaryDto;
  members: WorkspaceMemberDto[];
  workspaces: WorkspaceSummaryDto[];
  section: TeamSection;
  onSelectSection: (section: TeamSection) => void;
  onSelectWorkspace: (id: string) => void;
  onOpenAction: (action: "create" | "join") => void;
  onBack: () => void;
  focusHeadingSeq?: number;
  sidebarCollapsedDesktop: boolean;
  onOpenMobileSidebar: () => void;
  onExpandDesktopSidebar: () => void;
  mobileMenuTriggerRef?: React.Ref<HTMLButtonElement>;
  expandSidebarTriggerRef?: React.Ref<HTMLButtonElement>;
  onWorkspaceUpdated: (ws: WorkspaceSummaryDto) => void;
  onLeftWorkspace: (leftWorkspaceId: string) => void;
  onRefreshWorkspaces?: () => Promise<void>;
  onMembersChanged: (removedUserId?: string) => Promise<void>;
}

type Confirmation = "regenerate" | "leave" | { member: WorkspaceMemberDto };

export function TeamSettingsPage({
  user, workspace, members, workspaces, section, onSelectSection, onSelectWorkspace,
  onOpenAction, onBack, focusHeadingSeq, onWorkspaceUpdated, onLeftWorkspace,
  onRefreshWorkspaces, onMembersChanged, ...sidebarControls
}: TeamSettingsPageProps) {
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const isAdmin = workspace.role === "admin";
  const current = section === "push" && !isAdmin ? "general" : section;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const activeNavRef = useRef<HTMLButtonElement>(null);
  const detailBackRef = useRef<HTMLButtonElement>(null);
  const [mobileDetail, setMobileDetail] = useState(current !== "general");
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  const [workspaceName, setWorkspaceName] = useState(workspace.name);
  const [copied, setCopied] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const copyTimer = useRef<number>(undefined);
  const nameChanged = isAdmin && workspaceName.trim() !== workspace.name;
  const navigate = (proceed: () => void) => {
    if (nameChanged) setPendingNavigation(() => proceed);
    else proceed();
  };

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    setMobileDetail(current !== "general");
  }, [focusHeadingSeq]);

  useEffect(() => {
    setError(null);
    setConfirmation(null);
  }, [current, isAdmin]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  // Keep workspace name input synced with workspace.name without resetting the selected section
  useEffect(() => {
    setWorkspaceName(workspace.name);
  }, [workspace.name]);

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busyKey) return;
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

  const handleCopyInvite = async (link = false) => {
    if (!workspace.inviteCode) return;
    const value = link
      ? new URL(`/#/invite/${encodeURIComponent(workspace.inviteCode)}`, window.location.origin).href
      : workspace.inviteCode;
    try {
      await navigator.clipboard.writeText(value);
      if (!link) {
        window.clearTimeout(copyTimer.current);
        setCopied(true);
        copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
      }
      pushToast({ title: t(link ? "teamModal.inviteLinkCopied" : "teamModal.inviteCodeCopied"), tone: "success" });
    } catch {
      pushToast({
        title: t("teamModal.copyFailed"),
        description: value,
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

  const handleRemoveMember = async (member?: WorkspaceMemberDto) => {
    if (!isAdmin) return;
    const userId = member?.userId ?? user.id;
    setError(null);
    setBusyKey(`remove-${userId}`);
    try {
      await api.members.remove(workspace.id, userId);
      if (!member) {
        pushToast({
          title: t("teamModal.leftWorkspace", { name: workspace.name }),
          tone: "info",
        });
        onLeftWorkspace(workspace.id);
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
        title: !member
          ? t("teamModal.cannotLeave")
          : t("teamModal.cannotRemoveMember"),
        description: msg,
        tone: "error",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const sections: { id: TeamSection; label: string; icon: typeof Users }[] = [
    { id: "general", label: t("teamModal.tabGeneral"), icon: KeyRound },
    { id: "members", label: t("teamModal.tabMembers", { count: members.length }), icon: Users },
  ];
  if (isAdmin) sections.push({ id: "push", label: t("push.team"), icon: Bell });
  const title = sections.find((item) => item.id === current)?.label ?? t("teamModal.tabGeneral");
  const actionClass = "h-9 max-lg:size-11 max-lg:px-0 pointer-coarse:min-h-11";
  return (
    <main
      aria-label={t("teamModal.title")}
      data-glass-canvas="root"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <AppHeader
        {...sidebarControls}
        headingRef={headingRef}
        showMobileDescription
        title={t("teamModal.title")}
        description={`${workspace.name} · ${getWorkspaceRoleLabel(workspace.role, locale)}`}
        actions={
          <div className="flex items-center gap-1 sm:gap-2">
            {mobileDetail && (
              <Button
                ref={detailBackRef}
                variant="ghost"
                className="size-11 md:hidden"
                aria-label={t("teamModal.backToTeam")}
                onClick={() => {
                  setMobileDetail(false);
                  requestAnimationFrame(() => activeNavRef.current?.focus());
                }}
              >
                <ArrowLeft className="size-4" />
              </Button>
            )}
            <Button variant="ghost" className={cn(actionClass, mobileDetail && "max-md:hidden")} onClick={() => navigate(onBack)}
              aria-label={t("settings.backToTasks")} title={t("settings.backToTasks")}>
              <ArrowLeft className="size-4" />
              <span className="hidden lg:inline">{t("settings.backToTasks")}</span>
            </Button>
            <Button variant="outline" className={actionClass} onClick={() => onOpenAction("join")}
              aria-label={t("teamModal.tabJoin")} title={t("teamModal.tabJoin")}>
              <UserPlus className="size-4" />
              <span className="hidden lg:inline">{t("teamModal.tabJoin")}</span>
            </Button>
            <Button className={actionClass} onClick={() => onOpenAction("create")}
              aria-label={t("teamModal.tabCreate")} title={t("teamModal.tabCreate")}>
              <Plus className="size-4" />
              <span className="hidden lg:inline">{t("teamModal.tabCreate")}</span>
            </Button>
          </div>
        }
      />
      <div className={cn(settingsGridClass, "max-md:grid-rows-[minmax(0,1fr)]")}>
        <nav
          aria-label={t("teamModal.title")}
          data-glass-surface="settings-nav"
          className={cn(settingsNavClass, "max-md:max-h-full max-md:flex-col max-md:items-stretch max-md:self-start max-md:overflow-y-auto max-md:p-3", mobileDetail && "max-md:hidden")}
        >
          <div className="mb-2 space-y-2 border-b border-border pb-3">
            <Label htmlFor="team-workspace">{t("teamModal.currentWorkspace")}</Label>
            <Select value={workspace.id} onValueChange={(id) => navigate(() => onSelectWorkspace(id))} disabled={!!busyKey}>
              <SelectTrigger id="team-workspace" className="h-9 w-full max-lg:h-11 pointer-coarse:h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {workspaces.map((ws) => (
                  <SelectItem key={ws.id} value={ws.id}>{ws.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="text-xs text-muted-foreground">
              {getWorkspaceRoleLabel(workspace.role, locale)} · {t(workspace.memberCount === 1 ? "sidebar.memberCountSingular" : "sidebar.memberCountPlural", { count: workspace.memberCount })}
            </div>
          </div>
          {sections.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              ref={current === id ? activeNavRef : undefined}
              aria-current={current === id ? "page" : undefined}
              className={cn(settingsNavItemClass(current === id), "py-2")}
              onClick={() => {
                onSelectSection(id);
                setMobileDetail(true);
                requestAnimationFrame(() => detailBackRef.current?.focus());
              }}
            >
              <Icon className="size-4 shrink-0" />
              {label}
              <ChevronRight className="ml-auto size-4 md:hidden" />
            </button>
          ))}
        </nav>
        <div className={mobileDetail ? "contents" : "hidden md:contents"}>
          <SettingsPane section={current} label={title}>
            <div className="space-y-4">
              {current !== "push" && <h2 className="text-lg font-semibold tracking-tight">{title}</h2>}
              {error && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-danger-text"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {current === "general" && (
                <>
                  <SettingsCard>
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
                          className="min-w-0 flex-1 max-lg:h-11"
                        />
                        {isAdmin && (
                          <Button
                            type="submit"
                            className="h-9 max-lg:h-11 pointer-coarse:h-11"
                            disabled={!!busyKey || !nameChanged}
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
                  </SettingsCard>
                  <SettingsCard>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-foreground">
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
                        <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2 max-sm:grid-cols-[1fr_auto]">
                          <code
                            data-testid="workspace-invite-code"
                            className="rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm font-semibold tracking-widest text-foreground max-sm:col-span-2"
                          >
                            {workspace.inviteCode}
                          </code>
                          <Button
                            variant="outline"
                            onClick={() => void handleCopyInvite()}
                            disabled={!!busyKey}
                            className="h-9 max-lg:h-11 pointer-coarse:h-11"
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
                                onClick={(event) => {
                                  triggerRef.current = event.currentTarget;
                                  setConfirmation("regenerate");
                                }}
                                disabled={!!busyKey}
                                aria-label={t("teamModal.regenerateInviteTitle")}
                                className="size-9 text-text-secondary hover:text-foreground max-lg:size-11 pointer-coarse:size-11"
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
                        <Button
                          variant="outline"
                          className="h-9 w-full text-primary max-lg:h-11 pointer-coarse:h-11"
                          disabled={!!busyKey}
                          onClick={() => void handleCopyInvite(true)}
                        >
                          <Link2 className="size-4" />
                          {t("teamModal.copyInviteLink")}
                        </Button>
                        <p className="wrap-anywhere text-xs text-muted-foreground">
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
                  </SettingsCard>
                  {isAdmin && (
                    <SettingsCard className="flex items-center justify-between gap-3 border-destructive/25">
                        <div>
                          <div className="text-sm font-medium text-foreground">
                            {t("teamModal.leaveWorkspace")}
                          </div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {t("teamModal.leaveWorkspaceDesc")}
                          </div>
                        </div>
                        <Button
                          variant="destructive-outline"
                        className="shrink-0 max-lg:h-11 pointer-coarse:h-11"
                        disabled={!!busyKey}
                        onClick={(event) => {
                          triggerRef.current = event.currentTarget;
                          setConfirmation("leave");
                        }}
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          {t("teamModal.leave")}
                        </Button>
                    </SettingsCard>
                  )}
                </>
              )}
              {current === "members" && (
                <SettingsCard className="divide-y divide-border py-1 sm:py-2">
                  {members.map((member) => {
                    const isSelf = member.userId === user.id;
                    const roleBusy = busyKey === `role-${member.userId}`;
                    const removeBusy = busyKey === `remove-${member.userId}`;

                    return (
                      <div
                        key={member.userId}
                        className="grid items-center gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar
                            name={member.displayName}
                            color={member.avatarColor}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">
                                {member.displayName}
                              </span>
                              {isSelf && (
                                <Badge variant="muted" className="rounded px-1.5 py-0">
                                  {t("teamModal.youBadge")}
                                </Badge>
                              )}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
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
                              disabled={!!busyKey}
                              onClick={() => void handleRoleToggle(member)}
                              className="h-8 px-2 text-xs max-lg:h-11 pointer-coarse:h-11 font-normal text-text-secondary hover:text-foreground"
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
                                  disabled={isSelf || !!busyKey}
                                  aria-label={t("teamModal.removeMemberAria", {
                                    name: member.displayName,
                                  })}
                                  onClick={(event) => {
                                    triggerRef.current =
                                      event.currentTarget;
                                    setConfirmation({ member });
                                  }}
                                  className="max-lg:size-11 pointer-coarse:size-11 text-muted-foreground enabled:hover:bg-destructive-soft enabled:hover:text-danger-text"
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
                </SettingsCard>
              )}
              {current === "push" && isAdmin && (
                <PushNotifications key={`${user.id}:${workspace.id}`} workspace={workspace} scope="team" />
              )}
            </div>
          </SettingsPane>
        </div>
      </div>

      <AlertDialog open={pendingNavigation !== null} onOpenChange={(open) => { if (!open) setPendingNavigation(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("teamModal.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("teamModal.discardName")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingNavigation?.()}>{t("teamModal.discard")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={isAdmin && confirmation !== null}
        onOpenChange={(open) => { if (!open) setConfirmation(null); }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            if (isFocusableLiveElement(triggerRef.current)) {
              event.preventDefault();
              triggerRef.current.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmation === "regenerate" ? t("teamModal.regenerateInviteTitle")
                : confirmation === "leave" ? t("teamModal.leaveWorkspace")
                : t("teamModal.removeMemberDialogTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmation === "regenerate" ? t("teamModal.regeneratePrompt")
                : confirmation === "leave" ? t("teamModal.leavePrompt", { name: workspace.name })
                : confirmation && t("teamModal.removeMemberPrompt", { name: confirmation.member.displayName })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmation === "regenerate") void handleRegenerateInvite();
                else if (confirmation === "leave") void handleRemoveMember();
                else if (confirmation) void handleRemoveMember(confirmation.member);
              }}
            >
              {confirmation === "regenerate" ? t("teamModal.regenerateInviteTitle")
                : confirmation === "leave" ? t("teamModal.leave")
                : t("teamModal.confirmRemoveMember")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
