using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Mcp;
using NextTodo.Application.Common;
using NextTodo.Application.Workspaces;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Controllers;

public sealed record CreateMcpTokenRequest(string? Name, Guid WorkspaceId, string[]? Scopes, int Days, bool Consent);
public sealed record McpTokenDto(Guid Id, string Name, Guid WorkspaceId, string[] Scopes,
    DateTime CreatedAt, DateTime ExpiresAt, DateTime? LastUsedAt, DateTime? RevokedAt, bool Active);

[ApiController]
[Authorize]
[Route("api/mcp-tokens")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class McpTokensController(NextTodoDbContext db, WorkspaceAccessService access, TimeProvider clock) : ControllerBase
{
    [HttpGet]
    public async Task<McpTokenDto[]> List(CancellationToken ct)
    {
        var userId = CurrentUser.RequireId(User);
        var tokens = await db.Set<McpAccessToken>().AsNoTracking().Where(t => t.UserId == userId)
            .OrderByDescending(t => t.CreatedAt).ToListAsync(ct);
        return tokens.Select(ToDto).ToArray();
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateMcpTokenRequest request, CancellationToken ct)
    {
        var name = request.Name?.Trim();
        if (!request.Consent || name is not { Length: > 0 and <= 64 } || request.Days is < 1 or > 365
            || request.Scopes is not { } scopes || !McpScopes.Valid(scopes, McpScopes.All))
        {
            throw UseCaseException.InvalidInput("INVALID_MCP_GRANT",
                new("请确认外发授权，检查令牌名称、有效期和权限。", "Confirm data sharing and check the token name, lifetime and permissions."));
        }

        var userId = CurrentUser.RequireId(User);
        await access.RequireMembershipAsync(request.WorkspaceId, userId, ct);
        var secret = "ntm_" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        var now = clock.GetUtcNow().UtcDateTime;
        var token = new McpAccessToken
        {
            Id = Guid.NewGuid(), Name = name, UserId = userId, WorkspaceId = request.WorkspaceId,
            TokenVersion = CurrentUser.TokenVersion(User), Hash = McpAuthenticationHandler.Hash(secret),
            Scopes = string.Join(' ', scopes), CreatedAt = now, ExpiresAt = now.AddDays(request.Days)
        };
        db.Add(token);
        await db.SaveChangesAsync(ct);
        return StatusCode(StatusCodes.Status201Created, new { token = ToDto(token), secret });
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Revoke(Guid id, CancellationToken ct)
    {
        var userId = CurrentUser.RequireId(User);
        var now = clock.GetUtcNow().UtcDateTime;
        var count = await db.Set<McpAccessToken>().Where(t => t.Id == id && t.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAt, t => t.RevokedAt ?? now), ct);
        return count == 0 ? NotFound() : NoContent();
    }

    private McpTokenDto ToDto(McpAccessToken token) =>
        new(token.Id, token.Name, token.WorkspaceId, token.Scopes.Split(' '), token.CreatedAt,
            token.ExpiresAt, token.LastUsedAt, token.RevokedAt, token.RevokedAt is null
            && token.ExpiresAt > clock.GetUtcNow().UtcDateTime && token.TokenVersion == CurrentUser.TokenVersion(User));
}
