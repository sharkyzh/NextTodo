import { useEffect, useState } from "react";
import { Download, GitBranch, RefreshCw } from "lucide-react";
import type { AdminUpdatesStatus, UpdateCommand } from "@contracts/api";
import { api } from "@/api/endpoints";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { ConfirmDialog } from "./AdminControls";

function running(status: AdminUpdatesStatus | null) {
  return status?.queued || ["checking", "building", "deploying"].includes(status?.state?.phase ?? "");
}

export function AdminUpdates() {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<AdminUpdatesStatus | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [sending, setSending] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [confirm, setConfirm] = useState<UpdateCommand | null>(null);

  useEffect(() => {
    if (sending) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      let delay = 3000;
      try {
        const next = await api.admin.updates(controller.signal);
        if (controller.signal.aborted) return;
        setStatus(next);
        setDisconnected(false);
        delay = running(next) && next.online ? 2000 : 15000;
      } catch {
        if (!controller.signal.aborted) setDisconnected(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, delay);
    }
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [sending]);

  async function submit(command: UpdateCommand) {
    setSending(true);
    setRejected(false);
    try {
      await api.admin.submitUpdate(command);
      setStatus((previous) => previous && { ...previous, queued: true });
    } catch {
      setRejected(true);
    } finally {
      setSending(false);
    }
  }

  // A Dev-only worker cannot identify its candidate as a stable release.
  const state = status?.state?.channel ? status.state : null;
  const channel = state?.channel ?? "master";
  const disabled = !state || !status?.online || disconnected || sending || running(status);
  const latest = state?.latest;
  const available = state?.current && state.phase !== "notForward" &&
    (latest !== state.current || (state.latestVersion && state.latestVersion !== status?.currentVersion));
  const installing = confirm?.action === "install";
  const switching = confirm?.action === "channel";
  const target = t(`admin.update.${confirm?.channel ?? channel}`);
  const schedule = t("admin.update.schedule", { channel });
  const time = (seconds: number) => new Date(seconds * 1000).toLocaleString(locale);
  const phase = !status ? "loading" : !status.online || !state ? "offline"
    : status.queued && !["checking", "building", "deploying"].includes(state.phase)
      ? "queued" : state.phase;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="gap-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-2 text-sm font-medium">
              <GitBranch size={17} />{t("admin.update.channel")}
            </span>
            <Select value={channel} disabled={disabled} onValueChange={(value) => {
              if (value !== channel && (value === "master" || value === "Dev")) {
                setConfirm({ action: "channel", channel: value });
              }
            }}>
              <SelectTrigger aria-label={t("admin.update.channel")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="master">{t("admin.update.master")}</SelectItem>
                <SelectItem value="Dev">{t("admin.update.Dev")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => submit({ action: "check", channel })}>
            <RefreshCw className={phase === "checking" ? "motion-safe:animate-spin" : ""} />
            {t("admin.update.check")}
          </Button>
        </div>
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-text-secondary">{t("admin.update.currentVersion")}</dt>
            <dd className="mt-1 font-medium tabular-nums">
              {status?.currentVersion ? `v${status.currentVersion}` : "—"}
              {state?.current && (
                <code className="block text-xs text-text-secondary" title={state.current}>{state.current.slice(0, 10)}</code>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-text-secondary">{t("admin.update.latest")}</dt>
            <dd className="mt-1 font-medium tabular-nums">
              {state?.latestVersion ? `v${state.latestVersion}` : "—"}
              {latest && <code className="block text-xs text-text-secondary" title={latest}>{latest.slice(0, 10)}</code>}
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-text-secondary">{t("admin.update.checked")}</dt>
            <dd className="mt-1">{state?.checkedAt ? time(state.checkedAt) : "—"}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
          <p role="status" className={phase.endsWith("Failed") ? "text-destructive" : "font-medium"}>
            {disconnected ? t("admin.update.reconnecting") : t(`admin.update.${phase}`, { channel })}
          </p>
          {available && latest && (
            <Button disabled={disabled} onClick={() => setConfirm({ action: "install", channel, commit: latest })}>
              <Download />{t("admin.update.install")}
            </Button>
          )}
          {phase === "success" && (
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              {t("admin.update.refresh")}
            </Button>
          )}
        </div>
        {rejected && <p role="alert" className="text-sm text-destructive">{t("admin.update.rejected")}</p>}
      </Card>
      <Card className="flex-row items-center justify-between gap-4 p-5">
        <div>
          <h2 className="text-sm font-medium">{t("admin.update.auto")}</h2>
          <p className="mt-1 text-sm text-text-secondary">{schedule}</p>
        </div>
        <Switch aria-label={t("admin.update.auto")} checked={state?.automatic ?? false}
          disabled={disabled} onCheckedChange={(enabled) =>
            enabled ? setConfirm({ action: "enable", channel }) : void submit({ action: "disable", channel })} />
      </Card>
      <section className="space-y-2 text-sm">
        <h2 className="font-medium">{t("admin.update.history")}</h2>
        {!state?.history.length && <p className="text-text-secondary">{t("admin.update.empty")}</p>}
        <ul className="divide-y">
          {state?.history.map((entry, index) => (
            <li key={index} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
              <time className="text-text-secondary">{time(entry.at)}</time>
              <span>{t(entry.automatic ? "admin.update.scheduled" : "admin.update.manual")}</span>
              <span>{t(`admin.update.${entry.channel ?? "Dev"}`)}</span>
              {entry.version && <span className="font-medium">v{entry.version}</span>}
              <code title={entry.commit ?? undefined}>{entry.commit?.slice(0, 10) ?? "—"}</code>
              <span className={entry.result === "success" ? "text-success" : "text-destructive"}>
                {t(`admin.update.${entry.result}`)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => { if (!open) setConfirm(null); }}
        title={switching ? t("admin.update.switchTitle", { channel: target })
          : installing ? t("admin.update.confirm", {
            channel: target,
            commit: state?.latestVersion && latest === confirm.commit
              ? `v${state.latestVersion}` : confirm.commit.slice(0, 10),
          })
          : t("admin.update.autoConfirm")}
        description={t(switching ? "admin.update.switchDetail" : "admin.update.warning")}
        detail={switching ? (confirm.channel === "Dev" || state?.automatic) && (
          <div className="space-y-2">
            {confirm.channel === "Dev" && <p>{t("admin.update.betaWarning")}</p>}
            {state?.automatic && <p>{t("admin.update.switchAuto", { channel: target })}</p>}
          </div>
        ) : installing ? <code className="break-all">{confirm.commit}</code> : schedule}
        busy={sending}
        onConfirm={async () => { if (confirm && !disabled) await submit(confirm); }}
      />
    </div>
  );
}
