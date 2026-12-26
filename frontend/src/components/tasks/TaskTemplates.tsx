import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Copy, Link2, BookMarked, Plus, Trash2 } from "lucide-react";
import type { CreateTaskRequest, ProjectDto, TagDto, TaskDto } from "@contracts/api";
import { apiRequest, getErrorMessage } from "@/api/client";
import { api } from "@/api/endpoints";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/ToastProvider";

interface Template {
  id: string;
  name: string;
  ownerId: string;
  shared: boolean;
  data: CreateTaskRequest & { dueInDays?: number | null };
}

const path = (wid: string) => `/workspaces/${wid}/library/templates`;

export function copyRequest(task: TaskDto): CreateTaskRequest {
  return {
    title: task.title, description: task.description, priority: task.priority, projectId: task.projectId,
    tagIds: task.tags.map(tag => tag.id),
    subtaskTitles: [...task.subtasks].sort((a, b) => a.position - b.position).map(s => s.title),
  };
}

export function TemplateActions({ task, onCreated, moreButtonRef, children }: {
  task: TaskDto;
  onCreated: (task: TaskDto) => void;
  moreButtonRef: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const { t, locale } = useI18n();
  const zh = locale === "zh-CN";
  const { pushToast } = useToast();
  const [name, setName] = useState(task.title.slice(0, 60));
  const [days, setDays] = useState("");
  const [shared, setShared] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(kind: "copy" | "save" | "link") {
    setBusy(true);
    setError("");
    try {
      if (kind === "link") {
        const url = new URL(window.location.pathname, window.location.origin);
        url.hash = "task/" + task.workspaceId + "/" + task.id;
        await navigator.clipboard.writeText(url.href);
        pushToast({ title: zh ? "已复制任务链接" : "Task link copied", tone: "success" });
      } else if (kind === "copy") {
        const created = await api.tasks.create(task.workspaceId, copyRequest(task));
        pushToast({ title: zh ? "已复制为新待办" : "Duplicated as a new task", tone: "success" });
        onCreated(created);
      } else {
        await apiRequest(path(task.workspaceId), { method: "POST", body: {
          name: name.trim(), shared, taskId: task.id, dueInDays: days === "" ? null : Number(days),
        } });
        pushToast({ title: zh ? "模板已保存" : "Template saved", tone: "success" });
        setOpen(false);
      }
    } catch (err) {
      if (kind === "save") setError(getErrorMessage(err));
      else pushToast({ title: getErrorMessage(err), tone: "error" });
    } finally { setBusy(false); }
  }

  return <>
    <Button type="button" size="icon-sm" variant="ghost" disabled={busy}
      className="hidden sm:inline-flex" aria-label={t("inspector.copyLink")}
      title={t("inspector.copyLink")} onClick={() => void run("link")}>
      <Link2 className="size-4" />
    </Button>
    <DropdownMenuContent align="end" onCloseAutoFocus={event => { if (open) event.preventDefault(); }}>
      <DropdownMenuItem className="sm:hidden" disabled={busy} onSelect={() => void run("link")}>
        <Link2 />{t("inspector.copyLink")}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={busy} onSelect={() => void run("copy")}>
        <Copy />{t("inspector.duplicate")}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={busy} onSelect={() => { setError(""); setOpen(true); }}>
        <BookMarked />{t("inspector.saveTemplate")}
      </DropdownMenuItem>
      {children && <DropdownMenuSeparator />}
      {children}
    </DropdownMenuContent>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined} showCloseButton closeLabel={t("common.cancel")}
        className="max-h-[90dvh] max-w-sm gap-3 overflow-y-auto text-sm"
        onCloseAutoFocus={event => { event.preventDefault(); moreButtonRef.current?.focus(); }}>
        <DialogTitle>{t("inspector.saveTemplate")}</DialogTitle>
        <label>{zh ? "模板名称" : "Template name"}<Input maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
        <label>{zh ? "创建几天后截止（0 为当天，可留空）" : "Days until due (0 for today, optional)"}
          <Input type="number" min={0} max={3650} value={days} onChange={e => setDays(e.target.value)} />
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} />
          {zh ? "与团队共享模板，包含任务备注和子任务" : "Share with the team, including notes and steps"}</label>
        <Button type="button" disabled={busy || !name.trim() || !Number.isInteger(+days) || +days < 0 || +days > 3650} onClick={() => void run("save")}>{zh ? "保存模板" : "Save template"}</Button>
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      </DialogContent>
    </Dialog>
  </>;
}

export function TemplatesPanel({ workspaceId, userId, tags, projects, onCreated }: {
  workspaceId: string; userId: string; tags: TagDto[]; projects: ProjectDto[]; onCreated: (task: TaskDto) => void;
}) {
  const zh = useI18n().locale === "zh-CN";
  const [items, setItems] = useState<Template[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<{items: Template[]}>(path(workspaceId), { signal: controller.signal })
      .then(r => setItems(r.items)).catch(e => { if (!controller.signal.aborted) setError(getErrorMessage(e)); });
    return () => controller.abort();
  }, [workspaceId]);

  async function apply(item: Template, remove: boolean) {
    setBusy(true);
    setError("");
    try {
      if (remove) {
        await apiRequest(path(workspaceId) + "/" + item.id, { method: "DELETE" });
        setItems(current => current?.filter(t => t.id !== item.id));
      } else {
        const { dueInDays, ...request } = item.data;
        const due = new Date();
        due.setDate(due.getDate() + (dueInDays ?? 0));
        due.setHours(23, 59, 59, 0);
        onCreated(await api.tasks.create(workspaceId, {
          ...request, dueAt: dueInDays == null ? null : due.toISOString(),
          projectId: projects.some(p => p.id === request.projectId && !p.isArchived) ? request.projectId : null,
          tagIds: request.tagIds?.filter(id => tags.some(tag => tag.id === id)),
        }));
      }
    } catch (err) { setError(getErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">{zh ? "在任务详情中选择「存为模板」。使用模板时会重置完成状态，跳过失效的项目和标签。" : "Save templates from task details. Completed steps reset and unavailable projects and tags are skipped."}</p>
    {error && <p role="alert" className="text-danger-text">{error}</p>}
    {!items && !error && (zh ? "正在读取…" : "Loading…")}
    {items?.length === 0 && <p>{zh ? "暂无模板" : "No templates yet"}</p>}
    {items?.map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{item.name}</div>
        <div className="text-xs text-muted-foreground">{item.shared ? zh ? "团队共享" : "Team" : zh ? "个人" : "Private"} · {item.data.subtaskTitles?.length ?? 0} {zh ? "个子任务" : "steps"}</div>
      </div>
      <Button size="sm" disabled={busy} onClick={() => void apply(item, false)}><Plus />{zh ? "创建任务" : "Create"}</Button>
      {item.ownerId === userId && <Button size="sm" variant="ghost" className="text-danger-text hover:text-danger-text" disabled={busy}
        aria-label={zh ? "移除模板 " + item.name : "Remove template " + item.name}
        onClick={() => confirm === item.id ? void apply(item, true) : setConfirm(item.id)}>
        {confirm === item.id ? zh ? "确认移除" : "Confirm" : <Trash2 />}
      </Button>}
    </div>)}
  </div>;
}
