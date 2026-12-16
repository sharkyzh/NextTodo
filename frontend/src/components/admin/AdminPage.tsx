import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, Check, ClipboardCheck, History, LayoutDashboard, LogOut, RefreshCw, Settings2, Users, Building2 } from "lucide-react";
import type { AdminActions, AdminSnapshot, UserDto } from "@contracts/api";
import { getErrorMessage } from "@/api/client";
import { api } from "@/api/endpoints";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n } from "@/lib/i18n";
import { AdminContext, Details, Panel, Table, size, useAdmin } from "./AdminControls";
import { Applications, UsersView } from "./AdminUsers";
import { TeamsView } from "./AdminTeams";
import { AdminSettings } from "./AdminSettings";

const navigation = {
  overview: LayoutDashboard, review: ClipboardCheck, users: Users, teams: Building2,
  settings: Settings2, diagnostics: Activity, logs: History,
};
type Section = keyof typeof navigation;

export default function AdminPage({ user, onLogout }: { user: UserDto; onLogout: () => void }) {
  const { t } = useI18n();
  const { pushToast } = useToast();
  const [section, setSection] = useState<Section>("overview");
  const [data, setData] = useState<AdminSnapshot>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const byId = useMemo(() => new Map(data?.users.map(item => [item.id, item])), [data]);
  const current = byId.get(user.id);
  const pending = data?.users.filter(item => item.status === "pending").length ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError("");
    api.admin.load(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(err => {
      if (!controller.signal.aborted) setError(getErrorMessage(err));
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [revision]);

  function discard() {
    if (dirty && !window.confirm(t("admin.discard"))) return false;
    setDirty(false);
    return true;
  }

  async function save<K extends keyof AdminActions>(action: K, body: AdminActions[K]) {
    if (busy) return false;
    setBusy(true);
    try {
      await api.admin.save(action, body);
      setDirty(false);
      try {
        setData(await api.admin.load());
        pushToast({ title: t("admin.saved"), tone: "success" });
      } catch {
        setData(undefined);
        setError(t("admin.reloadFailed"));
      }
      return true;
    } catch (err) {
      pushToast({ title: getErrorMessage(err), tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-glass-canvas="root" className="flex h-dvh flex-col overflow-hidden bg-background text-foreground lg:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-border bg-card lg:w-60 lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 lg:px-6 lg:py-7">
          <div className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <span className="grid size-8 place-items-center rounded-[10px] bg-primary text-primary-foreground">
              <Check aria-hidden className="size-5 stroke-[2.75]" />
            </span>
            NextTodo
          </div>
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={onLogout} aria-label={t("app.signOut")}>
            <LogOut className="size-4" />
          </Button>
        </div>
        <nav aria-label={t("admin.title")} className="flex gap-1 overflow-x-auto px-3 pb-2 lg:flex-col">
          {(Object.keys(navigation) as Section[]).map(key => {
            const Icon = navigation[key];
            return (
              <button key={key} aria-current={key === section ? "page" : undefined} disabled={busy}
                className="flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm whitespace-nowrap text-text-secondary hover:bg-accent aria-[current=page]:bg-active-surface aria-[current=page]:font-semibold aria-[current=page]:text-primary"
                onClick={() => { if (section !== key && discard()) setSection(key); }}>
                <Icon className="size-4" />{t(`admin.${key}`)}
                {key === "review" && pending > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{pending}</span>}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto hidden items-center gap-2 border-t border-border p-5 lg:flex">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.displayName}</p>
            {current && <p className="text-xs text-text-secondary">{t(`admin.role.${current.role}`)}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onLogout} aria-label={t("app.signOut")}><LogOut className="size-4" /></Button>
        </div>
      </aside>
      <main key={section} className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-14 sm:px-8 lg:px-12 lg:pt-10">
          <div className="mb-4 flex items-center justify-between text-sm text-text-secondary">
            <a href="/" onClick={(e) => { if (!discard()) e.preventDefault(); }} className="flex items-center gap-2 hover:text-primary">
              <ArrowLeft className="size-4" />{t("admin.back")}
            </a>
            <Button variant="outline" disabled={busy} onClick={() => { if (discard()) setRevision(value => value + 1); }}>
              <RefreshCw className={busy ? "size-3.5 animate-spin" : "size-3.5"} />{t("admin.refresh")}
            </Button>
          </div>
          <div className="mb-6 flex items-baseline gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{t(`admin.${section}`)}</h1>
            {current?.role === "auditor" && <span className="text-xs text-text-secondary">{t("admin.readOnly")}</span>}
          </div>
          {error ? <p role="alert" className="text-destructive">{error}</p>
            : !data ? <p role="status">{t("app.loading")}</p>
            : !current || current.role === "none" ? <p role="alert">{t("admin.denied")}</p>
            : (
              <AdminContext.Provider value={{ data, current, byId, busy, save }}>
                {section === "overview" && <Overview pending={pending} review={() => setSection("review")} />}
                {section === "review" && <Applications />}
                {section === "users" && <UsersView />}
                {section === "teams" && <TeamsView />}
                {section === "settings" && <AdminSettings key={revision} onDirty={setDirty} />}
                {section === "diagnostics" && <Diagnostics />}
                {section === "logs" && <ActivityLog />}
              </AdminContext.Provider>
            )}
        </div>
      </main>
    </div>
  );
}

function Overview({ pending, review }: { pending: number; review: () => void }) {
  const { data: { users, teams, trend, diagnostics, settings }, t, limit } = useAdmin();
  const used = teams.reduce((sum, item) => sum + item.bytes, 0);
  const percent = settings.totalMb > 0 ? 100 * used / (settings.totalMb * 1_000_000) : 0;
  return (
    <>
      <button className="flex w-full items-center gap-3 rounded-xl bg-active-surface p-5 text-left text-primary hover:underline" onClick={review}>
        <ClipboardCheck className="size-5" />
        <span className="font-medium">{pending ? t("admin.reviewCount", { count: pending }) : t("admin.reviewClear")}</span>
        <span className="ml-auto text-sm">{t("admin.view")}</span>
      </button>
      <dl className="grid grid-cols-3 divide-x divide-border py-8">
        {([["users", users.length], ["teams", teams.length], ["tasks", teams.reduce((sum, team) => sum + team.taskCount, 0)]] as const).map(([key, value]) => (
          <div key={key} className="px-4 first:pl-0 sm:px-8">
            <dt className="text-sm text-text-secondary">{t(`admin.${key}`)}</dt>
            <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <Panel title={t("admin.trend")}>
        <div className="grid gap-6 sm:grid-cols-2">
          {(["users", "tasks"] as const).map(key => {
            const peak = Math.max(1, ...trend.map(day => day[key]));
            return (
              <div key={key}>
                <p className="mb-3 flex justify-between text-sm">{t(`admin.${key}`)}<strong>+{trend.reduce((sum, item) => sum + item[key], 0)}</strong></p>
                <div aria-hidden className="flex h-28 items-end gap-1 border-b border-border bg-linear-to-t from-muted/60 to-transparent">
                  {trend.map(day => (
                    <div key={day.date} title={day.date.slice(0, 10) + " · " + day[key]} style={{ height: (day[key] / peak) * 100 + "%" }}
                      className="min-h-px flex-1 rounded-t-sm bg-primary opacity-75 hover:opacity-100" />
                  ))}
                </div>
                <p className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{trend[0]?.date.slice(5, 10)}</span>{trend.at(-1)?.date.slice(5, 10)}</p>
              </div>
            );
          })}
        </div>
        <details>
          <summary className="mb-3 cursor-pointer text-sm text-text-secondary">{t("admin.trendDetails")}</summary>
          <Table headers={[t("admin.time"), t("admin.users"), t("admin.tasks")]} empty={!trend.length}>
            {trend.map(day => <tr key={day.date}><td>{day.date.slice(0, 10)}</td><td>{day.users}</td><td>{day.tasks}</td></tr>)}
          </Table>
        </details>
      </Panel>
      <Panel title={t("admin.storage")}>
        <p className="text-sm">{size(used)} / {settings.totalMb < 0 ? limit(-1) : settings.totalMb + " MB"}</p>
        {settings.totalMb > 0 && <progress aria-label={t("admin.storage")} className="h-2 w-full accent-primary" max={100} value={percent} />}
        {percent >= settings.warningPercent && <p className="text-sm text-destructive">{t("admin.storageWarning")}</p>}
        <p className="text-xs text-text-secondary">{t("admin.attachmentBytes")} · {size(diagnostics.attachmentBytes)}</p>
      </Panel>
    </>
  );
}

function Diagnostics() {
  const { data: { diagnostics: system, settings }, t, date } = useAdmin();
  return (
    <Panel title={t("admin.health")}>
      <Details items={[
        [t("admin.health"), t(system.healthy ? "admin.healthy" : "admin.unhealthy")],
        [t("admin.version"), system.version],
        [t("admin.schemaVersion"), system.schemaVersion],
        [t("admin.uptime"), t("admin.hours", { hours: Math.floor(system.uptimeSeconds / 3600), minutes: Math.floor(system.uptimeSeconds / 60) % 60 })],
        [t("admin.dbBytes"), size(system.databaseBytes)],
        [t("admin.attachmentBytes"), size(system.attachmentBytes)],
        [t("admin.backup"), date(system.lastBackupAt)],
        [t("admin.mail"), t(system.mailConfigured ? "admin.ready" : "admin.notReady")],
        [t("admin.maintenance"), t(settings.maintenance ? "admin.enable" : "admin.disable")],
      ]} />
    </Panel>
  );
}

function ActivityLog() {
  const { data: { logs, teams }, name, date, t } = useAdmin();
  const targets = new Map(teams.map(team => [team.id, team.name]));
  return (
    <Table headers={[t("admin.time"), t("admin.actor"), t("admin.action"), t("admin.target"), t("admin.detail")]} empty={!logs.length}>
      {logs.map((log, i) => (
        <tr key={i}>
          <td className="min-w-28">{date(log.at)}</td><td>{name(log.actorId)}</td>
          <td>{log.action === "mail.failed" ? <span className="text-destructive">{t("admin.mailFailed")}</span> : log.action}</td>
          <td>{targets.get(log.target) ?? name(log.target)}</td>
          <td className="min-w-44 text-xs whitespace-pre-wrap">{log.detail}</td>
        </tr>
      ))}
    </Table>
  );
}
