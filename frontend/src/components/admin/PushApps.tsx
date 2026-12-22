import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import type { PushAppInfo, PushPlatform } from "@contracts/api";
import { api } from "@/api/endpoints";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/ToastProvider";
import { useI18n } from "@/lib/i18n";

const platforms: PushPlatform[] = ["telegram", "feishu", "wecom", "dingtalk"];

export function PushApps({ className }: { className: string }) {
  const { t } = useI18n();
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const [apps, setApps] = useState<PushAppInfo[]>();
  const [platform, setPlatform] = useState<PushPlatform>("telegram");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const current = apps?.find(a => a.platform === platform);
  const telegram = platform === "telegram";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setApps(undefined);
    setError("");
    api.admin.pushApps(controller.signal).then(list => {
      if (!controller.signal.aborted) setApps(list);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof ApiError ? err.message : t("push.error"));
    });
    return () => controller.abort();
  }, [open, t]);

  async function testConnection(app: PushAppInfo) {
    setTesting(true);
    setError("");
    try {
      await api.admin.testPushApp(app);
      pushToast({ title: t("push.appConnected"), tone: "success" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("push.error"));
    } finally { setTesting(false); }
  }

  async function save(form: HTMLFormElement, enabled: boolean) {
    if (busy || !apps) return;
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) ?? "").trim() || undefined;
    setBusy(true);
    setError("");
    try {
      await api.admin.configurePushApp({
        platform, revision: current?.revision, enabled,
        ...(enabled && { appId: read("appId"), secret: read("secret"), agentId: read("agentId") }),
      });
      setOpen(false);
      pushToast({ title: t("push.appDone"), tone: "success" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("push.error"));
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!busy && !testing) setOpen(next); }}>
      <DialogTrigger asChild>
        <button type="button" className={className}><Send className="hidden size-4 md:block" />{t("push.appTitle")}</button>
      </DialogTrigger>
      <DialogContent showCloseButton={!busy && !testing} closeLabel={t("common.close")} className="max-h-[92dvh] overflow-auto">
        <DialogTitle className="text-lg">{t("push.appTitle")}</DialogTitle>
        <DialogDescription>{t("push.appHint")}</DialogDescription>
        {apps ? <>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            {platforms.map(p => <Button key={p} className="px-0 max-sm:h-11" disabled={busy || testing} aria-pressed={p === platform}
              variant={p === platform ? "default" : "outline"} onClick={() => { setPlatform(p); setError(""); }}>
              {t(`push.${p}`)}
            </Button>)}
          </div>
          {current && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 p-3">
            <span className="text-sm text-success-text">{t("push.enabled")}</span>
            <Button variant="outline" className="max-sm:h-11" disabled={busy || testing} aria-busy={testing}
              onClick={() => void testConnection(current)}>{t(testing ? "push.testingApp" : "push.testApp")}</Button>
          </div>}
          <form key={platform} autoComplete="off" onSubmit={e => { e.preventDefault(); void save(e.currentTarget, true); }}>
            <fieldset disabled={busy || testing} className="grid gap-3 text-sm">
              {telegram ? <p className="text-xs text-muted-foreground">{t("push.managedBot")}</p> :
                <label>{t(platform === "wecom" ? "push.corp" : "push.appKey")}
                  <Input name="appId" required maxLength={128} />
                </label>}
              {(platform === "wecom" || platform === "dingtalk") &&
                <label>{t(platform === "wecom" ? "push.agent" : "push.robot")}
                  <Input name="agentId" required maxLength={128} />
                </label>}
              <label>{t(telegram ? "push.botToken" : "push.appSecret")}
                <Input name="secret" type="password" required maxLength={256} autoComplete="new-password" />
              </label>
              {current && <>
                <p className="text-xs text-danger-text">{t("push.appChange")}</p>
                <label className="flex gap-2"><input type="checkbox" name="confirmed" required />{t("push.appConfirm")}</label>
              </>}
              <div className="flex items-center justify-between">
                {current && <Button variant="destructive-ghost" onClick={e => {
                  const form = e.currentTarget.form;
                  const confirmation = form?.elements.namedItem("confirmed");
                  if (form && confirmation instanceof HTMLInputElement && confirmation.reportValidity()) void save(form, false);
                }}>{t("push.appRemove")}</Button>}
                <Button type="submit" className="ml-auto">{t(busy ? "push.saving" : "common.save")}</Button>
              </div>
            </fieldset>
          </form>
        </> : !error && <p role="status">{t("push.loading")}</p>}
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
