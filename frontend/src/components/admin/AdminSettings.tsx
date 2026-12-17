import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { SiteSettings } from "@contracts/api";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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

const ANCHORS = [
  "registration",
  "teams",
  "invites",
  "storage",
  "notices",
  "maintenance",
] as const;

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

function countChangedFields(draft: SettingsDraft, base: SiteSettings): number {
  let count = 0;
  if (draft.registrationMode !== base.registrationMode) count += 1;
  for (const key of BOOL_KEYS) {
    if (draft[key] !== base[key]) count += 1;
  }
  for (const key of TEXT_KEYS) {
    if (draft[key] !== base[key]) count += 1;
  }
  for (const key of NUMBER_KEYS) {
    const raw = draft[key].trim();
    if (raw === "" || Number(raw) !== base[key]) count += 1;
  }
  return count;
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
    data: { settings, diagnostics },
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
  const prevResetVersionRef = useRef(resetVersion);
  const noticeIdPrefix = useId();

  useEffect(() => {
    const resetRequested = prevResetVersionRef.current !== resetVersion;
    prevResetVersionRef.current = resetVersion;

    if (resetRequested) {
      committedSettingsRef.current = settings;
      setDraft(toDraft(settings));
      setPendingMaintenancePayload(null);
      return;
    }

    const prevCommitted = committedSettingsRef.current;
    if (areSettingsEqual(prevCommitted, settings)) {
      return;
    }

    committedSettingsRef.current = settings;
    setDraft((currentDraft) => mergeExternalSettings(currentDraft, prevCommitted, settings));
  }, [settings, resetVersion]);

  const changedCount = useMemo(
    () => countChangedFields(draft, settings),
    [draft, settings],
  );
  const dirty = changedCount > 0;

  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  useEffect(() => {
    return () => onDirty(false);
  }, [onDirty]);

  function scrollToSection(id: string) {
    const target = document.getElementById(`settings-${id}`);
    if (!target || typeof target.scrollIntoView !== "function") return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }

  useEffect(() => {
    if (scrollToAnchor && scrollToAnchor.seq > 0 && scrollToAnchor.id) {
      scrollToSection(scrollToAnchor.id);
    }
  }, [scrollToAnchor]);

  async function commitSave(payload: SiteSettings) {
    const ok = await save("settings", payload);
    if (ok) {
      committedSettingsRef.current = payload;
      setDraft(toDraft(payload));
      onDirty(false);
    }
    return ok;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = toPayload(draft);
    if (payload.maintenance && !settings.maintenance) {
      setPendingMaintenancePayload(payload);
      return;
    }
    await commitSave(payload);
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
    const isDisabled = !root || busy || Boolean(options?.disabled);
    return (
      <div className="flex min-h-9 items-center justify-between gap-4 text-sm">
        <span className="text-foreground">{t(`admin.${key}`)}</span>
        <Switch
          name={key}
          aria-label={t(`admin.${key}`)}
          disabled={isDisabled}
          checked={draft[key]}
          onCheckedChange={(checked) => updateField(key, checked)}
        />
      </div>
    );
  }

  function renderNumberField(name: Limit & NumberKey) {
    return (
      <LimitField
        name={name}
        value={draft[name]}
        onValueChange={(value) => updateField(name, value)}
      />
    );
  }

  return (
    <form className="mx-auto max-w-3xl space-y-5" onSubmit={submit}>
      {!root && (
        <p className="rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-sm text-text-secondary">
          {t("admin.readOnly")}
        </p>
      )}

      <nav
        aria-label={t("admin.settingsNavAria")}
        data-glass-surface="admin-pill-bar"
        className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-card/80 p-2 shadow-[var(--shadow-sm)]"
      >
        {ANCHORS.map((id) => (
          <Button
            key={id}
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => scrollToSection(id)}
            className="text-xs text-text-secondary hover:text-foreground"
          >
            {t(`admin.settingsNav.${id}`)}
          </Button>
        ))}
      </nav>

      <fieldset disabled={!root || busy} className="min-w-0 space-y-5">
        <Card
          id="settings-registration"
          className="scroll-mt-4 space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.registration")}
          </h2>

          <Select
            name="registrationMode"
            value={draft.registrationMode}
            disabled={!root || busy}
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

        <Card
          id="settings-teams"
          className="scroll-mt-4 space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              {t("admin.settingsNav.teams")}
            </h2>
            <p className="mt-1 text-xs text-text-secondary">{t("admin.limitHelp")}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {renderNumberField("createLimit")}
            {renderNumberField("joinLimit")}
            {renderNumberField("memberLimit")}
          </div>
        </Card>

        <Card
          id="settings-invites"
          className="scroll-mt-4 space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.invites")}
          </h2>
          {renderToggle("allowInvitedRegistration")}
          <p className="text-xs text-text-secondary">{t("admin.inviteHelp")}</p>
          <div className="grid grid-cols-2 gap-4">
            {renderNumberField("inviteDays")}
            {renderNumberField("inviteUses")}
          </div>
        </Card>

        <Card
          id="settings-storage"
          className="scroll-mt-4 space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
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
          className="scroll-mt-4 space-y-4 rounded-xl p-5 shadow-[var(--shadow-sm)] sm:p-6"
        >
          <h2 className="text-sm font-semibold text-foreground">
            {t("admin.settingsNav.notices")}
          </h2>
          {(["loginNotice", "banner", "popup"] as const).map((key) => {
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
                          ? "font-medium text-amber-800 dark:text-amber-300"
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
          className="scroll-mt-4 space-y-4 rounded-xl border-warning/50 bg-warning/5 p-5 shadow-[var(--shadow-sm)] sm:p-6"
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
                ? t("admin.unsavedChangesCount", { count: changedCount })
                : t("admin.allChangesSaved")}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                disabled={!dirty || busy}
                onClick={() => {
                  committedSettingsRef.current = settings;
                  setDraft(toDraft(settings));
                  onDirty(false);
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
