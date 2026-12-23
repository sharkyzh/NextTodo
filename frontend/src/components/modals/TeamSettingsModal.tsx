import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WorkspaceSummaryDto } from "@contracts/api";
import { TeamUsage, useSiteAccess } from "@/components/admin/SiteAccess";
import { AlertCircle, Loader2 } from "lucide-react";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/ToastProvider";
import { resolveFocusTarget, type FocusTargetResolver } from "@/lib/focusRestore";
import { useI18n } from "@/lib/i18n";

interface TeamSettingsModalProps {
  action: "create" | "join";
  returnFocusTo?: FocusTargetResolver;
  onClose: () => void;
  onWorkspaceCreatedOrJoined: (ws: WorkspaceSummaryDto) => void;
}

export function TeamSettingsModal({
  action,
  returnFocusTo,
  onClose,
  onWorkspaceCreatedOrJoined,
}: TeamSettingsModalProps) {
  const { teamCreated, atCapacity } = useSiteAccess();
  const { t } = useI18n();
  const { pushToast } = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const creating = action === "create";
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || (creating && atCapacity)) return;
    const trimmed = value.trim();
    if (creating ? !trimmed || trimmed.length > 100 : trimmed.length < 4) {
      setError(t(creating ? "teamModal.newTeamNameMinError" : "teamModal.joinCodeInvalid"));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const workspace = creating
        ? await api.workspaces.create({ name: trimmed })
        : await api.workspaces.join({ inviteCode: trimmed.toUpperCase() });
      if (!active.current) return;
      if (creating) teamCreated?.(workspace.id);
      onWorkspaceCreatedOrJoined(workspace);
      pushToast({
        title: t(creating ? "teamModal.createdWorkspace" : "app.joinedWorkspace", { name: workspace.name }),
        tone: "success",
      });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  };

  const inputId = creating ? "new-team-name" : "join-invite-code";
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        showCloseButton
        closeLabel={t("common.closeModal")}
        className="max-h-[85dvh] max-w-md overflow-y-auto"
        onCloseAutoFocus={(event) => {
          const target = resolveFocusTarget([returnFocusTo]);
          if (target) {
            event.preventDefault();
            target.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(creating ? "teamModal.tabCreate" : "teamModal.tabJoin")}</DialogTitle>
          <DialogDescription>{t(creating ? "teamModal.newTeamHint" : "teamModal.joinHint")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {creating && <TeamUsage />}
          <div className="space-y-1.5">
            <Label htmlFor={inputId}>{t(creating ? "teamModal.newTeamNameLabel" : "teamModal.joinCodeLabel")}</Label>
            <Input
              id={inputId}
              autoFocus
              value={value}
              disabled={busy}
              onChange={(event) => setValue(creating ? event.target.value : event.target.value.toUpperCase())}
              placeholder={t(creating ? "teamModal.newTeamNamePlaceholder" : "teamModal.joinCodePlaceholder")}
              className={creating ? undefined : "font-mono uppercase tracking-wider"}
            />
          </div>
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-soft px-3 py-2 text-xs text-danger-text"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={busy || (creating && atCapacity)}>
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              {t(creating ? "teamModal.createTeam" : "teamModal.joinTeam")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
