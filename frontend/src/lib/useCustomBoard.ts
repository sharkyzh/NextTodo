import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BoardColumnRequest, BoardLayout, BoardMoveRequest } from "@contracts/api";
import { apiRequest, isAbortError } from "@/api/client";
import type { SavedTaskView } from "./savedTaskViews";

export function useCustomBoard(workspaceId: string, userId: string, view?: SavedTaskView) {
  const id = view?.groupBy === "custom" ? view.id : undefined;
  const path = id ? `/workspaces/${workspaceId}/library/views/${id}` : undefined;
  const [state, setState] = useState<{
    path: string; userId: string; controller: AbortController;
    layout?: BoardLayout; error?: boolean; busy?: boolean;
  }>();
  const active = useRef<AbortController | null>(null);
  const current = state?.path === path && state?.userId === userId ? state : undefined;

  const load = useCallback(() => {
    if (!path) return;
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    const request = { path, userId, controller };
    setState(request);
    apiRequest<BoardLayout>(path + "/board", { signal: controller.signal }).then(layout => {
      if (!controller.signal.aborted) setState({ ...request, layout });
    }).catch(error => {
      if (!controller.signal.aborted && !isAbortError(error)) setState({ ...request, error: true });
    });
  }, [path, userId]);

  useEffect(() => {
    load();
    return () => { active.current?.abort(); active.current = null; };
  }, [load]);

  const positions = useMemo(() => new Map(current?.layout?.cards.map((card, index) =>
    [card.taskId, { column: card.columnId ?? "ungrouped", index }])), [current?.layout]);

  const writing = useRef<AbortController | null>(null);
  async function save(endpoint: "columns" | "cards", body: BoardColumnRequest | BoardMoveRequest) {
    const controller = current?.controller;
    if (!controller || controller.signal.aborted || writing.current === controller || !current.layout) return false;
    writing.current = controller;
    setState(prev => prev && { ...prev, busy: true, error: false });
    try {
      const layout = await apiRequest<BoardLayout>(path + "/" + endpoint, { method: "POST", body });
      if (!controller.signal.aborted) setState({ ...current, layout, busy: false, error: false });
      return !controller.signal.aborted;
    } catch {
      if (!controller.signal.aborted) setState(prev => prev && { ...prev, busy: false, error: true });
      return false;
    } finally {
      if (writing.current === controller) writing.current = null;
    }
  }

  if (!path) return undefined;
  return {
    owner: view?.ownerId === userId,
    manual: Boolean(view?.manual),
    busy: current?.busy,
    error: current?.error,
    layout: current?.layout,
    positions,
    reload: load,
    changeColumn: (input: BoardColumnRequest) => save("columns", input),
    move: (input: BoardMoveRequest) => save("cards", input),
  };
}

export type CustomBoard = NonNullable<ReturnType<typeof useCustomBoard>>;
