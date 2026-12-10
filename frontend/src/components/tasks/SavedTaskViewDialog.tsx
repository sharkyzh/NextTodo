import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { SAVED_VIEW_NAME_LIMIT } from "@/lib/savedTaskViews";

type SaveError = Extract<TranslationKey, "savedViews.duplicate" | "savedViews.storageError">;

interface SavedTaskViewDialogProps {
  initialName: string;
  onSave: (name: string) => SaveError | null;
  onDelete?: () => SaveError | null;
  onClose: () => void;
  onRestoreFocus: () => void;
}

export function SavedTaskViewDialog({ initialName, onSave, onDelete, onClose, onRestoreFocus }: SavedTaskViewDialogProps) {
  const { t } = useI18n();
  const nameId = useId();
  const [name, setName] = useState(initialName);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<SaveError | null>(null);

  function save(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setError(onSave(trimmed));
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
            <Button type="button" variant="destructive" onClick={() => setError(onDelete?.() ?? null)}>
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
            <div className="flex flex-wrap items-center justify-end gap-2">
              {onDelete && (
                <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={() => {
                  setConfirmDelete(true);
                  setError(null);
                }}>
                  {t("savedViews.remove")}
                </Button>
              )}
              <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
              <Button type="submit" disabled={!name.trim()}>{t("common.save")}</Button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
      </DialogContent>
    </Dialog>
  );
}
