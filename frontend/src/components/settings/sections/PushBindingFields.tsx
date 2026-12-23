import { useEffect, useRef, useState } from "react";
import type { PushChallengeDto, PushPlatform } from "@contracts/api";
import { api } from "@/api/endpoints";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";

function TelegramCode({ code, bot }: { code: string; bot: string }) {
  const { t } = useI18n();
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }

  return (
    <div className="grid min-w-0 gap-1.5 border-t pt-2.5">
      <p className="wrap-anywhere text-xs text-text-secondary">{t("push.manualHelp", { bot })}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
        <code className="select-all text-lg font-semibold tracking-widest tabular-nums">{code}</code>
        <Button type="button" variant="ghost" size="sm" className="max-sm:h-11" onClick={() => void copyCode()}>
          {t(copy === "copied" ? "common.copied" : "common.copy")}
        </Button>
      </div>
      {copy === "failed" && <p role="alert" className="text-xs text-danger-text">{t("push.copyFailed")}</p>}
    </div>
  );
}

export function PushBindingFields({ workspaceId, platform, setError: setFormError }: {
  workspaceId: string;
  platform: PushPlatform;
  setError: (message: string) => void;
}) {
  const { t } = useI18n();
  const telegram = platform === "telegram";
  const [recipient, setRecipient] = useState("");
  const [challenge, setChallenge] = useState<PushChallengeDto>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function start() {
    if (sending) return;
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    setFormError("");
    setError("");
    try {
      const result = await api.personalPush(workspaceId).start(platform, telegram ? undefined : recipient.trim(), controller.signal);
      if (!controller.signal.aborted) setChallenge(result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof ApiError ? err.message : t("push.error"));
    } finally {
      if (!controller.signal.aborted) setSending(false);
    }
  }

  useEffect(() => {
    if (!challenge) return;
    const controller = new AbortController();
    const remaining = Math.max(0, Date.parse(challenge.expiresAt) - Date.now());
    const expiry = window.setTimeout(() => {
      setChallenge(undefined);
      setReady(false);
      setError(t("push.expired"));
    }, remaining);
    let timer: number;
    async function poll(id: string) {
      try {
        const verified = await api.personalPush(workspaceId).check(id, controller.signal);
        if (controller.signal.aborted) return;
        if (verified) { setFormError(""); setReady(true); }
        else timer = window.setTimeout(() => void poll(id), 4000);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof ApiError ? err.message : t("push.error"));
      }
    }
    if (telegram && !ready) timer = window.setTimeout(() => void poll(challenge.id), 4000);
    return () => { controller.abort(); window.clearTimeout(timer); window.clearTimeout(expiry); };
  }, [challenge, workspaceId, telegram, ready, t, setFormError]);

  return (
    <div className="grid gap-2.5 rounded-xl border bg-muted/50 p-3 text-sm">
      {!telegram && <label className="grid gap-1.5 font-medium">
        {t(platform === "feishu" ? "push.feishuId" : platform === "wecom" ? "push.wecomId" : "push.dingtalkId")}
        <Input className="bg-card" value={recipient} disabled={sending || !!challenge} maxLength={128}
          onChange={e => setRecipient(e.target.value)} />
      </label>}
      {!challenge ? <>
        <p className="text-xs text-muted-foreground">{t(telegram ? "push.startHelp" : "push.bindPrompt")}</p>
        <Button variant="outline" size="md" disabled={sending || (!telegram && !recipient.trim())} onClick={() => void start()}>
          {t(sending ? "push.loading" : telegram ? "push.startBot" : "push.sendCode")}
        </Button>
      </> : <>
        {telegram ? ready ? <p role="status" className="text-success-text">{t("push.ready")}</p> : <>
          <p className="text-xs text-muted-foreground">{t("push.startHelp")}</p>
          <a className="inline-flex min-h-9 items-center font-medium text-primary underline max-sm:min-h-11" href={challenge.startUrl ?? undefined}
            target="_blank" rel="noreferrer">{t("push.openBot")}</a>
          <p className="text-xs text-text-secondary">{t("push.linkHelp")}</p>
          {challenge.bindingCode && challenge.botName &&
            <TelegramCode key={challenge.id} code={challenge.bindingCode} bot={challenge.botName} />}
          {!error && <p role="status" className="text-xs">{t("push.waiting")}</p>}
        </> : <label className="grid gap-1.5">{t("push.code")}
          <Input className="bg-card" name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} />
        </label>}
        {(!telegram || ready) && <input type="hidden" name="binding" value={challenge.id} />}
        <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => {
          setChallenge(undefined); setReady(false); setError(""); setFormError("");
        }}>{t("push.retryBind")}</Button>
      </>}
      {error && <p role="alert" className="text-xs text-danger-text">{error}</p>}
    </div>
  );
}
