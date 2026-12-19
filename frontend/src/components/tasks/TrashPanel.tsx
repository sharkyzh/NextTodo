import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { apiRequest, getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

interface TrashedTask {
  id: string;
  title: string;
  deletedAt: string;
  expiresAt: string;
}

export function TrashPanel({ workspaceId, onRestored }: { workspaceId: string; onRestored: () => void }) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const [items, setItems] = useState<TrashedTask[] | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const path = `/workspaces/${workspaceId}/tasks`;

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setItems(null);
    apiRequest<TrashedTask[]>(`${path}/trash`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setItems(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(getErrorMessage(err));
    });
    return () => controller.abort();
  }, [path, refresh]);

  const restore = async (id: string) => {
    setError("");
    setRestoring(id);
    try {
      await apiRequest<void>(`${path}/${id}/restore`, { method: "POST" });
      setItems(current => current?.filter(item => item.id !== id) ?? null);
      onRestored();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRestoring(null);
    }
  };

  return (
    <section className="min-w-0 space-y-3 text-sm">
      <p className="text-muted-foreground">
        {zh ? "任务及附件保留 30 天，期间仍占用存储配额。管理员可恢复所有任务，成员可恢复自己创建的任务。"
          : "Tasks and attachments count toward storage for 30 days. Admins can restore all tasks. Members can restore their own."}
      </p>
      {error && <p role="alert" className="text-danger-text">{error}
        <Button size="sm" variant="ghost" type="button" onClick={() => setRefresh(n => n + 1)}>{zh ? "重试" : "Retry"}</Button>
      </p>}
      {!error && items === null && <p role="status">{zh ? "正在加载…" : "Loading…"}</p>}
      {items?.length === 0 && <p role="status" className="py-8 text-center text-muted-foreground">
        {zh ? "暂无可恢复的任务" : "No tasks to restore"}
      </p>}
      <ul className="max-h-[55dvh] divide-y overflow-y-auto">
        {items?.map(item => <li key={item.id} className="flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="wrap-anywhere font-medium">{item.title}</p>
            <div className="text-xs text-muted-foreground">
              {zh ? "恢复期限 " : "Restore by "}
              <time dateTime={item.expiresAt}>{new Date(item.expiresAt).toLocaleString(locale)}</time>
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={!!restoring} onClick={() => restore(item.id)}
            aria-label={zh ? `恢复「${item.title}」` : `Restore ${item.title}`}>
            <RotateCcw className="size-3.5" /> {zh ? "恢复" : "Restore"}
          </Button>
        </li>)}
      </ul>
    </section>
  );
}
