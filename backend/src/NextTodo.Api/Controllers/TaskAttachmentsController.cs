using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Tasks;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tasks/{tid:guid}/attachments")]
public sealed class TaskAttachmentsController(AttachmentUseCases useCases) : ControllerBase
{
    private const int MaxRequestBytes = AttachmentUseCases.MaxFileBytes + 1_000_000;
    private static readonly BackendMessage InvalidForm = new("每次请求请选择一个文件。", "Select one file per request.");

    [HttpGet]
    public async Task<ActionResult<ListResponse<TaskAttachmentDto>>> List(Guid wid, Guid tid, CancellationToken ct)
        => Ok(await useCases.ListAsync(CurrentUser.RequireId(User), wid, tid, ct));

    [HttpPost]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes, ValueCountLimit = 1)]
    public async Task<ActionResult<TaskAttachmentDto>> Upload(Guid wid, Guid tid, CancellationToken ct)
    {
        var userId = CurrentUser.RequireId(User);
        await useCases.RequireUploadPermissionAsync(userId, wid, tid, ct);

        IFormCollection form;
        try
        {
            form = await Request.ReadFormAsync(ct);
        }
        catch (InvalidDataException)
        {
            throw UseCaseException.ValidationField("file", InvalidForm);
        }

        if (form.Files.Count != 1 || form.Files.GetFile("file") is not { } file)
        {
            throw UseCaseException.ValidationField("file", InvalidForm);
        }

        await using var content = file.OpenReadStream();
        var attachment = await useCases.UploadAsync(userId, wid, tid, file.FileName, file.Length, content, ct);
        return StatusCode(StatusCodes.Status201Created, attachment);
    }

    [HttpGet("{aid:guid}/download")]
    public async Task<IActionResult> Download(Guid wid, Guid tid, Guid aid, CancellationToken ct)
    {
        var content = await useCases.OpenAsync(CurrentUser.RequireId(User), wid, tid, aid, preview: false, ct);
        SetFileHeaders();
        return File(content.Stream, content.ContentType, content.FileName);
    }

    [HttpGet("{aid:guid}/preview")]
    public async Task<IActionResult> Preview(Guid wid, Guid tid, Guid aid, CancellationToken ct)
    {
        var content = await useCases.OpenAsync(CurrentUser.RequireId(User), wid, tid, aid, preview: true, ct);
        SetFileHeaders();
        Response.Headers.ContentSecurityPolicy = "sandbox; default-src 'none'";
        return File(content.Stream, content.ContentType);
    }

    [HttpDelete("{aid:guid}")]
    public async Task<IActionResult> Delete(Guid wid, Guid tid, Guid aid, CancellationToken ct)
    {
        await useCases.DeleteAsync(CurrentUser.RequireId(User), wid, tid, aid, ct);
        return NoContent();
    }

    private void SetFileHeaders()
    {
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
    }
}
