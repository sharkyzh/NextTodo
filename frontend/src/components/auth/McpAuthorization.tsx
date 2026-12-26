import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { McpOAuthPreview, UserDto, WorkspaceSummaryDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { emptyMcpGrant, McpGrantFields } from "./McpGrantFields";

interface McpAuthorizationProps {
  hash: string;
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
  onExit: () => void;
}

export function McpAuthorization({ hash, user, workspaces, onExit }: McpAuthorizationProps) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<McpOAuthPreview | null>(null);
  const [grant, setGrant] = useState(emptyMcpGrant);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const request = /^#request=([A-Za-z0-9_-]+)$/.exec(hash)?.[1];
  const canApprove = grant.consent && workspaces.some(w => w.id === grant.workspaceId);

  useEffect(() => {
    if (!request) return;
    const current = new AbortController();
    controller.current = current;
    api.mcpOAuth.preview(request, current.signal).then(result => {
      if (!current.signal.aborted) setPreview(result);
    }).catch(err => {
      if (!current.signal.aborted) setError(getErrorMessage(err));
    });
    return () => current.abort();
  }, [request]);

  async function decide(approve: boolean) {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || !preview || busy || (approve && !canApprove)) return;
    setError("");
    setBusy(true);
    try {
      const { ticket } = preview;
      const { redirectUri } = await api.mcpOAuth.decide(
        approve ? { ticket, approve, ...grant } : { ticket, approve }, signal,
      );
      if (signal.aborted) return;
      const callback = new URL(redirectUri);
      const expected = new URL(preview.redirectUri);
      if (!["http:", "https:"].includes(callback.protocol) || callback.origin !== expected.origin
        || callback.pathname !== expected.pathname || callback.username || callback.password || callback.hash) {
        throw new Error(t("mcp.oauth.invalid"));
      }
      window.location.replace(redirectUri);
    } catch (err) {
      if (signal.aborted) return;
      setError(getErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <main data-glass-canvas="root" className="auth-page relative isolate flex min-h-dvh items-center justify-center bg-background p-4">
      <Card data-glass-surface="auth-card" className="flex w-full min-w-0 max-w-lg flex-col gap-4 p-5 text-sm sm:p-7">
        <header className="flex items-center gap-3">
          <ShieldCheck className="size-8 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 wrap-anywhere">
            <h1 className="text-lg font-semibold tracking-tight">{t("mcp.oauth.title")}</h1>
            <p className="text-text-secondary">{user.email}</p>
          </div>
        </header>
        {!request || (preview && preview.userId !== user.id) || (!preview && error) ? (
          <>
            <p role="alert" className="wrap-anywhere text-danger-text">{error || t("mcp.oauth.invalid")}</p>
            <Button variant="outline" className="min-h-11" onClick={onExit}>{t("mcp.oauth.back")}</Button>
          </>
        ) : !preview ? (
          <p role="status">{t("mcp.oauth.loading")}</p>
        ) : (
          <>
            <dl className="grid min-w-0 gap-1 border-t border-border pt-4 wrap-anywhere">
              <dt className="text-xs text-text-secondary">{t("mcp.oauth.client")}</dt>
              <dd className="font-semibold"><bdi>{preview.clientName}</bdi></dd>
              <dt className="mt-1 text-xs text-text-secondary">{t("mcp.oauth.redirect")}</dt>
              <dd dir="ltr" className="font-mono text-xs leading-5">{preview.redirectUri}</dd>
              <dd className="text-xs leading-5 text-warning-text">{t("mcp.oauth.warning")}</dd>
            </dl>
            {workspaces.length ? (
              <McpGrantFields workspaces={workspaces} permissions={preview.scopes}
                value={grant} onChange={setGrant} disabled={busy} />
            ) : <p role="alert" className="text-warning-text">{t("mcp.oauth.noWorkspace")}</p>}
            <p className="text-xs text-text-secondary tabular-nums">
              {t(preview.refreshEnabled ? "mcp.oauth.renewable" : "mcp.oauth.singleSession")}
            </p>
            {error && <p role="alert" className="wrap-anywhere text-danger-text">{error}</p>}
            <div className="grid grid-cols-2 gap-3" aria-busy={busy}>
              <Button variant="outline" className="min-h-11" disabled={busy}
                onClick={() => void decide(false)}>{t("mcp.oauth.deny")}</Button>
              <Button className="min-h-11" disabled={busy || !canApprove}
                onClick={() => void decide(true)}>{t("mcp.oauth.allow")}</Button>
            </div>
          </>
        )}
      </Card>
    </main>
  );
}
