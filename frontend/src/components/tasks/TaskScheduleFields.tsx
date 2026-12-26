import { useState } from "react";
import type { TaskDto, UpdateTaskRequest } from "@contracts/api";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";

type Props = {
  task: TaskDto;
  busy: boolean;
  patch: (id: string, fields: UpdateTaskRequest) => Promise<boolean>;
};

export function PlannedTime({ task, busy, patch }: Props) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const [start, setStart] = useState(task.plannedStartAt ?? null);
  const [end, setEnd] = useState(task.plannedEndAt ?? null);
  const valid = start && end && Date.parse(end) > Date.parse(start);
  const changed = start !== (task.plannedStartAt ?? null) || end !== (task.plannedEndAt ?? null);
  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-medium text-text-secondary">{zh ? "计划时段" : "Planned time"}</span>
        {task.plannedStartAt && (
          <Button type="button" variant="ghost" size="xs" disabled={busy}
            onClick={() => void patch(task.id, { plannedStartAt: null, plannedEndAt: null })}>
            {t("common.clear")}
          </Button>
        )}
      </div>
      <DateTimePicker value={start} defaultTime="09:00" disabled={busy}
        ariaLabel={zh ? "计划开始" : "Planned start"} placeholder={zh ? "开始时间" : "Start"}
        onCommit={(iso) => {
          setStart(iso);
          if (iso && (!end || Date.parse(end) <= Date.parse(iso))) {
            const next = new Date(Date.parse(iso) + 3_600_000);
            setEnd(next.getUTCFullYear() <= 9999 ? next.toISOString() : null);
          }
        }} />
      {(start || end) && (
        <DateTimePicker value={end} defaultTime="10:00" disabled={busy} onCommit={setEnd}
          ariaLabel={zh ? "计划结束" : "Planned end"} placeholder={zh ? "结束时间" : "End"} />
      )}
      {changed && (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {!valid && <span role="alert" className="text-danger-text">
            {zh ? "请选择完整时段，结束须晚于开始" : "Choose a start and a later end."}
          </span>}
          <Button type="button" size="xs" variant="ghost" disabled={busy}
            onClick={() => { setStart(task.plannedStartAt ?? null); setEnd(task.plannedEndAt ?? null); }}>
            {t("common.cancel")}
          </Button>
          <Button type="button" size="xs" disabled={busy || !valid}
            onClick={() => void patch(task.id, { plannedStartAt: start, plannedEndAt: end })}>
            {zh ? "保存时段" : "Save time"}
          </Button>
        </div>
      )}
    </div>
  );
}

export function useReminderOffsetLabel() {
  const { t } = useI18n();
  return (count: number) => {
    if (count === 0) return t("inspector.atDeadline");
    if (count === 60) return t("inspector.hourBefore");
    if (count === 1440) return t("inspector.dayBefore");
    return t("inspector.minutesBefore", { count });
  };
}

export function ReminderOptions({ task, busy, patch, userId }: Props & { userId: string }) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const [custom, setCustom] = useState("");
  const offsets = task.reminderOffsets ?? [];
  const presets = [0, 15, 60, 1440];
  const minutes = Number(custom);
  const offsetLabel = useReminderOffsetLabel();
  const canEditMail = (task.assigneeId ?? task.createdByUserId) === userId;
  return (
    <div className="space-y-2 border-t border-border pt-2 text-xs">
      <p className="text-muted-foreground">
        {!task.dueAt
          ? zh ? "设置截止时间后可添加提前提醒" : "Set a deadline for relative reminders."
          : !task.remindAt && offsets.length === 0
            ? t("inspector.deadlineOnly")
            : zh ? "随截止时间调整，已过的时间点将跳过" : "Relative to deadline. Past reminders are skipped."}
      </p>
      {task.dueAt && <>
        <div className="flex flex-wrap gap-1">
          {Array.from(new Set([...presets, ...offsets])).map(n => {
            const active = offsets.includes(n);
            return (
              <Button type="button" key={n} size="xs" variant={active ? "default" : "outline"}
                aria-pressed={active} disabled={busy || (!active && offsets.length >= 5)}
                onClick={() => void patch(task.id, {
                  reminderOffsets: active ? offsets.filter(x => x !== n) : [...offsets, n],
                })}>
                {offsetLabel(n)}
              </Button>
            );
          })}
        </div>
        {offsets.length < 5 && (
          <div className="flex items-center gap-2">
            <Input type="number" min={1} max={525600} value={custom} className="h-8 min-w-0 text-xs"
              aria-label={zh ? "自定义提前分钟数" : "Custom minutes before deadline"}
              placeholder={zh ? "提前几分钟" : "Minutes before"} onChange={e => setCustom(e.target.value)} />
            <Button type="button" size="xs" variant="outline"
              disabled={busy || !Number.isInteger(minutes) || minutes < 1 || minutes > 525600 || offsets.includes(minutes)}
              onClick={async () => {
                if (await patch(task.id, { reminderOffsets: [...offsets, minutes] })) setCustom("");
              }}>
              {zh ? "添加提醒" : "Add reminder"}
            </Button>
          </div>
        )}
      </>}
      {canEditMail && (
        <label className="flex items-center gap-2 text-text-secondary">
          <input type="checkbox" checked={Boolean(task.emailReminder)}
            disabled={busy || (!task.emailReminder && !task.remindAt && !offsets.length)}
            onChange={e => void patch(task.id, { emailReminder: e.target.checked })} />
          {zh ? "同时发到我的邮箱（需配置 SMTP）" : "Also send to my inbox (requires SMTP)"}
        </label>
      )}
    </div>
  );
}

export function RepeatOptions({ task, busy, patch }: Props) {
  const { locale } = useI18n();
  const [confirmSkip, setConfirmSkip] = useState(false);
  const zh = locale === "zh-CN";
  const selected = task.recurrenceWeekdays ?? [];
  const days = zh ? ["日", "一", "二", "三", "四", "五", "六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <div className="space-y-2 text-xs text-text-secondary">
      {task.recurrenceRule === "weekly_days" && (
        <div className="flex flex-wrap gap-1">
          {[1, 2, 3, 4, 5, 6, 0].map(day => {
            const active = selected.includes(day);
            return (
              <Button key={day} type="button" size="xs" variant={active ? "default" : "outline"}
                aria-pressed={active} disabled={busy || (active && selected.length === 1)}
                onClick={() => void patch(task.id, {
                  recurrenceWeekdays: active ? selected.filter(d => d !== day) : [...selected, day],
                })}>
                {days[day]}
              </Button>
            );
          })}
        </div>
      )}
      <label className="flex items-center gap-2">
        <input type="checkbox" disabled={busy} checked={Boolean(task.repeatFromCompletion)}
          onChange={e => void patch(task.id, { repeatFromCompletion: e.target.checked })} />
        {zh ? "从完成时间计算下一次" : "Repeat from completion"}
      </label>
      <label className="flex flex-wrap items-center gap-2">
        {zh ? "剩余次数（含本次）" : "Remaining (including this one)"}
        <Input key={task.recurrenceRemaining ?? "unlimited"} className="h-8 w-24 text-xs"
          type="number" min={1} max={3650} disabled={busy} placeholder={zh ? "不限" : "Unlimited"}
          defaultValue={task.recurrenceRemaining ?? ""}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          onBlur={async e => {
            const field = e.currentTarget;
            const next = field.value === "" ? null : field.valueAsNumber;
            if (!field.validity.valid || (next !== (task.recurrenceRemaining ?? null) &&
              !await patch(task.id, { recurrenceRemaining: next }))) {
              field.value = String(task.recurrenceRemaining ?? "");
            }
          }} />
      </label>
      {task.recurrenceTimeZone && <p className="text-[11px] text-muted-foreground">
        {zh ? "重复时区" : "Time zone"} · {task.recurrenceTimeZone}
      </p>}
      {task.status !== "done" && !task.recurrenceSpawnedTaskId && task.recurrenceRemaining !== 1 && (
        confirmSkip ? (
          <div className="space-y-1.5">
            <p>{zh ? "任务将直接改期至下一次，保留当前进度，不计为完成。" : "Advance to the next occurrence. Progress stays intact and no completion is recorded."}</p>
            <div className="flex gap-1.5">
              <Button type="button" size="xs" variant="outline" disabled={busy}
                onClick={() => setConfirmSkip(false)}>{zh ? "取消" : "Cancel"}</Button>
              <Button type="button" size="xs" disabled={busy}
                onClick={async () => {
                  if (await patch(task.id, { skipOccurrence: true })) setConfirmSkip(false);
                }}>{zh ? "确认跳过" : "Confirm skip"}</Button>
            </div>
          </div>
        ) : (
          <Button type="button" size="xs" variant="outline" disabled={busy}
            onClick={() => setConfirmSkip(true)}>{zh ? "跳过本次" : "Skip occurrence"}</Button>
        )
      )}
    </div>
  );
}
