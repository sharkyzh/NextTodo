import { useEffect, useRef, useState, type FormEvent } from "react";
import type { TagDto } from "@contracts/api";
import { AlertCircle, Loader2 } from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import {
  isFocusableLiveElement,
  resolveFocusTarget,
  type FocusTargetResolver,
} from "@/lib/focusRestore";
import { useI18n } from "@/lib/i18n";
import { COLOR_SWATCHES } from "@/lib/taskMeta";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface TagModalProps {
  open: boolean;
  workspaceId: string;
  editingTag: TagDto | null;
  returnFocusTo?: FocusTargetResolver;
  onClose: () => void;
  onSaved: (tag: TagDto, isNew: boolean) => void;
}

export function TagModal({
  open,
  workspaceId,
  editingTag,
  returnFocusTo,
  onClose,
  onSaved,
}: TagModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLOR_SWATCHES[2]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  if (open && !wasOpenRef.current) {
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    openerRef.current = isFocusableLiveElement(active) ? active : null;
  }
  wasOpenRef.current = open;

  useEffect(() => {
    if (open) {
      setName(editingTag?.name ?? "");
      setColor(editingTag?.color ?? COLOR_SWATCHES[2]);
      setError(null);
    }
  }, [open, editingTag]);

  const title = editingTag ? t("tagModal.editTitle") : t("tagModal.newTitle");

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
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        aria-label={title}
        aria-describedby={undefined}
        showCloseButton
        closeLabel={t("common.closeModal")}
        onCloseAutoFocus={(event) => {
          const target = resolveFocusTarget([
            returnFocusTo,
            openerRef.current,
          ]);
          if (target) {
            event.preventDefault();
            target.focus({ preventScroll: true });
          }
        }}
        className="max-w-sm"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tag-name-input">{t("tagModal.nameLabel")}</Label>
            <Input
              id="tag-name-input"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("tagModal.namePlaceholder")}
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-text-secondary">
              {t("projectModal.colorLabel")}
            </span>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={t("projectModal.colorAria", { color: swatch })}
                  aria-pressed={color === swatch}
                  onClick={() => setColor(swatch)}
                  style={{ backgroundColor: swatch }}
                  className={`h-6 w-6 rounded-full transition-transform outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
                    color === swatch
                      ? "scale-110 ring-2 ring-ring ring-offset-2 ring-offset-card"
                      : "hover:scale-105"
                  }`}
                />
              ))}
            </div>
          </div>

          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingTag ? t("common.saveChanges") : t("tagModal.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
