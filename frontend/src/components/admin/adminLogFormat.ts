import type { AdminLogEntry, AdminLogQuery } from "@contracts/api";
import type { TranslateFn, TranslationKey } from "@/lib/i18n";

export type LogCategory = NonNullable<AdminLogQuery["category"]> | "other";

export type LogBadgeVariant = "brand" | "secondary" | "destructive" | "outline";

export interface FormattedLogAction {
  label: string;
  category: LogCategory;
  variant: LogBadgeVariant;
  tone?: "success" | "warning" | "danger" | "brand" | "neutral";
}

interface ActionMeta {
  key: TranslationKey;
  category: LogCategory;
  variant: LogBadgeVariant;
  tone: NonNullable<FormattedLogAction["tone"]>;
}

const ACTION_CATALOG: Record<string, ActionMeta> = {
  settings: { key: "admin.logAction.settings", category: "settings", variant: "brand", tone: "brand" },
  "review.approve": { key: "admin.logAction.reviewApprove", category: "review", variant: "secondary", tone: "success" },
  "review.reject": { key: "admin.logAction.reviewReject", category: "review", variant: "secondary", tone: "warning" },
  "user.disable": { key: "admin.logAction.userDisable", category: "user", variant: "destructive", tone: "danger" },
  "user.delete": { key: "admin.logAction.userDelete", category: "user", variant: "destructive", tone: "danger" },
  "user.enable": { key: "admin.logAction.userEnable", category: "user", variant: "secondary", tone: "success" },
  "user.logout": { key: "admin.logAction.userLogout", category: "user", variant: "secondary", tone: "warning" },
  "user.quota": { key: "admin.logAction.userQuota", category: "user", variant: "brand", tone: "brand" },
  "user.role": { key: "admin.logAction.userRole", category: "user", variant: "brand", tone: "brand" },
  "user.reset": { key: "admin.logAction.userReset", category: "user", variant: "secondary", tone: "warning" },
  "user.password": { key: "admin.logAction.userPassword", category: "user", variant: "secondary", tone: "neutral" },
  "team.disable": { key: "admin.logAction.teamDisable", category: "team", variant: "destructive", tone: "danger" },
  "team.delete": { key: "admin.logAction.teamDelete", category: "team", variant: "destructive", tone: "danger" },
  "team.enable": { key: "admin.logAction.teamEnable", category: "team", variant: "secondary", tone: "success" },
  "team.transfer": { key: "admin.logAction.teamTransfer", category: "team", variant: "secondary", tone: "warning" },
  "team.quota": { key: "admin.logAction.teamQuota", category: "team", variant: "brand", tone: "brand" },
  "team.revoke": { key: "admin.logAction.teamRevoke", category: "team", variant: "destructive", tone: "danger" },
  "team.rotate": { key: "admin.logAction.teamRotate", category: "team", variant: "brand", tone: "brand" },
  "team.registration": { key: "admin.logAction.teamRegistration", category: "team", variant: "brand", tone: "brand" },
  "mail.failed": { key: "admin.mailFailed", category: "mail", variant: "destructive", tone: "danger" },
  "mail.test": { key: "admin.logAction.mailTest", category: "mail", variant: "secondary", tone: "success" },
};

const FIELD_LABELS: Record<string, TranslationKey> = {
  RegistrationMode: "admin.registrationMode",
  ReviewRequired: "admin.reviewRequired",
  InviteExempt: "admin.inviteExempt",
  AllowReapply: "admin.allowReapply",
  AllowInvitedRegistration: "admin.allowInvitedRegistration",
  UploadsEnabled: "admin.uploadsEnabled",
  Maintenance: "admin.maintenance",
  EmailNotifications: "admin.emailNotifications",
  CreateLimit: "admin.createLimit",
  JoinLimit: "admin.joinLimit",
  MemberLimit: "admin.memberLimit",
  InviteDays: "admin.inviteDays",
  InviteUses: "admin.inviteUsed",
  InviteLimit: "admin.inviteUses",
  FileMb: "admin.fileMb",
  UserMb: "admin.userMb",
  TeamMb: "admin.teamMb",
  TotalMb: "admin.totalMb",
  WarningPercent: "admin.warningPercent",
  LoginNotice: "admin.loginNotice",
  Banner: "admin.banner",
  Popup: "admin.popup",
  Status: "admin.status",
  AdminRole: "admin.role",
  TokenVersion: "admin.logField.tokenVersion",
  ResetExpiresAt: "admin.logField.resetExpiresAt",
  CreatedByUserId: "admin.owner",
  Disabled: "admin.disabled",
  InviteRevoked: "admin.revoked",
  InviteExpiresAt: "admin.inviteExpires",
  AllowRegistration: "admin.registration",
};

// The database stores action codes and field names, while users search their translated labels.
export function logSearchTerms(query: string, t: TranslateFn) {
  const term = query.trim().toLowerCase();
  if (!term) return {};
  const matches = (key: TranslationKey) => t(key).toLowerCase().includes(term);
  const actionCodes = Object.keys(ACTION_CATALOG).filter((code) => matches(ACTION_CATALOG[code].key));
  const labels: Record<string, TranslationKey> = {
    ...FIELD_LABELS,
    true: "admin.boolTrue", false: "admin.boolFalse", "-1": "admin.unlimited",
    open: "admin.open", invite_only: "admin.invite_only", disabled: "admin.closed",
    root: "admin.role.root", operator: "admin.role.operator", auditor: "admin.role.auditor",
    none: "admin.role.none", pending: "admin.pending", active: "admin.active", rejected: "admin.rejected",
    review: "admin.logDetail.mailFailedReview", test: "admin.logDetail.mailFailedTest",
    reset: "admin.logDetail.mailFailedReset",
  };
  const detailTerms = Object.keys(labels).filter((token) => matches(labels[token]));
  if (matches("admin.inviteUses")) detailTerms.push("InviteUses");
  if (matches("admin.disabled")) detailTerms.push("disabled");
  return { query: query.trim(), actionCodes, detailTerms };
}

const TEXT_FIELDS = new Set(["LoginNotice", "Banner", "Popup"]);

const BOOLEAN_FIELDS = new Set([
  "ReviewRequired",
  "InviteExempt",
  "AllowReapply",
  "AllowInvitedRegistration",
  "UploadsEnabled",
  "Maintenance",
  "EmailNotifications",
  "Disabled",
  "InviteRevoked",
  "AllowRegistration",
]);

const LIMIT_FIELDS = new Set([
  "CreateLimit",
  "JoinLimit",
  "MemberLimit",
  "InviteDays",
  "InviteUses",
  "InviteLimit",
  "UserMb",
  "TeamMb",
  "TotalMb",
]);

const NUMERIC_FIELDS = new Set(["FileMb", "WarningPercent", "TokenVersion"]);

const DATE_FIELDS = new Set(["ResetExpiresAt", "InviteExpiresAt"]);

const USER_ID_FIELDS = new Set(["CreatedByUserId"]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function getLogCategory(action: string): LogCategory {
  const known = ACTION_CATALOG[action];
  if (known) return known.category;
  if (action.startsWith("review.")) return "review";
  if (action.startsWith("user.")) return "user";
  if (action.startsWith("team.")) return "team";
  if (action.startsWith("mail.")) return "mail";
  if (action === "settings" || action.startsWith("settings.")) return "settings";
  return "other";
}

export function formatLogAction(action: string, t: TranslateFn): FormattedLogAction {
  const known = ACTION_CATALOG[action];
  if (known) {
    return {
      label: t(known.key),
      category: known.category,
      variant: known.variant,
      tone: known.tone,
    };
  }
  return {
    label: action,
    category: getLogCategory(action),
    variant: "outline",
    tone: "neutral",
  };
}

function parseQuotedJsonString(trimmed: string): string | null {
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return typeof parsed === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function unquoteSimpleValue(trimmed: string): string | null {
  if (trimmed.startsWith('"') || trimmed.endsWith('"')) {
    if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return parseQuotedJsonString(trimmed);
    }
    return null;
  }
  return trimmed;
}

function splitDetailSegments(input: string): string[] | null {
  const segments: string[] = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      current += ch;
      continue;
    }

    if (input.startsWith(" · ", i)) {
      segments.push(current);
      current = "";
      i += 2;
      continue;
    }

    current += ch;
  }

  if (inQuotes) {
    return null;
  }

  segments.push(current);
  return segments;
}

function parseDetailSegment(
  segment: string,
): { field: string; beforeRaw: string; afterRaw: string } | null {
  const fieldMatch = segment.match(/^([A-Za-z][A-Za-z0-9]*)\s+/);
  if (!fieldMatch) return null;
  const field = fieldMatch[1];
  if (!Object.prototype.hasOwnProperty.call(FIELD_LABELS, field)) {
    return null;
  }
  const rest = segment.slice(fieldMatch[0].length);

  let inQuotes = false;
  let escaped = false;
  let arrowIndex = -1;

  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if (inQuotes) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === "→") {
      if (arrowIndex !== -1) {
        return null;
      }
      arrowIndex = i;
    }
  }

  if (inQuotes || arrowIndex === -1) {
    return null;
  }

  return {
    field,
    beforeRaw: rest.slice(0, arrowIndex).trim(),
    afterRaw: rest.slice(arrowIndex + 1).trim(),
  };
}

function formatFieldValue(
  field: string,
  rawValue: string,
  helpers: {
    t: TranslateFn;
    resolveName: (id: string) => string;
    formatDate: (iso: string | null) => string;
  },
): string | null {
  const { t, resolveName, formatDate } = helpers;
  const trimmed = rawValue.trim();

  if (TEXT_FIELDS.has(field)) {
    if (!trimmed) {
      return "—";
    }
    if (trimmed.startsWith('"') || trimmed.endsWith('"')) {
      if (!(trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"'))) {
        return null;
      }
      const decoded = parseQuotedJsonString(trimmed);
      if (decoded === null) return null;
      return decoded === "" ? "—" : decoded;
    }
    return trimmed;
  }

  if (!trimmed || trimmed === "null" || trimmed === '""') {
    return "—";
  }

  const value = unquoteSimpleValue(trimmed);
  if (value === null) return null;
  if (value === "") return "—";

  if (BOOLEAN_FIELDS.has(field)) {
    if (value === "true" || value === "True") return t("admin.boolTrue");
    if (value === "false" || value === "False") return t("admin.boolFalse");
    return null;
  }

  if (field === "RegistrationMode") {
    if (value === "open" || value === "0") return t("admin.open");
    if (value === "invite_only" || value === "1") return t("admin.invite_only");
    if (value === "disabled" || value === "2") return t("admin.closed");
    return null;
  }

  if (field === "AdminRole") {
    if (value === "root") return t("admin.role.root");
    if (value === "operator") return t("admin.role.operator");
    if (value === "auditor") return t("admin.role.auditor");
    if (value === "none") return t("admin.role.none");
    return null;
  }

  if (field === "Status") {
    if (value === "pending") return t("admin.pending");
    if (value === "active") return t("admin.active");
    if (value === "rejected") return t("admin.rejected");
    if (value === "disabled") return t("admin.disabled");
    return null;
  }

  if (USER_ID_FIELDS.has(field)) {
    return resolveName(value);
  }

  if (LIMIT_FIELDS.has(field)) {
    if (value === "-1") return t("admin.unlimited");
    if (/^-?\d+$/.test(value)) return value;
    return null;
  }

  if (NUMERIC_FIELDS.has(field)) {
    if (/^-?\d+$/.test(value)) return value;
    return null;
  }

  if (DATE_FIELDS.has(field)) {
    if (ISO_DATE_RE.test(value)) return formatDate(value);
    return value;
  }

  return value;
}

export function formatLogDetail(
  log: AdminLogEntry,
  helpers: {
    t: TranslateFn;
    resolveName: (id: string) => string;
    formatDate: (iso: string | null) => string;
  },
): string {
  const { t } = helpers;
  const raw = log.detail.trim();
  if (!raw) return "—";

  if (log.action === "mail.failed") {
    if (raw === "review") return t("admin.logDetail.mailFailedReview");
    if (raw === "test") return t("admin.logDetail.mailFailedTest");
    if (raw === "reset") return t("admin.logDetail.mailFailedReset");
    return raw;
  }

  if (log.action === "review.approve" || log.action === "review.reject") {
    const match = raw.match(/^pending\s*→\s*(active|rejected)(?:\s+([\s\S]+))?$/);
    if (match) {
      const nextStatus = match[1] === "active" ? t("admin.active") : t("admin.rejected");
      const reason = match[2]?.trim();
      const base = `${t("admin.pending")} → ${nextStatus}`;
      return reason ? `${base} (${reason})` : base;
    }
  }

  const segments = splitDetailSegments(raw);
  if (!segments || segments.length === 0) {
    return raw;
  }

  const formattedSegments: string[] = [];
  for (const segment of segments) {
    const parsed = parseDetailSegment(segment);
    if (!parsed) return raw;
    const { field, beforeRaw, afterRaw } = parsed;
    const before = formatFieldValue(field, beforeRaw, helpers);
    const after = formatFieldValue(field, afterRaw, helpers);
    if (before === null || after === null) return raw;
    const labelKey = FIELD_LABELS[field];
    const label =
      field === "InviteUses" && log.action === "settings"
        ? t("admin.inviteUses")
        : t(labelKey);
    formattedSegments.push(`${label}: ${before} → ${after}`);
  }

  return formattedSegments.join(" · ");
}

export interface ExportLogRow {
  time: string;
  actor: string;
  action: string;
  actionCode: string;
  target: string;
  detail: string;
  rawDetail: string;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const TRIMMED_FORMULA_RE = /^[=+\-@]/;

export function sanitizeCsvCell(value: string): string {
  const safe =
    FORMULA_PREFIX_RE.test(value) || TRIMMED_FORMULA_RE.test(value.trimStart())
      ? `'${value}`
      : value;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildLogsCsv(rows: ExportLogRow[], headers: readonly string[]): string {
  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((row) =>
      [row.time, row.actor, row.action, row.target, row.detail]
        .map(sanitizeCsvCell)
        .join(","),
    ),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

export function buildLogsJson(rows: ExportLogRow[]): string {
  return JSON.stringify(rows, null, 2);
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
