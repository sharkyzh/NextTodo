namespace NextTodo.Api.Domain;

public enum WorkspaceRole
{
    Admin,
    Member
}

public enum TodoTaskStatus
{
    Todo,
    InProgress,
    Done
}

public enum TaskPriority
{
    None,
    Low,
    Medium,
    High,
    Urgent
}

public enum RecurrenceRule
{
    None,
    Daily,
    Weekly,
    Monthly
}

public enum SmartView
{
    Inbox,
    Today,
    Upcoming,
    All,
    Completed
}

public enum NotificationType
{
    ReminderDue,
    TaskAssigned
}
