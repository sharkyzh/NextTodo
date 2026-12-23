using System.Text.Json.Serialization;
using NextTodo.Application.Common;
using NextTodo.Domain;

namespace NextTodo.Application.Contracts;

public sealed record SiteSettings
{
    public required RegistrationMode RegistrationMode { get; init; }
    public required bool ReviewRequired { get; init; }
    public bool InviteExempt { get; init; }
    public bool AllowReapply { get; init; } = true;
    public bool AllowInvitedRegistration { get; init; } = true;
    public int CreateLimit { get; init; } = 3;
    public int JoinLimit { get; init; } = -1;
    public int MemberLimit { get; init; } = -1;
    public int InviteDays { get; init; } = -1;
    public int InviteUses { get; init; } = -1;
    public bool UploadsEnabled { get; init; } = true;
    public int FileMb { get; init; } = 10;
    public int UserMb { get; init; } = -1;
    public int TeamMb { get; init; } = -1;
    public int TotalMb { get; init; } = -1;
    public int WarningPercent { get; init; } = 80;
    public bool Maintenance { get; init; }
    public bool EmailNotifications { get; init; }
    public string LoginNotice { get; init; } = "";
    public string Banner { get; init; } = "";
    public string Popup { get; init; } = "";

    internal bool NeedsReview(bool invited) => ReviewRequired && !(invited && InviteExempt);

    public AuthConfigResponse PublicConfig()
    {
        var mode = RegistrationMode == RegistrationMode.InviteOnly && !AllowInvitedRegistration
            ? RegistrationMode.Disabled : RegistrationMode;
        return new(mode, NeedsReview(RegistrationMode == RegistrationMode.InviteOnly), AllowReapply, LoginNotice, Maintenance);
    }

    public static void ValidateLimit(int? value, bool positive = false, int maximum = 1_000_000)
    {
        if (value < -1 || value > maximum || (positive && value == 0))
            throw UseCaseException.InvalidInput("INVALID_LIMIT", new("配额超出范围。", "Limit out of range."));
    }

    public void Validate()
    {
        ValidateLimit(CreateLimit);
        ValidateLimit(JoinLimit);
        ValidateLimit(MemberLimit, true);
        ValidateLimit(InviteDays, true, 3650);
        ValidateLimit(InviteUses, true);
        ValidateLimit(UserMb);
        ValidateLimit(TeamMb);
        ValidateLimit(TotalMb);
        if (!Enum.IsDefined(RegistrationMode) || FileMb is < 1 or > 10 || WarningPercent is < 1 or > 100
            || LoginNotice is null or { Length: > 2000 } || Banner is null or { Length: > 2000 }
            || Popup is null or { Length: > 2000 })
            throw UseCaseException.InvalidInput("INVALID_SETTINGS", BackendMessages.InvalidValue);
    }

    public void ApplyInvite(Workspace team, DateTime now, int? days = null, int? uses = null)
    {
        var lifetime = days ?? InviteDays;
        ValidateLimit(lifetime, true, 3650);
        ValidateLimit(uses, true);
        team.InviteExpiresAt = lifetime < 0 ? null : now.AddDays(lifetime);
        team.InviteLimit = uses ?? InviteUses;
        team.InviteRevoked = false;
        team.InviteUses = 0;
    }
}

public sealed record SiteDefaults(SiteSettings Settings, HashSet<Guid> Roots)
{
    public string Role(User user) => Roots.Contains(user.Id) ? "root" : user.AdminRole;
}

public sealed record AdminUserDto(Guid Id, string Email, string DisplayName, string AvatarColor, string Status,
    string Role, DateTime CreatedAt, DateTime? LastLoginAt, DateTime? ReviewedAt, string Reason, string Rejection,
    string? InvitedTeam, int? CreateLimit, int? UserMb, long Bytes, bool HasCreatedContent);

public sealed record AdminInviteUseDto(Guid UserId, DateTime At);

public sealed record AdminTeamDto(Guid Id, string Name, Guid OwnerId, DateTime CreatedAt, bool Disabled,
    int? MemberLimit, int? TeamMb, int TaskCount, long Bytes, IReadOnlyList<Guid> MemberIds, bool InviteRevoked,
    DateTime? InviteExpiresAt, int InviteUses, int InviteLimit, bool AllowRegistration,
    IReadOnlyList<AdminInviteUseDto> InviteHistory, bool IsEmptySoloTeam);

public sealed record AdminLogDto(DateTime At, Guid ActorId, string Action, string Target, string Detail);
public sealed record AdminLogQuery(int Page, int PageSize, string? Snapshot = null, string? Category = null,
    Guid? ActorId = null, string? Query = null, string[]? ActionCodes = null, string[]? DetailTerms = null);
public sealed record AdminLogPage(IReadOnlyList<AdminLogDto> Items, int Total, int Matched, string Snapshot,
    IReadOnlyList<Guid>? ActorIds);
public sealed record AdminTrendPointDto(string Date, int Users, int Tasks);

public sealed record AdminDiagnosticsDto(string Version, int SchemaVersion, long UptimeSeconds, long DatabaseBytes,
    long DatabaseWalBytes, long AttachmentBytes, bool MailConfigured, DateTime? LastBackupAt, bool Healthy,
    DateTime GeneratedAt, int TotalLogsCount);

public sealed record AdminSnapshotDto(SiteSettings Settings, IReadOnlyList<AdminUserDto> Users,
    IReadOnlyList<AdminTeamDto> Teams, IReadOnlyList<AdminLogDto> Logs, IReadOnlyList<AdminTrendPointDto> Trend,
    AdminDiagnosticsDto Diagnostics, AdminSmtpDto Smtp);

public sealed record AdminSmtpDto(string? Host, int Port, string? From, string? User, bool PasswordConfigured);
public sealed record AdminSmtpRequest(string? Host, int? Port, string? From, string? User, string? Password);

public sealed record AdminTestMailRequest(string To);
public sealed record ReviewRequest(Guid[] Ids, [property: JsonRequired] bool Approve, string? Reason);
public sealed record AdminUserRequest(
    Guid Id, string Action, int? CreateLimit, int? UserMb, string? Role, string? Password, Guid? DeleteTeamId = null);
public sealed record AdminTeamRequest(Guid Id, string Action, Guid? OwnerId, int? MemberLimit, int? TeamMb,
    int? InviteDays, int? InviteUses, bool? AllowRegistration);
public sealed record ResetRequest(string Email, string Code, string Password);
