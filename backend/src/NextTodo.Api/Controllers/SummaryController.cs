using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Application.Workspaces;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/summary")]
public sealed class SummaryController(SummaryUseCases useCases) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<WorkspaceSummaryCountsDto>> Get(
        Guid wid,
        [FromQuery] int? tzOffsetMinutes,
        CancellationToken cancellationToken)
        => Ok(await useCases.GetAsync(CurrentUser.RequireId(User), wid, tzOffsetMinutes, cancellationToken));
}
