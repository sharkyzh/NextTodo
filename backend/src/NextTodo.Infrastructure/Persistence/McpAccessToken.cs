using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

public sealed class McpAccessToken
{
    public Guid Id { get; init; }
    public Guid UserId { get; init; }
    public Guid WorkspaceId { get; init; }
    public int TokenVersion { get; init; }
    public required string Name { get; init; }
    public required string Hash { get; init; }
    public required string Scopes { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime ExpiresAt { get; init; }
    public DateTime? LastUsedAt { get; set; }
    public DateTime? RevokedAt { get; set; }

    internal static void Configure(ModelBuilder model)
    {
        var tokens = model.Entity<McpAccessToken>();
        tokens.ToTable("McpAccessTokens");
        tokens.HasIndex(t => t.Hash).IsUnique();
        tokens.HasIndex(t => t.UserId);
        tokens.HasOne<WorkspaceMember>().WithMany()
            .HasForeignKey(t => new { t.WorkspaceId, t.UserId }).OnDelete(DeleteBehavior.Cascade);

        var requests = model.Entity<McpCreateRequest>();
        requests.ToTable("McpCreateRequests");
        requests.HasKey(r => new { r.TokenId, r.RequestId });
        requests.HasOne<McpAccessToken>().WithMany().HasForeignKey(r => r.TokenId).OnDelete(DeleteBehavior.Cascade);
    }

    internal const string SchemaSql = """
        CREATE TABLE IF NOT EXISTS McpAccessTokens (
            Id TEXT PRIMARY KEY NOT NULL, UserId TEXT NOT NULL, WorkspaceId TEXT NOT NULL,
            TokenVersion INTEGER NOT NULL, Name TEXT NOT NULL, Hash TEXT NOT NULL, Scopes TEXT NOT NULL,
            CreatedAt TEXT NOT NULL, ExpiresAt TEXT NOT NULL, LastUsedAt TEXT, RevokedAt TEXT,
            FOREIGN KEY (WorkspaceId, UserId) REFERENCES WorkspaceMembers (WorkspaceId, UserId) ON DELETE CASCADE
        );
        CREATE UNIQUE INDEX IF NOT EXISTS IX_McpAccessTokens_Hash ON McpAccessTokens (Hash);
        CREATE INDEX IF NOT EXISTS IX_McpAccessTokens_UserId ON McpAccessTokens (UserId);
        CREATE INDEX IF NOT EXISTS IX_McpAccessTokens_WorkspaceId_UserId ON McpAccessTokens (WorkspaceId, UserId);
        CREATE TABLE IF NOT EXISTS McpCreateRequests (
            TokenId TEXT NOT NULL, RequestId TEXT NOT NULL, PRIMARY KEY (TokenId, RequestId),
            FOREIGN KEY (TokenId) REFERENCES McpAccessTokens (Id) ON DELETE CASCADE
        );
        """;
}

public sealed class McpCreateRequest
{
    public Guid TokenId { get; init; }
    public Guid RequestId { get; init; }
}
