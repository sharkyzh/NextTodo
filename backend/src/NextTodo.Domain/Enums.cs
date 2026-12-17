namespace NextTodo.Domain;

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
    Monthly,
    Yearly,
    Weekdays,
    WeeklyDays,
    MonthEnd,
    LastWeekday,
    FirstMonday
}

public enum SmartView
{
    Inbox,
    Today,
    Upcoming,
    All,
    Completed,
    Archived
}

public enum NotificationType
{
    ReminderDue,
    TaskAssigned,
    TaskComment
}
