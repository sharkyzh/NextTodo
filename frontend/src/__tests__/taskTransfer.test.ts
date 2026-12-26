import { describe, expect, it } from "vitest";
import type { TaskDto } from "@contracts/api";
import { parseTasks, serializeTasks } from "@/lib/taskTransfer";

const instant = "2026-03-08T06:30:00Z";
const transferable = {
  title: '评审 "首页", 第一版',
  description: '进度, 50%\r\n确认 "新建"\n下一行',
  priority: "urgent",
  status: "in_progress",
  dueAt: "2026-03-08T16:30:00+08:00",
  plannedStartAt: "2026-03-08T01:30:00-05:00",
  plannedEndAt: "2026-03-08T03:15:00-04:00",
} as const;
const task: TaskDto = {
  ...transferable,
  id: "private-task", workspaceId: "private-workspace", projectId: "private-project",
  position: 3, assigneeId: "private-owner", assignee: null, createdByUserId: "private-creator",
  remindAt: instant, reminderSentAt: null, emailReminder: true, reminderOffsets: [30],
  recurrenceRule: "daily", recurrenceInterval: 1, recurrenceEndAt: null, recurrenceSpawnedTaskId: null,
  completedAt: null, createdAt: instant, updatedAt: instant,
  tags: [{ id: "private-tag", workspaceId: "private-workspace", name: "private-name", color: "red", createdAt: instant }],
  subtasks: [{ id: "private-sub", taskId: "private-task", title: "private-title", isCompleted: false, position: 0, createdAt: instant }],
};

describe("portable task fields", () => {
  it.each(["csv", "json"] as const)("round trips only allowed fields through %s", format => {
    const text = serializeTasks([task, { ...task, title: "跟进", status: "done", dueAt: null }], format);
    expect(text).not.toContain("private-");
    expect(text).not.toContain("daily");
    if (format === "csv") {
      expect(text).toMatch(/^\uFEFFtitle,description,priority,status,dueAt,plannedStartAt,plannedEndAt\r\n/);
      expect(text).toContain('"评审 ""首页"", 第一版"');
    }
    const first = format === "csv" ? 2 : 1;
    expect(parseTasks(text, format)).toEqual([
      { row: first, task: transferable },
      { row: first + 1, task: { ...transferable, title: "跟进", status: "done", dueAt: null } },
    ]);
  });

  it("accepts BOM, optional columns, reordered fields and empty CSV values", () => {
    const expected = {
      title: "任务", description: "", status: "todo", priority: "none",
      dueAt: null, plannedStartAt: null, plannedEndAt: null,
    };
    expect(parseTasks('\uFEFF"dueAt",title,priority,status\r\n, 任务 ,,', "csv"))
      .toEqual([{ row: 2, task: expected }]);
    expect(parseTasks('\uFEFF[{"title":"任务"}]', "json")).toEqual([{ row: 1, task: expected }]);
  });

  it("neutralizes spreadsheet formulas without losing literal apostrophes", () => {
    const values = ["=1+1", "+42", "-2", "@SUM(A1)", "＝1+1", "'=1", "''text", " \t+1", "\n@x", "\ttext"];
    const text = serializeTasks(values.map(description => ({ ...task, title: "=1", description })), "csv");
    for (const value of values) expect(text).toContain(`"'=1","'${value}"`);
    const rows = parseTasks(text, "csv");
    expect(rows.map(row => row.task?.description)).toEqual(values);
    expect(rows.every(row => row.task?.title === "=1")).toBe(true);
  });
});

describe("file and row validation", () => {
  it.each(["csv", "json"] as const)("accepts 500 records but rejects the entire oversized %s file", format => {
    const file = (count: number) => format === "csv"
      ? 'title,description\n' + '\nA,"x\ny"\n'.repeat(count)
      : JSON.stringify(Array.from({ length: count }, () => ({ title: "A" })));
    expect(parseTasks(file(500), format).filter(row => row.task)).toHaveLength(500);
    expect(parseTasks(file(501), format)).toEqual([{ row: 0, error: "limit" }]);
  });

  it("rejects oversized CSV records rather than retaining arbitrary columns", () => {
    expect(parseTasks("title\nA" + ",".repeat(10000), "csv")).toEqual([{ row: 0, error: "format" }]);
  });

  it.each(["", "\uFEFF \n", "title\n\n"])("reports empty CSV %j", text => {
    expect(parseTasks(text, "csv")).toEqual([{ row: 0, error: "empty" }]);
  });

  it("distinguishes a quoted empty title from an empty CSV line", () => {
    expect(parseTasks('title\r\r""', "csv")).toEqual([{ row: 3, error: "title" }]);
  });

  it.each(['title\n"unfinished', 'title\nok\n"bad"x', 'title\nmis"placed'])("rejects broken quoting %j", text => {
    expect(parseTasks(text, "csv")).toEqual([{ row: 0, error: "format" }]);
  });

  it.each(["status", "title,title", "title,workspaceId", "title,__proto__"])("rejects CSV header %j", header => {
    expect(parseTasks(header + "\nx,y", "csv")).toEqual([{ row: 0, error: "fields" }]);
  });

  it("keeps valid records around bad rows and reports their source numbers", () => {
    const rows = parseTasks("title,status\n\nA,done\nB\nC,wrong\nD,todo,extra\n,done\nE,todo\n", "csv");
    expect(rows.map(row => [row.row, row.error ?? row.task?.title])).toEqual([
      [3, "A"], [4, "format"], [5, "status"], [6, "format"], [7, "title"], [8, "E"],
    ]);
  });

  it("checks JSON shape and rejects fields that could inject relationships", () => {
    expect(parseTasks("[]", "json")).toEqual([{ row: 0, error: "empty" }]);
    for (const text of ["[", "{}", "null"]) {
      expect(parseTasks(text, "json")).toEqual([{ row: 0, error: "format" }]);
    }
    for (const key of ["id", "workspaceId", "projectId", "assigneeId", "tagIds", "subtaskTitles",
      "remindAt", "recurrenceRule", "attachments", "comments", "__proto__", "constructor"]) {
      const text = JSON.stringify([{ title: "私密", [key]: "untrusted" }]);
      expect(parseTasks(text, "json")).toEqual([{ row: 1, error: "fields" }]);
    }
  });

  it("validates lengths, types and enums without coercion", () => {
    const data = [
      null, [], {}, { title: 1 }, { title: "  " }, { title: "a".repeat(201) },
      { title: "A", description: "b".repeat(20001) }, { title: "A", description: null },
      { title: "A", priority: "max" }, { title: "A", status: ["done"] },
      { title: "a".repeat(200), description: "b".repeat(20000) },
    ];
    expect(parseTasks(JSON.stringify(data), "json").map(row => row.error)).toEqual([
      "format", "format", "title", "title", "title", "title",
      "description", "description", "priority", "status", undefined,
    ]);
  });
});

describe("absolute times", () => {
  it.each(["2026-02-29T00:00Z", "2026-04-31T12:00Z", "2026-01-01", "2026-01-01T03:00",
    "2026-01-01T24:00Z", "2026-01-01T00:00+14:01", "0001-01-01T00:00+01:00", 123,
  ])("rejects malformed or out-of-range due date %j", dueAt => {
    expect(parseTasks(JSON.stringify([{ title: "A", dueAt }]), "json")).toEqual([{ row: 1, error: "dueAt" }]);
  });

  it("requires complete intervals and compares instants across DST and fractional seconds", () => {
    const pairs = [
      [instant, null], [null, instant], ["bad", instant], [instant, "2026-03-08T14:30:00+08:00"],
      ["2026-11-01T01:15-05:00", "2026-11-01T01:45-04:00"],
      ["2026-11-01T01:45-04:00", "2026-11-01T01:15-05:00"],
      ["2024-02-29T23:59:59.0000001Z", "2024-02-29T23:59:59.0000002Z"],
      ["2026-12-31T23:30+08:00", "2027-01-01T00:00+08:00"],
    ];
    const rows = pairs.map(([plannedStartAt, plannedEndAt]) => ({ title: "A", plannedStartAt, plannedEndAt }));
    expect(parseTasks(JSON.stringify(rows), "json").map(row => row.error))
      .toEqual(["plan", "plan", "plan", "plan", "plan", undefined, undefined, undefined]);
  });
});
