import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { AdminSmtp, SiteSettings } from "@contracts/api";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ConfirmDialog, LimitField, useAdmin, type Limit } from "./AdminControls";

const NUMBER_KEYS = [
  "createLimit",
  "joinLimit",
  "memberLimit",
  "inviteDays",
  "inviteUses",
  "fileMb",
  "userMb",
  "teamMb",
  "totalMb",
  "warningPercent",
] as const;

type NumberKey = (typeof NUMBER_KEYS)[number];
type BoolKey =
  | "reviewRequired"
  | "inviteExempt"
  | "allowReapply"
  | "allowInvitedRegistration"
  | "uploadsEnabled"
  | "maintenance"
  | "emailNotifications";
type TextKey = "loginNotice" | "banner" | "popup";

type SettingsDraft = Omit<SiteSettings, NumberKey> & Record<NumberKey, string>;

const SECTIONS = [
  {
    id: "registration",
    fields: ["registrationMode", "reviewRequired", "inviteExempt", "allowReapply", "emailNotifications"],
  },
  { id: "smtp", fields: [] },
  { id: "teams", fields: ["createLimit", "joinLimit", "memberLimit"] },
  { id: "invites", fields: ["allowInvitedRegistration", "inviteDays", "inviteUses"] },
  {
    id: "storage",
    fields: ["uploadsEnabled", "fileMb", "userMb", "teamMb", "totalMb", "warningPercent"],
  },
  { id: "notices", fields: ["loginNotice", "banner", "popup"] },
  { id: "maintenance", fields: ["maintenance"] },
] as const satisfies readonly { id: string; fields: readonly (keyof SiteSettings)[] }[];

type SectionId = (typeof SECTIONS)[number]["id"];

type SmtpDraft = {
  host: string;
  port: string;
  from: string;
  user: string;
  password: string;
};

function toDraft(settings: SiteSettings): SettingsDraft {
  return {
    registrationMode: settings.registrationMode,
    reviewRequired: settings.reviewRequired,
    inviteExempt: settings.inviteExempt,
    allowReapply: settings.allowReapply,
    allowInvitedRegistration: settings.allowInvitedRegistration,
    uploadsEnabled: settings.uploadsEnabled,
    maintenance: settings.maintenance,
    emailNotifications: settings.emailNotifications,
    createLimit: String(settings.createLimit),
    joinLimit: String(settings.joinLimit),
    memberLimit: String(settings.memberLimit),
    inviteDays: String(settings.inviteDays),
    inviteUses: String(settings.inviteUses),
    fileMb: String(settings.fileMb),
    userMb: String(settings.userMb),
    teamMb: String(settings.teamMb),
    totalMb: String(settings.totalMb),
    warningPercent: String(settings.warningPercent),
    loginNotice: settings.loginNotice,
    banner: settings.banner,
    popup: settings.popup,
  };
}

function toPayload(draft: SettingsDraft): SiteSettings {
  return {
    registrationMode: draft.registrationMode,
    reviewRequired: draft.reviewRequired,
    inviteExempt: draft.inviteExempt,
    allowReapply: draft.allowReapply,
    allowInvitedRegistration: draft.allowInvitedRegistration,
    uploadsEnabled: draft.uploadsEnabled,
    maintenance: draft.maintenance,
    emailNotifications: draft.emailNotifications,
    createLimit: Number(draft.createLimit),
    joinLimit: Number(draft.joinLimit),
    memberLimit: Number(draft.memberLimit),
    inviteDays: Number(draft.inviteDays),
    inviteUses: Number(draft.inviteUses),
    fileMb: Number(draft.fileMb),
    userMb: Number(draft.userMb),
    teamMb: Number(draft.teamMb),
    totalMb: Number(draft.totalMb),
    warningPercent: Number(draft.warningPercent),
    loginNotice: draft.loginNotice,
    banner: draft.banner,
    popup: draft.popup,
  };
}

const BOOL_KEYS: readonly BoolKey[] = [
  "reviewRequired",
  "inviteExempt",
  "allowReapply",
  "allowInvitedRegistration",
  "uploadsEnabled",
  "maintenance",
  "emailNotifications",
];

const TEXT_KEYS: readonly TextKey[] = ["loginNotice", "banner", "popup"];

function areSettingsEqual(a: SiteSettings, b: SiteSettings): boolean {
  if (a.registrationMode !== b.registrationMode) return false;
  for (const key of BOOL_KEYS) {
    if (a[key] !== b[key]) return false;
  }
  for (const key of TEXT_KEYS) {
    if (a[key] !== b[key]) return false;
  }
  for (const key of NUMBER_KEYS) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function mergeExternalSettings(
  currentDraft: SettingsDraft,
  prevCommitted: SiteSettings,
  nextCommitted: SiteSettings,
): SettingsDraft {
  const nextDraft = toDraft(nextCommitted);
  if (currentDraft.registrationMode !== prevCommitted.registrationMode) {
    nextDraft.registrationMode = currentDraft.registrationMode;
  }
  for (const key of BOOL_KEYS) {
    if (currentDraft[key] !== prevCommitted[key]) {
      nextDraft[key] = currentDraft[key];
    }
  }
  for (const key of TEXT_KEYS) {
    if (currentDraft[key] !== prevCommitted[key]) {
      nextDraft[key] = currentDraft[key];
    }
  }
  for (const key of NUMBER_KEYS) {
    const raw = currentDraft[key].trim();
    const wasDirty = raw === "" || Number(raw) !== prevCommitted[key];
    if (wasDirty && (raw === "" || Number(raw) !== nextCommitted[key])) {
      nextDraft[key] = currentDraft[key];
    }
  }
  return nextDraft;
}

function toSmtpDraft(smtp: AdminSmtp): SmtpDraft {
  return {
    host: smtp.host ?? "",
    port: String(smtp.port),
    from: smtp.from ?? "",
    user: smtp.user ?? "",
    password: "",
  };
}

function areSmtpEqual(a: AdminSmtp, b: AdminSmtp): boolean {
  return (
    (a.host ?? "") === (b.host ?? "") &&
    a.port === b.port &&
    (a.from ?? "") === (b.from ?? "") &&
    (a.user ?? "") === (b.user ?? "") &&
    a.passwordConfigured === b.passwordConfigured
  );
}

function mergeExternalSmtp(
  currentDraft: SmtpDraft,
  prevCommitted: AdminSmtp,
  nextCommitted: AdminSmtp,
): SmtpDraft {
  const nextDraft = toSmtpDraft(nextCommitted);
  if (currentDraft.host.trim() !== (prevCommitted.host ?? "")) {
    nextDraft.host = currentDraft.host;
  }
  const rawPort = currentDraft.port.trim();
  const portWasDirty = rawPort === "" || rawPort !== String(prevCommitted.port);
  if (portWasDirty && (rawPort === "" || rawPort !== String(nextCommitted.port))) {
    nextDraft.port = currentDraft.port;
  }
  if (currentDraft.from.trim() !== (prevCommitted.from ?? "")) {
    nextDraft.from = currentDraft.from;
  }
  if (currentDraft.user.trim() !== (prevCommitted.user ?? "")) {
    nextDraft.user = currentDraft.user;
  }
  if (currentDraft.password !== "") {
    nextDraft.password = currentDraft.password;
  }
  return nextDraft;
}

function getSmtpChangedCount(draft: SmtpDraft, base: AdminSmtp): number {
  let count = 0;
  if (draft.host.trim() !== (base.host ?? "")) count++;
  if (draft.port.trim() !== String(base.port)) count++;
  if (draft.from.trim() !== (base.from ?? "")) count++;
  if (draft.user.trim() !== (base.user ?? "")) count++;
  if (draft.password !== "") count++;
  return count;
}

function getChanges(draft: SettingsDraft, base: SiteSettings) {
  const counts = new Map<SectionId, number>();
  let changedCount = 0;
  for (const { id, fields } of SECTIONS) {
    const count = fields.filter((key) => {
      const value = draft[key];
      const original = base[key];
      return typeof original === "number" && typeof value === "string"
        ? value.trim() === "" || Number(value) !== original
        : value !== original;
    }).length;
    counts.set(id, count);
    changedCount += count;
  }
  return { counts, changedCount };
}

export function AdminSettings({
  resetVersion = 0,
  onDirty,
  scrollToAnchor,
}: {
  resetVersion?: number;
  onDirty: (changed: boolean) => void;
  scrollToAnchor?: { id: string; seq: number };
}) {
  const {
    data: { settings, diagnostics, smtp },
    t,
    root,
    busy,
    save,
  } = useAdmin();
  const [draft, setDraft] = useState<SettingsDraft>(() => toDraft(settings));
  const [pendingMaintenancePayload, setPendingMaintenancePayload] = useState<SiteSettings | null>(
    null,
  );
  const committedSettingsRef = useRef<SiteSettings>(settings);
  const committedSmtpRef = useRef<AdminSmtp>(smtp);
  const prevResetVersionRef = useRef(resetVersion);
  const noticeIdPrefix = useId();
  const navRef = useRef<HTMLElement>(null);
  const bottomTarget = useRef<{ id: SectionId; scrollTop: number } | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId>("registration");
  const [smtpDraft, setSmtpDraft] = useState<SmtpDraft>(() => toSmtpDraft(smtp));
  const sections = root ? SECTIONS : SECTIONS.filter(({ id }) => id !== "smtp");

  useEffect(() => {
    const resetRequested = prevResetVersionRef.current !== resetVersion;
    prevResetVersionRef.current = resetVersion;

    if (resetRequested) {
      committedSettingsRef.current = settings;
      committedSmtpRef.current = smtp;
      setDraft(toDraft(settings));
      setSmtpDraft(toSmtpDraft(smtp));
      setPendingMaintenancePayload(null);
      return;
    }

    const prevCommitted = committedSettingsRef.current;
    if (!areSettingsEqual(prevCommitted, settings)) {
      committedSettingsRef.current = settings;
      setDraft((currentDraft) => mergeExternalSettings(currentDraft, prevCommitted, settings));
    }

    const prevCommittedSmtp = committedSmtpRef.current;
    if (!areSmtpEqual(prevCommittedSmtp, smtp)) {
      committedSmtpRef.current = smtp;
      setSmtpDraft((currentDraft) => mergeExternalSmtp(currentDraft, prevCommittedSmtp, smtp));
    }
  }, [settings, smtp, resetVersion]);

  const smtpChangedCount = useMemo(
    () => (root ? getSmtpChangedCount(smtpDraft, smtp) : 0),
    [root, smtpDraft, smtp],
  );
  const smtpDirty = smtpChangedCount > 0;
  const { counts, changedCount } = useMemo(() => {
    const result = getChanges(draft, settings);
    if (root) {
      result.counts.set("smtp", smtpChangedCount);
    }
    return result;
  }, [draft, settings, root, smtpChangedCount]);
  const dirty = changedCount > 0;
  const anyDirty = dirty || smtpDirty;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const smtpDirtyRef = useRef(smtpDirty);
  smtpDirtyRef.current = smtpDirty;

  useEffect(() => {
    onDirty(anyDirty);
  }, [anyDirty, onDirty]);

  useEffect(() => {
    return () => onDirty(false);
  }, [onDirty]);

  useEffect(() => {
    const nav = navRef.current;
    const scroller = nav?.closest<HTMLElement>("[data-admin-scroll]");
    if (!nav || !scroller) return;
    const currentSections = sections.map(({ id }) => ({
      id,
      element: document.getElementById(`settings-${id}`)!,
    }));
    const update = () => {
      const { scrollTop, clientHeight, scrollHeight } = scroller;
      if (bottomTarget.current) {
        if (scrollTop < bottomTarget.current.scrollTop) bottomTarget.current = null;
        else bottomTarget.current.scrollTop = scrollTop;
      }
      if (scrollTop > 0 && scrollHeight - clientHeight - scrollTop <= 1) {
        setActiveSection(bottomTarget.current?.id ?? "maintenance");
        return;
      }
      const offset = parseFloat(getComputedStyle(currentSections[0].element).scrollMarginTop);
      const boundary = scroller.getBoundingClientRect().top + offset + 1;
      let current: SectionId = "registration";
      for (const { id, element } of currentSections) {
        if (element.getBoundingClientRect().top > boundary) break;
        current = id;
      }
      setActiveSection(scrollTop > 0 ? current : "registration");
    };
    update();
    scroller.addEventListener("scroll", update);
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    observer.observe(nav.closest("form")!);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [sections]);

  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!nav || !active) return;
    const reveal = () => {
      const left = active.offsetLeft - nav.scrollLeft;
      if (left < 0) nav.scrollLeft += left;
      else if (left + active.offsetWidth > nav.clientWidth) {
        nav.scrollLeft += left + active.offsetWidth - nav.clientWidth;
      }
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [activeSection]);

  function scrollToSection(id: SectionId) {
    const target = document.getElementById(`settings-${id}`);
    if (!target || typeof target.scrollIntoView !== "function") return;
    // Several short sections can share the same final scroll position.
    const scroller = navRef.current?.closest<HTMLElement>("[data-admin-scroll]");
    if (scroller) {
      const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const remaining = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
      const offset = parseFloat(getComputedStyle(target).scrollMarginTop);
      bottomTarget.current =
        top - offset >= remaining - 1 ? { id, scrollTop: scroller.scrollTop } : null;
    }
    setActiveSection(id);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }

  useEffect(() => {
    if (scrollToAnchor && scrollToAnchor.seq > 0) {
      const section = sections.find(({ id }) => id === scrollToAnchor.id);
      if (section) scrollToSection(section.id);
    }
  }, [scrollToAnchor]);

  async function commitSave(payload: SiteSettings) {
    return save("settings", payload, {
      onCommitted: () => {
        committedSettingsRef.current = payload;
        setDraft(toDraft(payload));
        onDirty(smtpDirtyRef.current);
      },
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!root) return;
    const payload = toPayload(draft);
    if (payload.maintenance && !settings.maintenance) {
      setPendingMaintenancePayload(payload);
      return;
    }
    await commitSave(payload);
  }

  async function saveSmtp() {
    if (!root) return;
    const port = Number(smtpDraft.port);
    if (!smtpDraft.host.trim() || !smtpDraft.from.trim() || !Number.isInteger(port) || port < 1 || port > 65535) {
      return;
    }
    const nextCommitted: AdminSmtp = {
      host: smtpDraft.host.trim(),
      port,
      from: smtpDraft.from.trim(),
      user: smtpDraft.user.trim() || null,
      passwordConfigured: Boolean(smtpDraft.password) || smtp.passwordConfigured,
    };
    await save(
      "smtp",
      {
        host: nextCommitted.host ?? "",
        port: nextCommitted.port,
        from: nextCommitted.from ?? "",
        user: nextCommitted.user || undefined,
        password: smtpDraft.password || undefined,
      },
      {
        onCommitted: () => {
          committedSmtpRef.current = nextCommitted;
          setSmtpDraft(toSmtpDraft(nextCommitted));
          onDirty(dirtyRef.current);
        },
      },
    );
  }

  function updateField<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  const registrationClosed = draft.registrationMode === "disabled";
  const reviewInactive = registrationClosed || !draft.reviewRequired;
  const inviteOnlyConflict =
    draft.registrationMode === "invite_only" && !draft.allowInvitedRegistration;

  function renderToggle(
    key: BoolKey,
    options?: { disabled?: boolean },
  ) {
    return (
      <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
        <span className="text-foreground">{t(`admin.${key}`)}</span>
        {root ? (
          <Switch
            name={key}
            aria-label={t(`admin.${key}`)}
            disabled={busy || options?.disabled}
            checked={draft[key]}
            onCheckedChange={(checked) => updateField(key, checked)}
          />
        ) : (
          <span>{t(settings[key] ? "admin.maintenanceOn" : "admin.maintenanceOff")}</span>
        )}
      </div>
    );
  }

  function renderNumberField(name: Limit & NumberKey) {
    return (
      <LimitField
        name={name}
        value={root ? draft[name] : settings[name]}
        readOnly={!root}
        onValueChange={(value) => updateField(name, value)}
      />
    );
  }

  function renderSmtpField(
    name: keyof Omit<SmtpDraft, "port"> | "port",
    label: string,
    type = "text",
  ) {
    const value = smtpDraft[name];
    return (
      <label className="space-y-1.5 text-sm">
        <span className="text-text-secondary">{label}</span>
        <Input
          type={type}
          value={value}
          onChange={(event) =>
            setSmtpDraft((draft) => ({ ...draft, [name]: event.target.value }))
          }
          className="bg-background"
          autoComplete={name === "password" ? "new-password" : "off"}
        />
      </label>
    );
  }

  return (
    <form className="mx-auto max-w-3xl space-y-5 pt-2" onSubmit={submit}>
      {!root && (
        <p className="rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-sm text-text-secondary">
          {t("admin.readOnly")}
        </p>
      )}

      <nav
        ref={navRef}
        aria-label={t("admin.settingsNavAria")}
        data-glass-surface="admin-subnav"
        className="sticky top-0 z-20 flex h-11 gap-1 overflow-x-auto border-b border-border bg-background/80 backdrop-blur-md [scrollbar-width:none] glass:rounded-b-xl glass:border-x glass:px-2 sm:gap-3"
      >
        {sections.map(({ id }) => {
          const count = counts.get(id);
          return (
            <button
              key={id}
              type="button"
              aria-controls={`settings-${id}`}
              aria-current={activeSection === id ? "location" : undefined}
              aria-description={count ? t("admin.unsavedChangesCount", { count }) : undefined}
              onClick={() => scrollToSection(id)}
              className={cn(
                "relative shrink-0 cursor-pointer rounded-sm px-3 text-sm font-medium outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-ring",
                activeSection === id
                  ? "text-primary after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary"
                  : "text-text-secondary hover:text-foreground",
              )}
            >
              {t(`admin.settingsNav.${id}`)}
              {!!count && (
                <span aria-hidden="true" className="absolute top-3 right-0.5 size-1.5 rounded-full bg-primary" />
              )}
            </button>
          );
        })}
      </nav>

      <fieldset disabled={busy} className="min-w-0 space-y-5 [&>[id]]:scroll-mt-16">
        <Card
          id="settings-registration"
          className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.registration")}
          </h2>

          {root ? (
            <Select
              name="registrationMode"
              value={draft.registrationMode}
              disabled={busy}
              onValueChange={(value) =>
                updateField("registrationMode", value as SiteSettings["registrationMode"])
              }
            >
              <SelectTrigger
                aria-label={t("admin.registrationMode")}
                className="h-9 w-full bg-background max-md:h-11"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="open">{t("admin.open")}</SelectItem>
                <SelectItem value="invite_only">{t("admin.invite_only")}</SelectItem>
                <SelectItem value="disabled">{t("admin.closed")}</SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <div className="flex items-center justify-between gap-4 text-sm">
              <span>{t("admin.registrationMode")}</span>
              <span>
                {t(settings.registrationMode === "disabled"
                  ? "admin.closed"
                  : `admin.${settings.registrationMode}`)}
              </span>
            </div>
          )}

          {inviteOnlyConflict && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-warning/45 bg-warning/12 px-3 py-2.5 text-xs text-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <p>{t("admin.inviteOnlyConflict")}</p>
            </div>
          )}

          <div className="space-y-3 border-t border-border pt-3">
            {registrationClosed ? (
              <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/40 p-3">
                <p className="text-xs text-text-secondary">{t("admin.registrationClosedNote")}</p>
                {renderToggle("reviewRequired")}
                {renderToggle("inviteExempt")}
                {renderToggle("allowReapply")}
                {renderToggle("emailNotifications", {
                  disabled: !diagnostics.mailConfigured && !draft.emailNotifications,
                })}
                {!diagnostics.mailConfigured && (
                  <p className="text-xs text-text-secondary">{t("admin.mailHelp")}</p>
                )}
              </div>
            ) : (
              <>
                {renderToggle("reviewRequired")}
                <div
                  className={cn(
                    "space-y-3",
                    reviewInactive && "rounded-lg border border-dashed border-border bg-muted/40 p-3",
                  )}
                >
                  {reviewInactive && (
                    <p className="text-xs text-text-secondary">{t("admin.reviewDisabledNote")}</p>
                  )}
                  {renderToggle("inviteExempt")}
                  {renderToggle("allowReapply")}
                  {renderToggle("emailNotifications", {
                    disabled: !diagnostics.mailConfigured && !draft.emailNotifications,
                  })}
                  {!diagnostics.mailConfigured && (
                    <p className="text-xs text-text-secondary">{t("admin.mailHelp")}</p>
                  )}
                </div>
              </>
            )}
          </div>
        </Card>

        {root && (
          <Card
            id="settings-smtp"
            className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
          >
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                {t("admin.settingsNav.smtp")}
              </h2>
              <p className="mt-1 text-xs text-text-secondary">{t("admin.smtpHelp")}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {renderSmtpField("host", t("admin.smtpHost"))}
              {renderSmtpField("port", t("admin.smtpPort"))}
              {renderSmtpField("from", t("admin.smtpFrom"))}
              {renderSmtpField("user", t("admin.smtpUser"))}
              {renderSmtpField("password", t("admin.smtpPassword"), "password")}
              <div className="sm:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" onClick={() => void saveSmtp()} disabled={busy}>
                    {t("admin.smtpSave")}
                  </Button>
                  {smtpDirty && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        committedSmtpRef.current = smtp;
                        setSmtpDraft(toSmtpDraft(smtp));
                      }}
                    >
                      {t("common.cancel")}
                    </Button>
                  )}
                </div>
                {smtp.passwordConfigured && (
                  <p className="mt-2 text-xs text-text-secondary">
                    {t("admin.smtpPasswordConfigured")}
                  </p>
                )}
              </div>
            </div>
          </Card>
        )}

        <Card
          id="settings-teams"
          className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              {t("admin.settingsNav.teams")}
            </h2>
            {root && <p className="mt-1 text-xs text-text-secondary">{t("admin.limitHelp")}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {renderNumberField("createLimit")}
            {renderNumberField("joinLimit")}
            {renderNumberField("memberLimit")}
          </div>
        </Card>

        <Card
          id="settings-invites"
          className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.invites")}
          </h2>
          {renderToggle("allowInvitedRegistration")}
          {root && <p className="text-xs text-text-secondary">{t("admin.inviteHelp")}</p>}
          <div className="grid grid-cols-2 gap-4">
            {renderNumberField("inviteDays")}
            {renderNumberField("inviteUses")}
          </div>
        </Card>

        <Card
          id="settings-storage"
          className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.storage")}
          </h2>
          {renderToggle("uploadsEnabled")}
          <div
            className={cn(
              "space-y-3",
              !draft.uploadsEnabled &&
                "rounded-lg border border-dashed border-border bg-muted/40 p-3",
            )}
          >
            {!draft.uploadsEnabled && (
              <p className="text-xs text-text-secondary">{t("admin.uploadsDisabledNote")}</p>
            )}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {renderNumberField("fileMb")}
              {renderNumberField("userMb")}
              {renderNumberField("teamMb")}
              {renderNumberField("totalMb")}
              {renderNumberField("warningPercent")}
            </div>
          </div>
        </Card>

        <Card
          id="settings-notices"
          className="space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.notices")}
          </h2>
          {TEXT_KEYS.map((key) => {
            if (!root) {
              return (
                <dl key={key} className="space-y-1.5 text-sm">
                  <dt className="text-text-secondary">{t(`admin.${key}`)}</dt>
                  <dd className="whitespace-pre-wrap wrap-anywhere">{settings[key] || "—"}</dd>
                </dl>
              );
            }
            const fieldId = `${noticeIdPrefix}-${key}`;
            const len = draft[key].length;
            return (
              <div key={key} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <label htmlFor={fieldId} className="text-text-secondary">
                    {t(`admin.${key}`)}
                  </label>
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      len >= 2000
                        ? "font-medium text-destructive"
                        : len >= 1800
                          ? "font-medium text-warning-text"
                          : "text-text-secondary",
                    )}
                  >
                    {len} / 2000
                  </span>
                </div>
                <Textarea
                  id={fieldId}
                  name={key}
                  className="bg-background"
                  maxLength={2000}
                  rows={3}
                  value={draft[key]}
                  onChange={(event) => updateField(key, event.target.value)}
                />
              </div>
            );
          })}
        </Card>

        <Card
          id="settings-maintenance"
          data-glass-surface="admin-warning-card"
          className="space-y-4 rounded-xl border-warning/50 bg-warning/5 p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <ShieldAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
            <h2>{t("admin.maintenanceDangerTitle")}</h2>
          </div>
          <p className="text-xs leading-relaxed text-text-secondary">
            {t("admin.maintenanceDangerWarning")}
          </p>
          {renderToggle("maintenance")}
        </Card>

        {root && (
          <div
            data-glass-surface="admin-sticky-bar"
            className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/90 px-4 py-3 shadow-[var(--shadow-md)] backdrop-blur-md"
          >
            <span className="text-xs text-text-secondary tabular-nums">
              {dirty
                ? smtpDirty
                  ? t("admin.unsavedChangesWithSmtp", {
                      count: changedCount,
                      smtpCount: smtpChangedCount,
                    })
                  : t("admin.unsavedChangesCount", { count: changedCount })
                : smtpDirty
                  ? t("admin.smtpUnsavedChangesCount", { count: smtpChangedCount })
                  : t("admin.allChangesSaved")}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                disabled={!dirty || busy}
                onClick={() => {
                  committedSettingsRef.current = settings;
                  setDraft(toDraft(settings));
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!dirty || busy}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        )}
      </fieldset>

      <ConfirmDialog
        open={pendingMaintenancePayload !== null}
        onOpenChange={(open) => {
          if (!open) setPendingMaintenancePayload(null);
        }}
        title={t("admin.maintenanceConfirmTitle")}
        description={t("admin.maintenanceDangerWarning")}
        confirmLabel={t("admin.maintenanceConfirmAction")}
        danger
        busy={busy}
        onConfirm={async () => {
          if (!pendingMaintenancePayload) return false;
          const ok = await commitSave(pendingMaintenancePayload);
          if (ok) setPendingMaintenancePayload(null);
          return ok;
        }}
      />
    </form>
  );
}
