import { useState, type FormEvent } from "react";
import type { SiteSettings } from "@contracts/api";
import { Button } from "@/components/ui/button";
import { LimitField, Panel, inputStyle, useAdmin } from "./AdminControls";

export function AdminSettings({ onDirty }: { onDirty: (changed: boolean) => void }) {
  const { data: { settings, diagnostics }, t, root, busy, save } = useAdmin();
  const [reset, setReset] = useState(0);
  const [dirty, setDirty] = useState(false);
  function updateDirty(value: boolean) {
    setDirty(value);
    onDirty(value);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = { ...settings };
    for (const [key, value] of Object.entries(settings)) {
      if (typeof value === "boolean") {
        Object.assign(next, { [key]: form.has(key) });
      } else if (form.has(key)) {
        Object.assign(next, { [key]: typeof value === "number" ? Number(form.get(key)) : form.get(key) });
      }
    }
    if (next.maintenance && !settings.maintenance && !window.confirm(t("admin.maintenanceHelp"))) return;
    if (await save("settings", next)) {
      updateDirty(false);
      setReset(value => value + 1);
    }
  }

  function toggle(key: keyof SiteSettings & ("reviewRequired" | "inviteExempt" | "allowReapply" | "allowInvitedRegistration" | "uploadsEnabled" | "maintenance" | "emailNotifications")) {
    return (
      <label className="flex min-h-9 items-center justify-between gap-4 text-sm">
        {t(`admin.${key}`)}
        <input type="checkbox" className="size-4 accent-primary" name={key} defaultChecked={settings[key]} />
      </label>
    );
  }

  return (
    <form key={reset} className="max-w-3xl" onSubmit={submit} onChange={() => updateDirty(true)}>
      {!root && <p className="mb-4 text-sm text-text-secondary">{t("admin.readOnly")}</p>}
      <fieldset disabled={!root || busy} className="min-w-0">
        <Panel title={t("admin.registrationMode")}>
          <select aria-label={t("admin.registrationMode")} className={inputStyle + " w-full"} name="registrationMode" defaultValue={settings.registrationMode}>
            <option value="open">{t("admin.open")}</option>
            <option value="invite_only">{t("admin.invite_only")}</option>
            <option value="disabled">{t("admin.closed")}</option>
          </select>
          {toggle("reviewRequired")}
          {toggle("inviteExempt")}
          {toggle("allowReapply")}
          {toggle("emailNotifications")}
          {!diagnostics.mailConfigured && <p className="text-xs text-text-secondary">{t("admin.mailHelp")}</p>}
        </Panel>
        <Panel title={t("admin.teams")}>
          <p className="text-xs text-text-secondary">{t("admin.limitHelp")}</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <LimitField name="createLimit" value={settings.createLimit} />
            <LimitField name="joinLimit" value={settings.joinLimit} />
            <LimitField name="memberLimit" value={settings.memberLimit} />
          </div>
        </Panel>
        <Panel title={t("admin.invite")}>
          {toggle("allowInvitedRegistration")}
          <p className="text-xs text-text-secondary">{t("admin.inviteHelp")}</p>
          <div className="grid grid-cols-2 gap-4">
            <LimitField name="inviteDays" value={settings.inviteDays} />
            <LimitField name="inviteUses" value={settings.inviteUses} />
          </div>
        </Panel>
        <Panel title={t("admin.storage")}>
          {toggle("uploadsEnabled")}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {(["fileMb", "userMb", "teamMb", "totalMb", "warningPercent"] as const).map(name => (
              <LimitField name={name} key={name} value={settings[name]} />
            ))}
          </div>
        </Panel>
        <Panel title={t("admin.notice")}>
          {(["loginNotice", "banner", "popup"] as const).map(key => (
            <label key={key} className="block text-sm text-text-secondary">
              {t(`admin.${key}`)}
              <textarea name={key} className={inputStyle + " mt-1 block w-full"} maxLength={2000} rows={3} defaultValue={settings[key]} />
            </label>
          ))}
        </Panel>
        <Panel title={t("admin.diagnostics")}>
          {toggle("maintenance")}
          <p className="text-xs text-text-secondary">{t("admin.maintenanceHelp")}</p>
        </Panel>
        {root && (
          <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border bg-background py-4">
            <Button variant="outline" disabled={!dirty} onClick={() => {
              setReset(value => value + 1);
              updateDirty(false);
            }}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={!dirty}>{t("common.save")}</Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
