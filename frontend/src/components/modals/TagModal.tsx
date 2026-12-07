import { useEffect, useState, type FormEvent } from "react";
import type { TagDto } from "@contracts/api";
import { AlertCircle, Loader2, X } from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { useI18n } from "@/lib/i18n";
import { COLOR_SWATCHES } from "@/lib/taskMeta";

interface TagModalProps {
  open: boolean;
  workspaceId: string;
  editingTag: TagDto | null;
  onClose: () => void;
  onSaved: (tag: TagDto, isNew: boolean) => void;
}

export function TagModal({
  open,
  workspaceId,
  editingTag,
  onClose,
  onSaved,
}: TagModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLOR_SWATCHES[2]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(editingTag?.name ?? "");
      setColor(editingTag?.color ?? COLOR_SWATCHES[2]);
      setError(null);
    }
  }, [open, editingTag]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("tagModal.nameRequired"));
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      if (editingTag) {
        const updated = await api.tags.update(workspaceId, editingTag.id, {
          name: trimmed,
          color,
        });
        onSaved(updated, false);
      } else {
        const created = await api.tags.create(workspaceId, {
          name: trimmed,
          color,
        });
        onSaved(created, true);
      }
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingTag ? t("tagModal.editTitle") : t("tagModal.newTitle")}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-scale-in w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-lg)]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {editingTag ? t("tagModal.editTitle") : t("tagModal.newTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.closeModal")}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-lg border border-red-500/25 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="tag-name-input"
              className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
            >
              {t("tagModal.nameLabel")}
            </label>
            <input
              id="tag-name-input"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("tagModal.namePlaceholder")}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              {t("projectModal.colorLabel")}
            </span>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={t("projectModal.colorAria", { color: swatch })}
                  onClick={() => setColor(swatch)}
                  style={{ backgroundColor: swatch }}
                  className={`h-6 w-6 rounded-full transition-transform ${
                    color === swatch
                      ? "scale-110 ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)]"
                      : "hover:scale-105"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingTag ? t("common.saveChanges") : t("tagModal.create")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
