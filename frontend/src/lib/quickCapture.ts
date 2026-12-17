import type { CreateTaskRequest, ProjectDto, TaskPriority, WorkspaceMemberDto } from "@contracts/api";

export type CaptureField = "dueAt" | "priority" | "assigneeId" | "projectId";

const priorities: Record<string, TaskPriority> = {
  紧急: "urgent", 高: "high", 中: "medium", 低: "low",
  urgent: "urgent", high: "high", medium: "medium", low: "low",
};

function parseWhen(text: string, now: Date) {
  const relative = text.match(/(?<!\d)(\d{1,4})(分钟|小时)后(?:提醒我)?/);
  if (relative && Number(relative[1]) > 0) {
    const dueAt = new Date(now.getTime() + Number(relative[1]) * (relative[2] === "小时" ? 60 : 1) * 60_000).toISOString();
    return { token: relative[0], patch: { dueAt, remindAt: dueAt } };
  }
  const match = text.match(/(?<!\d)(今天|明天|后天|月底前?|每天|每个?工作日|(?:每|下|本)周[一二三四五六日天]|(?:\d{4}年)?\d{1,2}月\d{1,2}日|\d{4}-\d{1,2}-\d{1,2}(?!\d))(?:\s*(上午|下午|中午|晚上|早上|凌晨)?(\d{1,2})(?:(?:点|时)(半|\d{1,2}分)?|[:：](\d{2})(?!\d)))?/);
  if (!match) return;
  const [token, day, period, hourText, minutes, colonMinutes] = match;
  const tail = text.slice((match.index ?? 0) + token.length);
  // Do not silently consume the date prefix of a malformed time or an unsupported list.
  if (!hourText && /^\s*(?:上午|下午|中午|晚上|早上|凌晨|T?\d+\s*(?:[:：点时]))/.test(tail)) return;
  if (hourText && /^(?:[:：]\d|\d+分)/.test(tail)) return;
  if (day.includes("周") && /^[、,，][一二三四五六日天]/.test(tail)) return;
  let hour = Number(hourText ?? 23);
  const minute = minutes === "半" ? 30 : Number(minutes?.replace("分", "") ?? colonMinutes ?? (hourText ? 0 : 59));
  if (hour > 23 || minute > 59 || (period && (hour > 12 || !hour))) return;
  if (period && hour === 12 && /上午|早上|凌晨/.test(period)) hour = 0;
  if (period && hour < 12 && /下午|中午|晚上/.test(period)) hour += 12;
  const date = new Date(now);
  const patch: Partial<CreateTaskRequest> = {};
  const absolute = day.match(/^(?:(\d{4})[年-])?(\d{1,2})[月-](\d{1,2})日?$/);
  if (absolute) {
    const [, y, m, d] = absolute;
    date.setFullYear(Number(y ?? now.getFullYear()), Number(m) - 1, Number(d));
    if (date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d) || date.getFullYear() < 1) return;
  } else if (day.startsWith("月底")) {
    date.setMonth(date.getMonth() + 1, 0);
  } else if (day.includes("周")) {
    const weekday = "一二三四五六日天".indexOf(day[2]);
    const delta = Math.min(6, weekday) - (now.getDay() + 6) % 7;
    date.setDate(date.getDate() + delta + (day[0] === "下" ? 7 : 0));
    if (day[0] === "每") patch.recurrenceRule = "weekly";
  } else if (day === "每天") {
    patch.recurrenceRule = "daily";
  } else if (day.endsWith("工作日")) {
    patch.recurrenceRule = "weekdays";
  } else {
    date.setDate(date.getDate() + ["今天", "明天", "后天"].indexOf(day));
  }
  date.setHours(hour, minute, 0, 0);
  if (patch.recurrenceRule) {
    patch.recurrenceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (date < now) date.setDate(date.getDate() + (patch.recurrenceRule === "weekly" ? 7 : 1));
    while (patch.recurrenceRule === "weekdays" && [6, 0].includes(date.getDay())) {
      date.setDate(date.getDate() + 1);
    }
  }
  if (date.getHours() !== hour || date.getMinutes() !== minute) return;
  return { token, patch: { ...patch, dueAt: date.toISOString() } };
}

export function parseQuickCapture(
  input: string,
  projects: ProjectDto[],
  members: WorkspaceMemberDto[],
  ignored: CaptureField[] = [],
  now = new Date(),
) {
  let title = input.trim();
  const tokens: Partial<Record<CaptureField, string>> = {};
  const patch: Partial<CreateTaskRequest> = {};
  const consume = (field: CaptureField, word: string, values: Partial<CreateTaskRequest>, index = title.indexOf(word)) => {
    if (ignored.includes(field)) return;
    const left = title.slice(0, index);
    const right = title.slice(index + word.length);
    title = (left + (/\s$/.test(left) ? right.trimStart() : right)).trim();
    tokens[field] = word;
    Object.assign(patch, values);
  };
  // Only resolve exact, unambiguous names. Never silently assign a namesake.
  const named = (field: "projectId" | "assigneeId", marker: "#" | "@", entries: { name: string; id: string }[]) => {
    const index = title.search(marker === "#" ? /(?<!\S)#/ : /(?<!\S)@/);
    if (index < 0) return;
    const rest = title.slice(index + 1);
    const matches = entries.filter(({ name }) =>
      name && rest.startsWith(name) && (rest.length === name.length || /\s/.test(rest[name.length])),
    ).sort((a, b) => b.name.length - a.name.length);
    const first = matches[0];
    if (first && first.name !== matches[1]?.name) consume(field, marker + first.name, { [field]: first.id }, index);
  };
  if (title.includes("#")) named("projectId", "#", projects.filter(p => !p.isArchived));
  if (title.includes("@")) named("assigneeId", "@", members.map(m => ({ name: m.displayName, id: m.userId })));
  const flag = title.match(/(?<!\S)[!！](紧急|高|中|低|urgent|high|medium|low)(?!\S)/i);
  if (flag) consume("priority", flag[0], { priority: priorities[flag[1].toLowerCase()] }, flag.index);
  const when = parseWhen(title, now);
  if (when) consume("dueAt", when.token, when.patch);
  return title ? { title, patch, tokens } : { title: input.trim(), patch: {}, tokens: {} };
}
