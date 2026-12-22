import { useState } from "react";
import type { ProjectDto, TagDto, TaskDto, TaskPriority, UpdateTaskRequest, WorkspaceMemberDto } from "@contracts/api";
import { api } from "@/api/endpoints";
import { getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { getPriorityOptions, getStatusMeta } from "@/lib/taskMeta";

const actions = ["assignee", "priority", "project", "deadline", "clearDeadline", "addTag", "removeTag", "complete", "archive", "trash"] as const;
type Action = typeof actions[number];

interface BulkPanelProps {
  workspaceId: string;
  tasks: TaskDto[];
  projects: ProjectDto[];
  members: WorkspaceMemberDto[];
  tags: TagDto[];
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
}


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
  const actionLabel = t(`bulk.${action}`);
  const options = {
    assignee: [{ id: "none", name: t("header.unassigned") }, ...members.map(member => ({ id: member.userId, name: member.displayName }))],
    project: [{ id: "none", name: t("bulk.inbox") }, ...projects.filter(project => !project.isArchived)],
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
        <Select value={action} disabled={progress !== null} onValueChange={key => {
          const next = actions.find(item => item === key);
          if (!next) return;
          setAction(next);
          setValue("");
          setConfirmTrash(false);
          setErrors(new Map());
          setSummary("");
          setSelected(new Set(targets.map(task => task.id)));
        }}>
          <SelectTrigger aria-label={t("bulk.actionType")} className="h-9 max-w-full max-lg:min-h-11 pointer-coarse:min-h-11">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {actions.map(key => <SelectItem key={key} value={key}>{t(`bulk.${key}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        {options && (
          <Select value={value} onValueChange={setValue} disabled={progress !== null || !options.length}>
            <SelectTrigger aria-label={actionLabel}
              className="h-9 min-w-0 flex-[1_1_9rem] max-lg:min-h-11 pointer-coarse:min-h-11 [&_[data-slot=select-value]]:truncate">
              <SelectValue placeholder={options.length ? t("bulk.choose") : t("sidebar.noTags")} />
            </SelectTrigger>
            <SelectContent className="max-w-[var(--radix-select-content-available-width)]">
              {options.map(item => <SelectItem key={item.id} value={item.id} className="[overflow-wrap:anywhere]">{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {action === "deadline" && (
          <DateTimePicker ariaLabel={actionLabel} value={value || null} onCommit={date => setValue(date ?? "")}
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
              {errors.has(task.id) && <span className="block text-xs text-danger-text">{errors.get(task.id)}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{getStatusMeta(task.status, locale).label}</span>
          </label>
        ))}
      </div>
      {action === "trash" && targets.length > 0 && (
        <label className="flex items-center gap-2 text-danger-text">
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
