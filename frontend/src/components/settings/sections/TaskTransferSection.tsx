import { memo, useLayoutEffect, useRef, useState } from "react";
import type { WorkspaceSummaryDto } from "@contracts/api";
import { BookOpen, Download, FileUp, X } from "lucide-react";
import { api } from "@/api/endpoints";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { getPriorityMeta, getStatusMeta } from "@/lib/taskMeta";
import { parseTasks, serializeTasks, type TransferFormat, type TransferRow } from "@/lib/taskTransfer";
import { SettingsCard } from "../SettingsCard";

const touch = "max-lg:h-11 pointer-coarse:h-11";
const fileLimit = 5 * 1024 * 1024;

function download(content: string, format: TransferFormat) {
  const type = format === "json" ? "application/json" : "text/csv;charset=utf-8";
  const url = URL.createObjectURL(new Blob([content], { type }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = `nexttodo-tasks-${new Date().toISOString().slice(0, 10)}.${format}`;
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

const Preview = memo(function Preview({ rows }: { rows: TransferRow[] }) {
  const { t, locale } = useI18n();
  const errors = rows.filter(item => item.error).length;
  return (
    <div className="space-y-2">
      <p role={errors ? "alert" : "status"} className={errors ? "text-danger-text" : "font-medium"}>
        {t("transfer.preview", { count: rows.length, errors })}
      </p>
      <div tabIndex={0} className="max-h-64 divide-y divide-border overflow-auto rounded-lg border border-border focus-visible:ring-2 focus-visible:ring-ring">
        {rows.map(({ row, task, error }) => (
          <div key={row} className="flex items-start gap-3 px-3 py-2.5 text-sm wrap-anywhere">
            <span className="shrink-0 text-text-secondary tabular-nums">{t("transfer.row", { row })}</span>
            {error ? <span className="text-danger-text">{t(`transfer.issue.${error}`)}</span> : (
              <details className="min-w-0 flex-1">
                <summary className="cursor-pointer rounded font-medium focus-visible:ring-2 focus-visible:ring-ring">
                  {task.title}
                </summary>
                <div className="mt-2 space-y-1 text-xs leading-5 text-text-secondary">
                  <p>{getStatusMeta(task.status ?? "todo", locale).label} · {getPriorityMeta(task.priority ?? "none", locale).label}</p>
                  {task.description && <p className="whitespace-pre-wrap">{task.description}</p>}
                  {task.dueAt && <p>{t("transfer.due")} · {task.dueAt}</p>}
                  {task.plannedStartAt && <p>{t("transfer.plan")} · {task.plannedStartAt} – {task.plannedEndAt}</p>}
                </div>
              </details>
            )}
          </div>
        ))}
      </div>
    </div>
  );
});

export function TaskTransferSection({ workspace, onImported }: {
  workspace: WorkspaceSummaryDto;
  onImported?: () => void;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<"reading" | "exporting" | "importing" | null>(null);
  const [rows, setRows] = useState<TransferRow[]>([]);
  const [filename, setFilename] = useState("");
  const [done, setDone] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exportResult, setExportResult] = useState<{ error: boolean; text: string }>();

  useLayoutEffect(() => () => { operation.current?.abort(); }, []);

  function clearPreview() {
    setRows([]);
    setFilename("");
    setError("");
    setNotice("");
    setDone(0);
  }

  async function read(file: File) {
    if (operation.current) return;
    clearPreview();
    setFilename(file.name);
    if (file.size > fileLimit) return setError(t("transfer.issue.size"));
    const format = file.name.split(".").pop()?.toLowerCase();
    if (format !== "csv" && format !== "json") return setError(t("transfer.issue.read"));
    const controller = operation.current = new AbortController();
    setBusy("reading");
    try {
      const buffer = await file.arrayBuffer();
      if (controller.signal.aborted) return;
      const data = parseTasks(new TextDecoder("utf-8", { fatal: true }).decode(buffer), format);
      const first = data[0];
      if (first?.row === 0 && first.error) setError(t(`transfer.issue.${first.error}`));
      else setRows(data);
    } catch {
      if (!controller.signal.aborted) setError(t("transfer.issue.read"));
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  async function exportFile(format: TransferFormat) {
    if (operation.current) return;
    const controller = operation.current = new AbortController();
    setBusy("exporting");
    setExportResult(undefined);
    try {
      const result = await api.tasks.list(workspace.id, {
        view: "all", includeCompleted: true, includeArchived: false,
      }, controller.signal);
      if (controller.signal.aborted) return;
      const tasks = result.items.filter(task =>
        task.workspaceId === workspace.id && !task.isArchived && task.recurrenceRule === "none");
      if (tasks.length) download(serializeTasks(tasks, format), format);
      setExportResult({ error: false, text: tasks.length
        ? t("transfer.exported", { count: tasks.length, format: format.toUpperCase() })
        : t("transfer.none") });
    } catch {
      if (!controller.signal.aborted) setExportResult({ error: true, text: t("transfer.exportError") });
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  const canImport = rows.length > 0 && rows.every(item => !item.error);

  async function importFile() {
    if (operation.current || !canImport) return;
    const controller = operation.current = new AbortController();
    setBusy("importing");
    let count = 0;
    try {
      for (const { task } of rows) {
        if (controller.signal.aborted || !task) return;
        await api.tasks.create(workspace.id, task);
        count++;
        if (controller.signal.aborted) return;
        setDone(count);
      }
      clearPreview();
      setNotice(t("transfer.success", { name: workspace.name, count }));
    } catch {
      if (!controller.signal.aborted) {
        // A lost response may still mean a successful insert. Never replay the batch.
        setError(t("transfer.stopped", { count, row: rows[count].row }));
        setRows([]);
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(null);
      onImported?.();
    }
  }

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{t("settings.nav.transfer")}</h2>
          <p className="mt-1 wrap-anywhere text-text-secondary">{t("transfer.scope", { name: workspace.name })}</p>
        </div>
        <Button asChild variant="link" className={touch} size="md">
          <a href="/help/?page=guide/transfer.md" target="_blank" rel="noopener noreferrer">
            <BookOpen />{t("transfer.guide")}
          </a>
        </Button>
      </div>
      <SettingsCard className="space-y-3">
        <h3 className="font-semibold">{t("transfer.export")}</h3>
        <p className="leading-6 text-text-secondary">{t("transfer.fields")}</p>
        <p className="leading-6 text-text-secondary">{t("transfer.exclusions")}</p>
        <div className="flex flex-wrap gap-2">
          {(["csv", "json"] as const).map(format => (
            <Button key={format} size="md" className={touch} variant="outline" disabled={!!busy}
              onClick={() => void exportFile(format)}>
              <Download />{t("transfer.download", { format: format.toUpperCase() })}
            </Button>
          ))}
        </div>
        {busy === "exporting" && <p role="status">{t("transfer.exporting")}</p>}
        {exportResult && <p role={exportResult.error ? "alert" : "status"}
          className={exportResult.error ? "text-danger-text" : "text-text-secondary"}>{exportResult.text}</p>}
      </SettingsCard>
      <SettingsCard className="space-y-3">
        <h3 className="font-semibold">{t("transfer.import")}</h3>
        <p className="leading-6 text-text-secondary">{t("transfer.hint")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <input hidden type="file" ref={input} accept=".csv,.json" aria-label={t("transfer.choose")} disabled={!!busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void read(file);
            }} />
          <Button variant={filename ? "outline" : "default"} size="md" className={touch} disabled={!!busy}
            onClick={() => input.current?.click()}>
            <FileUp />{t(filename ? "transfer.change" : "transfer.choose")}
          </Button>
          {filename && <>
            <span className="min-w-0 flex-1 truncate" title={filename}>{filename}</span>
            <Button size="icon" className="max-lg:size-11 pointer-coarse:size-11" variant="ghost"
              aria-label={t("common.clear")} disabled={!!busy} onClick={clearPreview}><X /></Button>
          </>}
        </div>
        {busy === "reading" && <p role="status">{t("transfer.reading")}</p>}
        {rows.length > 0 && <>
          <Preview rows={rows} />
          <p className="leading-6 text-text-secondary">{t("transfer.notice")}</p>
          <Button size="md" className={touch} disabled={!canImport || !!busy} onClick={() => void importFile()}>
            {t("transfer.confirm", { count: rows.length })}
          </Button>
        </>}
        {busy === "importing" && <p role="status">{t("transfer.progress", { done, total: rows.length })}</p>}
        {error && <p role="alert" className="text-danger-text">{error}</p>}
        {notice && <p role="status">{notice}</p>}
      </SettingsCard>
    </div>
  );
}
