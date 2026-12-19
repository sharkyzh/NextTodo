import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AdminSmtp, SiteSettings } from "@contracts/api";
import { AlertTriangle, Eye, EyeOff, Globe, HardDrive, Info, LockKeyhole, Mail, Megaphone, ShieldAlert, Ticket, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/settings/SettingsCard";
import { SettingsPane, settingsNavClass, settingsNavItemClass } from "@/components/settings/SettingsLayout";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ConfirmDialog, LimitField, MailTestForm, StatusBadge, useAdmin, type Limit } from "./AdminControls";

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

const REGISTRATION_MODES = [
  { mode: "open", icon: Globe },
  { mode: "invite_only", icon: Mail },
  { mode: "disabled", icon: LockKeyhole },
] as const;

const SECTIONS = [
  {
    id: "registration", group: "access", icon: UserPlus,
    fields: ["registrationMode", "reviewRequired", "inviteExempt", "allowReapply", "emailNotifications"],
  },
  { id: "invites", group: "access", icon: Ticket, fields: ["allowInvitedRegistration", "inviteDays", "inviteUses"] },
  { id: "teams", group: "access", icon: Users, fields: ["createLimit", "joinLimit", "memberLimit"] },
  { id: "smtp", group: "services", icon: Mail, fields: [] },
  {
    id: "storage", group: "services", icon: HardDrive,
    fields: ["uploadsEnabled", "fileMb", "userMb", "teamMb", "totalMb", "warningPercent"],
  },
  { id: "notices", group: "system", icon: Megaphone, fields: ["loginNotice", "banner", "popup"] },
  { id: "maintenance", group: "system", icon: ShieldAlert, fields: ["maintenance"] },
] as const;

type Section = (typeof SECTIONS)[number];
type SectionId = Section["id"];

// The API replaces all site settings. Only copy the active section across the draft boundary.
function withSection(base: SettingsDraft, source: SettingsDraft, section: Section) {
  const next = { ...base };
  section.fields.forEach(<K extends keyof SettingsDraft>(key: K) => {
    next[key] = source[key];
  });
  return next;
}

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
  for (const { id, fields } of SECTIONS) {
    const count = fields.filter((key) => {
      const value = draft[key];
      const original = base[key];
      return typeof original === "number" && typeof value === "string"
        ? value.trim() === "" || Number(value) !== original
        : value !== original;
    }).length;
    counts.set(id, count);
  }
  return counts;
}

export function AdminSettings({
  actions,
  resetVersion = 0,
  onDirty,
  scrollToAnchor,
}: {
  actions: ReactNode;
  resetVersion?: number;
  onDirty: (changed: boolean) => void;
  scrollToAnchor?: { id: string; seq: number };
}) {
  const {
    data: { settings, diagnostics, smtp },
    t,
    root,
    busy,
    testingMail,
    save,
  } = useAdmin();
  const [draft, setDraft] = useState<SettingsDraft>(() => toDraft(settings));
  const [pendingMaintenancePayload, setPendingMaintenancePayload] = useState<SiteSettings | null>(
    null,
  );
  const committedSettingsRef = useRef<SiteSettings>(settings);
  const committedSmtpRef = useRef<AdminSmtp>(smtp);
  const prevResetVersionRef = useRef(resetVersion);
  const fieldIdPrefix = useId();
  const navRef = useRef<HTMLElement>(null);
  const [activeSection, setActiveSection] = useState<SectionId>("registration");
  const [smtpDraft, setSmtpDraft] = useState<SmtpDraft>(() => toSmtpDraft(smtp));
  const [showPassword, setShowPassword] = useState(false);
  const [invalidFields, setInvalidFields] = useState<Partial<Record<keyof SmtpDraft, boolean>>>({});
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

  const current = sections.find(({ id }) => id === activeSection) ?? SECTIONS[0];
  const counts = getChanges(draft, settings);
  if (root) counts.set("smtp", getSmtpChangedCount(smtpDraft, smtp));
  const changedCount = counts.get(current.id) ?? 0;
  const otherDirty = sections.some(({ id }) => id !== current.id && counts.get(id));
  const anyDirty = changedCount > 0 || otherDirty;

  useEffect(() => {
    setShowPassword(false);
    setInvalidFields({});
  }, [current.id, resetVersion, smtp]);

  useEffect(() => {
    onDirty(anyDirty);
  }, [anyDirty, onDirty]);

  useEffect(() => {
    return () => onDirty(false);
  }, [onDirty]);

  function selectSection(id: SectionId) {
    setActiveSection(id);
    const nav = navRef.current;
    const button = nav?.querySelector<HTMLButtonElement>(`[data-section="${id}"]`);
    button?.focus({ preventScroll: true });
    if (nav && (nav.scrollWidth > nav.clientWidth || nav.scrollHeight > nav.clientHeight)) {
      button?.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }

  useEffect(() => {
    if (!scrollToAnchor?.seq) return;
    const target = SECTIONS.find(({ id }) => id === scrollToAnchor.id);
    if (target && (root || target.id !== "smtp")) selectSection(target.id);
  }, [scrollToAnchor, root]);

  function cancelChanges() {
    if (current.id === "smtp") {
      setSmtpDraft(toSmtpDraft(smtp));
      setShowPassword(false);
      setInvalidFields({});
    } else {
      setDraft(withSection(draft, toDraft(settings), current));
    }
  }

  async function commitSave(payload: SiteSettings) {
    return save("settings", payload, {
      onCommitted: () => {
        committedSettingsRef.current = payload;
        setDraft((prev) => withSection(prev, toDraft(payload), current));
        onDirty(otherDirty);
      },
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!root || busy || !changedCount) return;
    if (current.id === "smtp") {
      if (testingMail) return;
      await saveSmtp();
      return;
    }
    const payload = toPayload(withSection(toDraft(settings), draft, current));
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
          onDirty(otherDirty);
        },
      },
    );
  }

  function updateField<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  const registrationClosed = draft.registrationMode === "disabled";
  const inviteOnlyConflict =
    current.id === "registration"
      ? draft.registrationMode === "invite_only" && !settings.allowInvitedRegistration
      : current.id === "invites" && settings.registrationMode === "invite_only" && !draft.allowInvitedRegistration;
  // Keep edited limits available for validation even if uploads are paused.
  const storageLimitsEdited =
    (counts.get("storage") ?? 0) > (draft.uploadsEnabled === settings.uploadsEnabled ? 0 : 1);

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

  function savedSummary() {
    switch (current.id) {
      case "registration":
        if (settings.registrationMode === "invite_only" && !settings.allowInvitedRegistration) {
          return t("admin.closed");
        }
        return t(settings.registrationMode === "disabled" ? "admin.closed" : `admin.${settings.registrationMode}`);
      case "invites":
        return t(settings.allowInvitedRegistration ? "admin.inviteRegistrationOn" : "admin.inviteRegistrationOff");
      case "teams":
        return t("admin.teamLimitsSummary", { count: current.fields.filter((key) => settings[key] !== -1).length });
      case "storage":
        return t(settings.uploadsEnabled ? "admin.uploadsOn" : "admin.uploadsOff");
      case "notices":
        return t("admin.noticesSummary", { count: TEXT_KEYS.filter((key) => settings[key].trim()).length });
      case "maintenance":
        return t(settings.maintenance ? "admin.maintenanceOn" : "admin.maintenanceOff");
      case "smtp":
        return t(diagnostics.mailConfigured ? "admin.ready" : "admin.notReady");
    }
  }

  function renderSmtpField(name: keyof SmtpDraft, label: string, type = "text") {
    const id = `${fieldIdPrefix}-smtp-${name}`;
    const password = name === "password";
    const error = name === "host" ? "admin.smtpHostError"
      : name === "port" ? "admin.smtpPortError"
      : name === "from" ? "admin.smtpFromError"
      : password ? "admin.smtpPasswordError" : null;
    const invalid = error && invalidFields[name];

    function check(input: HTMLInputElement) {
      const invalid = !input.validity.valid;
      setInvalidFields((fields) => ({ ...fields, [name]: invalid }));
    }

    return (
      <div className="min-w-0 space-y-1.5 text-sm">
        <label htmlFor={id} className="text-text-secondary">{label}</label>
        <div className="relative">
          <Input
            id={id}
            type={password && showPassword ? "text" : type}
            required={name !== "user" && !password}
            pattern={name === "host" ? ".*\\S.*" : password ? ".{0,512}" : undefined}
            min={name === "port" ? 1 : undefined}
            max={name === "port" ? 65535 : undefined}
            maxLength={password ? undefined : 254}
            value={smtpDraft[name]}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined}
            onBlur={(event) => check(event.currentTarget)}
            onInvalid={(event) => check(event.currentTarget)}
            onChange={(event) => {
              const input = event.currentTarget;
              if (invalid) check(input);
              const value = input.value;
              setSmtpDraft((draft) => ({ ...draft, [name]: value }));
            }}
            className={cn("bg-background", password && "pr-10")}
            autoComplete={password ? "new-password" : "off"}
          />
          {password && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-1/2 right-1 -translate-y-1/2"
              aria-label={t(showPassword ? "settings.security.hidePassword" : "settings.security.showPassword")}
              onClick={() => setShowPassword((show) => !show)}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </Button>
          )}
        </div>
        {error && invalid && (
          <p id={`${id}-error`} role="alert" className="text-xs text-danger-text">{t(error)}</p>
        )}
      </div>
    );
  }

  const showReview = current.id === "registration" && !registrationClosed;
  const saveActions = root && changedCount > 0 && (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
      <span role="status" className="text-xs text-text-secondary tabular-nums">
        {t("admin.unsavedChangesCount", { count: changedCount })}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="outline" size="md" onClick={cancelChanges}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="md">
          {busy ? t("admin.saving") : t("common.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <nav
        ref={navRef}
        aria-label={t("admin.settingsNavAria")}
        data-glass-surface="admin-subnav"
        className={settingsNavClass}
      >
        {sections.map(({ id, group, icon: Icon }, index) => {
          const count = counts.get(id);
          const selected = current.id === id;
          return (
            <Fragment key={id}>
              {sections[index - 1]?.group !== group && (
                <span className={cn(
                  "hidden px-3 pt-1 pb-1 text-xs font-medium text-text-secondary md:block",
                  index > 0 && "mt-2 border-t border-border pt-4",
                )}>
                  {t(`admin.settingsGroup.${group}`)}
                </span>
              )}
              <button
                type="button"
                data-section={id}
                aria-current={selected ? "location" : undefined}
                aria-description={count ? t("admin.unsavedChangesCount", { count }) : undefined}
                onClick={() => selectSection(id)}
                className={cn(settingsNavItemClass(selected), "relative")}
              >
                <Icon aria-hidden="true" className={cn("hidden size-4 shrink-0 md:block", selected && "text-primary")} />
                {t(`admin.settingsNav.${id}`)}
                {!!count && <span aria-hidden="true" className="absolute right-1.5 size-1.5 rounded-full bg-primary" />}
              </button>
            </Fragment>
          );
        })}
      </nav>

      <SettingsPane section={current.id} label={t(`admin.settingsNav.${current.id}`)}>
        <div className="space-y-5">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
                {current.id === "maintenance" && (
                  <ShieldAlert className="size-5 shrink-0 text-warning" aria-hidden="true" />
                )}
                {t(current.id === "maintenance" ? "admin.maintenanceDangerTitle" : `admin.settingsNav.${current.id}`)}
              </h2>
              {current.id === "smtp" ? (
                <StatusBadge tone={diagnostics.mailConfigured ? "success" : "warning"}>
                  {savedSummary()}
                </StatusBadge>
              ) : (
                <span className="text-xs text-text-secondary">
                  {t("admin.liveSetting", { value: savedSummary() })}
                </span>
              )}
            </div>
            {actions}
            <p className="text-xs text-muted-foreground max-md:col-span-2">
              {t(`admin.settingsIntro.${current.id}`)}
            </p>
          </div>
          {!root && (
            <p className="rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-sm text-text-secondary">
              {t("admin.readOnly")}
            </p>
          )}
          <form onSubmit={submit}>
            <fieldset disabled={busy || (current.id === "smtp" && testingMail)} className="min-w-0 space-y-5">
              <SettingsCard
                id={`settings-${current.id}`}
                data-glass-surface={current.id === "maintenance" ? "admin-warning-card" : undefined}
                className={cn("space-y-5", current.id === "maintenance" && "border-warning/50 bg-warning/5")}
              >
                {current.id === "registration" && (
                  root ? (
                    <fieldset className="min-w-0 space-y-2.5">
                      <legend className="text-[15px] font-semibold">{t("admin.registrationMode")}</legend>
                      <div className="@container relative grid grid-cols-3 rounded-xl bg-muted/80 p-1">
                        <div aria-hidden="true" className="pointer-events-none absolute inset-1">
                          <div
                            className="h-full w-1/3 rounded-lg bg-popover shadow-sm motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
                            style={{ transform: `translateX(${REGISTRATION_MODES.findIndex(({ mode }) => mode === draft.registrationMode) * 100}%)` }}
                          />
                        </div>
                        {REGISTRATION_MODES.map(({ mode, icon: Icon }) => (
                          <label key={mode} className="relative cursor-pointer">
                            <input
                              className="peer sr-only"
                              type="radio"
                              name="registrationMode"
                              value={mode}
                              checked={draft.registrationMode === mode}
                              onChange={() => updateField("registrationMode", mode)}
                            />
                            <span className="flex h-full min-h-10 items-center justify-center gap-2 rounded-lg px-1 py-2 text-center text-sm font-medium text-text-secondary peer-enabled:hover:bg-foreground/5 peer-checked:font-semibold peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-ring peer-disabled:cursor-not-allowed @max-sm:flex-col @max-sm:gap-1 @max-sm:text-[13px]">
                              <Icon aria-hidden="true" className="size-4 shrink-0" />
                              {t(mode === "disabled" ? "admin.closed" : `admin.${mode}`)}
                            </span>
                          </label>
                        ))}
                      </div>
                      <p className="flex items-start gap-1.5 text-[13px] leading-5 text-muted-foreground">
                        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        {t(`admin.registrationHint.${draft.registrationMode}`)}
                      </p>
                    </fieldset>
                  ) : (
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span>{t("admin.registrationMode")}</span>
                      <span>
                        {t(settings.registrationMode === "disabled"
                          ? "admin.closed"
                          : `admin.${settings.registrationMode}`)}
                      </span>
                    </div>
                  )
                )}

                {current.id === "invites" && (
                  <>
                    {renderToggle("allowInvitedRegistration")}
                    {root && <p className="text-xs text-text-secondary">{t("admin.inviteHelp")}</p>}
                    <div className="grid grid-cols-2 gap-4">
                      {renderNumberField("inviteDays")}
                      {renderNumberField("inviteUses")}
                    </div>
                  </>
                )}

                {inviteOnlyConflict && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-warning/45 bg-warning/10 p-3 text-sm">
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                    <div>
                      <p>{t("admin.inviteOnlyConflict")}</p>
                      <Button
                        variant="link"
                        className="px-0"
                        onClick={() => selectSection(current.id === "invites" ? "registration" : "invites")}
                      >
                        {t(current.id === "invites" ? "admin.configureRegistration" : "admin.configureInvites")}
                      </Button>
                    </div>
                  </div>
                )}

                {current.id === "teams" && (
                  <>
                    {root && <p className="text-sm text-text-secondary">{t("admin.limitHelp")}</p>}
                    <div className="grid gap-4 sm:grid-cols-3">
                      {renderNumberField("createLimit")}
                      {renderNumberField("joinLimit")}
                      {renderNumberField("memberLimit")}
                    </div>
                  </>
                )}

                {root && current.id === "smtp" && (
                  <>
                    <p className="text-sm leading-relaxed text-text-secondary">{t("admin.smtpHelp")}</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {renderSmtpField("host", t("admin.smtpHost"))}
                      {renderSmtpField("port", t("admin.smtpPort"), "number")}
                      {renderSmtpField("from", t("admin.smtpFrom"), "email")}
                      {renderSmtpField("user", t("admin.smtpUser"))}
                      {renderSmtpField("password", t("admin.smtpPassword"), "password")}
                    </div>
                    {smtp.passwordConfigured && (
                      <p className="text-xs text-text-secondary">{t("admin.smtpPasswordConfigured")}</p>
                    )}
                  </>
                )}

                {current.id === "storage" && (
                  <>
                    {renderToggle("uploadsEnabled")}
                    {!draft.uploadsEnabled && (
                      <p className="text-sm text-text-secondary">{t("admin.uploadsDisabledNote")}</p>
                    )}
                    {(draft.uploadsEnabled || storageLimitsEdited || !root) && (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                        {renderNumberField("fileMb")}
                        {renderNumberField("userMb")}
                        {renderNumberField("teamMb")}
                        {renderNumberField("totalMb")}
                        {renderNumberField("warningPercent")}
                      </div>
                    )}
                  </>
                )}

                {current.id === "notices" && TEXT_KEYS.map((key) => {
                  if (!root) {
                    return (
                      <dl key={key} className="space-y-1.5 text-sm">
                        <dt className="text-text-secondary">{t(`admin.${key}`)}</dt>
                        <dd className="whitespace-pre-wrap wrap-anywhere">{settings[key] || "—"}</dd>
                      </dl>
                    );
                  }
                  const fieldId = `${fieldIdPrefix}-${key}`;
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

                {current.id === "maintenance" && (
                  <>
                    <p className="text-sm leading-relaxed text-text-secondary">
                      {t("admin.maintenanceDangerWarning")}
                    </p>
                    {renderToggle("maintenance")}
                  </>
                )}
                {!showReview && saveActions}
              </SettingsCard>

              {showReview && (
                <SettingsCard className="space-y-3">
                  {renderToggle("reviewRequired")}
                  {draft.reviewRequired ? (
                    <div className="space-y-2 border-l-2 border-primary/20 pl-4">
                      {renderToggle("inviteExempt")}
                      {renderToggle("allowReapply")}
                      {renderToggle("emailNotifications", {
                        disabled: !diagnostics.mailConfigured && !draft.emailNotifications,
                      })}
                      {!diagnostics.mailConfigured && (
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-text-secondary">
                          {t("admin.mailHelp")}
                          {root && (
                            <Button variant="link" className="px-0" onClick={() => selectSection("smtp")}>
                              {t("admin.configureSmtp")}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-text-secondary">{t("admin.reviewDisabledNote")}</p>
                  )}
                  {saveActions}
                </SettingsCard>
              )}
            </fieldset>
          </form>
          {root && current.id === "smtp" && (
            <SettingsCard>
              {diagnostics.mailConfigured ? (
                <MailTestForm unsaved={changedCount > 0} />
              ) : (
                <p className="text-sm text-text-secondary">{t("admin.testMailSetup")}</p>
              )}
            </SettingsCard>
          )}
        </div>
      </SettingsPane>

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
    </>
  );
}
