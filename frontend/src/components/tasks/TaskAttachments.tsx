import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import type { TaskAttachmentDto, UploadPolicy } from "@contracts/api";
import { Download, File, Paperclip, Trash2, Upload } from "lucide-react";
import { getErrorMessage } from "@/api/client";
import { api } from "@/api/endpoints";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";

const maxAttachments = 10;

interface TaskAttachmentsProps {
  workspaceId: string;
  taskId: string;
  canManage: boolean;
}

interface UploadFailure {
  fileName: string;
  message: string;
}

export function TaskAttachments({ workspaceId, taskId, canManage }: TaskAttachmentsProps) {
  const { locale, t } = useI18n();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestController = useRef<AbortController | null>(null);
  const dialogOpener = useRef<HTMLButtonElement | null>(null);
  const [items, setItems] = useState<TaskAttachmentDto[]>([]);
  const [policy, setPolicy] = useState<UploadPolicy>();
  const mb = policy?.fileMb ?? 10;
  const uploadBlocked = policy && (!policy.enabled || policy.full);
  const limits = policy && !policy.enabled ? t("attachments.disabled")
    : policy?.full ? t("attachments.full") : t("attachments.limits", { mb });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [uploadFailures, setUploadFailures] = useState<UploadFailure[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<TaskAttachmentDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [preview, setPreview] = useState<TaskAttachmentDto | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [failedThumbnails, setFailedThumbnails] = useState<string[]>([]);

  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await api.attachments.list(workspaceId, taskId, signal);
      if (signal.aborted) return;
      if (Array.isArray(response?.items)) {
        setItems(response.items);
        setPolicy(response.upload);
      } else {
        setLoadError(getErrorMessage(null));
      }
    } catch (error) {
      if (!signal.aborted) setLoadError(getErrorMessage(error));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [workspaceId, taskId]);

  useEffect(() => {
    const controller = new AbortController();
    requestController.current = controller;
    void load(controller.signal);
    return () => {
      controller.abort();
      requestController.current = null;
    };
  }, [load]);

  async function uploadSelected(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    const signal = requestController.current?.signal;
    if (!signal || !canManage || uploadBlocked || selected.length === 0) return;

    let slots = maxAttachments - items.length;
    const failures: UploadFailure[] = [];
    setUploadFailures([]);
    setOperationError(null);

    try {
      for (const [index, file] of selected.entries()) {
        if (signal.aborted) break;
        setUploadProgress({ current: index + 1, total: selected.length });
        if (file.size === 0 || file.size > mb * 1_000_000) {
          failures.push({ fileName: file.name, message: t("attachments.invalidSize", { mb }) });
          continue;
        }
        if (slots <= 0) {
          failures.push({ fileName: file.name, message: t("attachments.limitReached") });
          continue;
        }

        try {
          const uploaded = await api.attachments.upload(workspaceId, taskId, file, signal);
          if (signal.aborted) break;
          slots--;
          setItems((current) => [...current, uploaded]);
        } catch (error) {
          if (signal.aborted) break;
          failures.push({ fileName: file.name, message: getErrorMessage(error) });
        }
      }
    } finally {
      if (!signal.aborted) {
        setUploadProgress(null);
        setUploadFailures(failures);
        if (policy?.limited) void load(signal);
      }
    }
  }

  async function download(attachment: TaskAttachmentDto) {
    const signal = requestController.current?.signal;
    if (!signal) return;
    setDownloading(true);
    setOperationError(null);
    try {
      const file = await api.attachments.download(workspaceId, taskId, attachment.id, signal);
      if (signal.aborted) return;
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.fileName;
      window.setTimeout(URL.revokeObjectURL.bind(URL, url), 1000);
      link.click();
    } catch (error) {
      if (!signal.aborted) setOperationError(getErrorMessage(error));
    } finally {
      if (!signal.aborted) setDownloading(false);
    }
  }

  async function deleteAttachment() {
    const attachment = pendingDelete;
    const signal = requestController.current?.signal;
    if (!attachment || !signal || !canManage) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.attachments.delete(workspaceId, taskId, attachment.id, signal);
      if (signal.aborted) return;
      setItems((current) => current.filter((item) => item.id !== attachment.id));
      if (policy?.limited) void load(signal);
      setPendingDelete(null);
    } catch (error) {
      if (!signal.aborted) setDeleteError(getErrorMessage(error));
    } finally {
      if (!signal.aborted) setDeleting(false);
    }
  }

  function restoreFocus(event: Event) {
    event.preventDefault();
    const opener = dialogOpener.current;
    (opener?.isConnected ? opener : headingRef.current)?.focus();
  }

  function formatSize(bytes: number) {
    if (bytes < 1_000) return `${bytes} B`;
    const [divisor, unit] = bytes < 1_000_000 ? [1_000, "kB"] as const : [1_000_000, "MB"] as const;
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / divisor)} ${unit}`;
  }

  return (
    <section aria-labelledby={headingId} className="space-y-2 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} ref={headingRef} tabIndex={-1} className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Paperclip aria-hidden="true" className="size-4" />
          {t("attachments.title")}
        </h3>
        {canManage && (
          <>
            <input ref={fileInput} type="file" hidden multiple aria-label={t("attachments.upload")} onChange={(event) => void uploadSelected(event)} />
            <Button type="button" variant="outline" size="xs" className="max-md:h-11" title={limits} aria-describedby={`${headingId}-limits`} disabled={uploadBlocked || loading || !!loadError || !!uploadProgress || items.length >= maxAttachments} onClick={() => fileInput.current?.click()}>
              <Upload aria-hidden="true" className="size-3.5" />
              {t("attachments.upload")}
            </Button>
          </>
        )}
      </div>

      {loading && <p className="text-xs text-muted-foreground">{t("attachments.loading")}</p>}
      {loadError && (
        <div className="flex flex-wrap items-center gap-x-2" role="alert">
          <p className="text-xs text-danger-text">{loadError}</p>
          <Button type="button" variant="ghost" size="xs" onClick={() => {
            const signal = requestController.current?.signal;
            if (signal) void load(signal);
          }}>{t("common.retry")}</Button>
        </div>
      )}
      {!loading && !loadError && items.length === 0 && (
        <p className={canManage ? "sr-only" : "text-xs text-muted-foreground"}>{t("attachments.empty")}</p>
      )}
      {canManage && (
        <p id={`${headingId}-limits`} className={items.length || uploadBlocked || mb !== 10 || policy?.nearLimit ? "text-xs text-muted-foreground" : "sr-only"}>
          {limits} {policy?.nearLimit && !uploadBlocked && t("admin.storageWarning")}
        </p>
      )}
      {uploadProgress && <p className="text-xs text-muted-foreground" role="status">{t("attachments.progress", uploadProgress)}</p>}
      {uploadFailures.length > 0 && (
        <ul role="alert" className="space-y-1 text-xs text-danger-text">
          {uploadFailures.map(({ fileName, message }, index) => (
            <li key={index} className="break-all">{t("attachments.fileError", { name: fileName, message })}</li>
          ))}
        </ul>
      )}
      {operationError && <p role="alert" className="text-xs text-danger-text">{operationError}</p>}

      {items.length > 0 && <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background/50 p-1.5">
            {item.canPreview && !failedThumbnails.includes(item.id) ? (
              <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0 overflow-hidden p-0" aria-label={t("attachments.previewFile", { name: item.fileName })} onClick={(event) => {
                dialogOpener.current = event.currentTarget;
                setPreviewError(false);
                setPreview(item);
              }}>
                <img alt="" loading="lazy" src={api.attachments.previewUrl(workspaceId, taskId, item.id)} className="size-full object-cover" onError={() => setFailedThumbnails((current) => [...current, item.id])} />
              </Button>
            ) : <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-md bg-accent"><File className="size-4 text-muted-foreground" /></span>}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm" title={item.fileName}>{item.fileName}</p>
              <p className="text-xs text-muted-foreground">{formatSize(item.sizeBytes)}</p>
            </div>
            <Button type="button" variant="ghost" size="icon" aria-label={t("attachments.downloadFile", { name: item.fileName })} disabled={downloading} onClick={() => void download(item)}>
              <Download aria-hidden="true" className="size-4" />
            </Button>
            {canManage && <Button type="button" variant="ghost" size="icon" aria-label={t("attachments.deleteFile", { name: item.fileName })} disabled={!!uploadProgress} onClick={(event) => {
              dialogOpener.current = event.currentTarget;
              setDeleteError(null);
              setPendingDelete(item);
            }}>
              <Trash2 aria-hidden="true" className="size-4" />
            </Button>}
          </li>
        ))}
      </ul>}

      <Dialog open={!!preview} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        {preview && <DialogContent aria-describedby={undefined} className="max-w-3xl" onCloseAutoFocus={restoreFocus}>
          <DialogTitle className="break-all pr-8">{preview.fileName}</DialogTitle>
          {previewError ? <p role="alert" className="text-sm text-danger-text">{t("attachments.previewUnavailable")}</p> : (
            <img alt={preview.fileName} className="mx-auto max-h-[70dvh] max-w-full object-contain" src={api.attachments.previewUrl(workspaceId, taskId, preview.id)} onError={() => setPreviewError(true)} />
          )}
        </DialogContent>}
      </Dialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => { if (!open && !deleting) setPendingDelete(null); }}>
        {pendingDelete && <AlertDialogContent onCloseAutoFocus={restoreFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("attachments.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription className="break-all">{t("attachments.deleteDescription", { name: pendingDelete.fileName })}</AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <p role="alert" className="text-sm text-danger-text">{deleteError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("common.cancel")}</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={deleting} onClick={() => void deleteAttachment()}>{t("common.delete")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>}
      </AlertDialog>
    </section>
  );
}
