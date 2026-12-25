import { useCallback, useEffect, useMemo, useState } from "react";
import type { TaskSortRule } from "@contracts/api";
import { apiRequest } from "@/api/client";
import { validSort } from "./taskSort";

type Sorts = Record<string, TaskSortRule[]>;

function parseSorts(value: unknown): Sorts {
  const result: Sorts = {};
  if (value && typeof value === "object") {
    for (const [scope, rules] of Object.entries(value)) {
      if (validSort(rules) && scope !== "__proto__") result[scope] = rules;
    }
  }
  return result;
}

function readCache(key: string): Sorts {
  try { return parseSorts(JSON.parse(localStorage.getItem(key) ?? "{}")); }
  catch { return {}; }
}

export function useTaskSorts(userId: string, workspaceId: string) {
  const key = `nexttodo_task_sorts_${userId}_${workspaceId}`;
  const session = useMemo(() => ({ key, writes: new Map<string, Promise<void>>() }), [key]);
  const [state, setState] = useState<{ session: typeof session; base: Sorts; edits: Sorts }>(
    () => ({ session, base: readCache(key), edits: {} }),
  );
  const { base, edits } = state.session === session ? state : { base: {}, edits: {} };

  useEffect(() => {
    setState(current => current.session === session ? current : { session, base: readCache(key), edits: {} });
    return () => { session.writes.clear(); };
  }, [key, session]);

  // The initial views request may finish after the user has already changed a sort.
  const receiveSorts = useCallback((value: unknown) => {
    if (value === undefined) return;
    const remote = parseSorts(value);
    setState(current => current.session === session ? { ...current, base: remote } : current);
  }, [session]);

  useEffect(() => {
    if (state.session !== session) return;
    try { localStorage.setItem(key, JSON.stringify({ ...base, ...edits })); }
    catch { /* Server preferences remain available without browser storage. */ }
  }, [key, session, state, base, edits]);

  function changeSort(scope: string, rules: TaskSortRule[], onError: () => void) {
    setState(current => current.session === session
      ? { ...current, edits: { ...current.edits, [scope]: rules } } : current);
    // Serialize writes for one view without blocking edits in another project.
    const previous = session.writes.get(scope) ?? Promise.resolve();
    const request = previous.then(async () => {
      if (session.writes.get(scope) !== request) return;
      try {
        await apiRequest<void>(`/workspaces/${workspaceId}/library/views/sort/${encodeURIComponent(scope)}`,
          { method: "POST", body: rules });
      } catch {
        if (session.writes.get(scope) === request) onError();
      } finally {
        if (session.writes.get(scope) === request) session.writes.delete(scope);
      }
    });
    session.writes.set(scope, request);
  }

  return { sorts: { ...base, ...edits }, receiveSorts, changeSort };
}
