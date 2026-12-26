import type { CreateTaskRequest, TaskDto, TaskPriority, TaskStatus } from "@contracts/api";

export type TransferFormat = "csv" | "json";
export type TransferIssue =
  | "empty" | "limit" | "format" | "fields" | "title" | "description" | "priority" | "status" | "dueAt" | "plan";
export type TransferRow =
  | { row: number; task: CreateTaskRequest; error?: never }
  | { row: number; error: TransferIssue; task?: never };

const maxRows = 500;
const fields = ["title", "description", "priority", "status", "dueAt", "plannedStartAt", "plannedEndAt"] as const;
const allowedFields = new Set<string>(fields);
const priorities: readonly TaskPriority[] = ["none", "low", "medium", "high", "urgent"];
const statuses: readonly TaskStatus[] = ["todo", "in_progress", "done"];

// Prefix spreadsheet formulas and escape literal leading apostrophes for a lossless round trip.
const needsPrefix = /^(?:['\t\r\n]|[\s\x00-\x1f]*[=+\-@＝＋－＠])/;

function csvCell(value: string) {
  const text = needsPrefix.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function serializeTasks(tasks: readonly TaskDto[], format: TransferFormat): string {
  if (format === "json") {
    const data = tasks.map(task => Object.fromEntries(fields.map(key => [key, task[key] ?? null])));
    return JSON.stringify(data, null, 2);
  }
  const records = tasks.map(task => fields.map(key => csvCell(task[key] ?? "")).join(","));
  return "\uFEFF" + [fields.join(","), ...records].join("\r\n");
}

// JS normalizes invalid calendar dates and discards precision beyond milliseconds.
// Validate the original date and retain all seven fractional digits supported by DateTimeOffset.
const instant = /^(\d{4}-\d{2}-(\d{2}))T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.(\d{1,7}))?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;

function instantKey(value: string): string | undefined {
  const match = instant.exec(value);
  if (!match || value.startsWith("0000-") || new Date(match[1] + "T00:00:00Z").getUTCDate() !== Number(match[2])) return;
  const date = new Date(value);
  const year = date.getUTCFullYear();
  if (!(year >= 1 && year <= 9999)) return;
  return date.toISOString().slice(0, 19) + (match[3] ?? "").padEnd(7, "0");
}

function validPlan(start: string | null, end: string | null): boolean {
  if (start === null || end === null) return start === end;
  const from = instantKey(start);
  const to = instantKey(end);
  return !!from && !!to && from < to;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validate(value: unknown, row: number): TransferRow {
  if (!isRecord(value)) return { row, error: "format" };
  if (Object.keys(value).some(key => !allowedFields.has(key))) return { row, error: "fields" };

  const { description = "", dueAt = null, plannedStartAt = null, plannedEndAt = null } = value;
  const { priority: rawPriority = "none", status: rawStatus = "todo" } = value;
  const title = typeof value.title === "string" ? value.title.trim() : "";
  if (!title || title.length > 200) return { row, error: "title" };
  if (typeof description !== "string" || description.length > 20000) return { row, error: "description" };
  const priority = priorities.find(p => p === rawPriority);
  if (!priority) return { row, error: "priority" };
  const status = statuses.find(s => s === rawStatus);
  if (!status) return { row, error: "status" };
  if (dueAt !== null && (typeof dueAt !== "string" || !instantKey(dueAt))) return { row, error: "dueAt" };
  if ((plannedStartAt !== null && typeof plannedStartAt !== "string") ||
      (plannedEndAt !== null && typeof plannedEndAt !== "string") ||
      !validPlan(plannedStartAt, plannedEndAt)) return { row, error: "plan" };

  return { row, task: { title, description, priority, status, dueAt, plannedStartAt, plannedEndAt } };
}

function parseCsv(text: string): TransferRow[] {
  // Match from the current position only. Newlines inside a quoted field belong to that field.
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n?|\n|$)/y;
  let header: string[] | undefined;
  const rows: TransferRow[] = [];
  for (let row = 1; cell.lastIndex < text.length; row++) {
    const values: string[] = [];
    for (;;) {
      const match = cell.exec(text);
      if (!match) return [{ row: 0, error: "format" }];
      const [, quoted, plain, delimiter] = match;
      // Ignore empty lines, but an explicitly quoted empty title is an invalid task.
      if (!values.length && plain === "" && delimiter !== ",") break;
      if (rows.length >= maxRows) return [{ row: 0, error: "limit" }];
      if (values.length >= fields.length) return [{ row: 0, error: header ? "format" : "fields" }];
      const raw = plain ?? quoted.replaceAll('""', '"');
      values.push(raw.startsWith("'") && needsPrefix.test(raw.slice(1)) ? raw.slice(1) : raw);
      if (delimiter !== ",") break;
    }
    if (!values.length) continue;
    if (!header) {
      header = values.map(key => key.trim());
      if (!header.includes("title") || header.some(key => !allowedFields.has(key)) ||
          new Set(header).size !== header.length) return [{ row: 0, error: "fields" }];
    } else if (values.length !== header.length) {
      rows.push({ row, error: "format" });
    } else {
      const record = Object.fromEntries(header.map((key, i) => [key, values[i] || undefined]));
      rows.push(validate(record, row));
    }
  }
  return rows;
}

export function parseTasks(text: string, format: TransferFormat): TransferRow[] {
  const source = text.replace(/^\uFEFF/, "");
  if (!source.trim()) return [{ row: 0, error: "empty" }];
  let rows: TransferRow[];
  if (format === "json") {
    let data: unknown;
    try {
      data = JSON.parse(source);
    } catch {
      return [{ row: 0, error: "format" }];
    }
    if (!Array.isArray(data)) return [{ row: 0, error: "format" }];
    if (data.length > maxRows) return [{ row: 0, error: "limit" }];
    rows = data.map((value: unknown, index) => validate(value, index + 1));
  } else {
    rows = parseCsv(source);
  }
  return rows.length ? rows : [{ row: 0, error: "empty" }];
}
