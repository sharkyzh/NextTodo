import { useEffect, useRef, useState, type ReactNode } from "react";
import { AtSign, Bell, Check, History, MessageSquare, Pencil, Plus, Send, User } from "lucide-react";
import type {
  ProjectDto, PushChannelDto, PushEvent, PushLogDto, PushMode,
  PushPlatform, PushScope, SavePushChannel, WorkspaceSummaryDto,
} from "@contracts/api";
import { api } from "@/api/endpoints";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SettingsCard } from "../SettingsCard";

const platforms: PushPlatform[] = ["telegram", "feishu", "wecom", "dingtalk"];
const modes: PushMode[] = ["private", "brief", "detail"];
const events: PushEvent[] = ["reminder", "assignment", "mention", "comment"];
const icons = { reminder: Bell, assignment: User, mention: AtSign, comment: MessageSquare };
const marks = {
  telegram: <><circle cx="20" cy="20" r="19" fill="#239fdf"/><path fill="#fff" d="M8 19.3 29 11q2-.7 1.5 2l-3.4 16q-.5 2.4-2.4 1l-7.3-5.5 8.3-8q.9-1-.5-.3l-10.4 6.3L8 20.8q-1.8-.6 0-1.5"/></>,
  feishu: <><path fill="#14c7ae" d="M4 4q9 2 16 11l-7 8Q6 18 4 4"/><path fill="#3375f6" d="M2 20q11 7 20-6 5-8 12-7l5 2-5 2Q29 35 15 35 6 32 2 20"/><path fill="#00b4ef" d="M2 20q11 7 20-6 5-8 12-7l5 2Q24 13 18 24 9 30 2 20"/></>,
  wecom: <><rect x="1" y="1" width="38" height="38" rx="10" fill="#3285fa"/><path fill="#fff" d="M8 12Q16 4 26 10L15 20l-4-3 3 6q1 2 3 0l12-11Q39 25 24 30q-5 2-10 0l-5 2 1-5q-9-7-2-15"/><path fill="#ffc83a" d="m19 16 11-8-6 6z"/></>,
  dingtalk: <><rect x="1" y="1" width="38" height="38" rx="10" fill="#168aff"/><path fill="#fff" d="m7 7 24 5q3 1 1 4L23 28h4l-11 9 3-10h-4q-2 0-4-5l9 .3-8-2q-3-1-4-6l14 3-11-5Q8 11 7 7"/></>,
};

function PlatformIcon({ platform, small }: { platform: PushPlatform; small?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 40 40" className={small ? "size-5 shrink-0" : "size-8 shrink-0 sm:size-9"}>{marks[platform]}</svg>;
}

export function NotificationTabs({ workspace, children }: { workspace?: WorkspaceSummaryDto; children: ReactNode }) {
  const { t } = useI18n();
  if (!workspace) return children;
  const scopes: PushScope[] = workspace.role === "admin" ? ["personal", "team"] : ["personal"];
  const tabStyle = "rounded-none border-b-2 border-transparent py-3 px-1 sm:px-2 sm:text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none";
  return (
    <Tabs defaultValue="local" className="gap-5">
      <TabsList aria-label={t("settings.nav.notifications")} className="justify-start gap-3 rounded-none border-b bg-transparent p-0">
        {scopes.map(scope => <TabsTrigger className={tabStyle} key={scope} value={scope}>{t(`push.${scope}`)}</TabsTrigger>)}
        <TabsTrigger className={tabStyle} value="local">{t("push.local")}</TabsTrigger>
      </TabsList>
      <TabsContent value="local">{children}</TabsContent>
      {scopes.map(scope => (
        <TabsContent key={scope} value={scope}>
          <PushNotifications workspace={workspace} scope={scope} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

type Panel =
  | { kind: "add"; platform: PushPlatform }
  | { kind: "edit"; channel: PushChannelDto }
  | { kind: "remove" | "test"; channel: PushChannelDto }
  | { kind: "history"; logs: PushLogDto[] };

function PushNotifications({ workspace, scope }: { workspace: WorkspaceSummaryDto; scope: PushScope }) {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const [channels, setChannels] = useState<PushChannelDto[]>();
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [panel, setPanel] = useState<Panel>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const focusTarget = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);
  const team = scope === "team";
  const client = api.push(workspace.id, scope);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const signal = controller.signal;
    setError("");
    Promise.all([
      api.push(workspace.id, scope).list(signal),
      scope === "team" ? api.projects.list(workspace.id, signal) : Promise.resolve({ items: [] }),
    ]).then(([list, available]) => {
      if (signal.aborted) return;
      setChannels(list);
      setProjects(available.items);
    }).catch((err: unknown) => {
      if (!signal.aborted) setError(err instanceof ApiError ? err.message : t("push.error"));
    });
    return () => { mounted.current = false; controller.abort(); };
  }, [workspace.id, scope, reload, t]);

  function open(next: Panel) {
    focusTarget.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError("");
    setPanel(next);
  }

  function close() {
    setError("");
    setPanel(undefined);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      if (mounted.current) setError(err instanceof ApiError ? err.message : t("push.error"));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function save(body: SavePushChannel) {
    void run(async () => {
      const updated = await client.save(body);
      if (!mounted.current) return;
      setChannels(list => [...(list ?? []).filter(item => item.platform !== updated.platform), updated]);
      if (panel) pushToast({ title: t("push.saved"), tone: "success" });
      setPanel(undefined);
    });
  }

  function confirm(action: "test" | "remove", channel: PushChannelDto) {
    void run(async () => {
      if (action === "remove") {
        await client.remove(channel.id);
        if (!mounted.current) return;
        setChannels(list => list?.filter(item => item.id !== channel.id));
      } else {
        const log = await client.test(channel.id);
        if (!mounted.current) return;
        if (log.failure) {
          setError(t(`push.${log.failure}`));
          return;
        }
        pushToast({ title: t("push.testSuccess"), tone: "success" });
      }
      setPanel(undefined);
    });
  }

  const failure = error && <p role="alert" className="break-words text-sm text-danger-text">{error}</p>;
  if (!channels) return error ? (
    <div className="space-y-3">{failure}<Button variant="outline" onClick={() => setReload(reload + 1)}>{t("common.retry")}</Button></div>
  ) : <p role="status">{t("push.loading")}</p>;

  const find = (p: PushPlatform) => channels.find(c => c.platform === p);
  const available = platforms.filter(p => !find(p));
  const configured = platforms.flatMap(p => channels.filter(c => c.platform === p));
  const name = (platform: PushPlatform) => t(`push.${platform}`);
  function eventName(kind: PushEvent | "test") {
    if (!team && kind === "assignment") return t("push.myAssignment");
    if (!team && kind === "mention") return t("push.myMention");
    return t(`push.${kind}`);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">{t("settings.nav.notifications")}</h2>
        <Button variant="outline" disabled={busy} onClick={() => {
          const button = document.activeElement;
          void run(async () => {
            const logs = await client.history();
            if (!mounted.current) return;
            open({ kind: "history", logs });
            if (button instanceof HTMLElement) focusTarget.current = button;
          });
        }}><History className="size-4" />{t("push.history")}</Button>
      </div>
      {!panel && failure}
      <SettingsCard className="gap-0 px-3 py-0 sm:px-6 sm:py-0">
        <div className="flex items-center justify-between gap-2 py-4">
          <div className="min-w-0">
            <h3 className="font-semibold">{t("push.channels")}</h3>
            <p className="mt-1 text-xs break-words text-muted-foreground">{t(team ? "push.teamHint" : "push.personalHint", { workspace: workspace.name })}</p>
          </div>
          {available.length > 0 && <Button disabled={busy} onClick={() => open({ kind: "add", platform: available[0] })}><Plus className="size-4" />{t("push.add")}</Button>}
        </div>
        {platforms.map(platform => {
          const channel = find(platform);
          const project = channel?.projectId ? projects.find(item => item.id === channel.projectId)?.name : t("push.all");
          const label = name(platform);
          return (
            <div key={platform} className="flex min-h-[72px] items-center gap-2 border-t py-3 sm:gap-4">
              <PlatformIcon platform={platform} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2">
                  <h4 className="text-sm font-semibold">{label}</h4>
                  {channel && <span className={cn("flex items-center gap-1 text-[11px]", channel.enabled ? "text-success-text" : "text-muted-foreground")}>
                    <span className="size-1.5 rounded-full bg-current" />{t(channel.enabled ? "push.enabled" : "push.paused")}
                  </span>}
                </div>
                <p className="mt-1 text-xs break-words text-muted-foreground">
                  {channel ? [channel.name, team && project, t(`push.${channel.mode}`)].filter(Boolean).join(" · ")
                    : t(platform === "telegram" && !team ? "push.chat" : "push.bot")}
                </p>
              </div>
              {channel ? (
                <div className="flex items-center gap-2 sm:gap-4">
                  <Button className="max-sm:px-2" variant="outline" disabled={busy} aria-label={t("push.test") + " " + label}
                    onClick={() => open({ kind: "test", channel })}><Send className="size-4" /><span className="max-sm:hidden">{t("push.testButton")}</span></Button>
                  <Switch aria-label={label} disabled={busy} checked={channel.enabled} onCheckedChange={enabled => save({ ...channel, enabled })} />
                  <Button variant="ghost" className="size-8 p-0" disabled={busy} aria-label={t("push.edit") + " " + label}
                    onClick={() => open({ kind: "edit", channel })}><Pencil className="size-4" /></Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="text-primary" disabled={busy} aria-label={t("push.connect") + " " + label}
                  onClick={() => open({ kind: "add", platform })}><Plus className="size-4" />{t("push.connect")}</Button>
              )}
            </div>
          );
        })}
      </SettingsCard>

      {configured.length > 0 && (
        <SettingsCard className="space-y-3 px-3 py-4 sm:px-6 sm:py-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{t("push.subscriptions")}</h3>
            <span className="flex items-center gap-1 text-xs text-muted-foreground"><Check className="size-4" />{t(busy ? "push.saving" : "push.autosave")}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" aria-label={t("push.subscriptions")}>
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="rounded-l-lg px-2 py-3 font-medium">{t("push.event")}</th>
                  {configured.map(c => (
                    <th scope="col" key={c.id} className="w-[17%] min-w-8 font-medium last:rounded-r-lg" title={name(c.platform)}>
                      <div className={cn("flex items-center justify-center gap-1", !c.enabled && "opacity-60")}>
                        <PlatformIcon platform={c.platform} small /><span className="max-md:sr-only">{name(c.platform)}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {events.map(kind => {
                  const Icon = icons[kind];
                  return <tr key={kind}>
                    <th scope="row" className="px-2 text-xs font-medium sm:text-sm">
                      <span className="flex items-center gap-2"><Icon className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />{eventName(kind)}</span>
                    </th>
                    {configured.map(c => (
                      <td key={c.id} className={cn(!c.enabled && "opacity-60")}>
                        <label className="grid min-h-11 cursor-pointer place-items-center">
                          <input className="size-4 cursor-pointer accent-primary" type="checkbox" disabled={busy}
                            aria-label={name(c.platform) + " · " + eventName(kind)} checked={c[kind]}
                            onChange={e => save({ ...c, [kind]: e.target.checked })} />
                        </label>
                      </td>
                    ))}
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </SettingsCard>
      )}
      <Dialog open={!!panel} onOpenChange={value => { if (!value && !busy) close(); }}>
        {panel && (
          <DialogContent showCloseButton={!busy} closeLabel={t("common.close")}
            onCloseAutoFocus={e => {
              e.preventDefault();
              const target = focusTarget.current;
              if (heading.current?.isConnected) (target?.isConnected ? target : heading.current).focus();
            }}
            className="max-h-[90dvh] overflow-y-auto max-sm:gap-2">
            <DialogTitle className="pr-8">{t(`push.${panel.kind}`)}{"channel" in panel && " · " + name(panel.channel.platform)}</DialogTitle>
            <DialogDescription className="break-words">
              {panel.kind === "test" ? t("push.testHint", { name: panel.channel.name }) :
                panel.kind === "remove" ? t("push.removeHint", { name: panel.channel.name }) :
                panel.kind === "history" ? t("push.historyHint") : workspace.name + " · " + t(`push.${scope}`)}
            </DialogDescription>
            {panel.kind === "history" ? (
              <div className="divide-y">
                {!panel.logs.length && <p>{t("push.empty")}</p>}
                {panel.logs.map((log, index) => (
                  <div key={index} className="flex items-center gap-3 py-3">
                    <PlatformIcon platform={log.platform} />
                    <div className="min-w-0 flex-1 text-sm">
                      <p>{name(log.platform)} · {eventName(log.kind)}</p>
                      <p className="text-xs text-muted-foreground">{new Date(log.createdAt).toLocaleString(locale)} · {t("push.attempts", { count: log.attempts })}</p>
                      {log.failure && <p className="text-xs text-danger-text">{t(`push.${log.failure}`)}</p>}
                    </div>
                    <span className={cn("text-xs", log.state === "sent" && "text-success-text")}>{t(`push.${log.state}`)}</span>
                  </div>
                ))}
              </div>
            ) : panel.kind === "add" || panel.kind === "edit" ? (
              <>
                {panel.kind === "add" && <div className="grid grid-cols-4 gap-1.5">
                  {platforms.map(platform => (
                    <Button variant="outline" className="h-20 flex-col gap-1 px-0 text-xs aria-pressed:border-primary aria-pressed:bg-primary/10"
                      key={platform} disabled={busy || !!find(platform)} aria-pressed={panel.platform === platform}
                      onClick={() => { setError(""); setPanel({ kind: "add", platform }); }}>
                      <PlatformIcon platform={platform} />{name(platform)}
                    </Button>
                  ))}
                </div>}
                <ChannelForm
                  key={panel.kind === "add" ? panel.platform : panel.channel.id}
                  platform={panel.kind === "add" ? panel.platform : panel.channel.platform}
                  channel={panel.kind === "edit" ? panel.channel : undefined}
                  team={team} projects={projects} busy={busy} save={save}
                  close={close} remove={channel => { setError(""); setPanel({ kind: "remove", channel }); }}
                />
              </>
            ) : (
              <div className="flex justify-end gap-2">
                <Button variant="outline" disabled={busy} onClick={close}>{t("common.cancel")}</Button>
                <Button variant={panel.kind === "remove" ? "destructive" : "default"} disabled={busy}
                  onClick={() => confirm(panel.kind, panel.channel)}>{t(panel.kind === "remove" ? "push.remove" : "push.send")}</Button>
              </div>
            )}
            {failure}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function ChannelForm({ channel, platform, team, projects, busy, save, close, remove }: {
  channel?: PushChannelDto;
  platform: PushPlatform;
  team: boolean;
  projects: ProjectDto[];
  busy: boolean;
  save: (request: SavePushChannel) => void;
  close: () => void;
  remove: (channel: PushChannelDto) => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<PushMode>(channel?.mode ?? "private");
  const [replace, setReplace] = useState(!channel);
  const telegram = platform === "telegram";
  const group = team || !telegram;
  const timeZone = channel?.timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const field = "grid min-w-0 gap-1.5 text-sm font-medium";
  const select = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm text-foreground";
  return (
    <form autoComplete="off" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const read = (key: string) => String(form.get(key) ?? "").trim();
      save({
        ...(channel ?? { enabled: true, reminder: true, assignment: false, comment: false, mention: false }),
        name: read("name"), platform, timeZone, mode, projectId: read("project") || null,
        credentials: replace ? {
          address: read("address"), chatId: read("chatId") || undefined, secret: read("secret") || undefined,
        } : undefined,
      });
    }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-2 sm:gap-3">
        <label className={field}>{t(group ? "push.group" : "push.name")}
          <Input name="name" required maxLength={60} defaultValue={channel?.name} />
        </label>
        {team && <label className={field}>{t("push.range")}
          <select className={select} name="project" defaultValue={channel?.projectId ?? ""}>
            <option value="">{t("push.all")}</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>}
        {channel && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary"
            checked={replace} onChange={e => setReplace(e.target.checked)} />{t("push.replace")}</label>
        )}
        {replace && (
          <>
            {channel && <p className="text-xs text-muted-foreground">{t("push.replaceHint")}</p>}
            <label className={field}>{t(telegram ? "push.botToken" : "push.webhook")}
              <Input name="address" type="password" autoComplete="new-password" maxLength={256} required />
            </label>
            {telegram && <label className={field}>{t("push.chatId")}
              <Input name="chatId" required pattern={team ? "-[1-9][0-9]{0,18}" : "[1-9][0-9]{0,18}"} />
              <span className="text-xs text-muted-foreground">{t(team ? "push.groupChat" : "push.privateChat")}</span>
            </label>}
            {(platform === "feishu" || platform === "dingtalk") && <label className={field}>{t("push.secret")}
              <Input name="secret" type="password" autoComplete="new-password" maxLength={256} />
            </label>}
          </>
        )}
        <label className={field}>{t("push.content")}
          <select className={select} value={mode} onChange={e => {
            const next = modes.find(value => value === e.target.value);
            if (next) setMode(next);
          }}>
            {modes.map(value => <option key={value} value={value}>{t(`push.${value}`)}</option>)}
          </select>
        </label>
        <div className="space-y-2 rounded-lg bg-muted/60 p-2 text-xs sm:p-3">
          <div className="flex items-center gap-2 font-medium"><PlatformIcon small platform={platform} />{t("push.preview")}</div>
          <div className="rounded-md border-l-4 border-primary bg-card p-3 leading-relaxed">
            <strong>NextTodo · {t("push.reminder")}</strong>
            {mode === "private" ? <p>{t("push.samplePrivate")}</p> : <>
              <p>{t("push.sampleBrief")}</p><p>{t("push.sampleDue")} 17:30</p>
              {mode === "detail" && <p className="whitespace-pre-line">{t("push.sampleDetail")}</p>}
            </>}
          </div>
          {mode !== "private" && <p>{t("push.timezone", { zone: timeZone })}</p>}
        </div>
        {group && <p className="rounded-lg bg-primary/10 p-2 text-xs text-foreground sm:p-3">{t("push.warning")}</p>}
        <div className="sticky -bottom-5 -mx-1 flex flex-wrap items-center justify-between gap-2 border-t bg-card px-1 py-3">
          {channel ? <Button variant="ghost" size="sm" className="text-danger-text" onClick={() => remove(channel)}>{t("push.remove")}</Button>
            : <span className="text-xs text-muted-foreground">{t("push.default")}</span>}
          <div className="flex gap-2">
            <Button variant="outline" onClick={close}>{t("common.cancel")}</Button>
            <Button type="submit">{t(busy ? "push.saving" : "common.save")}</Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
