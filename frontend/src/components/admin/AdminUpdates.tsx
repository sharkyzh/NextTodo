import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Check, ChevronDown, Download, ExternalLink, GitBranch, RefreshCw, X } from "lucide-react";
import type { AdminUpdatesStatus, UpdateCommand } from "@contracts/api";
import { api } from "@/api/endpoints";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { ConfirmDialog, PaginationBar } from "./AdminControls";

const REPOSITORY_URL = "https://github.com/sharkyzh/NextTodo";
const HISTORY_PAGE_SIZE = 5;
const activePhases = ["checking", "downloading", "verifying", "deploying"];
const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SAFE_HTTP_URL = /^https?:\/\//i;

function running(status: AdminUpdatesStatus | null) {
  return status?.queued || activePhases.includes(status?.state?.phase ?? "");
}

function releaseTagUrl(version: string | null | undefined): string | null {
  if (!version || !VERSION_PATTERN.test(version)) return null;
  return `${REPOSITORY_URL}/releases/tag/v${encodeURIComponent(version)}`;
}

function commitUrl(commit: string | null | undefined): string | null {
  if (!commit || !COMMIT_PATTERN.test(commit)) return null;
  return `${REPOSITORY_URL}/commit/${commit}`;
}

function linkifyReleaseNotes(notes: string): string {
  const parts = notes.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return part.replace(
        /(\[[^\]]*\]\([^)]+\)|<https?:\/\/[^>\s]+>)|(https?:\/\/[^\s<>"'`]+)/g,
        (match, existing, bareUrl: string | undefined) => {
          if (existing || !bareUrl) return match;
          let url = bareUrl;
          let trailing = "";
          while (/[.,;:!?)\]}]$/.test(url)) {
            if (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) {
              break;
            }
            trailing = url.slice(-1) + trailing;
            url = url.slice(0, -1);
          }
          return url ? `<${url}>${trailing}` : match;
        },
      );
    })
    .join("");
}

type UpdateState = NonNullable<AdminUpdatesStatus["state"]>;
type HistoryFilter = "all" | "issues";

function CommitLink({
  commit,
  className,
  stopPropagation = false,
}: {
  commit: string | null | undefined;
  className?: string;
  stopPropagation?: boolean;
}) {
  const { t } = useI18n();
  if (!commit) return <code className={className}>—</code>;
  const short = commit.slice(0, 10);
  const url = commitUrl(commit);
  if (!url) {
    return <code className={className} title={commit}>{short}</code>;
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={t("admin.update.history.viewCommit", { commit })}
      onClick={stopPropagation ? (event) => event.stopPropagation() : undefined}
      className={`inline-block w-fit rounded-sm transition-colors hover:text-primary hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${className ?? ""}`}
    >
      <code>{short}</code>
    </a>
  );
}

function UpdateHistoryRow({ entry, latest }: { entry: UpdateState["history"][number]; latest: boolean }) {
  const { t, locale } = useI18n();
  const success = entry.result === "success";
  const tone = success ? "bg-success-soft text-success-text before:bg-success"
    : entry.result === "notForward" ? "bg-warning-soft text-warning-text before:bg-warning"
    : "bg-destructive-soft text-danger-text before:bg-destructive";
  const releaseUrl = releaseTagUrl(entry.version);
  const versionLabel = entry.version ? `v${entry.version}` : t("admin.update.history.unknownVersion");
  const row = (
    <span className="grid grid-cols-[minmax(0,1fr)_auto_14px] items-center gap-x-[9px] gap-y-1 py-3 tabular-nums">
      <span className="min-w-0 justify-self-start text-sm font-semibold text-foreground [overflow-wrap:anywhere] @xs:text-[15px]">
        {releaseUrl && entry.version ? (
          <a
            href={releaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={t("admin.update.history.viewRelease", { version: entry.version })}
            onClick={!success ? (event) => event.stopPropagation() : undefined}
            className="rounded-sm transition-colors hover:text-primary hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {versionLabel}
          </a>
        ) : (
          <span className="group-hover/record:text-primary">{versionLabel}</span>
        )}
      </span>
      <span className={`inline-flex min-w-20 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-medium leading-[22px] before:size-1.5 before:rounded-full ${tone}`}>
        {t(`admin.update.history.${entry.result}`)}
      </span>
      {!success && (
        <ChevronDown aria-hidden="true" size={14} className="text-muted-foreground transition-transform group-hover/record:text-primary group-open/record:rotate-180" />
      )}
      <span className="col-span-full grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-text-secondary
        @md:flex @md:flex-wrap @md:items-center @md:gap-x-2.5 @md:[&>*+*]:before:mr-2.5 @md:[&>*+*]:before:content-['·']">
        <time>{new Date(entry.at * 1000).toLocaleString(locale)}</time>
        <span>{t(entry.automatic ? "admin.update.scheduled" : "admin.update.manual")}</span>
        <span>{t(`admin.update.${entry.channel ?? "Dev"}`)}</span>
        <span className="inline-flex items-center">
          <CommitLink commit={entry.commit} className="text-muted-foreground" stopPropagation={!success} />
        </span>
      </span>
    </span>
  );
  if (success) return row;
  return (
    <details open={latest} className="group/record">
      <summary className="cursor-pointer list-none rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        {row}
      </summary>
      <p className={`mt-1 mb-3 rounded-r-md border-l-2 bg-muted/40 px-3 py-2 text-[13px] text-foreground ${entry.result === "notForward" ? "border-warning" : "border-destructive"}`}>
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
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [historyPage, setHistoryPage] = useState(1);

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
  const showProgress = (watchingInstall && (phase === "queued" || phase === "success"))
    || ((watchingInstall || progress) && ["checking", "checkFailed"].includes(phase))
    || ["downloading", "verifying", "deploying", "downloadFailed", "verifyFailed", "deployFailed"].includes(phase);
  const deploymentError = phase === "deployFailed" && progress?.step;
  const message = disconnected ? t(watchingInstall ? "admin.update.waiting" : "admin.update.reconnecting")
    : deploymentError ? t(`admin.update.failed.${deploymentError}`)
    : phase === "deploying" && progress?.step ? t(`admin.update.active.${progress.step}`)
    : t(`admin.update.${phase}`, { channel });
  const reloading = watchingInstall && phase === "success" && !disconnected;

  const statusDotClass = disconnected || phase === "notForward" || phase === "changed" || phase === "unknown"
    ? "bg-warning"
    : phase.endsWith("Failed") || phase === "offline" || phase === "legacyWorker" || phase === "expired" || phase === "interrupted"
      ? "bg-destructive"
      : phase === "success" || phase === "current"
        ? "bg-success"
        : phase === "available" || phase === "queued" || activePhases.includes(phase)
          ? `bg-primary${phase === "queued" || activePhases.includes(phase) ? " motion-safe:animate-pulse" : ""}`
          : "bg-muted-foreground";

  const history = state?.history ?? [];
  const issueHistory = history.filter((entry) => entry.result !== "success");
  const activeFilter: HistoryFilter = issueHistory.length > 0 ? historyFilter : "all";
  const filteredHistory = activeFilter === "issues" ? issueHistory : history;
  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const pagedHistory = filteredHistory.slice(
    (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE,
  );
  const latestHistoryEntry = history[0];

  useEffect(() => {
    if (!reloading) return;
    const timer = window.setTimeout(() => window.location.reload(), 2500);
    return () => window.clearTimeout(timer);
  }, [reloading]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="flex flex-col gap-5 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6">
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
            <dd className="mt-1 flex flex-col items-start font-medium tabular-nums">
              <span>{status?.currentVersion ? `v${status.currentVersion}` : "—"}</span>
              {state?.current && (
                <CommitLink commit={state.current} className="text-xs font-normal text-text-secondary" />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-text-secondary">{t("admin.update.latest")}</dt>
            <dd className="mt-1 flex flex-col items-start font-medium tabular-nums">
              <span>{state?.latestVersion ? `v${state.latestVersion}` : "—"}</span>
              {latest && (
                <CommitLink commit={latest} className="text-xs font-normal text-text-secondary" />
              )}
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-text-secondary">{t("admin.update.checked")}</dt>
            <dd className="mt-1 tabular-nums">{state?.checkedAt ? time(state.checkedAt) : "—"}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm">
          <div role="status" className="min-w-0 flex-1 basis-48 space-y-1">
            <p className={`flex items-center gap-2 font-medium ${phase.endsWith("Failed") ? "text-danger-text" : ""}`}>
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${statusDotClass}`} />
              <span>{reloading ? t("admin.update.reloading") : message}</span>
            </p>
            {phase === "deployFailed" && progress?.accessDenied && (
              <p className="pl-4 text-text-secondary">{t("admin.update.accessDenied")}</p>
            )}
            {phase === "deployFailed" && progress?.recovery && (
              <p className="pl-4 text-text-secondary">{t(`admin.update.recovery.${progress.recovery}`)}</p>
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
          {state && showProgress && <div className="w-full pt-1"><UpdateProgress phase={phase} state={state} /></div>}
        </div>
        {release && state.latestVersion && (
          <section className="space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-medium">{t("admin.update.notes")}</h2>
              <a href={`${REPOSITORY_URL}/releases/tag/v${encodeURIComponent(state.latestVersion)}`}
                className="inline-flex items-center gap-1 text-primary hover:underline underline-offset-2" target="_blank" rel="noopener noreferrer">
                GitHub Releases <ExternalLink size={14} />
              </a>
            </div>
            <p className="text-xs text-text-secondary tabular-nums">
              {time(release.publishedAt)} · Windows x64 · {(release.size / 1048576).toFixed(2)} MB
            </p>
            {release.notes && (
              <div className="prose-nexttodo max-h-56 overflow-y-auto rounded-lg border border-border/60 bg-muted/40 px-3.5 py-2.5 text-sm">
                <ReactMarkdown
                  components={{
                    a: ({ node: _node, href, children, ...props }) =>
                      href && SAFE_HTTP_URL.test(href) ? (
                        <a
                          {...props}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all"
                        >
                          {children}
                        </a>
                      ) : (
                        <span>{children}</span>
                      ),
                  }}
                >
                  {linkifyReleaseNotes(release.notes)}
                </ReactMarkdown>
              </div>
            )}
          </section>
        )}
        {rejected && <p role="alert" className="text-sm text-danger-text">{t("admin.update.rejected")}</p>}
      </Card>
      <Card className="flex flex-row items-center justify-between gap-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:px-6">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium">{t("admin.update.auto")}</h2>
          <p className="mt-1 text-sm text-text-secondary">{schedule}</p>
        </div>
        <Switch className="shrink-0" aria-label={t("admin.update.auto")} checked={state?.automatic ?? false}
          disabled={disabled} onCheckedChange={(enabled) =>
            enabled ? setConfirm({ action: "enable", channel }) : void submit({ action: "disable", channel })} />
      </Card>
      <Card className="rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <section className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-foreground">{t("admin.update.history")}</h2>
            {issueHistory.length > 0 && (
              <div
                role="group"
                aria-label={t("admin.update.history.filterLabel")}
                className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5 text-xs"
              >
                <button
                  type="button"
                  aria-pressed={activeFilter === "all"}
                  onClick={() => {
                    setHistoryFilter("all");
                    setHistoryPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    activeFilter === "all"
                      ? "bg-card text-foreground shadow-[var(--shadow-sm)]"
                      : "text-text-secondary hover:text-foreground"
                  }`}
                >
                  {t("admin.update.history.all", { count: history.length })}
                </button>
                <button
                  type="button"
                  aria-pressed={activeFilter === "issues"}
                  onClick={() => {
                    setHistoryFilter("issues");
                    setHistoryPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    activeFilter === "issues"
                      ? "bg-card text-foreground shadow-[var(--shadow-sm)]"
                      : "text-text-secondary hover:text-foreground"
                  }`}
                >
                  {t("admin.update.history.issues", { count: issueHistory.length })}
                </button>
              </div>
            )}
          </div>
          {!history.length && <p className="text-text-secondary">{t("admin.update.empty")}</p>}
          {!!pagedHistory.length && (
            <>
              <ul className="@container divide-y divide-border">
                {pagedHistory.map((entry) => (
                  <li key={`${entry.at}-${entry.commit ?? ""}-${entry.result}`}>
                    <UpdateHistoryRow entry={entry} latest={entry === latestHistoryEntry} />
                  </li>
                ))}
              </ul>
              <div className="border-t border-border pt-1">
                <PaginationBar
                  page={safeHistoryPage}
                  pageSize={HISTORY_PAGE_SIZE}
                  total={filteredHistory.length}
                  summary={activeFilter === "issues"
                    ? t("admin.filteredCount", { filtered: filteredHistory.length, total: history.length })
                    : t("admin.update.history.count", { total: history.length })}
                  onPageChange={setHistoryPage}
                />
              </div>
            </>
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
