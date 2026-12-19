import { useEffect, useMemo, useRef, useState } from "react";
import type { AdminTeam } from "@contracts/api";
import { Building2, ChevronRight, Crown, RotateCcw } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { TranslationKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  Confirm,
  ConfirmDialog,
  Details,
  DetailSheet,
  FilterToolbar,
  LimitField,
  PaginationBar,
  Panel,
  SearchField,
  StatusBadge,
  Table,
  readLimit,
  size,
  useAdmin,
} from "./AdminControls";

const TEAMS_PAGE_SIZE = 20;
const INVITE_HISTORY_COLLAPSED = 10;

type TeamInviteStatus = "team_disabled" | "active" | "revoked" | "expired" | "exhausted";
type TeamSort = "newest" | "storage_desc" | "tasks_desc" | "members_desc";

const INVITE_STATUS_KEYS: Record<TeamInviteStatus, TranslationKey> = {
  active: "admin.active",
  team_disabled: "admin.teamDisabled",
  revoked: "admin.revoked",
  expired: "admin.expired",
  exhausted: "admin.exhausted",
};

function getInviteStatus(team: AdminTeam): TeamInviteStatus {
  if (team.disabled) return "team_disabled";
  if (team.inviteRevoked) return "revoked";
  if (team.inviteExpiresAt && Date.parse(team.inviteExpiresAt) <= Date.now()) return "expired";
  if (team.inviteLimit >= 0 && team.inviteUses >= team.inviteLimit) return "exhausted";
  return "active";
}

export function TeamsView({
  selected,
  onSelect,
  initialQuerySeed,
  onConsumeInitialQuery,
}: {
  selected: string;
  onSelect: (id: string) => void;
  initialQuerySeed?: { query: string; token: number } | null;
  onConsumeInitialQuery?: (token: number) => void;
}) {
  const {
    data: { teams, settings },
    t,
    limit,
    name,
    byId,
  } = useAdmin();
  const [query, setQuery] = useState(() => initialQuerySeed?.query ?? "");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">("all");
  const [inviteFilter, setInviteFilter] = useState<"all" | TeamInviteStatus>("all");
  const [sort, setSort] = useState<TeamSort>("newest");
  const [page, setPage] = useState(1);
  const lastConsumedTokenRef = useRef<number | null>(initialQuerySeed?.token ?? null);

  useEffect(() => {
    if (!initialQuerySeed) return;
    if (lastConsumedTokenRef.current !== initialQuerySeed.token) {
      lastConsumedTokenRef.current = initialQuerySeed.token;
      setQuery(initialQuerySeed.query);
      setPage(1);
    }
    onConsumeInitialQuery?.(initialQuerySeed.token);
  }, [initialQuerySeed, onConsumeInitialQuery]);

  const selectedTeam = teams.find((team) => team.id === selected);
  const selectedCandidatesSignature = selectedTeam
    ? selectedTeam.memberIds
        .filter((member) => member !== selectedTeam.ownerId && byId.get(member)?.status === "active")
        .join(",")
    : "";

  const filtered = useMemo(() => {
    const term = query.toLowerCase().trim();
    const list = teams.filter((team) => {
      if (statusFilter === "active" && team.disabled) return false;
      if (statusFilter === "disabled" && !team.disabled) return false;
      if (inviteFilter !== "all" && getInviteStatus(team) !== inviteFilter) return false;
      if (!term) return true;
      return [team.name, name(team.ownerId), byId.get(team.ownerId)?.email ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
    return [...list].sort((a, b) => {
      if (sort === "storage_desc") return b.bytes - a.bytes;
      if (sort === "tasks_desc") return b.taskCount - a.taskCount;
      if (sort === "members_desc") return b.memberIds.length - a.memberIds.length;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }, [teams, statusFilter, inviteFilter, query, sort, name, byId]);

  const hasFilters = Boolean(
    query.trim() || statusFilter !== "all" || inviteFilter !== "all" || sort !== "newest",
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / TEAMS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice(
    (safePage - 1) * TEAMS_PAGE_SIZE,
    safePage * TEAMS_PAGE_SIZE,
  );

  function resetFilters() {
    setQuery("");
    setStatusFilter("all");
    setInviteFilter("all");
    setSort("newest");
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
            placeholder={t("admin.searchTeams")}
            ariaLabel={t("admin.searchTeams")}
            className="min-w-[200px]"
          />
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value as typeof statusFilter);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.status")} className="h-9 w-32 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              <SelectItem value="active">{t("admin.active")}</SelectItem>
              <SelectItem value="disabled">{t("admin.disabled")}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={inviteFilter}
            onValueChange={(value) => {
              setInviteFilter(value as typeof inviteFilter);
              setPage(1);
            }}
          >
            <SelectTrigger
              aria-label={t("admin.inviteStatusFilter")}
              className="h-9 w-36 bg-card max-md:h-11"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              {(["active", "team_disabled", "revoked", "expired", "exhausted"] as const).map((st) => (
                <SelectItem key={st} value={st}>
                  {t(INVITE_STATUS_KEYS[st])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={sort}
            onValueChange={(value) => {
              setSort(value as TeamSort);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.sortBy")} className="h-9 w-44 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">{t("admin.sortNewest")}</SelectItem>
              <SelectItem value="storage_desc">{t("admin.sortStorageDesc")}</SelectItem>
              <SelectItem value="tasks_desc">{t("admin.sortTasksDesc")}</SelectItem>
              <SelectItem value="members_desc">{t("admin.sortMembersDesc")}</SelectItem>
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {t("admin.resetFilters")}
            </Button>
          )}
        </div>

        <div className="flex justify-end text-xs text-text-secondary tabular-nums">
          {t("admin.filteredCount", { filtered: filtered.length, total: teams.length })}
        </div>
      </FilterToolbar>

      <Table
        headers={[
          t("admin.teamName"),
          t("admin.owner"),
          { label: t("admin.members"), align: "right" },
          { label: t("admin.tasks"), align: "right" },
          { label: t("admin.usage"), align: "right" },
          t("admin.status"),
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
        rows={pageRows.map((team) => ({
          key: team.id,
          cells: [
            <button
              type="button"
              className="group flex w-full items-center gap-2.5 rounded-lg text-left font-medium hover:text-primary focus-visible:ring-2 focus-visible:ring-ring md:min-w-32"
              onClick={() => onSelect(team.id)}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-primary">
                <Building2 className="size-4" aria-hidden="true" />
              </span>
              <span className="truncate">{team.name}</span>
              <ChevronRight
                aria-hidden="true"
                className="ml-auto size-4 shrink-0 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100"
              />
            </button>,
            name(team.ownerId),
            team.memberIds.length + " / " + limit(team.memberLimit ?? settings.memberLimit),
            team.taskCount,
            size(team.bytes),
            <StatusBadge tone={team.disabled ? "danger" : "success"}>
              {t(team.disabled ? "admin.disabled" : "admin.active")}
            </StatusBadge>,
          ],
        }))}
      />

      <PaginationBar
        page={safePage}
        pageSize={TEAMS_PAGE_SIZE}
        total={filtered.length}
        onPageChange={setPage}
      />

      {selectedTeam && (
        <DetailSheet title={selectedTeam.name} close={() => onSelect("")}>
          <TeamDetails
            key={`${selectedTeam.id}:${selectedTeam.disabled}:${selectedTeam.ownerId}:${selectedCandidatesSignature}:${selectedTeam.memberLimit ?? ""}:${selectedTeam.teamMb ?? ""}:${selectedTeam.inviteRevoked}:${selectedTeam.inviteExpiresAt ?? ""}:${selectedTeam.inviteLimit}:${settings.inviteDays}:${settings.inviteUses}`}
            team={selectedTeam}
          />
        </DetailSheet>
      )}
    </div>
  );
}

function TeamDetails({ team }: { team: AdminTeam }) {
  const {
    data: { settings },
    busy,
    canEdit,
    byId,
    name,
    date,
    save,
    t,
    navigate,
  } = useAdmin();
  const [ownerId, setOwnerId] = useState("");
  const { id, disabled } = team;
  const candidates = useMemo(
    () =>
      team.memberIds.filter(
        (member) => member !== team.ownerId && byId.get(member)?.status === "active",
      ),
    [team.memberIds, team.ownerId, byId],
  );
  const validOwnerId = candidates.includes(ownerId) ? ownerId : "";

  useEffect(() => {
    if (ownerId && !candidates.includes(ownerId)) {
      setOwnerId("");
    }
  }, [ownerId, candidates]);

  const transfer = async () => {
    if (!validOwnerId) return false;
    const saved = await save("team", { id, action: "transfer", ownerId: validOwnerId });
    if (saved) setOwnerId("");
    return saved;
  };

  function renderUserChip(userId: string, showOwnerCrown = false) {
    const member = byId.get(userId);
    const isOwner = userId === team.ownerId;
    const isDisabled = member?.status === "disabled";
    const label = member?.displayName ?? userId;
    return (
      <button
        key={userId}
        type="button"
        onClick={() => navigate("users", userId)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 py-0.5 pr-2.5 pl-1 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
          isOwner && "border-primary/35 bg-brand-soft/60",
          isDisabled && "border-destructive/35 bg-danger-badge-bg text-danger-text line-through",
        )}
      >
        <Avatar
          name={label}
          color={member?.avatarColor || "var(--primary)"}
          className={member?.avatarColor ? undefined : "text-primary-foreground"}
          size="xs"
          singleInitial
          aria-hidden="true"
        />
        <span className="max-w-32 truncate">{label}</span>
        {showOwnerCrown && isOwner && (
          <Crown className="size-3 shrink-0 text-primary" aria-hidden="true" />
        )}
      </button>
    );
  }

  return (
    <>
      <div
        data-detail-hero="team"
        className="space-y-3 rounded-xl border border-border bg-muted/45 p-4"
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-primary"
          >
            <Building2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-foreground">{team.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusBadge tone={disabled ? "danger" : "success"}>
                {t(disabled ? "admin.disabled" : "admin.active")}
              </StatusBadge>
              <span className="text-xs text-muted-foreground tabular-nums">
                {date(team.createdAt)}
              </span>
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2 border-t border-border/70 pt-3 text-xs">
          <div>
            <dt className="text-muted-foreground">{t("admin.members")}</dt>
            <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
              {team.memberIds.length}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("admin.tasks")}</dt>
            <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
              {team.taskCount}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("admin.usage")}</dt>
            <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
              {size(team.bytes)}
            </dd>
          </div>
        </dl>
      </div>

      <Details
        items={[
          [t("admin.owner"), <div className="flex justify-end">{renderUserChip(team.ownerId, true)}</div>],
          [
            t("admin.members"),
            team.memberIds.length > 0 ? (
              <div className="flex flex-wrap justify-end gap-1.5">
                {team.memberIds.map((memberId) => renderUserChip(memberId, true))}
              </div>
            ) : (
              "—"
            ),
          ],
        ]}
      />

      {canEdit && (
        <div className="my-4 flex justify-end">
          <Confirm
            label={t(disabled ? "admin.enable" : "admin.disable")}
            danger={!disabled}
            target={team.name}
            run={() => save("team", { id, action: disabled ? "enable" : "disable" })}
          />
        </div>
      )}

      <Panel title={t("admin.quota")}>
        {canEdit && <p className="text-xs text-text-secondary">{t("admin.quotaHelp")}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!canEdit) return;
            const form = new FormData(e.currentTarget);
            void save("team", {
              id,
              action: "quota",
              memberLimit: readLimit(form, "memberLimit"),
              teamMb: readLimit(form, "teamMb"),
            });
          }}
        >
          <fieldset className="grid grid-cols-2 gap-3" disabled={busy}>
            <LimitField
              name="memberLimit"
              value={team.memberLimit}
              inherit={settings.memberLimit}
              readOnly={!canEdit}
            />
            <LimitField name="teamMb" value={team.teamMb} inherit={settings.teamMb} readOnly={!canEdit} />
            {canEdit && (
              <Button type="submit" className="col-span-2 justify-self-end">
                {t("common.save")}
              </Button>
            )}
          </fieldset>
        </form>
      </Panel>

      {canEdit && (
        <Panel title={t("admin.transfer")}>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={validOwnerId}
              onValueChange={setOwnerId}
              disabled={candidates.length === 0 || busy}
            >
              <SelectTrigger className="h-9 min-w-0 flex-1" aria-label={t("admin.newOwner")}>
                <SelectValue placeholder={t("admin.choose")} />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((member) => (
                  <SelectItem key={member} value={member}>
                    {name(member)} · {byId.get(member)?.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Confirm
              label={t("admin.transfer")}
              disabled={!validOwnerId || candidates.length === 0}
              target={team.name + " → " + (byId.get(validOwnerId)?.email ?? "")}
              run={transfer}
            />
          </div>
          {candidates.length === 0 && (
            <p className="text-xs text-muted-foreground">{t("admin.noTransferCandidates")}</p>
          )}
        </Panel>
      )}

      <Invitations team={team} />
    </>
  );
}

function Invitations({ team }: { team: AdminTeam }) {
  const {
    data: { settings },
    t,
    byId,
    name,
    limit,
    date,
    busy,
    save,
    canEdit,
    navigate,
  } = useAdmin();
  const { id, allowRegistration, inviteRevoked, inviteExpiresAt, inviteLimit, inviteUses } = team;
  const status = getInviteStatus(team);
  const statusTone =
    status === "active"
      ? "success"
      : status === "revoked" || status === "team_disabled"
        ? "danger"
        : "warning";
  const [pendingRotate, setPendingRotate] = useState<{
    inviteDays: number;
    inviteUses: number;
  } | null>(null);
  const [rotateRevision, setRotateRevision] = useState(0);
  const [showAllHistory, setShowAllHistory] = useState(false);

  const visibleHistory = showAllHistory
    ? team.inviteHistory
    : team.inviteHistory.slice(0, INVITE_HISTORY_COLLAPSED);

  return (
    <Panel title={t("admin.invite")}>
      <Details
        items={[
          [
            t("admin.status"),
            <StatusBadge tone={statusTone}>{t(INVITE_STATUS_KEYS[status])}</StatusBadge>,
          ],
          [t("admin.inviteUsed"), inviteUses + " / " + limit(inviteLimit)],
          [
            t("admin.inviteExpires"),
            inviteExpiresAt ? date(inviteExpiresAt) : t("admin.unlimited"),
          ],
        ]}
      />

      {team.disabled && (
        <p className="rounded-lg border border-destructive/30 bg-destructive-soft/60 px-3 py-2 text-xs text-foreground">
          {t("admin.inviteTeamDisabledNote")}
        </p>
      )}

      <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
        <span>{t("admin.registration")}</span>
        {canEdit ? (
          <Switch
            aria-label={t("admin.registration")}
            checked={allowRegistration}
            disabled={busy}
            onCheckedChange={(checked) =>
              void save("team", { id, action: "registration", allowRegistration: checked })
            }
          />
        ) : (
          <span>{t(allowRegistration ? "admin.maintenanceOn" : "admin.maintenanceOff")}</span>
        )}
      </div>

      {!settings.allowInvitedRegistration && (
        <p className="text-xs text-text-secondary">{t("admin.registrationOff")}</p>
      )}

      {canEdit && (
        <form
          key={`${id}:${rotateRevision}:${settings.inviteDays}:${settings.inviteUses}`}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setPendingRotate({
              inviteDays: Number(form.get("inviteDays")),
              inviteUses: Number(form.get("inviteUses")),
            });
          }}
        >
          <p className="mb-3 text-xs text-text-secondary">{t("admin.inviteHelp")}</p>
          <fieldset disabled={busy} className="grid grid-cols-2 gap-3">
            <LimitField name="inviteDays" value={settings.inviteDays} />
            <LimitField name="inviteUses" value={settings.inviteUses} />
          </fieldset>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Confirm
              label={t("admin.revoke")}
              danger
              disabled={inviteRevoked}
              target={team.name}
              run={() => save("team", { id, action: "revoke" })}
            />
            <Button type="submit" disabled={busy}>
              {t("admin.rotate")}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={pendingRotate !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRotate(null);
        }}
        title={t("admin.rotate")}
        description={t("admin.rotateHint")}
        detail={team.name}
        busy={busy}
        onConfirm={async () => {
          if (!pendingRotate) return false;
          const ok = await save("team", {
            id,
            action: "rotate",
            inviteDays: pendingRotate.inviteDays,
            inviteUses: pendingRotate.inviteUses,
          });
          if (ok) {
            setPendingRotate(null);
            setRotateRevision((v) => v + 1);
          }
          return ok;
        }}
      />

      <div className="mt-6 space-y-2">
        <h3 className="text-sm font-semibold">{t("admin.inviteHistory")}</h3>
        <Table
          headers={[t("admin.users"), t("admin.time")]}
          rows={visibleHistory.map((item, key) => ({
            key: `${item.userId}-${item.at}-${key}`,
            cells: [
              byId.has(item.userId) ? (
                <button
                  type="button"
                  onClick={() => navigate("users", item.userId)}
                  className="rounded text-left font-medium text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {name(item.userId)}
                </button>
              ) : (
                name(item.userId)
              ),
              date(item.at),
            ],
          }))}
        />
        {team.inviteHistory.length > INVITE_HISTORY_COLLAPSED && (
          <div className="flex justify-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowAllHistory((v) => !v)}
            >
              {showAllHistory
                ? t("admin.showLessHistory")
                : t("admin.showAllHistory", { count: team.inviteHistory.length })}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
