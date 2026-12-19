import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { SAVED_VIEW_NAME_LIMIT } from "@/lib/savedTaskViews";

type SaveError = Extract<TranslationKey, "savedViews.duplicate" | "savedViews.storageError" | "savedViews.syncError">;
export type ViewStorage = "browser" | "account" | "team";

interface SavedTaskViewDialogProps {
  initialName: string;
  initialStorage: ViewStorage;
  onSave: (name: string, storage: ViewStorage) => Promise<SaveError | null>;
  onDelete?: () => Promise<SaveError | null>;
  onClose: () => void;
  onRestoreFocus: () => void;
}

export function SavedTaskViewDialog({ initialName, initialStorage, onSave, onDelete, onClose, onRestoreFocus }: SavedTaskViewDialogProps) {
  const { t, locale } = useI18n();
  const [storage, setStorage] = useState(initialStorage);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const [name, setName] = useState(initialName);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<SaveError | null>(null);

  async function submit(action: () => Promise<SaveError | null>) {
    if (busy) return;
    setBusy(true);
    try { setError(await action()); }
    catch { setError("savedViews.syncError"); }
    finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    void submit(() => onSave(trimmed, storage));
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent onCloseAutoFocus={(event) => {
        event.preventDefault();
        onRestoreFocus();
      }}>
        <DialogTitle>{t(confirmDelete ? "savedViews.remove" : onDelete ? "savedViews.edit" : "savedViews.save")}</DialogTitle>
        <DialogDescription>{t(confirmDelete ? "savedViews.removeConfirmation" : "savedViews.dialogDescription")}</DialogDescription>
        {confirmDelete ? (
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" autoFocus onClick={() => { setConfirmDelete(false); setError(null); }}>
              {t("common.cancel")}
            </Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => onDelete && void submit(onDelete)}>
              {t("savedViews.remove")}
            </Button>
          </div>
        ) : (
          <form onSubmit={save} onKeyDown={(event) => {
            if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
          }} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={nameId}>{t("savedViews.name")}</Label>
              <Input id={nameId} autoFocus value={name} maxLength={SAVED_VIEW_NAME_LIMIT} onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }} />
            </div>
            <label className="grid gap-2 text-sm">
              {locale === "zh-CN" ? "可见范围" : "Visibility"}
              <select className="h-9 rounded-md border bg-background px-2" value={storage}
                onChange={e => setStorage(e.target.value as ViewStorage)}>
                {initialStorage === "browser" && <option value="browser">{locale === "zh-CN" ? "仅此浏览器" : "This browser"}</option>}
                <option value="account">{locale === "zh-CN" ? "个人账号 · 多端同步" : "My account"}</option>
                <option value="team">{locale === "zh-CN" ? "团队共享 · 全体成员可见" : "Entire workspace"}</option>
              </select>
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {onDelete && (
                <Button type="button" variant="ghost" className="mr-auto text-danger-text hover:text-danger-text" onClick={() => {
                  setConfirmDelete(true);
                  setError(null);
                }}>
                  {t("savedViews.remove")}
                </Button>
              )}
              <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
              <Button type="submit" disabled={!name.trim() || busy}>{t("common.save")}</Button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-danger-text">{t(error)}</p>}
      </DialogContent>
    </Dialog>
  );
}
