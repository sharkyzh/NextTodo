import { useEffect, useMemo, useRef, useState } from "react";
import type { AdminUser } from "@contracts/api";
import { Building2, ChevronRight, Info, RotateCcw } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  AdminDialog,
  Confirm,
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
import { formatLogAction, formatLogDetail } from "./adminLogFormat";

const USERS_PAGE_SIZE = 20;

export function Applications() {
  const {
    data: { users },
    t,
    canEdit,
    busy,
    save,
    date,
  } = useAdmin();
  const [filter, setFilter] = useState<"pending" | "active" | "rejected">("pending");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<"all" | "public" | "invited">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState<{ ids: string[]; approve: boolean }>();
  const [rejectReason, setRejectReason] = useState("");
  const selectAllRef = useRef<HTMLInputElement>(null);

  const tabBuckets = useMemo(() => {
    const pendingList = users.filter((item) => item.status === "pending");
    const approvedList = users.filter(
      (item) => (item.status === "active" || item.status === "disabled") && item.reviewedAt,
    );
    const rejectedList = users.filter((item) => item.status === "rejected");
    return {
      pending: pendingList,
      active: approvedList,
      rejected: rejectedList,
    };
  }, [users]);

  const term = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      tabBuckets[filter].filter((item) => {
        if (source === "public" && item.invitedTeam) return false;
        if (source === "invited" && !item.invitedTeam) return false;
        if (!term) return true;
        return `${item.displayName} ${item.email} ${item.reason} ${item.invitedTeam ?? ""}`
          .toLowerCase()
          .includes(term);
      }),
    [tabBuckets, filter, source, term],
  );

  const visibleIdsKey = rows.map((r) => r.id).join(",");
  useEffect(() => {
    const visibleSet = new Set(rows.map((r) => r.id));
    setSelected((prev) => {
      const next = prev.filter((id) => visibleSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [visibleIdsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const editable = canEdit && filter === "pending";
  const marked = rows.filter((row) => selected.includes(row.id));
  const allSelected = rows.length > 0 && marked.length === rows.length;
  const someSelected = marked.length > 0 && marked.length < rows.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const hasFilters = Boolean(query.trim() || source !== "all");
  const emptyText = hasFilters
    ? t("admin.emptyFiltered")
    : filter === "pending"
      ? t("admin.emptyPending")
      : filter === "active"
        ? t("admin.emptyApproved")
        : t("admin.emptyRejected");

  function openReview(ids: string[], approve: boolean) {
    setRejectReason("");
    setReview({ ids, approve });
  }

  return (
    <div className="space-y-4">
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-3 space-y-0">
        <div
          role="radiogroup"
          aria-label={t("admin.reviewTab")}
          className="underline-tabs max-w-full border-b border-border"
        >
          {(["pending", "active", "rejected"] as const).map((status, index, list) => {
            const active = filter === status;
            const count = tabBuckets[status].length;
            return (
              <button
                key={status}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => {
                  setFilter(status);
                  setSelected([]);
                }}
                onKeyDown={(event) => {
                  let nextIdx: number | null = null;
                  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                    nextIdx = (index + 1) % list.length;
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                    nextIdx = (index - 1 + list.length) % list.length;
                  }
                  if (nextIdx !== null) {
                    event.preventDefault();
                    setFilter(list[nextIdx]);
                    setSelected([]);
                    event.currentTarget.parentElement
                      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                      [nextIdx]?.focus();
                  }
                }}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 px-1 whitespace-nowrap forced-colors:focus-visible:outline-2 min-[360px]:px-2 sm:px-3"
              >
                <span>{t(status === "active" ? "admin.approved" : `admin.${status}`)}</span>
                {status === "pending" && count > 0 ? (
                  <Badge variant="brand" className="px-1.5 py-0 text-[11px] tabular-nums">{count}</Badge>
                ) : (
                  <span className="text-[11px] font-normal text-muted-foreground tabular-nums">{count}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex min-w-0 flex-[1_1_21rem] flex-wrap items-center justify-end gap-2">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t("admin.searchApplicationsHint")}
            ariaLabel={t("admin.searchApplications")}
            className="min-w-[min(100%,9rem)] max-sm:[&_input]:text-xs max-sm:[&_input:placeholder-shown]:pr-1 sm:min-w-[180px] sm:max-w-xs"
          />
          <Select value={source} onValueChange={(value) => setSource(value as typeof source)}>
            <SelectTrigger aria-label={t("admin.sourceFilter")} className="h-9 w-22 bg-card max-sm:px-1.5 sm:w-36 max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              <SelectItem value="public">{t("admin.public")}</SelectItem>
              <SelectItem value="invited">{t("admin.invited")}</SelectItem>
            </SelectContent>
          </Select>
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQuery("");
                setSource("all");
              }}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {t("admin.resetFilters")}
            </Button>
          )}
        </div>
      </FilterToolbar>

      {editable && rows.length > 0 && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-3 rounded-xl border px-3.5 text-sm transition-colors",
            marked.length > 0
              ? "border-primary/30 bg-brand-soft/60 py-2.5"
              : "border-border bg-card/60 py-2",
          )}
        >
          <label className="flex items-center gap-2 font-medium text-foreground">
            <input
              ref={selectAllRef}
              type="checkbox"
              className="size-4 accent-primary"
              checked={allSelected}
              onChange={(e) => setSelected(e.target.checked ? rows.map((item) => item.id) : [])}
            />
            {t("admin.selectAll")}
          </label>
          <span
            className={cn(
              "mr-auto tabular-nums",
              marked.length > 0 ? "font-medium text-foreground" : "text-text-secondary",
            )}
          >
            {t("admin.selected", { count: marked.length })}
          </span>
          <Button
            size="sm"
            disabled={!marked.length || marked.length > 100 || busy}
            onClick={() => openReview(marked.map((u) => u.id), true)}
          >
            {t("admin.approve")}
          </Button>
          <Button
            variant="destructive-outline"
            size="sm"
            disabled={!marked.length || marked.length > 100 || busy}
            onClick={() => openReview(marked.map((u) => u.id), false)}
          >
            {t("admin.reject")}
          </Button>
          {marked.length > 100 && (
            <p role="alert" className="w-full text-danger-text">
              {t("admin.maxReview")}
            </p>
          )}
        </div>
      )}

      <Table
        headers={[
          t("admin.applicant"),
          t("admin.submittedVia"),
          t("admin.reason"),
          t("admin.submitted"),
          ...(filter !== "pending" ? [t("admin.reviewedAt")] : []),
          ...(filter === "rejected" ? [t("admin.rejection")] : []),
          ...(editable ? [t("admin.action")] : []),
        ]}
        empty={
          <div className="space-y-2">
            <p>{emptyText}</p>
            {hasFilters && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setSource("all");
                }}
              >
                {t("admin.resetFilters")}
              </Button>
            )}
          </div>
        }
        rows={rows.map((user) => ({
          key: user.id,
          selected: editable && selected.includes(user.id),
          cells: [
            editable ? (
              <label className="flex items-center gap-3 md:min-w-44">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={selected.includes(user.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, user.id]
                        : selected.filter((id) => id !== user.id),
                    )
                  }
                />
                <UserIdentity user={user} />
              </label>
            ) : (
              <div className="flex items-center gap-3 md:min-w-44">
                <UserIdentity user={user} />
              </div>
            ),
            user.invitedTeam || t("admin.public"),
            user.reason || "—",
            date(user.createdAt),
            ...(filter !== "pending" ? [date(user.reviewedAt)] : []),
            ...(filter === "rejected" ? [user.rejection || "—"] : []),
            ...(editable
              ? [
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => openReview([user.id], true)}
                    >
                      {t("admin.approve")}
                    </Button>
                    <Button
                      variant="destructive-outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => openReview([user.id], false)}
                    >
                      {t("admin.reject")}
                    </Button>
                  </div>,
                ]
              : []),
          ],
        }))}
      />

      {review && (
        <AdminDialog
          title={t(review.approve ? "admin.approve" : "admin.reject")}
          close={() => setReview(undefined)}
        >
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const reason = review.approve ? undefined : rejectReason.trim() || undefined;
              if (await save("review", { ...review, reason })) {
                setReview(undefined);
                setRejectReason("");
                setSelected([]);
              }
            }}
          >
            <p>{t("admin.confirmCount", { count: review.ids.length })}</p>
            <p className="max-h-36 overflow-auto text-sm text-text-secondary wrap-anywhere">
              {rows
                .filter((row) => review.ids.includes(row.id))
                .map((row) => row.email)
                .join(", ")}
            </p>
            {!review.approve && (
              <div className="space-y-2">
                <label className="block text-sm">
                  {t("admin.rejection")}
                  <Textarea
                    name="reason"
                    rows={3}
                    maxLength={500}
                    className="mt-1.5"
                    value={rejectReason}
                    onChange={(event) => setRejectReason(event.target.value)}
                  />
                </label>
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">{t("admin.rejectQuickReasons")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(["admin.rejectChip1", "admin.rejectChip2", "admin.rejectChip3"] as const).map(
                      (chipKey) => (
                        <Button
                          key={chipKey}
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setRejectReason(t(chipKey))}
                        >
                          {t(chipKey)}
                        </Button>
                      ),
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button disabled={busy} variant="outline" onClick={() => setReview(undefined)}>
                {t("common.cancel")}
              </Button>
              <Button
                disabled={busy}
                type="submit"
                variant={review.approve ? "default" : "destructive"}
              >
                {t("admin.confirm")}
              </Button>
            </div>
          </form>
        </AdminDialog>
      )}
    </div>
  );
}

function registrationDay(value: string) {
  const day = new Date(value);
  return new Date(day.getTime() - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function UserIdentity({ user }: { user: AdminUser }) {
  const avatarColor = user.avatarColor || "var(--primary)";
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar
        name={user.displayName}
        color={avatarColor}
        className={user.avatarColor ? undefined : "text-primary-foreground"}
        size="md"
        singleInitial
        aria-hidden="true"
      />
      <span className="min-w-0 font-medium">
        {user.displayName}
        <small className="block truncate text-xs font-normal text-text-secondary">
          {user.email}
        </small>
      </span>
    </span>
  );
}

function UserStatus({ status }: { status: AdminUser["status"] }) {
  const { t } = useAdmin();
  return (
    <StatusBadge tone={status === "active" ? "success" : status === "pending" ? "warning" : "danger"}>
      {t(`admin.${status}`)}
    </StatusBadge>
  );
}

type UserSort = "newest" | "storage_desc" | "last_login_desc" | "owned_desc";

export function UsersView({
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
    data: { users, teams, settings },
    byId,
    date,
    limit,
    t,
  } = useAdmin();
  const [query, setQuery] = useState(() => initialQuerySeed?.query ?? "");
  const [status, setStatus] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [sort, setSort] = useState<UserSort>("newest");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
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

  const user = byId.get(selected);
  const ownedCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const team of teams) {
      map.set(team.ownerId, (map.get(team.ownerId) ?? 0) + 1);
    }
    return map;
  }, [teams]);

  const filtered = useMemo(() => {
    const term = query.toLowerCase().trim();
    const list = users.filter(
      (item) =>
        (!status || item.status === status) &&
        (!roleFilter || item.role === roleFilter) &&
        (!start || registrationDay(item.createdAt) >= start) &&
        (!end || registrationDay(item.createdAt) <= end) &&
        (!term || `${item.displayName} ${item.email}`.toLowerCase().includes(term)),
    );
    return [...list].sort((a, b) => {
      if (sort === "storage_desc") return b.bytes - a.bytes;
      if (sort === "last_login_desc") {
        return (b.lastLoginAt ? Date.parse(b.lastLoginAt) : -1) - (a.lastLoginAt ? Date.parse(a.lastLoginAt) : -1);
      }
      if (sort === "owned_desc") {
        return (ownedCounts.get(b.id) ?? 0) - (ownedCounts.get(a.id) ?? 0);
      }
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }, [users, status, roleFilter, start, end, query, sort, ownedCounts]);

  const hasFilters = Boolean(
    query.trim() || status || roleFilter || start || end || sort !== "newest",
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / USERS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice(
    (safePage - 1) * USERS_PAGE_SIZE,
    safePage * USERS_PAGE_SIZE,
  );

  function resetFilters() {
    setQuery("");
    setStatus("");
    setRoleFilter("");
    setStart("");
    setEnd("");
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
            className="min-w-[200px]"
          />
          <Select
            value={status || "all"}
            onValueChange={(value) => {
              setStatus(value === "all" ? "" : value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.status")} className="h-9 w-32 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              {(["pending", "active", "rejected", "disabled"] as const).map((state) => (
                <SelectItem key={state} value={state}>
                  {t(`admin.${state}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={roleFilter || "all"}
            onValueChange={(value) => {
              setRoleFilter(value === "all" ? "" : value);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.roleFilter")} className="h-9 w-36 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("admin.all")}</SelectItem>
              {(["root", "operator", "auditor", "none"] as const).map((role) => (
                <SelectItem key={role} value={role}>
                  {t(`admin.role.${role}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={sort}
            onValueChange={(value) => {
              setSort(value as UserSort);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t("admin.sortBy")} className="h-9 w-44 bg-card max-md:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">{t("admin.sortNewest")}</SelectItem>
              <SelectItem value="storage_desc">{t("admin.sortStorageDesc")}</SelectItem>
              <SelectItem value="last_login_desc">{t("admin.sortLastLoginDesc")}</SelectItem>
              <SelectItem value="owned_desc">{t("admin.sortOwnedDesc")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
          <div className="flex items-center gap-1.5">
            <span className="whitespace-nowrap">{t("admin.startDate")}</span>
            <DatePicker
              value={start || null}
              onChange={(next) => {
                const nextStart = next ?? "";
                setStart(nextStart);
                if (nextStart && end && nextStart > end) {
                  setEnd("");
                }
                setPage(1);
              }}
              placeholder={t("admin.startDate")}
              ariaLabel={t("admin.startDate")}
              className="h-8 w-36 bg-card text-xs max-md:h-10"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="whitespace-nowrap">{t("admin.endDate")}</span>
            <DatePicker
              value={end || null}
              onChange={(next) => {
                const nextEnd = next ?? "";
                setEnd(nextEnd);
                if (nextEnd && start && nextEnd < start) {
                  setStart("");
                }
                setPage(1);
              }}
              placeholder={t("admin.endDate")}
              ariaLabel={t("admin.endDate")}
              className="h-8 w-36 bg-card text-xs max-md:h-10"
            />
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {t("admin.resetFilters")}
            </Button>
          )}
          <span className="ml-auto tabular-nums">
            {t("admin.filteredCount", { filtered: filtered.length, total: users.length })}
          </span>
        </div>
      </FilterToolbar>

      <Table
        headers={[
          t("admin.users"),
          t("admin.status"),
          t("admin.role"),
          { label: t("admin.owned"), align: "right" },
          { label: t("admin.usage"), align: "right" },
          t("admin.registered"),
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
        rows={pageRows.map((item) => ({
          key: item.id,
          cells: [
            <button
              type="button"
              className="group flex w-full items-center gap-2 rounded-lg text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-ring md:min-w-44"
              onClick={() => onSelect(item.id)}
            >
              <UserIdentity user={item} />
              <ChevronRight
                aria-hidden="true"
                className="ml-auto size-4 shrink-0 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100"
              />
            </button>,
            <UserStatus status={item.status} />,
            <span className="whitespace-nowrap text-text-secondary">
              {t(`admin.role.${item.role}`)}
            </span>,
            (ownedCounts.get(item.id) ?? 0) + " / " + limit(item.createLimit ?? settings.createLimit),
            size(item.bytes),
            date(item.createdAt),
          ],
        }))}
      />

      <PaginationBar
        page={safePage}
        pageSize={USERS_PAGE_SIZE}
        total={filtered.length}
        onPageChange={setPage}
      />

      {user && (
        <DetailSheet title={user.displayName} close={() => onSelect("")}>
          <UserDetails
            key={`${user.id}:${user.status}:${user.role}:${user.createLimit ?? ""}:${user.userMb ?? ""}`}
            user={user}
          />
        </DetailSheet>
      )}
    </div>
  );
}

function UserDetails({ user }: { user: AdminUser }) {
  const {
    data: { settings, teams, diagnostics, logs },
    current,
    teamsById,
    canEdit,
    root,
    busy,
    save,
    name,
    date,
    t,
    navigate,
  } = useAdmin();
  const { id, email, status } = user;
  const [role, setRole] = useState(user.role);
  const [password, setPassword] = useState("");
  const editable =
    canEdit && current.id !== id && (root || user.role === "none");
  const active = status === "active";
  const ownedTeams = teams.filter((team) => team.ownerId === id);
  const joinedTeams = teams.filter((team) => team.memberIds.includes(id));

  const recentLogs = useMemo(
    () => logs.filter((entry) => entry.target === id).slice(0, 5),
    [logs, id],
  );
  const formatHelpers = useMemo(
    () => ({
      t,
      resolveName: (entityId: string) => teamsById.get(entityId)?.name ?? name(entityId),
      formatDate: date,
    }),
    [t, teamsById, name, date],
  );

  const renderTeamChips = (list: typeof teams) =>
    list.length > 0 ? (
      <div className="flex flex-wrap justify-end gap-1.5">
        {list.map((team) => (
          <button
            key={team.id}
            type="button"
            onClick={() => navigate("teams", team.id)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
              team.disabled && "border-destructive/30 bg-danger-badge-bg text-danger-text",
            )}
          >
            <Building2 className="size-3 shrink-0" aria-hidden="true" />
            <span className="max-w-36 truncate">{team.name}</span>
          </button>
        ))}
      </div>
    ) : (
      "—"
    );

  return (
    <>
      <div
        data-detail-hero="user"
        className="flex items-center gap-3.5 rounded-xl border border-border bg-muted/45 p-4"
      >
        <Avatar
          name={user.displayName}
          color={user.avatarColor || "var(--primary)"}
          className={user.avatarColor ? undefined : "text-primary-foreground"}
          size="lg"
          singleInitial
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-foreground">{user.displayName}</p>
          <p className="break-all text-xs text-text-secondary">{email}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <UserStatus status={status} />
            <Badge variant="outline" className="text-xs font-normal text-text-secondary">
              {t(`admin.role.${user.role}`)}
            </Badge>
          </div>
        </div>
      </div>

      <Details
        items={[
          [t("admin.registered"), date(user.createdAt)],
          [t("admin.lastLogin"), date(user.lastLoginAt)],
          [t("admin.owned"), renderTeamChips(ownedTeams)],
          [t("admin.joined"), renderTeamChips(joinedTeams)],
          [t("admin.usage"), size(user.bytes)],
        ]}
      />

      {!root && current.id !== id && user.role !== "none" && user.role !== "root" && (
        <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-xs text-text-secondary">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <p>{t("admin.demoteBeforeActions")}</p>
        </div>
      )}

      {editable && (active || status === "disabled") && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Confirm
              label={t(active ? "admin.disable" : "admin.enable")}
              danger={active}
              target={email}
              run={() => save("user", { id, action: active ? "disable" : "enable" })}
            />
            {active && (
              <Confirm
                label={t("admin.logout")}
                target={email}
                run={() => save("user", { id, action: "logout" })}
              />
            )}
            {root && active && (
              <>
                <Confirm
                  disabled={!diagnostics.mailConfigured}
                  label={t("admin.reset")}
                  target={email}
                  run={() => save("user", { id, action: "reset" })}
                />
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save("user", { id, action: "password", password: password.trim() });
                  }}
                >
                  <Button
                    variant="outline"
                    type="submit"
                    disabled={password.trim().length < 8 || password.length > 128 || busy}
                  >
                    {t("admin.setPassword")}
                  </Button>
                </form>
              </>
            )}
          </div>
          {root && active && !diagnostics.mailConfigured && (
            <p className="text-xs text-muted-foreground">{t("admin.resetRequiresMail")}</p>
          )}
          {root && !diagnostics.mailConfigured && (
            <p className="text-xs text-muted-foreground">{t("admin.smtpConfigHint")}</p>
          )}
          {root && active && (
            <label className="flex items-center gap-2 text-xs text-text-secondary">
              <span className="shrink-0">{t("admin.newPassword")}</span>
              <Input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                maxLength={128}
                className="h-8 max-w-56"
              />
            </label>
          )}
        </div>
      )}

      <Panel title={t("admin.quota")}>
        {editable && <p className="text-xs text-text-secondary">{t("admin.quotaHelp")}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editable) return;
            const form = new FormData(e.currentTarget);
            void save("user", {
              id,
              action: "quota",
              createLimit: readLimit(form, "createLimit"),
              userMb: readLimit(form, "userMb"),
            });
          }}
        >
          <fieldset className="grid grid-cols-2 gap-3" disabled={busy}>
            <LimitField
              name="createLimit"
              value={user.createLimit}
              inherit={settings.createLimit}
              readOnly={!editable}
            />
            <LimitField name="userMb" value={user.userMb} inherit={settings.userMb} readOnly={!editable} />
            {editable && (
              <Button className="col-span-2 justify-self-end" type="submit">
                {t("common.save")}
              </Button>
            )}
          </fieldset>
        </form>
      </Panel>

      {root && current.id !== id && user.role !== "root" && active && role !== "root" && (
        <Panel title={t("admin.role")}>
          <p className="text-xs text-text-secondary">{t("admin.roleChange")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={role} onValueChange={(value) => setRole(value as AdminUser["role"])}>
              <SelectTrigger className="h-9 flex-1" aria-label={t("admin.role")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["none", "operator", "auditor"] as const).map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`admin.role.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Confirm
              label={t("common.save")}
              disabled={role === user.role}
              target={email + " · " + t(`admin.role.${role}`)}
              run={() => save("user", { id, action: "role", role })}
            />
          </div>
        </Panel>
      )}

      <Panel
        title={t("admin.recentLogs")}
        actions={
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            onClick={() => navigate("logs", "", { logFilter: email })}
          >
            {t("admin.viewAllLogs")}
          </Button>
        }
      >
        {recentLogs.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("admin.noRecentLogs")}</p>
        ) : (
          <ul className="space-y-2">
            {recentLogs.map((entry, idx) => {
              const actionInfo = formatLogAction(entry.action, t);
              const detailText = formatLogDetail(entry, formatHelpers);
              return (
                <li
                  key={`${entry.at}-${idx}`}
                  className="rounded-lg border border-border bg-muted/35 px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant={actionInfo.variant} className="text-[11px]">
                      {actionInfo.label}
                    </Badge>
                    <span className="text-muted-foreground tabular-nums">{date(entry.at)}</span>
                  </div>
                  <p className="mt-1 text-text-secondary wrap-anywhere">
                    <span className="font-medium text-foreground">{name(entry.actorId)}</span>
                    {detailText !== "—" && ` · ${detailText}`}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
