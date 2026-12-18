using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Contracts;
using NextTodo.Application.Common;

namespace NextTodo.Api.Controllers;

[ApiController]
[Route("api/health")]
public sealed class HealthController(TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    [AllowAnonymous]
    public ActionResult<HealthResponse> Get()
    {
        return Ok(new HealthResponse("ok", timeProvider.GetUtcNow().UtcDateTime, AppVersion.Current));
    }
}
