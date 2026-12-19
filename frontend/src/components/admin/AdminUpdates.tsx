import { useEffect, useState } from "react";
import { Check, ChevronDown, Download, ExternalLink, GitBranch, RefreshCw, X } from "lucide-react";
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

type UpdateState = NonNullable<AdminUpdatesStatus["state"]>;

function UpdateHistoryRow({ entry, latest }: { entry: UpdateState["history"][number]; latest: boolean }) {
  const { t, locale } = useI18n();
  const success = entry.result === "success";
  const tone = success ? "bg-success-soft text-success-text before:bg-success"
    : entry.result === "notForward" ? "bg-warning-soft text-warning-text before:bg-warning"
    : "bg-destructive-soft text-danger-text before:bg-destructive";
  const row = (
    <span className="grid grid-cols-[minmax(0,1fr)_auto_14px] items-center gap-x-[9px] gap-y-1 py-[13px] tabular-nums">
      <span className="text-sm font-semibold text-foreground [overflow-wrap:anywhere] group-hover/record:text-primary @xs:text-[15px]">
        {entry.version ? `v${entry.version}` : t("admin.update.history.unknownVersion")}
      </span>
      <span className={`inline-flex min-w-20 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-medium leading-[22px] before:size-1.5 before:rounded-full ${tone}`}>
        {t(`admin.update.history.${entry.result}`)}
      </span>
      {!success && (
        <ChevronDown aria-hidden="true" size={14} className="text-muted-foreground group-hover/record:text-primary group-open/record:rotate-180" />
      )}
      <span className="col-span-full grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-text-secondary
        @md:flex @md:flex-wrap @md:gap-x-2.5 @md:[&>*+*]:before:mr-2.5 @md:[&>*+*]:before:content-['·']">
        <time>{new Date(entry.at * 1000).toLocaleString(locale)}</time>
        <span>{t(entry.automatic ? "admin.update.scheduled" : "admin.update.manual")}</span>
        <span>{t(`admin.update.${entry.channel ?? "Dev"}`)}</span>
        <code className="text-muted-foreground" title={entry.commit ?? undefined}>{entry.commit?.slice(0, 10) ?? "—"}</code>
      </span>
    </span>
  );
  if (success) return row;
  return (
    <details open={latest} className="group/record">
      <summary className="cursor-pointer list-none rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        {row}
      </summary>
      <p className={`mt-2 mb-[13px] border-l-2 px-2.5 text-[13px] text-foreground ${entry.result === "notForward" ? "border-warning" : "border-destructive"}`}>
        {t(`admin.update.${entry.result}`)}
      </p>
    </details>
  );
}

function UpdateProgress({ phase, state }: { phase: string; state: UpdateState }) {
  const { t } = useI18n();
  const { progress, release } = state;
  const step = phase === "queued" ? null : progress?.step;
  const backup = step === "stopping" ? "stop" : phase === "deployFailed" && !step ? "prepare" : "backup";
  const steps = progress ? ["check", "download", "verify", backup, "install", "restart"] as const
    : ["check", "download", "verify", "deploy"] as const;
  const failed = phase.endsWith("Failed");
  const success = phase === "success";
  const index = phase === "queued" ? -1
    : phase === "checking" || phase === "checkFailed" ? 0
    : phase === "downloading" || phase === "downloadFailed" ? 1
    : phase === "verifying" || phase === "verifyFailed" ? 2
    : success || step === "restart" || step === "health" || step === "confirmVersion" ? steps.length - 1
    : step === "install" ? 4 : 3;
  const bytes = progress?.downloadedBytes;
  const percent = index === 1 && release && release.size > 0 && bytes != null && bytes >= 0 && bytes <= release.size
    ? Math.floor(bytes * 100 / release.size) : null;
  const label = index < 0 || success ? t("admin.update.progress")
    : t("admin.update.step", { current: index + 1, total: steps.length });

  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-1 tabular-nums text-text-secondary">
        <span>{label}</span>
        {percent !== null && release && bytes != null && (
          <span>{(bytes / 1048576).toFixed(2)} / {(release.size / 1048576).toFixed(2)} MB
            <strong className="ml-2 text-foreground">{percent}%</strong>
          </span>
        )}
      </div>
      <ol className="flex gap-1.5">
        {steps.map((name, i) => {
          const current = i === index && !success;
          const done = i < index || success;
          const title = t(`admin.update.stage.${name}`);
          const meter = i === Math.max(0, index);
          return (
            <li key={name} className="min-w-0 flex-1" aria-current={current ? "step" : undefined}>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted"
                role={meter ? "progressbar" : undefined}
                aria-label={meter ? (current ? title : label) : undefined}
                aria-valuenow={meter ? (success ? 100 : percent ?? undefined) : undefined}>
                <div className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 ${
                  done ? "bg-primary" : current && failed ? "bg-destructive"
                  : current && percent === null ? "bg-primary/50 motion-safe:animate-pulse" : "bg-primary"
                }`} style={{ width: `${done ? 100 : current ? percent ?? 100 : 0}%` }} />
              </div>
              <span className={`mt-1.5 flex items-center justify-center gap-0.5 text-center wrap-anywhere ${
                current ? failed ? "font-medium text-danger-text" : "font-medium text-primary" : "text-text-secondary"
              }`}>
                {done && <Check size={12} className="hidden shrink-0 text-primary sm:block" />}
                {current && failed && <X size={12} className="shrink-0" />}
                {title}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function AdminUpdates() {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<AdminUpdatesStatus | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [sending, setSending] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [confirm, setConfirm] = useState<UpdateCommand | null>(null);
  const [watchingInstall, setWatchingInstall] = useState(false);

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
        if (next.online && next.state) {
          if (["downloading", "verifying", "deploying"].includes(next.state.phase)
            || (next.state.phase === "checking" && next.state.progress)) setWatchingInstall(true);
          else if (!running(next) && next.state.phase !== "success") setWatchingInstall(false);
        }
        delay = running(next) && next.online ? (next.state?.phase === "downloading" ? 750 : 1500) : 15000;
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
      setWatchingInstall(command.action === "install");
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
  const progress = state?.progress;
  const showProgress = (watchingInstall && phase === "queued")
    || ((watchingInstall || progress) && ["checking", "checkFailed"].includes(phase))
    || ["downloading", "verifying", "deploying", "downloadFailed", "verifyFailed", "deployFailed", "success"].includes(phase);
  const deploymentError = phase === "deployFailed" && progress?.step;
  const message = disconnected ? t(watchingInstall ? "admin.update.waiting" : "admin.update.reconnecting")
    : deploymentError ? t(`admin.update.failed.${deploymentError}`)
    : phase === "deploying" && progress?.step ? t(`admin.update.active.${progress.step}`)
    : t(`admin.update.${phase}`, { channel });
  const reloading = watchingInstall && phase === "success" && !disconnected;

  useEffect(() => {
    if (!reloading) return;
    const timer = window.setTimeout(() => window.location.reload(), 2500);
    return () => window.clearTimeout(timer);
  }, [reloading]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="flex flex-col gap-5 p-5">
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
            <RefreshCw size={16} className={phase === "checking" ? "motion-safe:animate-spin" : ""} />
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
          <div role="status" className="min-w-0 flex-1 basis-48 space-y-1">
            <p className={phase.endsWith("Failed") ? "font-medium text-danger-text" : "font-medium"}>
              {reloading ? t("admin.update.reloading") : message}
            </p>
            {phase === "deployFailed" && progress?.accessDenied && (
              <p>{t("admin.update.accessDenied")}</p>
            )}
            {phase === "deployFailed" && progress?.recovery && (
              <p>{t(`admin.update.recovery.${progress.recovery}`)}</p>
            )}
          </div>
          {available && latest && release && !(showProgress && running(status)) && progress?.recovery !== "failed" && (
            <Button disabled={disabled} onClick={() => setConfirm({ action: "install", channel, commit: latest, sha256: release.sha256 })}>
              <Download />{t(phase.endsWith("Failed") ? "admin.update.retry" : "admin.update.install")}
            </Button>
          )}
          {phase === "success" && (
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              {t("admin.update.refresh")}
            </Button>
          )}
          {state && showProgress && <div className="w-full"><UpdateProgress phase={phase} state={state} /></div>}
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
      <Card className="rounded-xl p-5 shadow-[var(--shadow-sm)] has-[ul]:pb-2.5 sm:p-6">
        <section className="space-y-1 text-sm">
          <h2 className="font-semibold text-foreground">{t("admin.update.history")}</h2>
          {!state?.history.length && <p className="text-text-secondary">{t("admin.update.empty")}</p>}
          {!!state?.history.length && (
            <ul className="@container divide-y divide-border">
              {state.history.map((entry, index) => (
                <li key={`${entry.at}-${entry.commit}-${entry.result}`}>
                  <UpdateHistoryRow entry={entry} latest={index === 0} />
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
