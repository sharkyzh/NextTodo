namespace NextTodo.Application.Contracts;

public sealed record TaskAttachmentDto(Guid Id, string FileName, long SizeBytes, DateTime CreatedAt, bool CanPreview);

public sealed record UploadPolicy(bool Enabled, int FileMb, bool Limited, bool NearLimit, bool Full);
public sealed record AttachmentListResponse(IReadOnlyList<TaskAttachmentDto> Items, UploadPolicy Upload);
