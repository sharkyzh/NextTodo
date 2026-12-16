namespace NextTodo.Domain;

public sealed class TaskAttachment
{
    public Guid Id { get; set; }
    public Guid TaskId { get; set; }
    public Guid? UploadedByUserId { get; set; }
    public string FileName { get; set; } = string.Empty;
    public string StoragePath { get; set; } = string.Empty;
    public long SizeBytes { get; set; }
    public string? PreviewContentType { get; set; }
    public DateTime CreatedAt { get; set; }
}
