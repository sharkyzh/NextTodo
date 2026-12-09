namespace NextTodo.Application.Contracts;

public sealed record TaskAttachmentDto(Guid Id, string FileName, long SizeBytes, DateTime CreatedAt, bool CanPreview);
