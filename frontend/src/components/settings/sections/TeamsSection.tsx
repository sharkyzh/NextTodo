import type { WorkspaceSummaryDto } from "@contracts/api";
import {
  ArrowRightLeft,
  Plus,
  Settings,
  UserPlus,
  Users,
} from "lucide-react";
import type { TeamModalTab } from "@/components/modals/TeamSettingsModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useI18n } from "@/lib/i18n";
import { getWorkspaceRoleLabel } from "@/lib/taskMeta";
import { cn } from "@/lib/utils";

interface TeamsSectionProps {
  workspaces: WorkspaceSummaryDto[];
  activeWorkspace?: WorkspaceSummaryDto;
  onSelectWorkspace?: (workspaceId: string) => void;
  onOpenTeamModal?: (tab: TeamModalTab) => void;
}

export function TeamsSection({
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onOpenTeamModal,
}: TeamsSectionProps) {
  const { locale, t } = useI18n();

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <div>
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {t("settings.workspaces.title")}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("settings.workspaces.description")}
        </p>
      </div>

      {/* Joined Workspaces List */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("settings.workspaces.joinedListTitle", {
            count: workspaces.length,
          })}
        </h3>

        <div className="space-y-2.5">
          {workspaces.map((ws) => {
            const isActive = ws.id === activeWorkspace?.id;
            const monogram = (
              Array.from(ws.name.trim())[0] ?? "?"
            ).toUpperCase();
            const memberCountLabel =
              ws.memberCount === 1
                ? t("sidebar.memberCountSingular", { count: ws.memberCount })
                : t("sidebar.memberCountPlural", { count: ws.memberCount });

            return (
              <div
                key={ws.id}
                data-testid={`settings-workspace-${ws.id}`}
                data-glass-surface="settings-card"
                data-selected={isActive || undefined}
                className={cn(
                  "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
                  isActive
                    ? "border-primary/40 bg-brand-soft/45"
                    : "border-border bg-card",
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold",
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-sidebar text-foreground",
                    )}
                  >
                    {monogram}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {ws.name}
                      </span>
                      {isActive && (
                        <Badge variant="brand">
                          {t("settings.workspaces.currentBadge")}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge
                        variant={ws.role === "admin" ? "secondary" : "muted"}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {getWorkspaceRoleLabel(ws.role, locale)}
                      </Badge>
                      <span className="tabular-nums">{memberCountLabel}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {isActive ? (
                    <>
                      {onOpenTeamModal && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenTeamModal("general")}
                          >
                            <Settings className="h-3.5 w-3.5" />
                            {t("settings.workspaces.teamSettings")}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenTeamModal("members")}
                          >
                            <Users className="h-3.5 w-3.5" />
                            {t("settings.workspaces.members")}
                          </Button>
                        </>
                      )}
                    </>
                  ) : (
                    onSelectWorkspace && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onSelectWorkspace(ws.id)}
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        {t("settings.workspaces.switch")}
                      </Button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {onOpenTeamModal && (
        <>
          <Separator />

          {/* Quick Actions Footer Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onOpenTeamModal("create")}
              data-glass-surface="settings-card"
              className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:border-input hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-sidebar text-primary transition-colors group-hover:border-primary/30 group-hover:bg-brand-soft"
              >
                <Plus className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  {t("settings.workspaces.createTitle")}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t("settings.workspaces.createDesc")}
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenTeamModal("join")}
              data-glass-surface="settings-card"
              className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors outline-none hover:border-input hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-sidebar text-primary transition-colors group-hover:border-primary/30 group-hover:bg-brand-soft"
              >
                <UserPlus className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  {t("settings.workspaces.joinTitle")}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t("settings.workspaces.joinDesc")}
                </span>
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
