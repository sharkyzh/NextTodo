import { useEffect, useRef, useState } from "react";
import { ArrowUp, RefreshCw, X } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { TaskDto, WorkspaceMemberDto } from "@contracts/api";
import { apiRequest, getErrorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const lang = zh ? 0 : 1;
  const path = `/workspaces/${task.workspaceId}/tasks/${task.id}/discussion`;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [mode, setMode] = useState<NotificationMode | null>(null);
  const [activity, setActivity] = useState(false);
  const [text, setText] = useState("");
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const focusAfterMention = useRef(false);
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
        setEntries(data.entries ?? []);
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
    <Tabs value={activity ? "activity" : "discussion"} onValueChange={value => setActivity(value === "activity")}
      className="min-w-0 gap-2 border-t border-border pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-1">
        <TabsList className="mr-auto gap-4 bg-transparent p-0">
          {(["discussion", "activity"] as const).map(key => (
            <TabsTrigger key={key} value={key}
              className="rounded-none border-b-2 border-transparent px-0 text-sm data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
              {t(`inspector.${key}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {mode && (
          <Select value={mode} disabled={sending || loading} onValueChange={next => {
            if (next === "auto" || next === "watch" || next === "mute") void changeMode(next);
          }}>
            <SelectTrigger aria-label={t("inspector.commentNotifications")}
              className="h-9 max-lg:h-11 pointer-coarse:h-11 focus-visible:border-border focus-visible:ring-0 focus-visible:shadow-[inset_0_-2px_0_var(--ring)]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {(["auto", "watch", "mute"] as const).map(value => (
                <SelectItem key={value} value={value} className="max-lg:min-h-11 pointer-coarse:min-h-11">
                  {t(`inspector.notification.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button type="button" size="icon-sm" className="max-lg:size-11 pointer-coarse:size-11" variant="ghost" disabled={loading || sending}
          aria-label={zh ? "刷新讨论" : "Refresh discussion"} onClick={() => setRefresh(n => n + 1)}>
          <RefreshCw className="size-3.5" />
        </Button>
      </div>
      {error && <p role="alert" className="text-danger-text">{error}</p>}
      <TabsContent value={activity ? "activity" : "discussion"} className="space-y-2">
      {!activity && (
        <fieldset disabled={sending} className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-1 empty:hidden">
            {reply && <Button type="button" size="sm" variant="secondary" onClick={() => setReply(null)}>
              {zh ? "回复" : "Reply to"} {reply.author || t("common.deletedUser")} <X className="size-3" />
            </Button>}
            {mentions.map(id => <Button key={id} type="button" size="sm" variant="secondary"
              onClick={() => setMentions(mentions.filter(item => item !== id))}>
              @{display("AssigneeId", id)} <X className="size-3" />
            </Button>)}
          </div>
          <div className="flex items-end gap-1 rounded-xl border border-input px-1.5 py-1 transition-colors has-[textarea:focus]:border-ring">
            <Textarea ref={commentRef} maxLength={2000} rows={2} className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none border-0 bg-transparent px-1.5 shadow-none focus-visible:ring-0"
              aria-label={t("inspector.writeComment")}
              placeholder={t("inspector.commentPlaceholder")}
              value={text} onChange={event => setText(event.target.value)} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t("inspector.mentionMember")} disabled={!candidates.length}
                  className="size-9 text-sm max-lg:size-11 pointer-coarse:size-11 aria-expanded:bg-accent focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:shadow-[inset_0_-2px_0_var(--ring)]">
                  @
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]"
                onCloseAutoFocus={event => {
                  if (focusAfterMention.current) {
                    focusAfterMention.current = false;
                    event.preventDefault();
                    commentRef.current?.focus();
                  }
                }}>
                {candidates.map(m => (
                  <DropdownMenuItem key={m.userId} textValue={m.displayName}
                    className="flex-col items-start gap-0.5 max-lg:min-h-11 pointer-coarse:min-h-11"
                    onSelect={() => {
                      focusAfterMention.current = true;
                      mention(m.userId);
                    }}>
                    <span className="w-full truncate font-medium">{m.displayName}</span>
                    <span className="w-full truncate text-muted-foreground">{m.email}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button type="button" size="icon-sm" className="mb-0.5 shrink-0 max-lg:size-11 pointer-coarse:size-11" aria-label={zh ? "发送评论" : "Send comment"}
              onClick={send} disabled={!text.trim() || sending || loading}>
              <ArrowUp />
            </Button>
          </div>
          {suggestions !== undefined && <div className="flex flex-wrap gap-1">
            {candidates.filter(m => m.displayName.toLowerCase().includes(suggestions.toLowerCase())).slice(0, 8).map(m =>
              <Button key={m.userId} type="button" size="sm" variant="outline" title={m.email} onClick={() => mention(m.userId)}>
                @{m.displayName}
              </Button>)}
          </div>}
        </fieldset>
      )}
      {loading ? <p role="status">{zh ? "正在加载…" : "Loading…"}</p> :
        !error && activity && !visible.length && <p className="py-2 text-xs text-muted-foreground">
          {zh ? "暂无动态" : "No activity yet"}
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
      </TabsContent>
    </Tabs>
  );
}
