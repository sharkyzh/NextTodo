import { API_BASE_PATH } from "@contracts/api";
import type {
  AuthConfigResponse,
  AdminUpdatesStatus,
  UpdateCommand,
  AuthResponse,
  ChangePasswordRequest,
  CreateMcpTokenRequest,
  McpOAuthDecision,
  McpOAuthPreview,
  McpTokenDto,
  CreateProjectRequest,
  CreateSubtaskRequest,
  CreateTagRequest,
  CreateTaskRequest,
  CreateWorkspaceRequest,
  HealthResponse,
  JoinWorkspaceRequest,
  ListResponse,
  LoginRequest,
  NotificationDto,
  NotificationListResponse,
  ProjectDto,
  PushChannelDto,
  PushLogDto,
  PushLogPage,
  PushLogQuery,
  PushScope,
  SavePushChannel,
  RegenerateInviteCodeResponse,
  InvitePreviewResponse,
  RegisterRequest,
  ReorderProjectsRequest,
  ReorderSubtasksRequest,
  ReorderTasksRequest,
  ReorderTasksResponse,
  SnoozeTaskRequest,
  SubtaskDto,
  TagDto,
  TaskAttachmentDto,
  UploadPolicy,
  TaskDto,
  TaskMutationResponse,
  TaskQueryParams,
  UpdateMemberRoleRequest,
  UpdateProfileRequest,
  UpdateProjectRequest,
  UpdateSubtaskRequest,
  UpdateTagRequest,
  UpdateTaskRequest,
  UpdateUserPreferencesRequest,
  UpdateWorkspaceRequest,
  UserDto,
  WorkspaceMemberDto,
  WorkspaceSummaryCountsDto,
  WorkspaceSummaryDto,
} from "@contracts/api";
import { apiRequest, getTzOffsetMinutes } from "./client";
import type { ConfigurePushApp, PersonalPushOverview, PushAppInfo, PushChallengeDto, PushPlatform } from "@contracts/api";
import type { AdminActions, AdminLogPage, AdminLogQuery, AdminSnapshot, AdminTestMailRequest } from "@contracts/api";

function taskAttachmentsPath(workspaceId: string, taskId: string) {
  return `/workspaces/${workspaceId}/tasks/${taskId}/attachments`;
}

export const api = {
  mcpOAuth: {
    preview: (request: string, signal: AbortSignal) =>
      apiRequest<McpOAuthPreview>("/mcp-oauth/preview", { method: "POST", body: { request }, signal }),
    decide: (body: McpOAuthDecision, signal: AbortSignal) =>
      apiRequest<{ redirectUri: string }>("/mcp-oauth/decision", { method: "POST", body, signal }),
  },
  mcpTokens: {
    list: (signal?: AbortSignal) => apiRequest<McpTokenDto[]>("/mcp-tokens", { signal }),
    create: (body: CreateMcpTokenRequest) =>
      apiRequest<{ token: McpTokenDto; secret: string }>("/mcp-tokens", { method: "POST", body }),
    revoke: (id: string) => apiRequest<void>(`/mcp-tokens/${id}`, { method: "DELETE" }),
  },
  admin: {
    pushApps: (signal: AbortSignal) => apiRequest<PushAppInfo[]>("/admin/push-apps", { signal }),
    testPushApp: (body: PushAppInfo) => apiRequest<void>("/admin/push-apps/test", { method: "POST", body }),
    configurePushApp: (body: ConfigurePushApp) => apiRequest<void>("/admin/push-apps", { method: "PUT", body }),
    load: (signal?: AbortSignal) => apiRequest<AdminSnapshot>("/admin", { signal }),
    logs: (body: AdminLogQuery, signal?: AbortSignal) =>
      apiRequest<AdminLogPage>("/admin/logs/search", { method: "POST", body, signal }),
    updates: (signal?: AbortSignal) => apiRequest<AdminUpdatesStatus>("/admin/updates", { signal }),
    submitUpdate: (body: UpdateCommand) =>
      apiRequest<void>("/admin/updates", { method: "POST", body }),
    save: <K extends keyof AdminActions>(action: K, body: AdminActions[K]) =>
      apiRequest<void>(`/admin/${action}`, { method: "POST", body }),
    testMail: (body: AdminTestMailRequest) =>
      apiRequest<void>("/admin/test-mail", { method: "POST", body }),
  },
  health: {
    check: () => apiRequest<HealthResponse>("/health", { skipAuthExpired: true }),
  },

  auth: {
    config: () =>
      apiRequest<AuthConfigResponse>("/auth/config", { skipAuthExpired: true }),
    reset: (body: { email: string; code: string; password: string }) =>
      apiRequest<void>("/auth/reset", { method: "POST", body, skipAuthExpired: true }),
    register: (body: RegisterRequest) =>
      apiRequest<AuthResponse | { pending: true }>("/auth/register", {
        method: "POST",
        body,
        skipAuthExpired: true,
      }),
    login: (body: LoginRequest) =>
      apiRequest<AuthResponse>("/auth/login", {
        method: "POST",
        body,
        skipAuthExpired: true,
      }),
    logout: () =>
      apiRequest<void>("/auth/logout", {
        method: "POST",
        skipAuthExpired: true,
      }),
    me: () =>
      apiRequest<AuthResponse>("/auth/me", {
        skipAuthExpired: true,
      }),
    updatePreferences: (
      body: UpdateUserPreferencesRequest,
      options?: { signal?: AbortSignal; skipAuthExpired?: boolean },
    ) =>
      apiRequest<UserDto>("/auth/me/preferences", {
        method: "PATCH",
        body,
        signal: options?.signal,
        skipAuthExpired: options?.skipAuthExpired,
      }),
    updateProfile: (
      body: UpdateProfileRequest,
      options?: { signal?: AbortSignal; skipAuthExpired?: boolean },
    ) =>
      apiRequest<UserDto>("/auth/me/profile", {
        method: "PATCH",
        body,
        signal: options?.signal,
        skipAuthExpired: options?.skipAuthExpired,
      }),
    changePassword: (
      body: ChangePasswordRequest,
      options?: { signal?: AbortSignal; skipAuthExpired?: boolean },
    ) =>
      apiRequest<void>("/auth/me/password", {
        method: "POST",
        body,
        signal: options?.signal,
        skipAuthExpired: options?.skipAuthExpired,
      }),
  },

  workspaces: {
    list: (signal?: AbortSignal) =>
      apiRequest<ListResponse<WorkspaceSummaryDto>>("/workspaces", { signal }),
    create: (body: CreateWorkspaceRequest) =>
      apiRequest<WorkspaceSummaryDto>("/workspaces", {
        method: "POST",
        body,
      }),
    update: (workspaceId: string, body: UpdateWorkspaceRequest) =>
      apiRequest<WorkspaceSummaryDto>(`/workspaces/${workspaceId}`, {
        method: "PATCH",
        body,
      }),
    previewInvite: (body: JoinWorkspaceRequest, signal?: AbortSignal) =>
      apiRequest<InvitePreviewResponse>("/workspaces/invite-preview", {
        method: "POST",
        body,
        signal,
      }),
    join: (body: JoinWorkspaceRequest) =>
      apiRequest<WorkspaceSummaryDto>("/workspaces/join", {
        method: "POST",
        body,
      }),
    regenerateInviteCode: (workspaceId: string) =>
      apiRequest<RegenerateInviteCodeResponse>(
        `/workspaces/${workspaceId}/invite-code/regenerate`,
        {
          method: "POST",
        },
      ),
  },

  members: {
    list: (workspaceId: string, signal?: AbortSignal) =>
      apiRequest<ListResponse<WorkspaceMemberDto>>(
        `/workspaces/${workspaceId}/members`,
        { signal },
      ),
    updateRole: (
      workspaceId: string,
      userId: string,
      body: UpdateMemberRoleRequest,
    ) =>
      apiRequest<WorkspaceMemberDto>(
        `/workspaces/${workspaceId}/members/${userId}`,
        {
          method: "PATCH",
          body,
        },
      ),
    remove: (workspaceId: string, userId: string) =>
      apiRequest<void>(`/workspaces/${workspaceId}/members/${userId}`, {
        method: "DELETE",
      }),
  },

  projects: {
    reorder: (workspaceId: string, body: ReorderProjectsRequest) =>
      apiRequest<ListResponse<ProjectDto>>(`/workspaces/${workspaceId}/projects/reorder`, {
        method: "POST",
        body,
      }),
    list: (workspaceId: string, signal?: AbortSignal) =>
      apiRequest<ListResponse<ProjectDto>>(
        `/workspaces/${workspaceId}/projects`,
        { signal },
      ),
    create: (workspaceId: string, body: CreateProjectRequest) =>
      apiRequest<ProjectDto>(`/workspaces/${workspaceId}/projects`, {
        method: "POST",
        body,
      }),
    update: (
      workspaceId: string,
      projectId: string,
      body: UpdateProjectRequest,
    ) =>
      apiRequest<ProjectDto>(
        `/workspaces/${workspaceId}/projects/${projectId}`,
        {
          method: "PATCH",
          body,
        },
      ),
    delete: (workspaceId: string, projectId: string) =>
      apiRequest<void>(`/workspaces/${workspaceId}/projects/${projectId}`, {
        method: "DELETE",
      }),
  },

  tags: {
    list: (workspaceId: string, signal?: AbortSignal) =>
      apiRequest<ListResponse<TagDto>>(`/workspaces/${workspaceId}/tags`, {
        signal,
      }),
    create: (workspaceId: string, body: CreateTagRequest) =>
      apiRequest<TagDto>(`/workspaces/${workspaceId}/tags`, {
        method: "POST",
        body,
      }),
    update: (workspaceId: string, tagId: string, body: UpdateTagRequest) =>
      apiRequest<TagDto>(`/workspaces/${workspaceId}/tags/${tagId}`, {
        method: "PATCH",
        body,
      }),
    delete: (workspaceId: string, tagId: string) =>
      apiRequest<void>(`/workspaces/${workspaceId}/tags/${tagId}`, {
        method: "DELETE",
      }),
  },

  summary: {
    get: (
      workspaceId: string,
      tzOffsetMinutes = getTzOffsetMinutes(),
      signal?: AbortSignal,
    ) =>
      apiRequest<WorkspaceSummaryCountsDto>(
        `/workspaces/${workspaceId}/summary`,
        {
          query: { tzOffsetMinutes },
          signal,
        },
      ),
  },

  tasks: {
    list: (
      workspaceId: string,
      params: TaskQueryParams = {},
      signal?: AbortSignal,
    ) =>
      apiRequest<ListResponse<TaskDto>>(`/workspaces/${workspaceId}/tasks`, {
        query: {
          view: params.view,
          projectId: params.projectId,
          tagId: params.tagId,
          assigneeId: params.assigneeId,
          status: params.status,
          priority: params.priority,
          q: params.q,
          limit: params.limit,
          tzOffsetMinutes: params.tzOffsetMinutes ?? getTzOffsetMinutes(),
          dueFrom: params.dueFrom,
          dueBefore: params.dueBefore,
          includeCompleted: params.includeCompleted ? "true" : undefined,
          includeArchived: params.includeArchived ? "true" : undefined,
        },
        signal,
      }),
    get: (workspaceId: string, taskId: string) =>
      apiRequest<TaskDto>(`/workspaces/${workspaceId}/tasks/${taskId}`),
    create: (workspaceId: string, body: CreateTaskRequest) =>
      apiRequest<TaskDto>(`/workspaces/${workspaceId}/tasks`, {
        method: "POST",
        body,
      }),
    update: (workspaceId: string, taskId: string, patch: UpdateTaskRequest) =>
      apiRequest<TaskMutationResponse>(
        `/workspaces/${workspaceId}/tasks/${taskId}`,
        {
          method: "PATCH",
          body: patch,
        },
      ),
    reorder: (workspaceId: string, body: ReorderTasksRequest) =>
      apiRequest<ReorderTasksResponse>(
        `/workspaces/${workspaceId}/tasks/reorder`,
        {
          method: "POST",
          body,
        },
      ),
    archive: (workspaceId: string, taskId: string) =>
      apiRequest<TaskDto>(`/workspaces/${workspaceId}/tasks/${taskId}/archive`, {
        method: "POST",
      }),
    snooze: (workspaceId: string, taskId: string, body: SnoozeTaskRequest) =>
      apiRequest<TaskDto>(`/workspaces/${workspaceId}/tasks/${taskId}/snooze`, {
        method: "POST",
        body,
      }),
    delete: (workspaceId: string, taskId: string) =>
      apiRequest<void>(`/workspaces/${workspaceId}/tasks/${taskId}`, {
        method: "DELETE",
      }),
  },

  attachments: {
    list: (workspaceId: string, taskId: string, signal?: AbortSignal) =>
      apiRequest<ListResponse<TaskAttachmentDto> & { upload?: UploadPolicy }>(taskAttachmentsPath(workspaceId, taskId), { signal }),
    upload: (workspaceId: string, taskId: string, file: File, signal?: AbortSignal) => {
      const body = new FormData();
      body.append("file", file);
      return apiRequest<TaskAttachmentDto>(taskAttachmentsPath(workspaceId, taskId), { method: "POST", body, signal });
    },
    download: (workspaceId: string, taskId: string, attachmentId: string, signal?: AbortSignal) =>
      apiRequest(`${taskAttachmentsPath(workspaceId, taskId)}/${attachmentId}/download`, { responseType: "blob", signal }),
    previewUrl: (workspaceId: string, taskId: string, attachmentId: string) =>
      `${API_BASE_PATH}${taskAttachmentsPath(workspaceId, taskId)}/${attachmentId}/preview`,
    delete: (workspaceId: string, taskId: string, attachmentId: string, signal?: AbortSignal) =>
      apiRequest<void>(`${taskAttachmentsPath(workspaceId, taskId)}/${attachmentId}`, { method: "DELETE", signal }),
  },

  subtasks: {
    create: (workspaceId: string, taskId: string, body: CreateSubtaskRequest) =>
      apiRequest<SubtaskDto>(
        `/workspaces/${workspaceId}/tasks/${taskId}/subtasks`,
        {
          method: "POST",
          body,
        },
      ),
    update: (
      workspaceId: string,
      taskId: string,
      subtaskId: string,
      body: UpdateSubtaskRequest,
    ) =>
      apiRequest<SubtaskDto>(
        `/workspaces/${workspaceId}/tasks/${taskId}/subtasks/${subtaskId}`,
        {
          method: "PATCH",
          body,
        },
      ),
    reorder: (
      workspaceId: string,
      taskId: string,
      body: ReorderSubtasksRequest,
    ) =>
      apiRequest<ListResponse<SubtaskDto>>(
        `/workspaces/${workspaceId}/tasks/${taskId}/subtasks/reorder`,
        {
          method: "POST",
          body,
        },
      ),
    delete: (workspaceId: string, taskId: string, subtaskId: string) =>
      apiRequest<void>(
        `/workspaces/${workspaceId}/tasks/${taskId}/subtasks/${subtaskId}`,
        {
          method: "DELETE",
        },
      ),
  },

  personalPush: (wid: string) => {
    const base = `/workspaces/${wid}/push/personal`;
    return {
      overview: (signal: AbortSignal) => apiRequest<PersonalPushOverview>(`${base}/overview`, { signal }),
      start: (platform: PushPlatform, recipient: string | undefined, signal: AbortSignal) =>
        apiRequest<PushChallengeDto>(`${base}/bindings`, { method: "POST", body: { platform, recipient }, signal }),
      check: (id: string, signal: AbortSignal) =>
        apiRequest<boolean>(`${base}/bindings/telegram`, { method: "POST", body: { id }, signal }),
    };
  },
  push: (wid: string, scope: PushScope) => {
    const base = `/workspaces/${wid}/push/${scope}`;
    return {
      list: (signal: AbortSignal) => apiRequest<PushChannelDto[]>(base, { signal }),
      save: (body: SavePushChannel) => apiRequest<PushChannelDto>(base, { method: "PUT", body }),
      remove: (id: string) => apiRequest<void>(`${base}/${id}`, { method: "DELETE" }),
      test: (id: string) => apiRequest<PushLogDto>(`${base}/${id}/test`, { method: "POST" }),
      history: (body: PushLogQuery, signal: AbortSignal) =>
        apiRequest<PushLogPage>(`${base}/history/search`, { method: "POST", body, signal }),
    };
  },

  notifications: {
    list: (
      workspaceId: string,
      unreadOnly?: boolean,
      signal?: AbortSignal,
    ) =>
      apiRequest<NotificationListResponse>(
        `/workspaces/${workspaceId}/notifications`,
        {
          query: unreadOnly ? { unreadOnly: "true" } : undefined,
          signal,
        },
      ),
    markRead: (workspaceId: string, notificationId: string) =>
      apiRequest<NotificationDto>(
        `/workspaces/${workspaceId}/notifications/${notificationId}/read`,
        {
          method: "POST",
        },
      ),
    markAllRead: (workspaceId: string) =>
      apiRequest<void>(`/workspaces/${workspaceId}/notifications/read-all`, {
        method: "POST",
      }),
    clearRead: (workspaceId: string) =>
      apiRequest<void>(`/workspaces/${workspaceId}/notifications/read`, {
        method: "DELETE",
      }),
  },
};
