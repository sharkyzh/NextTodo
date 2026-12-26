import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { SAVED_VIEW_NAME_LIMIT } from "@/lib/savedTaskViews";
import type { BoardGrouping, ProjectDto } from "@contracts/api";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type SaveError = Extract<TranslationKey, "savedViews.duplicate" | "savedViews.storageError" | "savedViews.syncError">;
export type ViewStorage = "browser" | "account" | "team";
export interface NewBoardOptions {
  source: string;
  groupBy: BoardGrouping;
}

interface SavedTaskViewDialogProps {
  initialName: string;
  initialStorage: ViewStorage;
  boardProjects?: ProjectDto[];
  allowCurrent?: boolean;
  custom?: boolean;
  onSave: (name: string, storage: ViewStorage, board?: NewBoardOptions) => Promise<SaveError | null>;
  onDelete?: () => Promise<SaveError | null>;
  onClose: () => void;
  onRestoreFocus: () => void;
}

export function SavedTaskViewDialog({ initialName, initialStorage, boardProjects, allowCurrent, custom, onSave, onDelete, onClose, onRestoreFocus }: SavedTaskViewDialogProps) {
  const { t } = useI18n();
  const [storage, setStorage] = useState(initialStorage);
  const [source, setSource] = useState("all");
  const [groupBy, setGroupBy] = useState<BoardGrouping>("custom");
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
    void submit(() => onSave(trimmed, storage, boardProjects ? { source, groupBy } : undefined));
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent onCloseAutoFocus={(event) => {
        event.preventDefault();
        onRestoreFocus();
      }}>
        <DialogTitle>{t(boardProjects ? "boards.create" : confirmDelete ? "savedViews.remove" : onDelete ? "savedViews.edit" : "savedViews.save")}</DialogTitle>
        <DialogDescription>{t(confirmDelete ? custom ? "boards.deleteHint" : "savedViews.removeConfirmation"
          : boardProjects || custom ? "boards.hint" : "savedViews.dialogDescription")}</DialogDescription>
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
              <Label htmlFor={nameId}>{t(boardProjects || custom ? "boards.name" : "savedViews.name")}</Label>
              <Input id={nameId} autoFocus value={name} maxLength={SAVED_VIEW_NAME_LIMIT} onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }} />
            </div>
            {boardProjects && <>
              <div className="grid gap-2">
                <Label htmlFor={nameId + "-source"}>{t("boards.source")}</Label>
                <Select value={source} onValueChange={value => {
                  setSource(value);
                  if (value === "manual") setGroupBy("custom");
                }}>
                  <SelectTrigger id={nameId + "-source"} className="h-9 w-full max-lg:h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("boards.all")}</SelectItem>
                    <SelectItem value="manual">{t("boards.manual")}</SelectItem>
                    {allowCurrent && <SelectItem value="current">{t("boards.current")}</SelectItem>}
                    {boardProjects.map(project => <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={nameId + "-group"}>{t("kanban.groupByAria")}</Label>
                <Select disabled={source === "manual"} value={groupBy} onValueChange={value => {
                  if (value === "custom" || value === "status" || value === "assignee" || value === "priority") setGroupBy(value);
                }}>
                  <SelectTrigger id={nameId + "-group"} className="h-9 w-full max-lg:h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">{t("boards.custom")}</SelectItem>
                    <SelectItem value="status">{t("kanban.groupByStatus")}</SelectItem>
                    <SelectItem value="assignee">{t("kanban.groupByAssignee")}</SelectItem>
                    <SelectItem value="priority">{t("kanban.groupByPriority")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>}
            <label className="grid gap-2 text-sm">
              {t("savedViews.visibility")}
              <select className="native-select max-lg:min-h-11" value={storage}
                onChange={e => {
                  const next = e.target.value;
                  if (next === "browser" || next === "account" || next === "team") setStorage(next);
                }}>
                {initialStorage === "browser" && <option value="browser">{t("savedViews.browser")}</option>}
                <option value="account">{t("savedViews.account")}</option>
                <option value="team">{t("savedViews.team")}</option>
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
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
              <Button type="submit" disabled={!name.trim() || busy}>{t("common.save")}</Button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-sm text-danger-text">{t(error)}</p>}
      </DialogContent>
    </Dialog>
  );
}
