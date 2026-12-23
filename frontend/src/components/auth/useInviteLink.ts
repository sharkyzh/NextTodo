import { useEffect, useRef, useState } from "react";
import type { InvitePreviewResponse, WorkspaceSummaryDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { ApiError, getErrorMessage } from "@/api/client";
import { useI18n } from "@/lib/i18n";

const prefix = "#/invite/";

export function useInviteLink(
  hash: string,
  navigate: (path: string, replace: boolean) => void,
  userId: string | null | undefined,
  select: (id: string) => void,
  joined: (workspace: WorkspaceSummaryDto) => void,
) {
  const { t } = useI18n();
  const [code, setCode] = useState<string | null>(null);
  const [result, setResult] = useState<{
    code: string;
    userId: string | null;
    preview: InvitePreviewResponse;
  } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [joining, setJoining] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!hash.startsWith(prefix)) return;
    setCode(hash.slice(prefix.length).trim().toUpperCase());
    navigate("/", true);
  }, [hash, navigate]);

  useEffect(() => {
    setResult(null);
    setError(null);
    setJoining(false);
    if (code === null || userId === undefined) return;
    if (!/^[A-Z0-9]{4,64}$/.test(code)) {
      setError(new ApiError(404, "INVALID_INVITE_CODE", ""));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    api.workspaces.previewInvite({ inviteCode: code }, controller.signal).then((preview) => {
      if (controller.signal.aborted) return;
      if (userId && preview.memberWorkspaceId) {
        select(preview.memberWorkspaceId);
        setCode(null);
      } else {
        setResult({ code, userId, preview });
      }
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err);
    });
    return () => controller.abort();
  }, [code, userId, attempt, select]);

  const preview = result && result.code === code && result.userId === userId ? result.preview : null;

  async function join() {
    const signal = request.current?.signal;
    if (!userId || !code || !preview || joining || !signal || signal.aborted) return;
    setJoining(true);
    try {
      const team = await api.workspaces.join({ inviteCode: code });
      if (signal.aborted) return;
      joined(team);
      setCode(null);
    } catch (err) {
      if (!signal.aborted) setError(err);
    } finally {
      if (!signal.aborted) setJoining(false);
    }
  }

  const dismiss = () => setCode(null);
  const invalid = error instanceof ApiError && error.code === "INVALID_INVITE_CODE";
  return {
    invitation: code && preview ? { ...preview, code, dismiss } : undefined,
    loading: hash.startsWith(prefix) || (code !== null && !preview && !error),
    error: code === null || !error ? null : invalid ? t("invite.invalid")
      : error instanceof ApiError && error.status === 429 ? t("invite.rateLimit") : getErrorMessage(error),
    retry: invalid ? undefined : () => setAttempt((value) => value + 1),
    dismiss, join, joining,
  };
}
