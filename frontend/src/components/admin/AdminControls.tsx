import { createContext, useContext, useState, type ReactNode } from "react";
import type { AdminActions, AdminSnapshot, AdminUser } from "@contracts/api";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

interface AdminContextValue {
  data: AdminSnapshot;
  current: AdminUser;
  byId: Map<string, AdminUser>;
  busy: boolean;
  save: <K extends keyof AdminActions>(action: K, body: AdminActions[K]) => Promise<boolean>;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const context = useContext(AdminContext);
  if (!context) throw new Error("Missing admin context");
  const { locale, t } = useI18n();
  const { current, byId } = context;
  return {
    ...context, t,
    root: current.role === "root",
    canEdit: current.role === "root" || current.role === "operator",
    name: (id: string) => byId.get(id)?.displayName ?? id,
    date: (value: string | null) => value ? new Date(value).toLocaleString(locale) : "—",
    limit: (value: number) => value === -1 ? t("admin.unlimited") : String(value),
  };
}

export function size(bytes: number) {
  if (bytes < 1000) return bytes + " B";
  if (bytes < 1_000_000) return (bytes / 1000).toFixed(1) + " KB";
  if (bytes < 1_000_000_000) return (bytes / 1_000_000).toFixed(1) + " MB";
  return (bytes / 1_000_000_000).toFixed(1) + " GB";
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border py-5">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function Details({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="min-w-0 text-right tabular-nums wrap-anywhere">{value || (value === 0 ? 0 : "—")}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Table({ headers, children, empty }: {
  headers: string[]; children: ReactNode; empty: boolean;
}) {
  const { t } = useAdmin();
  return (
    <div className="overflow-auto rounded-xl border border-border bg-card">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted text-xs whitespace-nowrap text-text-secondary">
          <tr>{headers.map((title, i) => <th className="px-4 py-3 font-medium" key={i}>{title}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border [&_td]:max-w-72 [&_td]:px-4 [&_td]:py-3 [&_td]:wrap-anywhere">
          {empty ? <tr><td colSpan={headers.length} className="h-28 text-center text-muted-foreground">{t("admin.none")}</td></tr> : children}
        </tbody>
      </table>
    </div>
  );
}

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const { t, busy } = useAdmin();
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent showCloseButton closeLabel={t("common.close")} aria-describedby={undefined}
        className="block max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogTitle className="mb-5 pr-8 text-lg wrap-anywhere">{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function Confirm({ label, target, run, danger, disabled }: {
  label: string; target: string; run: () => Promise<boolean>; danger?: boolean; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { busy, t } = useAdmin();
  return (
    <>
      <Button variant={danger ? "destructive-outline" : "outline"} disabled={disabled || busy} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <Sheet title={label} close={() => setOpen(false)}>
          <p className="text-sm wrap-anywhere">{target}</p>
          <p className="mt-2 text-sm text-text-secondary">{t("admin.confirmAction")}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button disabled={busy} variant={danger ? "destructive" : "default"} onClick={async () => {
              if (await run()) setOpen(false);
            }}>{t("admin.confirm")}</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}

export const inputStyle = "min-h-9 rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:outline-ring";

type Limit = "createLimit" | "joinLimit" | "memberLimit" | "userMb" | "teamMb" | "totalMb" | "fileMb" | "inviteDays" | "inviteUses" | "warningPercent";

export function LimitField({ name, value, inherit }: { name: Limit; value: number | null; inherit?: number }) {
  const { limit, t } = useAdmin();
  const max = name === "fileMb" ? 10 : name === "warningPercent" ? 100 : name === "inviteDays" ? 3650 : 1000000;
  const min = name === "fileMb" || name === "warningPercent" ? 1 : -1;
  const noZero = name === "memberLimit" || name === "inviteUses" || name === "inviteDays";
  return (
    <label className="flex flex-col gap-1.5 text-sm text-text-secondary">
      {t(`admin.${name}`)}
      <input className={inputStyle + " w-full"} name={name} type="number" min={min} max={max}
        required={inherit === undefined} defaultValue={value ?? ""}
        placeholder={inherit !== undefined ? limit(inherit) : undefined}
        onChange={({ target }) => target.setCustomValidity(noZero && target.valueAsNumber === 0 ? t("admin.noZero") : "")} />
    </label>
  );
}

export function readLimit(form: FormData, name: Limit) {
  const field = form.get(name);
  return field ? Number(field) : null;
}
