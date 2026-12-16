namespace NextTodo.Domain;

public sealed class SiteConfiguration
{
    public int Id { get; set; } = 1;
    public string Json { get; set; } = "";
}

public sealed class AdminEvent
{
    public long Id { get; set; }
    public DateTime At { get; set; }
    public Guid ActorId { get; set; }
    public string Action { get; set; } = "";
    public string Target { get; set; } = "";
    public string Detail { get; set; } = "";
}

public sealed class InviteUse
{
    public long Id { get; set; }
    public DateTime At { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid UserId { get; set; }
}
