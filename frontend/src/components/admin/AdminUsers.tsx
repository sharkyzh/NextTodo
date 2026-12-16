import { useState } from "react";
import type { AdminUser } from "@contracts/api";
import { Button } from "@/components/ui/button";
import { Confirm, Details, LimitField, Panel, Sheet, Table, inputStyle, readLimit, size, useAdmin } from "./AdminControls";

export function Applications() {
  const { data: { users }, t, canEdit, busy, save, date } = useAdmin();
  const [filter, setFilter] = useState<AdminUser["status"]>("pending");
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState<{ ids: string[]; approve: boolean }>();
  const rows = users.filter(item => filter === "active"
    ? (item.status === "active" || item.status === "disabled") && item.reviewedAt
    : item.status === filter);
  const editable = canEdit && filter === "pending";
  const marked = rows.filter(row => selected.includes(row.id));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["pending", "active", "rejected"] as const).map(status => (
          <Button key={status} variant={filter === status ? "default" : "outline"} aria-pressed={filter === status}
            onClick={() => { setFilter(status); setSelected([]); }}>
            {t(status === "active" ? "admin.approved" : `admin.${status}`)}
          </Button>
        ))}
      </div>
      {editable && rows.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-primary" checked={marked.length === rows.length}
              onChange={e => setSelected(e.target.checked ? rows.map(item => item.id) : [])} />
            {t("admin.selectAll")}
          </label>
          <span className="mr-auto text-text-secondary">{t("admin.selected", { count: marked.length })}</span>
          <Button disabled={!marked.length || marked.length > 100 || busy} onClick={() => setReview({ ids: marked.map(u => u.id), approve: true })}>{t("admin.approve")}</Button>
          <Button variant="destructive-outline" disabled={!marked.length || marked.length > 100 || busy} onClick={() => setReview({ ids: marked.map(u => u.id), approve: false })}>{t("admin.reject")}</Button>
          {marked.length > 100 && <p role="alert" className="w-full text-destructive">{t("admin.maxReview")}</p>}
        </div>
      )}
      <Table empty={!rows.length} headers={[
        t("admin.applicant"), t("admin.submittedVia"), t("admin.reason"), t("admin.submitted"),
        ...(filter !== "pending" ? [t("admin.reviewedAt")] : []),
        ...(filter === "rejected" ? [t("admin.rejection")] : []), ...(editable ? [t("admin.action")] : []),
      ]}>
        {rows.map(user => (
          <tr key={user.id}>
            <td className="min-w-44">
              <label className="flex items-center gap-3">
                {editable && (
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected.includes(user.id)}
                    onChange={e => setSelected(e.target.checked ? [...selected, user.id] : selected.filter(id => id !== user.id))} />
                )}
                <span>{user.displayName}<small className="block text-xs text-text-secondary">{user.email}</small></span>
              </label>
            </td>
            <td className="min-w-24">{user.invitedTeam || t("admin.public")}</td>
            <td className="min-w-28">{user.reason || "—"}</td><td className="min-w-28">{date(user.createdAt)}</td>
            {filter !== "pending" && <td className="min-w-28">{date(user.reviewedAt)}</td>}
            {filter === "rejected" && <td className="min-w-28">{user.rejection || "—"}</td>}
            {editable && <td>
              <div className="flex gap-1">
                <Button variant="link" onClick={() => setReview({ ids: [user.id], approve: true })}>{t("admin.approve")}</Button>
                <Button variant="destructive-ghost" onClick={() => setReview({ ids: [user.id], approve: false })}>{t("admin.reject")}</Button>
              </div>
            </td>}
          </tr>
        ))}
      </Table>
      {review && (
        <Sheet title={t(review.approve ? "admin.approve" : "admin.reject")} close={() => setReview(undefined)}>
          <form className="space-y-4" onSubmit={async e => {
            e.preventDefault();
            const reason = new FormData(e.currentTarget).get("reason")?.toString().trim();
            if (await save("review", { ...review, reason })) {
              setReview(undefined);
              setSelected([]);
            }
          }}>
            <p>{t("admin.confirmCount", { count: review.ids.length })}</p>
            <p className="max-h-36 overflow-auto text-sm text-text-secondary wrap-anywhere">
              {rows.filter(row => review.ids.includes(row.id)).map(row => row.email).join(", ")}
            </p>
            {!review.approve && (
              <label className="block text-sm">{t("admin.rejection")}
                <textarea name="reason" rows={3} maxLength={500} className={inputStyle + " mt-1 w-full"} />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button disabled={busy} variant="outline" onClick={() => setReview(undefined)}>{t("common.cancel")}</Button>
              <Button disabled={busy} type="submit" variant={review.approve ? "default" : "destructive"}>{t("admin.confirm")}</Button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  );
}

function registrationDay(value: string) {
  const day = new Date(value);
  return new Date(day.getTime() - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function UsersView() {
  const { data: { users, teams, settings }, byId, date, limit, t } = useAdmin();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [selected, setSelected] = useState("");
  const user = byId.get(selected);
  const rows = users.filter(item =>
    (!status || item.status === status) &&
    (!start || registrationDay(item.createdAt) >= start) &&
    (!end || registrationDay(item.createdAt) <= end) &&
    (item.displayName + " " + item.email).toLowerCase().includes(query.toLowerCase().trim()));
  const counts = new Map<string, number>();
  for (const team of teams) counts.set(team.ownerId, (counts.get(team.ownerId) ?? 0) + 1);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input type="search" className={inputStyle + " min-w-36 flex-1"} placeholder={t("admin.search")}
          aria-label={t("admin.search")} value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label={t("admin.status")} className={inputStyle} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">{t("admin.all")}</option>
          {(["pending", "active", "rejected", "disabled"] as const).map(state => <option key={state} value={state}>{t(`admin.${state}`)}</option>)}
        </select>
        <input className={inputStyle} aria-label={t("admin.startDate")} title={t("admin.startDate")} type="date" max={end} value={start} onChange={e => setStart(e.target.value)} />
        <input className={inputStyle} aria-label={t("admin.endDate")} title={t("admin.endDate")} type="date" min={start} value={end} onChange={e => setEnd(e.target.value)} />
      </div>
      <Table empty={!rows.length} headers={[t("admin.users"), t("admin.status"), t("admin.role"), t("admin.owned"), t("admin.usage"), t("admin.registered")]}>
        {rows.map(item => (
          <tr key={item.id}>
            <td className="min-w-40">
              <button className="text-left text-primary hover:underline" onClick={() => setSelected(item.id)}>
                {item.displayName}<small className="block text-xs text-text-secondary">{item.email}</small>
              </button>
            </td>
            <td className="whitespace-nowrap">{t(`admin.${item.status}`)}</td>
            <td className="whitespace-nowrap">{t(`admin.role.${item.role}`)}</td>
            <td>{counts.get(item.id) ?? 0} / {limit(item.createLimit ?? settings.createLimit)}</td>
            <td>{size(item.bytes)}</td><td className="min-w-28">{date(item.createdAt)}</td>
          </tr>
        ))}
      </Table>
      {user && <Sheet title={user.displayName} close={() => setSelected("")}>
        <UserDetails user={user} />
      </Sheet>}
    </>
  );
}

function UserDetails({ user }: { user: AdminUser }) {
  const { data: { settings, teams, diagnostics }, current, canEdit, root, busy, save, date, t } = useAdmin();
  const { id, email, status } = user;
  const [role, setRole] = useState(user.role);
  const editable = canEdit && current.id !== id && user.role === "none";
  const active = status === "active";
  return (
    <>
      <Details items={[
        [t("auth.email"), email], [t("admin.status"), t(`admin.${status}`)],
        [t("admin.role"), t(`admin.role.${user.role}`)],
        [t("admin.registered"), date(user.createdAt)], [t("admin.lastLogin"), date(user.lastLoginAt)],
        [t("admin.owned"), teams.filter(team => team.ownerId === id).map(team => team.name).join(", ")],
        [t("admin.joined"), teams.filter(team => team.memberIds.includes(id)).map(team => team.name).join(", ")],
        [t("admin.usage"), size(user.bytes)],
      ]} />
      {editable && (active || status === "disabled") && (
        <div className="my-4 flex flex-wrap gap-2">
          <Confirm label={t(active ? "admin.disable" : "admin.enable")} danger={active} target={email}
            run={() => save("user", { id, action: active ? "disable" : "enable" })} />
          {active && <Confirm label={t("admin.logout")} target={email} run={() => save("user", { id, action: "logout" })} />}
          {root && active && <Confirm disabled={!diagnostics.mailConfigured} label={t("admin.reset")} target={email}
            run={() => save("user", { id, action: "reset" })} />}
        </div>
      )}
      <Panel title={t("admin.quota")}>
        <p className="text-xs text-text-secondary">{t("admin.quotaHelp")}</p>
        <form onSubmit={e => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void save("user", { id, action: "quota", createLimit: readLimit(form, "createLimit"), userMb: readLimit(form, "userMb") });
        }}>
          <fieldset className="grid grid-cols-2 gap-3" disabled={!editable || busy}>
            <LimitField name="createLimit" value={user.createLimit} inherit={settings.createLimit} />
            <LimitField name="userMb" value={user.userMb} inherit={settings.userMb} />
            {editable && <Button className="col-span-2 justify-self-end" type="submit">{t("common.save")}</Button>}
          </fieldset>
        </form>
      </Panel>
      {root && current.id !== id && user.role !== "root" && active && role !== "root" && (
        <Panel title={t("admin.role")}>
          <p className="text-xs text-text-secondary">{t("admin.roleChange")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <select className={inputStyle + " flex-1"} aria-label={t("admin.role")} value={role}
              onChange={e => setRole(e.target.value as AdminUser["role"])}>
              {(["none", "operator", "auditor"] as const).map(value => <option key={value} value={value}>{t(`admin.role.${value}`)}</option>)}
            </select>
            <Confirm label={t("common.save")} disabled={role === user.role} target={email + " · " + t(`admin.role.${role}`)}
              run={() => save("user", { id, action: "role", role })} />
          </div>
        </Panel>
      )}
    </>
  );
}
