namespace NextTodo.Domain;

public sealed class SmtpConfiguration
{
    public int Id { get; set; } = 1;
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string From { get; set; } = "";
    public string? User { get; set; }
    public string? Password { get; set; }
}
