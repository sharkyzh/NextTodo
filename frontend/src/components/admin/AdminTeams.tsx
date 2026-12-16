import { useState } from "react";
import type { AdminTeam } from "@contracts/api";
import { Button } from "@/components/ui/button";
import { Confirm, Details, LimitField, Panel, Sheet, Table, inputStyle, readLimit, size, useAdmin } from "./AdminControls";

export function TeamsView() {
  const { data: { teams, settings }, t, limit, name, byId } = useAdmin();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const selectedTeam = teams.find(team => team.id === selected);
  const rows = teams.filter(team => [team.name, name(team.ownerId), byId.get(team.ownerId)?.email].join(" ")
    .toLowerCase().includes(query.toLowerCase().trim()));
  return (
    <>
      <input type="search" className={inputStyle + " mb-4 w-full sm:w-80"} aria-label={t("admin.search")}
        placeholder={t("admin.search")} value={query} onChange={e => setQuery(e.target.value)} />
      <Table empty={!rows.length} headers={[t("admin.teamName"), t("admin.owner"), t("admin.members"), t("admin.tasks"), t("admin.usage"), t("admin.status")]}>
        {rows.map(team => (
          <tr key={team.id}>
            <td className="min-w-32">
              <button className="text-left text-primary hover:underline" onClick={() => setSelected(team.id)}>{team.name}</button>
            </td>
            <td>{name(team.ownerId)}</td>
            <td>{team.memberIds.length} / {limit(team.memberLimit ?? settings.memberLimit)}</td>
            <td>{team.taskCount}</td><td>{size(team.bytes)}</td>
            <td className="whitespace-nowrap">{t(team.disabled ? "admin.disabled" : "admin.active")}</td>
          </tr>
        ))}
      </Table>
      {selectedTeam && (
        <Sheet title={selectedTeam.name} close={() => setSelected("")}>
          <TeamDetails team={selectedTeam} />
        </Sheet>
      )}
    </>
  );
}

function TeamDetails({ team }: { team: AdminTeam }) {
  const { data: { settings }, busy, canEdit, byId, name, date, save, t } = useAdmin();
  const [ownerId, setOwnerId] = useState("");
  const { id, disabled } = team;
  const candidates = team.memberIds.filter(member => member !== team.ownerId && byId.get(member)?.status === "active");
  const transfer = async () => {
    const saved = await save("team", { id, action: "transfer", ownerId });
    if (saved) setOwnerId("");
    return saved;
  };
  return (
    <>
      <Details items={[
        [t("admin.owner"), name(team.ownerId)],
        [t("admin.created"), date(team.createdAt)],
        [t("admin.members"), team.memberIds.map(name).join(", ")],
        [t("admin.usage"), size(team.bytes)],
      ]} />
      {canEdit && <div className="my-4 flex justify-end">
        <Confirm label={t(disabled ? "admin.enable" : "admin.disable")} danger={!disabled} target={team.name}
          run={() => save("team", { id, action: disabled ? "enable" : "disable" })} />
      </div>}
      <Panel title={t("admin.quota")}>
        <p className="text-xs text-text-secondary">{t("admin.quotaHelp")}</p>
        <form onSubmit={e => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void save("team", { id, action: "quota", memberLimit: readLimit(form, "memberLimit"), teamMb: readLimit(form, "teamMb") });
        }}>
          <fieldset className="grid grid-cols-2 gap-3" disabled={!canEdit || busy}>
            <LimitField name="memberLimit" value={team.memberLimit} inherit={settings.memberLimit} />
            <LimitField name="teamMb" value={team.teamMb} inherit={settings.teamMb} />
            {canEdit && <Button type="submit" className="col-span-2 justify-self-end">{t("common.save")}</Button>}
          </fieldset>
        </form>
      </Panel>
      {canEdit && (
        <Panel title={t("admin.transfer")}>
          <div className="flex flex-wrap items-center gap-2">
            <select className={inputStyle + " min-w-0 flex-1"} aria-label={t("admin.newOwner")} value={ownerId} onChange={e => setOwnerId(e.target.value)}>
              <option value="">{t("admin.choose")}</option>
              {candidates.map(member => <option key={member} value={member}>{name(member)} · {byId.get(member)?.email}</option>)}
            </select>
            <Confirm label={t("admin.transfer")} disabled={!ownerId}
              target={team.name + " → " + byId.get(ownerId)?.email} run={transfer} />
          </div>
        </Panel>
      )}
      <Invitations team={team} />
    </>
  );
}

function Invitations({ team }: { team: AdminTeam }) {
  const { data: { settings }, t, name, limit, date, busy, save, canEdit } = useAdmin();
  const { id, allowRegistration, inviteRevoked, inviteExpiresAt, inviteLimit, inviteUses } = team;
  const status = inviteRevoked ? "revoked" : inviteExpiresAt && Date.parse(inviteExpiresAt) <= Date.now() ? "expired"
    : inviteLimit >= 0 && inviteUses >= inviteLimit ? "exhausted" : "active";
  return (
    <Panel title={t("admin.invite")}>
      <Details items={[
        [t("admin.status"), t(`admin.${status}`)],
        [t("admin.inviteUsed"), inviteUses + " / " + limit(inviteLimit)],
        [t("admin.inviteExpires"), inviteExpiresAt ? date(inviteExpiresAt) : t("admin.unlimited")],
      ]} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={allowRegistration} disabled={!canEdit || busy}
          onChange={e => void save("team", { id, action: "registration", allowRegistration: e.target.checked })} />
        {t("admin.registration")}
      </label>
      {!settings.allowInvitedRegistration && <p className="text-xs text-text-secondary">{t("admin.registrationOff")}</p>}
      {canEdit && (
        <form onSubmit={e => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          if (window.confirm(t("admin.rotateHint"))) {
            void save("team", { id, action: "rotate", inviteDays: Number(form.get("inviteDays")), inviteUses: Number(form.get("inviteUses")) });
          }
        }}>
          <p className="mb-3 text-xs text-text-secondary">{t("admin.inviteHelp")}</p>
          <fieldset disabled={busy} className="grid grid-cols-2 gap-3">
            <LimitField name="inviteDays" value={settings.inviteDays} />
            <LimitField name="inviteUses" value={settings.inviteUses} />
          </fieldset>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Confirm label={t("admin.revoke")} danger disabled={inviteRevoked} target={team.name} run={() => save("team", { id, action: "revoke" })} />
            <Button type="submit" disabled={busy}>{t("admin.rotate")}</Button>
          </div>
        </form>
      )}
      <h3 className="mt-6 text-sm font-semibold">{t("admin.inviteHistory")}</h3>
      <Table empty={!team.inviteHistory.length} headers={[t("admin.users"), t("admin.time")]}>
        {team.inviteHistory.map((item, i) => <tr key={i}><td>{name(item.userId)}</td><td>{date(item.at)}</td></tr>)}
      </Table>
    </Panel>
  );
}
