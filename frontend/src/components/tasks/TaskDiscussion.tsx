import { useEffect, useState } from "react";
import { ChevronDown, MessageSquare, RefreshCw, X } from "lucide-react";
import type { TaskDto, WorkspaceMemberDto } from "@contracts/api";
import { apiRequest, getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";

interface Entry {
  id: number;
  kind: string;
  author: string;
  before: string | null;
  after: string | null;
  at: string;
  replyTo: number | null;
}

interface DiscussionProps {
  task: TaskDto;
  members: WorkspaceMemberDto[];
}

type NotificationMode = "auto" | "watch" | "mute";

const events: Record<string, [string, string]> = {
  created: ["创建了任务", "created the task"],
  trashed: ["将任务移入回收站", "moved the task to trash"],
  restored: ["恢复了任务", "restored the task"],
  archived: ["归档了任务", "archived the task"],
  unarchived: ["取消归档", "unarchived the task"],
  Title: ["标题", "Title"],
  Priority: ["优先级", "Priority"],
  Status: ["状态", "Status"],
  DueAt: ["截止时间", "Due date"],
  PlannedStartAt: ["计划开始", "Planned start"],
  PlannedEndAt: ["计划结束", "Planned end"],
  AssigneeId: ["负责人", "Assignee"],
};

const values: Record<string, [string, string]> = {
  Todo: ["待办", "To do"], InProgress: ["进行中", "In progress"], Done: ["已完成", "Done"],
  None: ["无", "None"], Low: ["低", "Low"], Medium: ["中", "Medium"], High: ["高", "High"], Urgent: ["紧急", "Urgent"],
};

export function TaskDiscussion({ task, members }: DiscussionProps) {
  const { locale } = useI18n();
  const [expanded, setExpanded] = useState<boolean | undefined>();
  const zh = locale === "zh-CN";
  return (
    <section className="min-w-0 space-y-2 border-t border-border pt-4">
      <button type="button" aria-expanded={!!expanded} onClick={() => setExpanded(!expanded)}
        className="flex w-full cursor-pointer items-center gap-2 text-sm font-medium">
        <MessageSquare className="size-4 text-muted-foreground" />
        {zh ? "讨论与动态" : "Discussion and activity"}
        <ChevronDown className={`ml-auto size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>
      {expanded !== undefined && <div hidden={!expanded}><Discussion key={task.id} task={task} members={members} /></div>}
    </section>
  );
}

function Discussion({ task, members }: DiscussionProps) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const lang = zh ? 0 : 1;
  const path = `/workspaces/${task.workspaceId}/tasks/${task.id}/discussion`;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [mode, setMode] = useState<NotificationMode | null>(null);
  const [activity, setActivity] = useState(false);
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [reply, setReply] = useState<Entry | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiRequest<{ entries: Entry[]; notification: NotificationMode }>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) {
        setEntries(data.entries);
        setMode(data.notification);
      }
    }).catch((err) => {
      if (!controller.signal.aborted) setError(getErrorMessage(err));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [path, refresh, task.updatedAt]);

  const changeMode = async (next: NotificationMode) => {
    setSending(true);
    setError("");
    try {
      await apiRequest<void>(`${path}/notification`, { method: "POST", body: { mode: next } });
      setMode(next);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      await apiRequest<Entry>(path, { method: "POST", body: { text, mentions, replyTo: reply?.id } });
      setText("");
      setMentions([]);
      setReply(null);
      setRefresh(n => n + 1);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const display = (kind: string, value: string | null) => {
    if (!value) return zh ? "未设置" : "Unset";
    if (kind === "AssigneeId") return members.find(m => m.userId === value)?.displayName ?? (zh ? "已离开的成员" : "Former member");
    if (kind.endsWith("At")) return new Date(value).toLocaleString(locale);
    if (kind === "Title") return value;
    return values[value]?.[lang] ?? value;
  };
  const visible = entries.filter(e => activity ? e.kind !== "comment" : e.kind === "comment").reverse();
  const suggestions = /(?:^|\s)@([^\s@]*)$/u.exec(text)?.[1];
  const candidates = members.filter(m => !mentions.includes(m.userId));
  const mention = (id: string) => {
    if (!id) return;
    setMentions([...mentions, id]);
    if (suggestions !== undefined) setText(text.slice(0, text.lastIndexOf("@")));
  };

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-1">
        <div data-glass-surface="segmented" className="inline-grid grid-cols-2">
          {[zh ? "评论" : "Comments", zh ? "动态" : "Activity"].map((label, index) => (
            <Button type="button" key={label} size="sm" variant="ghost" className="rounded-md max-md:h-11"
              aria-pressed={activity === !!index} onClick={() => setActivity(!!index)}>{label}</Button>
          ))}
        </div>
        {mode && <select aria-label={zh ? "评论通知" : "Comment notifications"}
          className="native-select ml-auto max-w-full"
          value={mode} disabled={sending || loading} onChange={event => changeMode(event.target.value as NotificationMode)}>
          <option value="auto">{zh ? "默认通知" : "Default"}</option>
          <option value="watch">{zh ? "关注全部评论" : "Watch comments"}</option>
          <option value="mute">{zh ? "静音（含提及）" : "Mute mentions too"}</option>
        </select>}
        <Button type="button" size="icon-sm" variant="ghost" disabled={loading || sending}
          aria-label={zh ? "刷新讨论" : "Refresh discussion"} onClick={() => setRefresh(n => n + 1)}>
          <RefreshCw className="size-3.5" />
        </Button>
      </div>
      {error && <p role="alert" className="text-danger-text">{error}</p>}
      {!activity && (
        <fieldset disabled={sending} className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-1">
            {reply && <Button type="button" size="sm" variant="secondary" onClick={() => setReply(null)}>
              {zh ? "回复" : "Reply to"} {reply.author || t("common.deletedUser")} <X className="size-3" />
            </Button>}
            {mentions.map(id => <Button key={id} type="button" size="sm" variant="secondary"
              onClick={() => setMentions(mentions.filter(item => item !== id))}>
              @{display("AssigneeId", id)} <X className="size-3" />
            </Button>)}
          </div>
          <Textarea maxLength={2000} className="min-h-16" aria-label={zh ? "填写评论" : "Write a comment"}
            placeholder={zh ? "写下评论，输入 @ 选择成员" : "Write a comment, type @ to mention a member"}
            value={text} onChange={event => setText(event.target.value)} />
          {suggestions !== undefined && <div className="flex flex-wrap gap-1">
            {candidates.filter(m => m.displayName.toLowerCase().includes(suggestions.toLowerCase())).slice(0, 8).map(m =>
              <Button key={m.userId} type="button" size="sm" variant="outline" title={m.email} onClick={() => mention(m.userId)}>
                @{m.displayName}
              </Button>)}
          </div>}
          <div className="flex items-center justify-between gap-2">
            <select className="native-select max-w-48" value=""
              aria-label={zh ? "提及成员" : "Mention member"} onChange={event => mention(event.target.value)}>
              <option value="">{zh ? "@ 提及成员" : "@ Mention"}</option>
              {candidates.map(m => <option key={m.userId} value={m.userId}>{m.displayName} ({m.email})</option>)}
            </select>
            <Button type="button" size="sm" onClick={send} disabled={!text.trim() || sending || loading}>
              {zh ? "发送评论" : "Send comment"}
            </Button>
          </div>
        </fieldset>
      )}
      {loading ? <p role="status">{zh ? "正在加载…" : "Loading…"}</p> :
        !error && !visible.length && <p className="py-2 text-xs text-muted-foreground">
          {activity ? (zh ? "暂无动态" : "No activity yet") : (zh ? "暂无评论" : "No comments yet")}
        </p>}
      <ol className="max-h-72 divide-y overflow-y-auto">
        {visible.map(e => {
          const parent = e.replyTo && entries.find(item => item.id === e.replyTo);
          return (
            <li className="space-y-1 py-2 wrap-anywhere" key={e.id}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <strong>{e.author || t("common.deletedUser")}</strong>
                <time dateTime={e.at} className="text-muted-foreground">{new Date(e.at).toLocaleString(locale)}</time>
                {!activity && <button type="button" className="ml-auto cursor-pointer text-primary" disabled={sending}
                  onClick={() => setReply(e)}>{zh ? "回复" : "Reply"}</button>}
              </div>
              {parent && <blockquote className="line-clamp-2 border-l-2 pl-2 text-xs text-muted-foreground">
                {parent.author || t("common.deletedUser")} · {parent.after}
              </blockquote>}
              {activity ? <p>{events[e.kind]?.[lang] ?? e.kind}
                {(e.before !== null || e.after !== null) && ` · ${display(e.kind, e.before)} → ${display(e.kind, e.after)}`}
              </p> : <p className="whitespace-pre-wrap">{e.after}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
