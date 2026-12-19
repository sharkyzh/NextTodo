import { useEffect, useState } from "react";
import { Download, ExternalLink, GitBranch, RefreshCw } from "lucide-react";
import type { AdminUpdatesStatus, UpdateCommand } from "@contracts/api";
import { api } from "@/api/endpoints";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { ConfirmDialog } from "./AdminControls";

const activePhases = ["checking", "downloading", "verifying", "deploying"];

function running(status: AdminUpdatesStatus | null) {
  return status?.queued || activePhases.includes(status?.state?.phase ?? "");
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

  const state = status?.state?.source === "github" ? status.state : null;
  const release = state?.release;
  const channel = state?.channel ?? "master";
  const disabled = !state || !status?.online || disconnected || sending || running(status);
  const latest = state?.latest;
  const available = state?.current && state.phase !== "notForward" && state.phase !== "checkFailed" &&
    (latest !== state.current || (state.latestVersion && state.latestVersion !== status?.currentVersion));
  const installing = confirm?.action === "install";
  const switching = confirm?.action === "channel";
  const target = t(`admin.update.${confirm?.channel ?? channel}`);
  const schedule = t("admin.update.schedule", { channel });
  const time = (seconds: number) => new Date(seconds * 1000).toLocaleString(locale);
  const phase = !status ? "loading" : status.state && !state ? "legacyWorker"
    : !status.online || !state ? "offline"
    : status.queued && !activePhases.includes(state.phase)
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
            <RefreshCw className={activePhases.includes(phase) ? "motion-safe:animate-spin" : ""} />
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
          <p role="status" className={phase.endsWith("Failed") ? "font-medium text-danger-text" : "font-medium"}>
            {disconnected ? t("admin.update.reconnecting") : t(`admin.update.${phase}`, { channel })}
          </p>
          {available && latest && release && (
            <Button disabled={disabled} onClick={() => setConfirm({ action: "install", channel, commit: latest, sha256: release.sha256 })}>
              <Download />{t("admin.update.install")}
            </Button>
          )}
          {phase === "success" && (
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              {t("admin.update.refresh")}
            </Button>
          )}
        </div>
        {release && state.latestVersion && (
          <section className="space-y-2 border-t pt-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{t("admin.update.notes")}</h2>
              <a href={`https://github.com/sharkyzh/NextTodo/releases/tag/v${encodeURIComponent(state.latestVersion)}`}
                className="inline-flex items-center gap-1 text-primary hover:underline" target="_blank" rel="noreferrer">
                GitHub Releases <ExternalLink size={14} />
              </a>
            </div>
            <p className="text-xs text-text-secondary">
              {time(release.publishedAt)} · Windows x64 · {(release.size / 1048576).toFixed(2)} MB
            </p>
            {release.notes && (
              <p className="max-h-56 overflow-y-auto whitespace-pre-wrap wrap-anywhere">{release.notes}</p>
            )}
          </section>
        )}
        {rejected && <p role="alert" className="text-sm text-danger-text">{t("admin.update.rejected")}</p>}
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
      <Card className="space-y-3 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <section className="space-y-2 text-sm">
          <h2 className="font-semibold text-foreground">{t("admin.update.history")}</h2>
          {!state?.history.length && <p className="text-text-secondary">{t("admin.update.empty")}</p>}
          {!!state?.history.length && (
            <ul className="divide-y divide-border">
              {state.history.map((entry, index) => (
                <li key={index} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 first:pt-1 last:pb-0">
                  <time className="text-xs text-text-secondary tabular-nums">{time(entry.at)}</time>
                  <span className="text-xs text-text-secondary">{t(entry.automatic ? "admin.update.scheduled" : "admin.update.manual")}</span>
                  <span className="text-xs font-medium text-foreground">{t(`admin.update.${entry.channel ?? "Dev"}`)}</span>
                  {entry.version && <span className="font-medium tabular-nums">v{entry.version}</span>}
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-text-secondary" title={entry.commit ?? undefined}>{entry.commit?.slice(0, 10) ?? "—"}</code>
                  <span
                    className={
                      entry.result === "success"
                        ? "ml-auto rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success-text"
                        : "ml-auto rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-medium text-danger-text"
                    }
                  >
                    {t(`admin.update.${entry.result}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Card>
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
        ) : installing ? (
          <div className="space-y-1 break-all">
            <code>{confirm.commit}</code>
            <p><code>SHA256 · {confirm.sha256}</code></p>
          </div>
        ) : schedule}
        busy={sending}
        onConfirm={async () => { if (confirm && !disabled) await submit(confirm); }}
      />
    </div>
  );
}
