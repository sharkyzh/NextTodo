import { useEffect, useRef, useState, type ReactNode } from "react";
import { AtSign, Bell, Check, ChevronDown, Eye, EyeOff, History, Info, Layers, MessageSquare, Pencil, Plus, Search, Send, User } from "lucide-react";
import type {
  ProjectDto, PushChannelDto, PushEvent, PushLogDto, PushMode,
  PushPlatform, PushScope, SavePushChannel, WorkspaceSummaryDto,
} from "@contracts/api";
import { api } from "@/api/endpoints";
import { useSlidingTabs } from "@/lib/useSlidingTabs";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SettingsCard } from "../SettingsCard";
import { PushBindingFields } from "./PushBindingFields";

const platforms: PushPlatform[] = ["telegram", "feishu", "wecom", "dingtalk"];
const modes: PushMode[] = ["private", "brief", "detail"];
const events: PushEvent[] = ["reminder", "creation", "statusChange", "assignment", "mention", "comment"];
const icons = { reminder: Bell, creation: Plus, statusChange: History, assignment: User, mention: AtSign, comment: MessageSquare };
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
  const [activeTab, setActiveTab] = useState("local");
  const [pointerFocus, setPointerFocus] = useState(false);
  const tabsRef = useSlidingTabs(workspace ? activeTab : undefined);
  if (!workspace) return children;
  const tabStyle = cn("shrink-0 px-1 py-0 leading-normal min-[360px]:px-2 sm:px-3", pointerFocus && "outline-none!");
  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-5">
      <TabsList
        ref={tabsRef}
        aria-label={t("settings.nav.notifications")}
        className="underline-tabs sliding-tabs max-w-full self-start justify-start rounded-none border-b border-border bg-transparent p-0"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget || event.defaultPrevented) return;
          // The trigger already took focus. Keep the list from treating the next Tab as a click.
          event.preventDefault();
          setPointerFocus(true);
        }}
        onKeyDown={() => setPointerFocus(false)}
        onBlur={() => setPointerFocus(false)}
      >
        <TabsTrigger className={tabStyle} value="local">{t("push.local")}</TabsTrigger>
        <TabsTrigger className={tabStyle} value="personal">{t("push.personal")}</TabsTrigger>
      </TabsList>
      <TabsContent value="local">{children}</TabsContent>
      <TabsContent value="personal">
        <PushNotifications key={workspace.id} workspace={workspace} scope="personal" />
      </TabsContent>
    </Tabs>
  );
}

type Panel =
  | { kind: "add"; platform: PushPlatform }
  | { kind: "edit"; channel: PushChannelDto }
  | { kind: "remove" | "test"; channel: PushChannelDto }
  | { kind: "history"; logs: PushLogDto[] };

export function PushNotifications({ workspace, scope }: { workspace: WorkspaceSummaryDto; scope: PushScope }) {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const [channels, setChannels] = useState<PushChannelDto[]>();
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [apps, setApps] = useState<PushPlatform[]>([]);
  const [panel, setPanel] = useState<Panel>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const focusTarget = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const formTitle = useRef<HTMLHeadingElement>(null);
  const configuring = panel?.kind === "add" || panel?.kind === "edit";
  const mounted = useRef(false);
  const team = scope === "team";
  const client = api.push(workspace.id, scope);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const signal = controller.signal;
    setError("");
    Promise.all([
      scope === "personal" ? api.personalPush(workspace.id).overview(signal)
        : api.push(workspace.id, scope).list(signal).then(channels => ({ channels, platforms: [] })),
      scope === "team" ? api.projects.list(workspace.id, signal) : Promise.resolve({ items: [] }),
    ]).then(([list, available]) => {
      if (signal.aborted) return;
      setChannels(list.channels);
      setApps(list.platforms);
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

  function save({ timeZone: _timeZone, destination: _destination, ...body }: SavePushChannel & Pick<Partial<PushChannelDto>, "destination">) {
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
  const canAdd = (p: PushPlatform) => !find(p) && (team || apps.includes(p));
  const available = platforms.filter(canAdd);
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
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">{t(team ? "push.team" : "settings.nav.notifications")}</h2>
        <Button variant="outline" className="max-sm:h-11" disabled={busy} onClick={() => {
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
            {!team && channels.some(c => c.destination === "group") &&
              <p className="mt-1 text-xs text-danger-text">{t("push.dmHint")}</p>}
            <p className="mt-1 text-xs break-words text-muted-foreground">{t(team ? "push.teamHint" : "push.personalHint", { workspace: workspace.name })}</p>
          </div>
          {team && available.length > 0 && <Button className="max-sm:h-11" disabled={busy} onClick={() => open({ kind: "add", platform: available[0] })}><Plus className="size-4" />{t("push.add")}</Button>}
        </div>
        {platforms.map(platform => {
          const channel = find(platform);
          const ids = selectedProjects(channel);
          const project = ids === null ? t("push.all") : ids.length === 1
            ? projects.find(item => item.id === ids[0])?.name : t("push.selectedProjects", { count: ids.length });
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
                    : t(team ? "push.bot" : canAdd(platform) ? "push.bindHelp" : "push.notEnabled")}
                  {channel && !team && <span className={cn("mt-1 block", (channel.destination === "group" || channel.destination === "rebind") && "font-semibold text-danger-text")}>
                    {t(channel.destination === "group" ? "push.legacy" : channel.destination === "rebind" ? "push.needsBinding" :
                      channel.destination === "direct" ? "push.verified" : "push.dm")}
                  </span>}
                </p>
              </div>
              {channel ? (
                <div className="flex items-center gap-1 sm:gap-4">
                  <Button className="max-sm:size-11 max-sm:px-2" variant="outline" disabled={busy} aria-label={t("push.test") + " " + label}
                    onClick={() => open({ kind: "test", channel })}><Send className="size-4" /><span className="max-sm:hidden">{t("push.testButton")}</span></Button>
                  <Switch aria-label={label} disabled={busy} checked={channel.enabled} onCheckedChange={enabled => save({ ...channel, enabled })} />
                  <Button variant="ghost" className="size-11 p-0 sm:size-8" disabled={busy} aria-label={t("push.edit") + " " + label}
                    onClick={() => open({ kind: "edit", channel })}><Pencil className="size-4" /></Button>
                </div>
              ) : (
                <Button variant="ghost" size="sm" className="text-primary max-sm:h-11" disabled={busy || !canAdd(platform)}
                  aria-label={t(team ? "push.connect" : "push.bind") + " " + label}
                  onClick={() => open({ kind: "add", platform })}><Plus className="size-4" />{t(team ? "push.connect" : "push.bind")}</Button>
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
                        <PlatformIcon platform={c.platform} small /><span className={team ? "sr-only" : "max-md:sr-only"}>{name(c.platform)}</span>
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
            onOpenAutoFocus={e => {
              if (formTitle.current) {
                e.preventDefault();
                formTitle.current.focus();
              }
            }}
            onCloseAutoFocus={e => {
              e.preventDefault();
              const target = focusTarget.current;
              if (heading.current?.isConnected) (target?.isConnected ? target : heading.current).focus();
            }}
            className={configuring
              ? "flex max-h-[calc(100dvh-1.5rem)] max-w-[520px] flex-col gap-0 overflow-hidden p-0 [--glass-panel:var(--card)]"
              : "max-h-[90dvh] overflow-y-auto max-sm:gap-2"}>
            <DialogTitle ref={configuring ? formTitle : undefined} tabIndex={configuring ? -1 : undefined}
              className={configuring ? "pt-4 pr-14 pl-4 text-lg leading-7 outline-none sm:pl-6 sm:text-xl" : "pr-8"}>
              {panel.kind === "add" ? t(team ? "push.addTitle" : "push.bind") : t(`push.${panel.kind}`)}
              {"channel" in panel && " · " + name(panel.channel.platform)}
            </DialogTitle>
            <DialogDescription className={configuring ? "mt-1 flex items-center gap-1.5 px-4 pb-3 text-[13px] sm:px-6" : "break-words"}>
              {panel.kind === "test" ? t("push.testHint", { name: panel.channel.name }) :
                panel.kind === "remove" ? t("push.removeHint", { name: panel.channel.name }) :
                panel.kind === "history" ? t("push.historyHint") : <>
                  <Layers aria-hidden className="size-4 shrink-0" />
                  <span className="truncate" title={workspace.name}>{workspace.name}</span>
                  <span className="shrink-0">· {t(`push.${scope}`)}</span>
                </>}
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
            ) : configuring ? (
              <ChannelForm
                key={panel.kind === "edit" ? panel.channel.id : "add"}
                platform={panel.kind === "add" ? panel.platform : panel.channel.platform}
                channel={panel.kind === "edit" ? panel.channel : undefined}
                team={team} projects={projects} busy={busy} save={save} failure={failure}
                workspaceId={workspace.id} apps={apps} setError={setError}
                close={close} remove={channel => { setError(""); setPanel({ kind: "remove", channel }); }}
              >
                {panel.kind === "add" && <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
                  {platforms.map(platform => (
                    <Button variant="outline" className={cn(
                      "relative h-[70px] flex-col gap-1 rounded-xl px-0 text-xs text-text-secondary shadow-none sm:h-20 sm:text-sm",
                      "hover:border-primary hover:bg-primary/5 aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:font-semibold aria-pressed:text-primary",
                      "[&_svg:first-child]:size-6 sm:[&_svg:first-child]:size-8",
                    )}
                      key={platform} disabled={busy || !canAdd(platform)} aria-pressed={panel.platform === platform}
                      title={!team && !find(platform) && !canAdd(platform) ? t("push.notEnabled") : undefined}
                      onClick={() => { setError(""); setPanel({ kind: "add", platform }); }}>
                      <PlatformIcon platform={platform} />{name(platform)}
                      {panel.platform === platform && <Check aria-hidden strokeWidth={3}
                        className="absolute top-1 right-1 size-3.5 rounded-full bg-primary p-0.5 text-primary-foreground sm:top-2 sm:right-2 sm:size-4" />}
                    </Button>
                  ))}
                </div>}
              </ChannelForm>
            ) : (
              <div className="flex justify-end gap-2">
                <Button variant="outline" disabled={busy} onClick={close}>{t("common.cancel")}</Button>
                <Button variant={panel.kind === "remove" ? "destructive" : "default"} disabled={busy}
                  onClick={() => confirm(panel.kind, panel.channel)}>{t(panel.kind === "remove" ? "push.remove" : "push.send")}</Button>
              </div>
            )}
            {!configuring && failure}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

const fieldStyle = "grid min-w-0 gap-1.5 text-sm font-semibold";
const inputStyle = "h-11 bg-card font-normal shadow-none placeholder:text-muted-foreground/80 focus-visible:ring-ring/15 sm:h-10";

function CredentialField({ name, label, placeholder }: {
  name: "address" | "secret";
  label: string;
  placeholder: string;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative">
      <label className={fieldStyle}>{label}
        <Input className={cn(inputStyle, "pr-11")} name={name} type={visible ? "text" : "password"}
          autoComplete="new-password" maxLength={256} required={name === "address"} placeholder={placeholder} />
      </label>
      <Button variant="ghost" size="icon" className="absolute right-0 bottom-0 size-11 text-muted-foreground sm:size-10"
        aria-label={t(visible ? "push.hideCredential" : "push.showCredential", { field: label })}
        onClick={() => setVisible(!visible)}>
        <Icon aria-hidden className="size-[18px]" />
      </Button>
    </div>
  );
}

function MessagePreview({ platform, initialMode }: { platform: PushPlatform; initialMode: PushMode }) {
  const { t } = useI18n();
  const telegram = platform === "telegram";
  const [mode, setMode] = useState(initialMode);
  const preview = useRef<HTMLDivElement>(null);
  return (
    <div ref={preview} className="grid scroll-mb-3 gap-3">
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-sm font-semibold">{t("push.content")}</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100/80 p-1 dark:bg-muted">
          {modes.map(value => (
            <label key={value} className={cn(
              "relative grid min-h-10 cursor-pointer place-items-center rounded-md text-[13px] text-text-secondary hover:text-primary has-focus-visible:ring-2 has-focus-visible:ring-ring sm:min-h-8",
              mode === value && "bg-card font-semibold text-primary shadow-sm",
            )}>
              <input className="absolute inset-0 size-full cursor-pointer opacity-0" type="radio" name="mode"
                value={value} checked={mode === value} onChange={() => {
                  setMode(value);
                  requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "nearest" }));
                }} />
              {t(`push.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-live="polite" aria-atomic="true" className="rounded-xl bg-slate-100/80 px-4 py-3 text-[13px] leading-5 text-text-secondary dark:bg-muted">
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <PlatformIcon small platform={platform} />
          {t(`push.${platform}`)} {t("push.preview")}
          <span className="ml-auto">{t("push.now")}</span>
        </div>
        {telegram
          ? <p className="mb-3">⏰ <strong className="font-semibold text-foreground">{t("push.reminder")}</strong> · NextTodo</p>
          : <strong className="block text-sm font-semibold text-foreground">NextTodo · {t("push.reminder")}</strong>}
        {mode === "private" ? <p>{t("push.samplePrivate")}</p> : <>
          <p className={cn(telegram && "mb-3 font-semibold text-foreground")}>{t("push.sampleBrief")}</p>
          <p>{telegram && "📅 "}{t("push.sampleDue")} 17:30</p>
          {mode === "detail" && <p className="whitespace-pre-line">{t(telegram ? "push.sampleTelegramDetail" : "push.sampleDetail")}</p>}
        </>}
      </div>
      {mode !== "private" && <p className="text-xs text-muted-foreground">{t("push.timezone")}</p>}
    </div>
  );
}

function selectedProjects(channel?: PushChannelDto) {
  return channel?.projectIds ?? (channel?.projectId ? [channel.projectId] : null);
}

function ProjectScope({ projects, value, onChange }: {
  projects: ProjectDto[];
  value: string[] | null;
  onChange: (ids: string[] | null) => void;
}) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase(locale);
  const matches = projects.filter(p => p.name.toLocaleLowerCase(locale).includes(query));
  const names = projects.filter(p => value?.includes(p.id)).map(p => p.name);
  const summary = value === null ? t("push.all") : value.length
    ? t("push.selectedProjects", { count: value.length }) : t("push.chooseProjects");
  const option = "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm hover:bg-accent focus-within:bg-accent max-lg:min-h-11 pointer-coarse:min-h-11";
  return (
    <div className={fieldStyle}>
      <span>{t("push.range")}</span>
      <Popover onOpenChange={open => { if (!open) setSearch(""); }}>
        <PopoverTrigger asChild>
          <Button variant="outline" aria-label={t("push.range")} aria-invalid={value?.length === 0}
            aria-description={names.length ? names.join(", ") : summary}
            className={cn(inputStyle, "w-full min-w-0 justify-start text-sm max-lg:min-h-11 pointer-coarse:min-h-11")}>
            <span className={cn("truncate", value?.length === 0 && "text-danger-text")}>
              {names.length ? names.slice(0, 2).join(locale === "zh-CN" ? "、" : ", ") : summary}
            </span>
            {names.length > 2 && <span className="rounded-md bg-brand-soft px-1.5 text-xs font-medium text-primary tabular-nums">+{names.length - 2}</span>}
            <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label={t("push.range")} onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.keyCode === 229 || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
          const inputs = Array.from(e.currentTarget.querySelectorAll("input"));
          const index = inputs.findIndex(input => input === e.target);
          if (index < 0) return;
          e.preventDefault();
          inputs[index + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
        }}
          className="flex max-h-[var(--radix-popover-content-available-height)] w-[var(--radix-popover-trigger-width)] flex-col overflow-y-auto p-0">
          {projects.length > 0 && <div className="relative m-2">
            <Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="pl-9 max-lg:h-11 pointer-coarse:h-11" aria-label={t("push.searchProjects")}
              placeholder={t("push.searchProjects")} value={search} onChange={e => setSearch(e.target.value)} />
          </div>}
          <div className="min-h-12 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
            <label className={cn(option, "flex-wrap gap-y-0 py-1.5")}>
              <input type="checkbox" aria-label={t("push.all")} checked={value === null}
                onChange={e => onChange(e.target.checked ? null : [])} />
              <span className="min-w-0 flex-1">{t("push.all")}
                <span className="block text-xs text-muted-foreground">{t("push.includeFuture")}</span>
              </span>
            </label>
            {projects.length > 0 && <div className="mt-1 border-t pt-1">
              {matches.map(project => (
                <label key={project.id} className={option}>
                  <input type="checkbox" checked={value?.includes(project.id) ?? false}
                    onChange={e => onChange(e.target.checked ? [...(value ?? []), project.id]
                      : (value ?? []).filter(id => id !== project.id))} />
                  <span className="truncate" title={project.name}>{project.name}</span>
                </label>
              ))}
              {!matches.length && <p role="status" className="p-3 text-center text-sm text-muted-foreground">{t("push.noMatches")}</p>}
            </div>}
          </div>
          <div className="flex items-center justify-between gap-2 border-t px-4 py-1 text-xs text-muted-foreground">
            <span aria-live="polite" className="tabular-nums">{summary}</span>
            <Button variant="link" size="sm" className="px-0 max-lg:h-11 pointer-coarse:h-11"
              disabled={value?.length === 0} onClick={() => onChange([])}>{t("push.clearProjects")}</Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ChannelForm({ channel, platform, team, projects, busy, save, close, remove, children, failure, workspaceId, apps, setError }: {
  workspaceId: string;
  apps: PushPlatform[];
  setError: (message: string) => void;
  children: ReactNode;
  failure: ReactNode;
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
  const [replace, setReplace] = useState(!channel);
  const [ranges, setRanges] = useState<Partial<Record<PushPlatform, string[] | null>>>({});
  const projectIds = ranges[platform] === undefined ? selectedProjects(channel) : ranges[platform];
  const emptyScope = team && projectIds?.length === 0;
  const telegram = platform === "telegram";
  const direct = !team && apps.includes(platform);
  const group = team || (channel?.destination === "group" && !replace);
  const canReplace = team || direct;
  const migrating = !team && channel?.destination === "group";
  return (
    <form className="flex min-h-0 flex-col" autoComplete="off" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const read = (key: string) => String(form.get(key) ?? "").trim();
      const mode = modes.find(value => value === read("mode"));
      if (!mode || emptyScope) return;
      const binding = read("binding");
      if (!team && replace && (!direct || !binding)) return setError(t("push.noBinding"));
      save({
        ...(channel ?? { enabled: true, reminder: true, creation: false, statusChange: false, assignment: false, comment: false, mention: false }),
        name: read("name"), platform, mode, projectId: projectIds?.[0] ?? null,
        projectIds: team ? projectIds : undefined,
        binding: direct && replace ? { id: binding, code: read("code") || undefined } : undefined,
        credentials: replace && team ? {
          address: read("address"), chatId: read("chatId") || undefined, secret: read("secret") || undefined,
        } : undefined,
      });
    }}>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-1 pb-4 [scrollbar-width:thin] sm:px-6">
        {children}
        <fieldset key={platform} disabled={busy} className={cn("grid min-w-0 gap-3 sm:gap-4", !channel && "mt-4")}>
          {migrating && <p role="note" className="rounded-lg bg-destructive/10 p-3 text-xs font-semibold text-danger-text">
            {t(replace ? "push.migrationHint" : "push.legacy")}
          </p>}
          {channel?.destination === "rebind" && <p className="text-sm text-danger-text">{t(direct ? "push.needsBinding" : "push.notEnabled")}</p>}
          <label className={fieldStyle}>{t(group ? "push.group" : direct ? "push.alias" : "push.name")}
            <Input className={inputStyle} name="name" required maxLength={60} defaultValue={channel?.name}
              placeholder={direct && !group ? t("push.dmPlaceholder", { platform: t(`push.${platform}`) })
                : t(group ? "push.groupPlaceholder" : "push.namePlaceholder")} />
          </label>
          {team && <ProjectScope projects={projects} value={projectIds} onChange={ids => setRanges({ ...ranges, [platform]: ids })} />}
          {channel && canReplace && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary"
              checked={replace} onChange={e => { setError(""); setReplace(e.target.checked); }} />
              {t(team ? "push.replace" : migrating || channel.destination === "manual" ? "push.migrate" : "push.rebind")}
            </label>
          )}
          {replace && direct && <PushBindingFields workspaceId={workspaceId} platform={platform} setError={setError} />}
          {replace && team && (
            <>
              {channel && <p className="text-xs text-muted-foreground">{t("push.replaceHint")}</p>}
              <CredentialField name="address" label={t(telegram ? "push.botToken" : "push.webhook")}
                placeholder={t(telegram ? "push.botTokenPlaceholder" : "push.webhookPlaceholder")} />
              {telegram && <label className={fieldStyle}>{t("push.chatId")}
                <Input className={inputStyle} name="chatId" required pattern="-[1-9][0-9]{0,18}"
                  placeholder={t("push.groupChatPlaceholder")} />
                <span className="flex items-start gap-1.5 text-xs leading-5 font-normal text-muted-foreground">
                  <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />{t("push.groupChat")}
                </span>
              </label>}
              {(platform === "feishu" || platform === "dingtalk") &&
                <CredentialField name="secret" label={t("push.secret")} placeholder={t("push.secretPlaceholder")} />}
            </>
          )}
          <MessagePreview platform={platform} initialMode={channel?.mode ?? (direct ? "brief" : "private")} />
          {group && <p className="text-xs leading-5 text-muted-foreground">{t("push.warning")}</p>}
        </fieldset>
      </div>
      <div className="shrink-0 space-y-2 border-t px-4 py-3 sm:px-6 sm:py-4">
        {failure}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {channel ? <Button variant="destructive-ghost" disabled={busy} className="px-0 max-sm:h-11" onClick={() => remove(channel)}>
            {t(!team && !migrating ? "push.unbind" : "push.remove")}
          </Button>
            : <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
              <Bell aria-hidden className="size-4 max-[360px]:hidden" />{t("push.default")}
            </span>}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="md" className="shadow-none max-sm:h-11 max-sm:px-2.5" disabled={busy} onClick={close}>{t("common.cancel")}</Button>
            <Button type="submit" size="md" className="max-sm:h-11 max-sm:px-2.5" disabled={busy || emptyScope}>{t(busy ? "push.saving" : "push.saveChannel")}</Button>
          </div>
        </div>
      </div>
    </form>
  );
}
