import { useState } from "react";
import type { ProjectDto, TagDto, TaskDto, TaskPriority, UpdateTaskRequest, WorkspaceMemberDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-picker";
import { useI18n } from "@/lib/i18n";
import { getPriorityOptions, getStatusMeta } from "@/lib/taskMeta";

type Action = "assignee" | "priority" | "project" | "deadline" | "clearDeadline" | "addTag" | "removeTag" | "complete" | "archive" | "trash";

interface BulkPanelProps {
  workspaceId: string;
  tasks: TaskDto[];
  projects: ProjectDto[];
  members: WorkspaceMemberDto[];
  tags: TagDto[];
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
}

const selectClass = "min-h-9 min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground";

export function BulkPanel({ workspaceId, tasks, projects, members, tags, onChanged, onBusyChange }: BulkPanelProps) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const [action, setAction] = useState<Action>("assignee");
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [errors, setErrors] = useState(new Map<string, string>());
  const [summary, setSummary] = useState("");
  const labels: Record<Action, string> = zh ? {
    assignee: "指派负责人", priority: "设置优先级", project: "移动到项目", deadline: "修改截止时间",
    clearDeadline: "清除截止时间", addTag: "添加标签", removeTag: "移除标签", complete: "标为已完成",
    archive: "归档已完成任务", trash: "移入回收站",
  } : {
    assignee: "Assign to", priority: "Set priority", project: "Move to project", deadline: "Change deadline",
    clearDeadline: "Clear deadline", addTag: "Add tag", removeTag: "Remove tag", complete: "Mark complete",
    archive: "Archive completed tasks", trash: "Move to trash",
  };
  const options = {
    assignee: [{ id: "none", name: t("header.unassigned") }, ...members.map(member => ({ id: member.userId, name: member.displayName }))],
    project: [{ id: "none", name: zh ? "收件箱" : "Inbox" }, ...projects.filter(project => !project.isArchived)],
    priority: getPriorityOptions(locale).map(p => ({ id: p.value, name: p.label })),
    addTag: tags,
    removeTag: tags,
    complete: null, archive: null, trash: null, deadline: null, clearDeadline: null,
  }[action];
  const eligible = tasks.filter(task => task.workspaceId === workspaceId
    && (action !== "archive" || (task.status === "done" && !task.isArchived))
    && (action !== "complete" || task.status !== "done"));
  const targets = eligible.filter(task => selected.has(task.id));
  const ready = targets.length > 0 && progress === null
    && (!options || options.some(option => option.id === value))
    && (action !== "deadline" || value) && (action !== "trash" || confirmTrash);

  const change = async (task: TaskDto) => {
    let patch: UpdateTaskRequest;
    switch (action) {
      case "trash": return api.tasks.delete(workspaceId, task.id);
      case "archive": return api.tasks.archive(workspaceId, task.id);
      case "complete": patch = { status: "done" }; break;
      case "assignee": patch = { assigneeId: value === "none" ? null : value }; break;
      case "priority": patch = { priority: value as TaskPriority }; break;
      case "project": patch = { projectId: value === "none" ? null : value }; break;
      case "deadline": patch = { dueAt: value }; break;
      case "clearDeadline": patch = { dueAt: null }; break;
      case "addTag":
      case "removeTag": {
        const ids = new Set(task.tags.map(tag => tag.id));
        if (action === "addTag") ids.add(value);
        else ids.delete(value);
        patch = { tagIds: [...ids] };
        break;
      }
    }
    return api.tasks.update(workspaceId, task.id, patch);
  };

  const apply = async () => {
    if (!ready) return;
    const failed = new Map<string, string>();
    setProgress(0);
    onBusyChange?.(true);
    setSummary("");
    for (const [index, task] of targets.entries()) {
      try {
        await change(task);
      } catch (error) {
        failed.set(task.id, getErrorMessage(error));
      }
      setProgress(index + 1);
    }
    const count = targets.length - failed.size;
    setErrors(failed);
    setSummary(zh ? `成功 ${count} 项，失败 ${failed.size} 项` : `${count} succeeded, ${failed.size} failed`);
    setConfirmTrash(false);
    setSelected(new Set(failed.keys()));
    setProgress(null);
    onBusyChange?.(false);
    onChanged();
  };

  return (
    <fieldset disabled={progress !== null} className="min-w-0 space-y-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <select className={selectClass} aria-label={zh ? "批量操作类型" : "Bulk action"} value={action} onChange={event => {
          setAction(event.target.value as Action);
          setValue("");
          setConfirmTrash(false);
          setErrors(new Map());
          setSummary("");
          setSelected(new Set(targets.map(task => task.id)));
        }}>
          {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {options && (
          <select className={selectClass + " flex-1"} aria-label={labels[action]} value={value} onChange={event => setValue(event.target.value)}>
            <option value="" disabled>{zh ? "请选择" : "Choose…"}</option>
            {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        )}
        {action === "deadline" && (
          <DateTimePicker ariaLabel={labels.deadline} value={value || null} onCommit={date => setValue(date ?? "")}
            placeholder={zh ? "选择截止时间" : "Select deadline"} disabled={progress !== null} />
        )}
      </div>
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" disabled={!eligible.length} checked={targets.length > 0 && targets.length === eligible.length}
          onChange={event => {
            setSelected(new Set(event.target.checked ? eligible.map(task => task.id) : []));
            setConfirmTrash(false);
          }} />
        {zh ? "全选当前符合条件的任务" : "Select all eligible tasks"} ({targets.length}/{eligible.length})
      </label>
      <div className="max-h-[38vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {eligible.length === 0 && <p className="p-3 text-muted-foreground">{zh ? "没有符合条件的任务" : "No eligible tasks"}</p>}
        {eligible.map(task => (
          <label key={task.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent">
            <input type="checkbox" aria-label={task.title} checked={selected.has(task.id)} onChange={event => {
              const next = new Set(selected);
              if (event.target.checked) next.add(task.id);
              else next.delete(task.id);
              setSelected(next);
              setConfirmTrash(false);
            }} />
            <span className="min-w-0 flex-1 break-words">
              {task.title}
              {errors.has(task.id) && <span className="block text-xs text-destructive">{errors.get(task.id)}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{getStatusMeta(task.status, locale).label}</span>
          </label>
        ))}
      </div>
      {action === "trash" && targets.length > 0 && (
        <label className="flex items-center gap-2 text-destructive">
          <input type="checkbox" checked={confirmTrash} onChange={event => setConfirmTrash(event.target.checked)} />
          {zh ? `确认将所选 ${targets.length} 项移入回收站` : `Confirm moving ${targets.length} tasks to trash`}
        </label>
      )}
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-muted-foreground">
          {progress === null ? summary : `${progress}/${targets.length}`}
        </span>
        <Button type="button" variant={action === "trash" ? "destructive" : "default"} disabled={!ready} onClick={() => void apply()}>
          {zh ? "应用操作" : "Apply"} ({targets.length})
        </Button>
      </div>
    </fieldset>
  );
}
