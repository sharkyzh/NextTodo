import { useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { API_BASE_PATH, type McpScope, type McpTokenDto, type WorkspaceSummaryDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { useI18n } from "@/lib/i18n";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { emptyMcpGrant, McpGrantFields } from "@/components/auth/McpGrantFields";
import { SettingsCard } from "../SettingsCard";

const permissions: McpScope[] = ["tasks:read", "tasks:create", "tasks:update", "tasks:complete"];

export function McpSection({ workspaces }: { workspaces: WorkspaceSummaryDto[] }) {
  const { t, locale } = useI18n();
  const [tokens, setTokens] = useState<McpTokenDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [grant, setGrant] = useState(emptyMcpGrant);
  const [days, setDays] = useState("30");
  const [secret, setSecret] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const secretRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLHeadingElement>(null);
  const url = window.location.origin + API_BASE_PATH + "/mcp";
  const workspace = workspaces.find(w => w.id === grant.workspaceId);
  const date = (value: string) => new Date(value).toLocaleString(locale);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api.mcpTokens.list(controller.signal).then(items => {
      if (!controller.signal.aborted) setTokens(items);
    }).catch(err => {
      if (!controller.signal.aborted) setError(getErrorMessage(err));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (secret) secretRef.current?.focus();
  }, [secret]);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("common.copied"));
    } catch {
      toast.error(t("mcp.copyFailed"));
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!workspace || !grant.consent || busy || !name.trim()) return;
    setBusy(true);
    try {
      const result = await api.mcpTokens.create({ ...grant, name: name.trim(), days: Number(days) });
      setTokens(items => [result.token, ...items]);
      setSecret(result.secret);
      setName("");
      setGrant(emptyMcpGrant);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    try {
      await api.mcpTokens.revoke(id);
      setTokens(items => items.map(item => item.id === id
        ? { ...item, active: false, revokedAt: new Date().toISOString() } : item));
      listRef.current?.focus();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-4">
      <SettingsCard className="gap-3">
        <h2 className="text-lg font-semibold">{t("settings.nav.mcp")}</h2>
        <p className="text-sm text-text-secondary">{t("mcp.intro")}</p>
        <div className="flex min-w-0 items-center gap-2">
          <code className="min-w-0 flex-1 rounded-lg bg-muted p-3 text-xs wrap-anywhere" aria-label={t("mcp.endpoint")}>{url}</code>
          <Button variant="outline" size="icon" aria-label={t("mcp.endpoint") + " · " + t("common.copy")} onClick={() => copy(url)}><Copy /></Button>
        </div>
      </SettingsCard>

      {secret ? (
        <SettingsCard className="gap-3">
          <h3 className="text-sm font-semibold">{t("mcp.secret")}</h3>
          <p className="text-sm text-warning-text">{t("mcp.once")}</p>
          <Input ref={secretRef} readOnly aria-label={t("mcp.secret")} className="font-mono" value={secret} onFocus={e => e.target.select()} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => copy(secret)}><Copy />{t("common.copy")}</Button>
            <Button variant="outline" onClick={() => {
              setSecret("");
              requestAnimationFrame(() => nameRef.current?.focus());
            }}>{t("common.close")}</Button>
          </div>
        </SettingsCard>
      ) : !loading && !error && (
        <SettingsCard>
          <form onSubmit={create}>
            <fieldset disabled={busy} className="grid min-w-0 gap-4 text-sm">
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <label className="grid min-w-0 gap-1.5">{t("mcp.name")}
                  <Input ref={nameRef} value={name} maxLength={64} required onChange={e => setName(e.target.value)} />
                </label>
                <label className="grid min-w-0 gap-1.5">{t("mcp.days")}
                  <Input type="number" min={1} max={365} required className="tabular-nums" value={days} onChange={e => setDays(e.target.value)} />
                </label>
              </div>
              <McpGrantFields workspaces={workspaces} permissions={permissions}
                value={grant} onChange={setGrant} disabled={busy} />
              <Button type="submit" className="min-h-11 sm:min-h-9 sm:justify-self-start"
                disabled={busy || !grant.consent || !workspace || !name.trim()}><KeyRound />{t("mcp.new")}</Button>
            </fieldset>
          </form>
        </SettingsCard>
      )}

      <SettingsCard className="gap-3">
        <h3 ref={listRef} tabIndex={-1} className="text-sm font-semibold">{t("mcp.list")}</h3>
        {loading ? <p role="status">{t("mcp.loading")}</p> : error ? (
          <div role="alert">{error} <Button variant="outline" onClick={() => setReload(v => v + 1)}>{t("common.retry")}</Button></div>
        ) : tokens.length === 0 ? <p className="text-sm text-muted-foreground">{t("mcp.empty")}</p> : tokens.map(token => (
          <div key={token.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="min-w-0 flex-1 basis-48 space-y-1 text-xs wrap-anywhere text-text-secondary">
              <p className="text-sm font-medium text-foreground">{token.name} · {workspaces.find(w => w.id === token.workspaceId)?.name ?? token.workspaceId}</p>
              <p>{token.scopes.map(scope => t(`mcp.${scope}`)).join(" · ")}</p>
              <p className="tabular-nums">{t("mcp.expires")} · {date(token.expiresAt)}</p>
              <p className="tabular-nums">{t("mcp.used")} · {token.lastUsedAt ? date(token.lastUsedAt) : t("mcp.never")}</p>
            </div>
            {!token.active ? <span className="text-xs text-muted-foreground">{t(token.revokedAt ? "mcp.revoked" : "mcp.inactive")}</span> : (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button disabled={busy || !!secret} variant="outline" className="text-danger-text">{t("mcp.revoke")}</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle className="wrap-anywhere">{t("mcp.revoke")} · {token.name}</AlertDialogTitle>
                    <AlertDialogDescription>{t("mcp.confirm")}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => revoke(token.id)}>{t("mcp.revoke")}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        ))}
      </SettingsCard>
    </div>
  );
}
