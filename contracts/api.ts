/**
 * NextTodo Shared API Contract (Stage 1 Locked)
 * Single source of truth between backend/ (ASP.NET Core .NET 11) and frontend/ (React + Vite).
 * Protected shared file: parallel Stage 2 workers must NOT edit this file directly.
 */

export const API_BASE_PATH = "/api";
export const API_CSRF_HEADER = "X-Requested-With";
export const API_CSRF_HEADER_VALUE = "NextTodo";
export const API_LOCALE_HEADER = "Accept-Language";

export type AppLocale = "zh-CN" | "en";
export const DEFAULT_LOCALE: AppLocale = "zh-CN";
export const SUPPORTED_LOCALES: readonly AppLocale[] = ["zh-CN", "en"];

export type ThemeMode = "system" | "light" | "dark";
export const DEFAULT_THEME_MODE: ThemeMode = "system";
export const THEME_MODES: readonly ThemeMode[] = ["system", "light", "dark"];

export type ThemePalette = "indigo" | "teal" | "amber" | "rose" | "cloud";
export const DEFAULT_THEME_PALETTE: ThemePalette = "indigo";
export const THEME_PALETTES: readonly ThemePalette[] = [
  "indigo",
  "teal",
  "amber",
  "rose",
  "cloud",
];

export type TaskDetailsPlacement = "center" | "right";
export const DEFAULT_TASK_DETAILS_PLACEMENT: TaskDetailsPlacement = "center";
export const TASK_DETAILS_PLACEMENTS: readonly TaskDetailsPlacement[] = [
  "center",
  "right",
];

export type TaskDetailsWidth = "standard" | "wide";
export const DEFAULT_TASK_DETAILS_WIDTH: TaskDetailsWidth = "wide";
export const TASK_DETAILS_WIDTHS: readonly TaskDetailsWidth[] = [
  "standard",
  "wide",
];

export type ListDensity = "comfortable" | "compact";
export const DEFAULT_LIST_DENSITY: ListDensity = "comfortable";
export const LIST_DENSITIES: readonly ListDensity[] = [
  "comfortable",
  "compact",
];

export type DefaultSmartView = "inbox" | "today" | "upcoming" | "all";
export const DEFAULT_SMART_VIEW: DefaultSmartView = "today";
export const DEFAULT_SMART_VIEWS: readonly DefaultSmartView[] = [
  "today",
  "inbox",
  "upcoming",
  "all",
];

export const AVATAR_COLORS: readonly string[] = [
  "#4F46E5",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#8B5CF6",
  "#EC4899",
  "#14B8A6",
];

export type WorkspaceRole = "admin" | "member";
export type TaskStatus = "todo" | "in_progress" | "done";

export type BoardGrouping = "status" | "priority" | "assignee" | "custom";
export const BOARD_COLORS = ["primary", "success", "warning", "destructive", "muted"] as const;
export type BoardColor = typeof BOARD_COLORS[number];
export interface BoardColumnDto {
  id: string;
  name: string;
  color: BoardColor;
}
export interface BoardLayout {
  columns: BoardColumnDto[];
  cards: { taskId: string; columnId: string | null }[];
}
export type BoardColumnRequest =
  | { id?: string; name: string; color: BoardColor; index: number }
  | { id: string; remove: true };
export type BoardMoveRequest =
  | { taskId: string; columnId: string | null; orderedTaskIds: string[] }
  | { taskId: string; remove: true };
export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";
export type RecurrenceRule = "none" | "daily" | "weekly" | "monthly" | "yearly"
  | "weekdays" | "weekly_days" | "month_end" | "last_weekday" | "first_monday";
export type SmartView = "inbox" | "today" | "upcoming" | "all" | "completed" | "archived";
export type NotificationType = "reminder_due" | "task_assigned" | "task_comment";

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, string[]>;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}

export interface ListResponse<T> {
  items: T[];
}

export interface HealthResponse {
  status: "ok";
  timestamp: string;
  version: string;
}

// ============================================================================
// Auth & Users
// ============================================================================

export interface UserDto {
  id: string;
  email: string;
  username?: string | null;
  displayName: string;
  avatarColor: string;
  locale: AppLocale;
  themeMode: ThemeMode;
  themePalette: ThemePalette;
  liquidGlassEnabled: boolean;
  taskDetailsPlacement: TaskDetailsPlacement;
  taskDetailsWidth: TaskDetailsWidth;
  listDensity: ListDensity;
  defaultView: DefaultSmartView;
  createdAt: string;
}

export type McpScope = "tasks:read" | "tasks:create" | "tasks:update" | "tasks:complete";

export interface McpGrant {
  workspaceId: string;
  scopes: McpScope[];
  consent: boolean;
}

export interface CreateMcpTokenRequest extends McpGrant {
  name: string;
  days: number;
}

export interface McpOAuthPreview {
  userId: string;
  ticket: string;
  clientName: string;
  redirectUri: string;
  refreshEnabled: boolean;
  scopes: McpScope[];
}

export type McpOAuthDecision =
  | { ticket: string; approve: false }
  | ({ ticket: string; approve: true } & McpGrant);

export interface McpTokenDto {
  id: string;
  name: string;
  workspaceId: string;
  scopes: McpScope[];
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  active: boolean;
}

export interface WorkspaceSummaryDto {
  id: string;
  name: string;
  /** Non-null only for workspace admins; null for members. */
  inviteCode: string | null;
  role: WorkspaceRole;
  memberCount: number;
  createdAt: string;
}

export interface AuthResponse {
  user: UserDto;
  workspaces: WorkspaceSummaryDto[];
  adminRole?: AdminRole;
  createdCount?: number;
  createLimit?: number;
  announcement?: string;
  popup?: string;
}

export interface AuthConfigResponse {
  registrationMode: "open" | "invite_only" | "disabled";
  reviewRequired?: boolean;
  allowReapply?: boolean;
  announcement?: string;
  maintenance?: boolean;
}

export const USERNAME_PATTERN = /^[a-zA-Z0-9_\u4e00-\u9fff-]{2,32}$/;

export interface RegisterRequest {
  reason?: string;
  email: string;
  username: string;
  password: string;
  displayName: string;
  /** When present, activate as a team member. Required in invite-only mode. */
  inviteCode?: string;
  /** Optional preferred locale; when omitted or null, backend resolves from Accept-Language (default "zh-CN"). */
  locale?: AppLocale | null;
}

export interface LoginRequest {
  /** Email address or username. */
  email: string;
  password: string;
}

export type AdminRole = "root" | "operator" | "auditor" | "none";

/** Limits use -1 for unlimited. Individual null values inherit the site setting. */
export interface SiteSettings {
  registrationMode: AuthConfigResponse["registrationMode"];
  reviewRequired: boolean;
  inviteExempt: boolean;
  allowReapply: boolean;
  allowInvitedRegistration: boolean;
  uploadsEnabled: boolean;
  maintenance: boolean;
  emailNotifications: boolean;
  createLimit: number;
  joinLimit: number;
  memberLimit: number;
  inviteDays: number;
  inviteUses: number;
  fileMb: number;
  userMb: number;
  teamMb: number;
  totalMb: number;
  warningPercent: number;
  loginNotice: string;
  banner: string;
  popup: string;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  avatarColor?: string;
  status: "pending" | "active" | "rejected" | "disabled";
  role: AdminRole;
  createdAt: string;
  lastLoginAt: string | null;
  reviewedAt: string | null;
  reason: string;
  rejection: string;
  invitedTeam: string | null;
  createLimit: number | null;
  userMb: number | null;
  bytes: number;
  hasCreatedContent: boolean;
}

export interface AdminTeam {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  disabled: boolean;
  memberLimit: number | null;
  teamMb: number | null;
  taskCount: number;
  bytes: number;
  memberIds: string[];
  inviteRevoked: boolean;
  inviteExpiresAt: string | null;
  inviteUses: number;
  inviteLimit: number;
  allowRegistration: boolean;
  inviteHistory: { userId: string; at: string }[];
  isEmptySoloTeam: boolean;
}

export interface AdminLogQuery {
  page: number;
  pageSize: number;
  snapshot?: string;
  category?: "settings" | "review" | "user" | "team" | "mail";
  actorId?: string;
  query?: string;
  actionCodes?: string[];
  detailTerms?: string[];
}

export interface AdminLogPage {
  items: AdminLogEntry[];
  total: number;
  matched: number;
  snapshot: string;
  actorIds?: string[] | null;
}

export interface AdminLogEntry {
  at: string;
  actorId: string;
  action: string;
  target: string;
  detail: string;
}

export interface AdminTrendPoint {
  date: string;
  users: number;
  tasks: number;
}

export interface AdminDiagnostics {
  version: string;
  schemaVersion: number;
  uptimeSeconds: number;
  databaseBytes: number;
  databaseWalBytes?: number;
  attachmentBytes: number;
  mailConfigured: boolean;
  lastBackupAt: string | null;
  healthy: boolean;
  generatedAt?: string;
  totalLogsCount?: number;
}

export interface AdminSnapshot {
  settings: SiteSettings;
  users: AdminUser[];
  teams: AdminTeam[];
  logs: AdminLogEntry[];
  trend: AdminTrendPoint[];
  diagnostics: AdminDiagnostics;
  smtp: AdminSmtp;
}

export interface AdminSmtp {
  host: string | null;
  port: number;
  from: string | null;
  user: string | null;
  passwordConfigured: boolean;
}

export interface AdminTestMailRequest {
  to: string;
}

export type UpdateChannel = "master" | "Dev";

export type UpdateCommand =
  | { action: "check" | "enable" | "disable" | "channel"; channel: UpdateChannel }
  | { action: "install"; channel: UpdateChannel; commit: string; sha256: string };

export type UpdateResult = "success" | "checkFailed" | "buildFailed" | "downloadFailed" | "verifyFailed"
  | "deployFailed" | "interrupted" | "notForward";

export interface AdminUpdatesStatus {
  currentVersion: string;
  online: boolean;
  queued: boolean;
  state: {
    channel: UpdateChannel;
    source: string | null;
    release: { publishedAt: number; size: number; sha256: string; notes: string } | null;
    progress?: {
      downloadedBytes: number;
      step: "stopping" | "backup" | "install" | "restart" | "health" | "confirmVersion" | null;
      recovery: "restored" | "failed" | null;
      accessDenied: boolean;
    } | null;
    phase: UpdateResult | "idle" | "checking" | "downloading" | "verifying" | "deploying" | "current" | "noRelease"
      | "available" | "changed" | "unknown" | "expired";
    current: string | null;
    latest: string | null;
    latestVersion: string | null;
    checkedAt: number | null;
    automatic: boolean;
    history: {
      at: number;
      commit: string | null;
      version: string | null;
      result: UpdateResult;
      checkError?: {
        code: "rateLimit" | "throttled" | "forbidden" | "unauthorized" | "timeout" | "network"
          | "unavailable" | "asset" | "metadata" | "unknown";
        limit: number | null;
        retryAt: number | null;
      } | null;
      automatic: boolean;
      channel: UpdateChannel | null;
    }[];
  } | null;
}

export interface AdminActions {
  settings: SiteSettings;
  smtp: {
    host: string;
    port: number;
    from: string;
    user?: string;
    password?: string;
  };
  review: { ids: string[]; approve: boolean; reason?: string };
  user: { id: string } & (
    | { action: "disable" | "enable" | "logout" | "reset" }
    | { action: "delete"; deleteTeamId?: string }
    | { action: "quota"; createLimit: number | null; userMb: number | null }
    | { action: "role"; role: Exclude<AdminRole, "root"> }
    | { action: "password"; password: string }
  );
  team: { id: string } & (
    | { action: "disable" | "enable" | "revoke" }
    | { action: "quota"; memberLimit: number | null; teamMb: number | null }
    | { action: "registration"; allowRegistration: boolean }
    | { action: "transfer"; ownerId: string }
    | { action: "rotate"; inviteDays: number; inviteUses: number }
  );
}

/**
 * Partial update for account-synced preferences.
 * At least one field must be provided; omitted fields remain unchanged.
 */
export interface UpdateUserPreferencesRequest {
  locale?: AppLocale;
  themeMode?: ThemeMode;
  themePalette?: ThemePalette;
  liquidGlassEnabled?: boolean;
  taskDetailsPlacement?: TaskDetailsPlacement;
  taskDetailsWidth?: TaskDetailsWidth;
  listDensity?: ListDensity;
  defaultView?: DefaultSmartView;
}

/**
 * Partial update for the authenticated user's profile.
 * At least one field must be provided; omitted fields remain unchanged.
 */
export interface UpdateProfileRequest {
  username?: string;
  displayName?: string;
  avatarColor?: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// ============================================================================
// Workspaces & Members
// ============================================================================

export interface CreateWorkspaceRequest {
  name: string;
}

export interface UpdateWorkspaceRequest {
  name: string;
}

export interface JoinWorkspaceRequest {
  inviteCode: string;
}

export interface InvitePreviewResponse {
  name: string;
  canRegister: boolean;
  reviewRequired: boolean;
  /** Only returned for an authenticated member. */
  memberWorkspaceId: string | null;
}

export interface RegenerateInviteCodeResponse {
  inviteCode: string;
}

export interface WorkspaceMemberDto {
  userId: string;
  email: string;
  displayName: string;
  avatarColor: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface UpdateMemberRoleRequest {
  role: WorkspaceRole;
}

// ============================================================================
// Projects & Tags
// ============================================================================

export interface ProjectDto {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  description: string | null;
  sortOrder: number;
  isArchived: boolean;
  openTaskCount: number;
  createdAt: string;
}

export interface CreateProjectRequest {
  name: string;
  color: string;
  description?: string | null;
}

export interface ReorderProjectsRequest {
  orderedProjectIds: string[];
}

export interface UpdateProjectRequest {
  name?: string;
  color?: string;
  description?: string | null;
  isArchived?: boolean;
  sortOrder?: number;
}

export interface TagDto {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface CreateTagRequest {
  name: string;
  color: string;
}

export interface UpdateTagRequest {
  name?: string;
  color?: string;
}

// ============================================================================
// Summary, Tasks & Subtasks
// ============================================================================

export interface WorkspaceSummaryCountsDto {
  inboxCount: number;
  todayCount: number;
  upcomingCount: number;
  allOpenCount: number;
  completedCount: number;
  overdueCount: number;
  unreadNotificationCount: number;
}

export interface SubtaskDto {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  position: number;
  createdAt: string;
}

export interface UploadPolicy {
  enabled: boolean;
  fileMb: number;
  limited: boolean;
  nearLimit: boolean;
  full: boolean;
}

export interface TaskAttachmentDto {
  id: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  canPreview: boolean;
}

export interface TaskAssigneeDto {
  userId: string;
  displayName: string;
  avatarColor: string;
  email: string;
}

export interface TaskSchedule {
  plannedStartAt?: string | null;
  plannedEndAt?: string | null;
  reminderOffsets?: number[];
  emailReminder?: boolean;
  recurrenceWeekdays?: number[];
  recurrenceTimeZone?: string | null;
  repeatFromCompletion?: boolean;
  recurrenceRemaining?: number | null;
}

export interface TaskDto extends TaskSchedule {
  nextRelativeReminderAt?: string | null;
  id: string;
  workspaceId: string;
  projectId: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  position: number;
  dueAt: string | null;
  remindAt: string | null;
  reminderSentAt: string | null;
  recurrenceRule: RecurrenceRule;
  recurrenceInterval: number;
  recurrenceEndAt: string | null;
  recurrenceSpawnedTaskId: string | null;
  assigneeId: string | null;
  assignee: TaskAssigneeDto | null;
  createdByUserId: string;
  completedAt: string | null;
  isArchived?: boolean;
  createdAt: string;
  updatedAt: string;
  tags: TagDto[];
  subtasks: SubtaskDto[];
}

export type TaskSortField = "priority" | "dueAt" | "createdAt" | "updatedAt" | "title";
export interface TaskSortRule {
  field: TaskSortField;
  direction: "asc" | "desc";
}

export interface TaskQueryParams {
  view?: SmartView;
  projectId?: string;
  tagId?: string;
  /** Member UUID, "me", or "unassigned" */
  assigneeId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  q?: string;
  /** Maximum number of matching tasks (1..100). Omit to return all matches. */
  limit?: number;
  /** Signed minutes EAST of UTC (e.g. +480 for UTC+8 = -new Date().getTimezoneOffset()). */
  tzOffsetMinutes?: number;
  /** Inclusive ISO 8601 deadline bound. */
  dueFrom?: string;
  /** Exclusive ISO 8601 deadline bound. */
  dueBefore?: string;
  /** When true, includes done tasks alongside open tasks (used by Kanban Board view). */
  includeCompleted?: boolean;
  includeArchived?: boolean;
}

export interface CreateTaskRequest extends TaskSchedule {
  subtaskTitles?: string[];
  title: string;
  description?: string;
  projectId?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueAt?: string | null;
  remindAt?: string | null;
  recurrenceRule?: RecurrenceRule;
  recurrenceInterval?: number;
  recurrenceEndAt?: string | null;
  assigneeId?: string | null;
  tagIds?: string[];
}

/**
 * Strict JSON PATCH semantics:
 * - Omitted key: field remains unchanged.
 * - Explicit `null` on a nullable key: clears the field.
 */
export interface UpdateTaskRequest extends TaskSchedule {
  /** Advance an open recurring task without completing or cloning it. */
  skipOccurrence?: boolean;
  title?: string;
  description?: string;
  projectId?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueAt?: string | null;
  remindAt?: string | null;
  recurrenceRule?: RecurrenceRule;
  recurrenceInterval?: number;
  recurrenceEndAt?: string | null;
  assigneeId?: string | null;
  tagIds?: string[];
}

export interface TaskMutationResponse {
  task: TaskDto;
  spawnedRecurringTask: TaskDto | null;
}

export interface ReorderTasksRequest {
  status: TaskStatus;
  orderedTaskIds: string[];
  movedTaskId?: string | null;
  hasTargetProjectId?: boolean;
  targetProjectId?: string | null;
}

export interface ReorderTasksResponse {
  items: TaskDto[];
  spawnedRecurringTask: TaskDto | null;
}

export interface SnoozeTaskRequest {
  /** Minutes to snooze from now (1..43200). */
  minutes: number;
}

export interface CreateSubtaskRequest {
  title: string;
}

export interface UpdateSubtaskRequest {
  title?: string;
  isCompleted?: boolean;
}

export interface ReorderSubtasksRequest {
  orderedSubtaskIds: string[];
}

// ============================================================================
// Notifications
// ============================================================================

export type PushScope = "personal" | "team";
export type PushPlatform = "telegram" | "feishu" | "wecom" | "dingtalk";
export type PushChannelPlatform = PushPlatform | "webhook";
export type PushEvent = "reminder" | "creation" | "statusChange" | "deletion" | "assignment" | "mention" | "comment";
export type PushMode = "private" | "brief" | "detail";

export interface PushAppInfo { platform: PushPlatform; revision: string }
export interface ConfigurePushApp {
  platform: PushPlatform;
  revision?: string;
  enabled: boolean;
  appId?: string;
  secret?: string;
  agentId?: string;
}
export interface PushChallengeDto {
  id: string;
  startUrl: string | null;
  expiresAt: string;
  bindingCode: string | null;
  botName: string | null;
}
export interface PersonalPushOverview { channels: PushChannelDto[]; platforms: PushPlatform[] }

export interface PushChannelDto extends Record<PushEvent, boolean> {
  destination: "direct" | "manual" | "group" | "rebind" | "webhook";
  id: string;
  platform: PushChannelPlatform;
  name: string;
  mode: PushMode;
  timeZone: string;
  /** First selected project for legacy clients, or null for all projects. */
  projectId: string | null;
  /** Full team selection. Null includes future projects. Empty arrays are invalid. */
  projectIds?: string[] | null;
  enabled: boolean;
}

export interface SavePushChannel extends Omit<PushChannelDto, "id" | "timeZone" | "destination"> {
  /** Personal only. Required to create or redirect a private destination. */
  binding?: { id: string; code?: string };
  id?: string;
  /** Legacy clients may send this value. The server always uses its local time zone. */
  timeZone?: string;
  /** Team only. Omit to keep the existing encrypted destination. */
  credentials?: { address: string; chatId?: string; secret?: string };
}

export interface PushLogDto {
  platform: PushChannelPlatform;
  channelId: string;
  channelName: string;
  kind: PushEvent | "test";
  createdAt: string;
  state: "pending" | "sent" | "failed" | "skipped";
  attempts: number;
  failure: "limited" | "network" | "rejected" | "credentials" | "blocked" | null;
}

export interface PushLogQuery {
  page: number;
  pageSize: number;
  channelId?: string;
  state?: PushLogDto["state"];
  kind?: PushLogDto["kind"];
}

export interface PushLogPage {
  items: PushLogDto[];
  total: number;
}

export interface NotificationDto {
  id: string;
  workspaceId: string;
  userId: string;
  taskId: string | null;
  type: NotificationType;
  title: string;
  message: string;
  actorDisplayName: string | null;
  taskTitle: string | null;
  hasDueAt: boolean | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationListResponse {
  items: NotificationDto[];
  unreadCount: number;
}
