using System.Globalization;
using System.Text.RegularExpressions;

namespace NextTodo.Api.Infrastructure;

public static class LocaleHelper
{
    public const string DefaultLocale = "zh-CN";
    public const string EnglishLocale = "en";

    private const int MaxAcceptLanguageLength = 16 * 1024;
    private static readonly Regex LanguageRangePattern = new(@"\A(?:\*|[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*)\z");
    private static readonly Regex QualityPattern = new(@"\A(?:0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)\z");

    public static IReadOnlyList<string> SupportedLocales { get; } = Array.AsReadOnly(
        new[] { DefaultLocale, EnglishLocale });

    public static bool TryNormalizeStrictLocale(string? raw, out string locale)
    {
        if (raw is DefaultLocale or EnglishLocale)
        {
            locale = raw;
            return true;
        }

        locale = DefaultLocale;
        return false;
    }

    public static string NormalizeStoredLocale(string? raw)
    {
        TryNormalizeStrictLocale(raw, out var locale);
        return locale;
    }

    public static string ResolveRequestLocale(HttpContext? httpContext)
    {
        if (httpContext is null)
        {
            return DefaultLocale;
        }

        var bestLocale = DefaultLocale;
        var bestQuality = 0d;
        var headerValues = httpContext.Request.Headers.AcceptLanguage;
        var remainingLength = MaxAcceptLanguageLength - Math.Max(0, headerValues.Count - 1);
        foreach (var headerValue in headerValues)
        {
            var header = headerValue.AsSpan();
            remainingLength -= header.Length;
            if (remainingLength < 0)
            {
                return DefaultLocale;
            }

            foreach (var range in header.Split(','))
            {
                var entry = header[range];
                var parameterStart = entry.IndexOf(';');
                var tag = (parameterStart < 0 ? entry : entry[..parameterStart]).Trim(" \t");
                if (!LanguageRangePattern.IsMatch(tag))
                {
                    continue;
                }

                var quality = 1d;
                if (parameterStart >= 0 && !TryParseQuality(entry[(parameterStart + 1)..], out quality))
                {
                    continue;
                }

                // Keep the first supported range at each quality.
                if (quality <= bestQuality)
                {
                    continue;
                }

                if (MatchesLanguage(tag, "zh"))
                {
                    bestLocale = DefaultLocale;
                }
                else if (MatchesLanguage(tag, "en"))
                {
                    bestLocale = EnglishLocale;
                }
                else
                {
                    continue;
                }

                bestQuality = quality;
            }
        }

        return bestLocale;
    }

    private static bool TryParseQuality(ReadOnlySpan<char> parameter, out double quality)
    {
        quality = 0d;
        parameter = parameter.Trim(" \t");
        return parameter.StartsWith("q=", StringComparison.OrdinalIgnoreCase)
            && QualityPattern.IsMatch(parameter[2..])
            && double.TryParse(parameter[2..], NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out quality);
    }

    private static bool MatchesLanguage(ReadOnlySpan<char> tag, ReadOnlySpan<char> language)
        => tag.StartsWith(language, StringComparison.OrdinalIgnoreCase)
            && (tag.Length == language.Length || tag[language.Length] is '-' or '_');
}

public sealed record BackendMessage(string Chinese, string English)
{
    public string In(string locale) => locale == LocaleHelper.EnglishLocale ? English : Chinese;
}

public static class BackendMessages
{
    internal const int MaxNotificationTitleLength = 200;
    internal const int MaxNotificationMessageLength = 1000;

    public static readonly BackendMessage AuthenticationRequired = new("请先登录。", "Authentication required.");
    public static readonly BackendMessage PermissionDenied = new("你没有权限执行此操作。", "You do not have permission to perform this action.");
    public static readonly BackendMessage ValidationFailed = new("一个或多个字段未通过验证。", "One or more validation errors occurred.");
    public static readonly BackendMessage InvalidValue = new("输入值无效。", "Invalid value.");
    public static readonly BackendMessage InvalidLocale = new("语言必须为 zh-CN 或 en。", "Locale must be zh-CN or en.");
    public static readonly BackendMessage BadRequest = new("请求无效。", "Invalid HTTP request.");
    public static readonly BackendMessage InvalidJson = new("JSON 请求体格式错误或内容无效。", "Malformed or invalid JSON payload.");
    public static readonly BackendMessage UnexpectedError = new("发生意外错误。", "An unexpected error occurred.");
    public static readonly BackendMessage NotFound = new("未找到请求的资源。", "The requested resource was not found.");
    public static readonly BackendMessage MethodNotAllowed = new("此接口不支持该 HTTP 方法。", "HTTP method is not allowed for this endpoint.");
    public static readonly BackendMessage UnsupportedMediaType = new("不支持此 Content-Type 请求头。", "Unsupported Content-Type header.");

    public static readonly BackendMessage InvalidEmail = new("请输入有效的邮箱地址。", "A valid email address is required.");
    public static readonly BackendMessage InvalidPasswordLength = new("密码长度必须为 8 至 128 个字符。", "Password must be between 8 and 128 characters.");
    public static readonly BackendMessage InvalidDisplayName = new("请输入显示名称，最多 100 个字符。", "Display name is required and must be at most 100 characters.");
    public static readonly BackendMessage EmailAlreadyExists = new("此邮箱已注册。", "An account with this email already exists.");
    public static readonly BackendMessage InvalidCredentials = new("邮箱或密码不正确。", "Invalid email or password.");

    public static readonly BackendMessage AtLeastOnePreferenceRequired = new("请至少提供一项偏好设置。", "At least one preference is required.");
    public static readonly BackendMessage InvalidThemeMode = new("主题模式必须为 system、light 或 dark。", "Theme mode must be system, light, or dark.");
    public static readonly BackendMessage InvalidThemePalette = new("主题配色必须为 indigo、teal、amber 或 rose。", "Theme palette must be indigo, teal, amber, or rose.");
    public static readonly BackendMessage InvalidTaskDetailsPlacement = new("任务详情位置必须为 center 或 right。", "Task details placement must be center or right.");
    public static readonly BackendMessage InvalidTaskDetailsWidth = new("任务详情宽度必须为 standard 或 wide。", "Task details width must be standard or wide.");
    public static readonly BackendMessage InvalidListDensity = new("列表密度必须为 comfortable 或 compact。", "List density must be comfortable or compact.");
    public static readonly BackendMessage InvalidDefaultView = new("默认视图必须为 inbox、today、upcoming 或 all。", "Default view must be inbox, today, upcoming, or all.");
    public static readonly BackendMessage AtLeastOneProfileFieldRequired = new("请至少提供一项个人资料。", "At least one profile field is required.");
    public static readonly BackendMessage InvalidAvatarColor = new("头像颜色必须为 #RRGGBB 格式的十六进制颜色。", "Avatar color must be a hex color in #RRGGBB format.");
    public static readonly BackendMessage CurrentPasswordRequired = new("请输入当前密码。", "Current password is required.");
    public static readonly BackendMessage InvalidCurrentPassword = new("当前密码不正确。", "Current password is incorrect.");
    public static readonly BackendMessage NewPasswordMustDiffer = new("新密码必须与当前密码不同。", "New password must differ from the current password.");

    public static readonly BackendMessage WorkspaceNotFound = new("未找到工作区。", "Workspace not found.");
    public static readonly BackendMessage WorkspaceAccessDenied = new("你无权访问此工作区。", "You do not have access to this workspace.");
    public static readonly BackendMessage AdminRequired = new("此操作需要工作区管理员权限。", "Workspace admin permissions are required for this action.");
    public static readonly BackendMessage InvalidWorkspaceName = new("请输入工作区名称，最多 100 个字符。", "Workspace name is required and must be at most 100 characters.");
    public static readonly BackendMessage InviteCodeRequired = new("请输入邀请码。", "Invite code is required.");
    public static readonly BackendMessage InvalidInviteCode = new("工作区邀请码无效。", "Workspace invite code is invalid.");
    public static readonly BackendMessage RoleRequired = new("请选择成员角色。", "Role is required.");
    public static readonly BackendMessage MemberNotFound = new("未找到该工作区成员。", "Workspace member not found.");
    public static readonly BackendMessage CannotDemoteLastAdmin = new("无法更改工作区唯一管理员的角色。", "Cannot demote the last admin of a workspace.");
    public static readonly BackendMessage CannotRemoveLastAdmin = new("无法移除工作区唯一的管理员。", "Cannot remove the last admin of a workspace.");

    public static readonly BackendMessage ProjectNotFound = new("未找到项目。", "Project not found.");
    public static readonly BackendMessage ProjectNameRequired = new("请输入项目名称，最多 100 个字符。", "Project name is required and must be at most 100 characters.");
    public static readonly BackendMessage InvalidProjectNameLength = new("项目名称长度必须为 1 至 100 个字符。", "Project name must be between 1 and 100 characters.");
    public static readonly BackendMessage ProjectColorRequired = new("请输入有效的十六进制项目颜色（如 #4F46E5）。", "Project color is required and must be a valid hex color (e.g. #4F46E5).");
    public static readonly BackendMessage InvalidProjectColor = new("项目颜色必须是有效的十六进制颜色（如 #4F46E5）。", "Project color must be a valid hex color (e.g. #4F46E5).");
    public static readonly BackendMessage ProjectDescriptionTooLong = new("项目描述最多 500 个字符。", "Project description must be at most 500 characters.");
    public static readonly BackendMessage ProjectOutsideWorkspace = new("引用的项目不属于此工作区。", "Referenced project does not belong to this workspace.");
    public static readonly BackendMessage InvalidProjectReference = new("此工作区中不存在该项目。", "Project does not exist in this workspace.");

    public static readonly BackendMessage TagNotFound = new("未找到标签。", "Tag not found.");
    public static readonly BackendMessage TagNameRequired = new("请输入标签名称，最多 50 个字符。", "Tag name is required and must be at most 50 characters.");
    public static readonly BackendMessage InvalidTagNameLength = new("标签名称长度必须为 1 至 50 个字符。", "Tag name must be between 1 and 50 characters.");
    public static readonly BackendMessage TagColorRequired = new("请输入有效的十六进制标签颜色（如 #4F46E5）。", "Tag color is required and must be a valid hex color (e.g. #4F46E5).");
    public static readonly BackendMessage InvalidTagColor = new("标签颜色必须是有效的十六进制颜色（如 #4F46E5）。", "Tag color must be a valid hex color (e.g. #4F46E5).");
    public static readonly BackendMessage TagsOutsideWorkspace = new("一个或多个引用的标签不属于此工作区。", "One or more referenced tags do not belong to this workspace.");
    public static readonly BackendMessage InvalidTagReferences = new("此工作区中不存在一个或多个指定的标签。", "One or more tags do not exist in this workspace.");

    public static readonly BackendMessage TaskNotFound = new("未找到任务。", "Task not found.");
    public static readonly BackendMessage TaskTitleRequired = new("请输入任务标题，最多 200 个字符。", "Task title is required and must be at most 200 characters.");
    public static readonly BackendMessage InvalidTaskTitleLength = new("任务标题长度必须为 1 至 200 个字符。", "Task title must be between 1 and 200 characters.");
    public static readonly BackendMessage NullTaskDescription = new("任务描述不能为 null。", "Task description cannot be null.");
    public static readonly BackendMessage NullTagIds = new("标签 ID 列表不能为 null。", "tagIds cannot be null.");
    public static readonly BackendMessage TargetStatusRequired = new("请选择目标状态。", "Target status is required.");
    public static readonly BackendMessage TaskOrderRequired = new("请提供排序后的任务 ID 列表。", "orderedTaskIds is required.");
    public static readonly BackendMessage DuplicateTaskIds = new("排序后的任务 ID 列表不能包含重复项。", "orderedTaskIds must not contain duplicate task IDs.");
    public static readonly BackendMessage TasksOutsideWorkspace = new("一个或多个任务不属于此工作区。", "One or more tasks do not belong to this workspace.");
    public static readonly BackendMessage InvalidTaskReferences = new("一个或多个任务 ID 在此工作区中无效。", "One or more task IDs are invalid for this workspace.");
    public static readonly BackendMessage InvalidSnoozeDuration = new("稍后提醒的时长必须为 1 至 43200 分钟。", "Snooze duration must be between 1 and 43200 minutes.");
    public static readonly BackendMessage CannotDeleteTask = new("只有工作区管理员或任务创建者可以删除此任务。", "Only workspace admins or the task creator can delete this task.");
    public static readonly BackendMessage InvalidAssigneeFilter = new("assigneeId 必须是有效的 UUID、me 或 unassigned。", "assigneeId must be a valid UUID, 'me', or 'unassigned'.");
    public static readonly BackendMessage AssigneeOutsideWorkspace = new("指定的负责人不是此工作区的成员。", "Referenced assignee is not a member of this workspace.");
    public static readonly BackendMessage InvalidAssigneeReference = new("该用户不是此工作区的成员。", "User is not a member of this workspace.");

    public static readonly BackendMessage SubtaskNotFound = new("未找到子任务。", "Subtask not found.");
    public static readonly BackendMessage SubtaskTitleRequired = new("请输入子任务标题，最多 200 个字符。", "Subtask title is required and must be at most 200 characters.");
    public static readonly BackendMessage InvalidSubtaskTitleLength = new("子任务标题长度必须为 1 至 200 个字符。", "Subtask title must be between 1 and 200 characters.");
    public static readonly BackendMessage SubtaskOrderRequired = new("请提供排序后的子任务 ID 列表。", "orderedSubtaskIds is required.");
    public static readonly BackendMessage DuplicateSubtaskIds = new("排序后的子任务 ID 列表不能包含重复项。", "orderedSubtaskIds must not contain duplicate IDs.");
    public static readonly BackendMessage SubtasksOutsideTask = new("一个或多个子任务不属于此任务。", "One or more subtasks do not belong to this task.");
    public static readonly BackendMessage InvalidSubtaskReferences = new("一个或多个子任务 ID 在此任务中无效。", "One or more subtask IDs are invalid for this task.");
    public static readonly BackendMessage NotificationNotFound = new("未找到通知。", "Notification not found.");

    public static BackendMessage MissingCsrfHeader(string header, string expectedValue)
        => new($"缺少请求头 {header} 或其值无效，应为 {expectedValue}。",
            $"Missing or invalid '{header}' header. Expected '{expectedValue}'.");

    public static BackendMessage HttpError(int statusCode)
        => new($"请求失败，状态码为 {statusCode}。", $"Request failed with status code {statusCode}.");

    public static BackendMessage TagAlreadyExists(string name)
        => new($"此工作区已存在名为「{name}」的标签。", $"A tag named '{name}' already exists in this workspace.");

    public static BackendMessage TaskDescriptionTooLong(int maxLength)
        => new($"任务描述最多 {maxLength} 个字符。", $"Task description must be at most {maxLength} characters.");

    public static BackendMessage InvalidRecurrenceInterval(int maxInterval)
        => new($"重复间隔必须为 1 至 {maxInterval}。", $"Recurrence interval must be between 1 and {maxInterval}.");

    public static BackendMessage InvalidView(string value)
        => new($"视图「{value}」无效。", $"Invalid view '{value}'.");

    public static BackendMessage InvalidStatus(string value)
        => new($"状态「{value}」无效。", $"Invalid status '{value}'.");

    public static BackendMessage InvalidPriority(string value)
        => new($"优先级「{value}」无效。", $"Invalid priority '{value}'.");

    public static BackendMessage InvalidUuid(string field)
        => new($"{field} 必须是有效的 UUID。", $"{field} must be a valid UUID.");

    public static BackendMessage StarterWorkspaceName(string name)
        => new($"{name} 的工作区", $"{name}'s Workspace");

    public static readonly BackendMessage Teammate = new("团队成员", "A teammate");

    public static BackendMessage TaskAssignedTitle(string actorName)
        => new($"{actorName} 给你指派了任务", $"{actorName} assigned you a task");

    public static BackendMessage ReminderTitle(string taskTitle)
        => new($"提醒：{taskTitle}", $"Reminder: {taskTitle}");

    public static BackendMessage ReminderMessage(string taskTitle, bool hasDueAt)
        => hasDueAt
            ? new($"任务「{taskTitle}」的提醒时间已到。", $"Reminder due for \"{taskTitle}\".")
            : new($"该查看任务「{taskTitle}」了。", $"Time to check \"{taskTitle}\".");

    public static string Truncate(string text, int maxLength, string suffix = "")
    {
        if (text.Length <= maxLength)
        {
            return text;
        }

        var cutLength = maxLength - suffix.Length;
        if (cutLength > 0 && char.IsHighSurrogate(text[cutLength - 1]))
        {
            cutLength--;
        }

        return string.Concat(text.AsSpan(0, cutLength), suffix);
    }
}
