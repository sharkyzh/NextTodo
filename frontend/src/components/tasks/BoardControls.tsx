import { useId, useState } from "react";
import { BOARD_COLORS, type BoardColor, type BoardColumnDto, type TaskDto } from "@contracts/api";
import { Plus, RefreshCw, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { CustomBoard } from "@/lib/useCustomBoard";

export const boardColors: Record<BoardColor, string> = {
  primary: "var(--brand)", warning: "var(--warning)", success: "var(--success)",
  muted: "var(--muted-foreground)", destructive: "var(--danger)",
};

export function ColumnEditor({ board, column }: { board: CustomBoard; column?: BoardColumnDto }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<BoardColor>("primary");
  const [index, setIndex] = useState(0);
  const columns = board.layout?.columns ?? [];
  const duplicate = name.trim() === t("boards.ungrouped") || columns.some(item =>
    item.id !== column?.id && item.name.toLowerCase() === name.trim().toLowerCase());
  const label = column ? t("boards.editLabel", { name: column.name }) : t("boards.add");

  return <Dialog open={open} onOpenChange={next => {
    if (board.busy) return;
    if (next) {
      setName(column?.name ?? "");
      setColor(column?.color ?? "primary");
      setIndex(column ? columns.findIndex(item => item.id === column.id) : columns.length);
    }
    setOpen(next);
  }}>
    <Tooltip>
      <TooltipTrigger asChild>
        <DialogTrigger asChild>
          <Button variant={column ? "ghost" : "outline"} size={column ? "icon" : "md"} aria-label={label}
            className={column ? "max-lg:size-11 pointer-coarse:size-11" : "max-lg:min-h-11 pointer-coarse:min-h-11"}>
            {column ? <Settings2 className="size-4" /> : <><Plus className="size-4" />{label}</>}
          </Button>
        </DialogTrigger>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
    <DialogContent>
      <DialogTitle>{t(column ? "boards.edit" : "boards.add")}</DialogTitle>
      <DialogDescription>{t("boards.hint")}</DialogDescription>
      <form className="grid gap-4" onSubmit={async event => {
        event.preventDefault();
        if (!name.trim() || duplicate || board.busy) return;
        if (await board.changeColumn({ id: column?.id, name: name.trim(), color, index })) setOpen(false);
      }} onKeyDown={event => {
        if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
      }}>
        <div className="grid gap-2">
          <Label htmlFor={id}>{t("boards.columnName")}</Label>
          <Input id={id} autoFocus maxLength={60} value={name} onChange={event => setName(event.target.value)} />
          {duplicate && <span role="alert" className="text-xs text-danger-text">{t("boards.duplicate")}</span>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-2">
            <Label htmlFor={id + "-color"}>{t("projectModal.colorLabel")}</Label>
            <Select value={color} onValueChange={value => {
              const next = BOARD_COLORS.find(item => item === value);
              if (next) setColor(next);
            }}>
              <SelectTrigger id={id + "-color"} className="h-9 w-full max-lg:h-11"><SelectValue /></SelectTrigger>
              <SelectContent>{BOARD_COLORS.map(item => (
                <SelectItem key={item} value={item}>
                  <span className="inline-flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: boardColors[item] }} />
                    {t(`boards.${item}`)}
                  </span>
                </SelectItem>
              ))}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={id + "-index"}>{t("boards.position")}</Label>
            <Select value={String(index)} onValueChange={value => setIndex(Number(value))}>
              <SelectTrigger id={id + "-index"} className="h-9 w-full max-lg:h-11"><SelectValue /></SelectTrigger>
              <SelectContent>{Array.from({ length: columns.length + (column ? 0 : 1) }, (_, i) =>
                <SelectItem key={i} value={String(i)}>{i + 1}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        {board.error && <p role="alert" className="text-xs text-danger-text">{t("boards.failed")}</p>}
        <div className="flex items-center justify-end gap-2">
          {column && <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="destructive-ghost" disabled={board.busy} className="mr-auto max-lg:min-h-11">{t("common.delete")}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogTitle>{t("boards.removeTitle", { name: column.name })}</AlertDialogTitle>
              <AlertDialogDescription>{t("boards.removeHint")}</AlertDialogDescription>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void board.changeColumn({ id: column.id, remove: true })}>
                  {t("common.delete")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>}
          <Button type="button" variant="outline" className="max-lg:min-h-11" disabled={board.busy} onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
          <Button type="submit" className="max-lg:min-h-11" disabled={!name.trim() || duplicate || board.busy}>{t("common.save")}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

export function BoardControls({ board, tasks, available, refresh }: {
  board: CustomBoard; tasks: TaskDto[]; available: TaskDto[]; refresh?: () => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const results = [...tasks, ...available].filter(task => task.title.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="flex flex-wrap items-center gap-2 max-lg:mb-3">
    {board.error && <span role="alert" className="text-xs text-danger-text">{t("boards.failed")}</span>}
    {board.layout && board.manual && <Dialog onOpenChange={() => setSearch("")}>
      <DialogTrigger asChild><Button variant="outline" size="md" className="max-lg:min-h-11">{t("boards.manage")}</Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>{t("boards.manage")}</DialogTitle>
        <DialogDescription>{t("boards.manageHint")}</DialogDescription>
        <Input type="search" aria-label={t("boards.search")} placeholder={t("boards.search")} value={search} onChange={e => setSearch(e.target.value)} />
        <div className="max-h-[50dvh] overflow-y-auto">
          {results.length === 0 && <p className="text-sm text-muted-foreground">{t("boards.empty")}</p>}
          {results.map(task => {
            const added = board.positions.has(task.id);
            return <div key={task.id} className="flex items-center justify-between gap-3 border-b py-2">
              <span className="min-w-0 break-words text-sm">{task.title}</span>
              <Button variant={added ? "ghost" : "outline"} disabled={board.busy} className="shrink-0 max-lg:min-h-11"
                onClick={() => void board.move(added ? { taskId: task.id, remove: true } : {
                  taskId: task.id, columnId: null, orderedTaskIds: [task.id],
                })}>{t(added ? "boards.removeCard" : "boards.addCard")}</Button>
            </div>;
          })}
        </div>
        {board.error && <p role="alert" className="text-xs text-danger-text">{t("boards.failed")}</p>}
      </DialogContent>
    </Dialog>}
    {board.layout && board.owner && <ColumnEditor board={board} />}
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("boards.refresh")} disabled={board.busy}
          className="max-lg:size-11 pointer-coarse:size-11" onClick={() => { board.reload(); refresh?.(); }}>
          <RefreshCw className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t("boards.refresh")}</TooltipContent>
    </Tooltip>
  </div>;
}
