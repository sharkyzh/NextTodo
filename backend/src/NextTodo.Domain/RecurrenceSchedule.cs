namespace NextTodo.Domain;

public static class RecurrenceSchedule
{
    public static (DateTime DueAt, DateTime? RemindAt, int Interval)? Next(TodoTask task, DateTime utcNow)
    {
        if (task.RecurrenceRule == RecurrenceRule.None || task.RecurrenceSpawnedTaskId is not null)
        {
            return null;
        }

        var interval = Math.Max(1, task.RecurrenceInterval);
        var nextDueAt = AdvanceDate(task.DueAt ?? utcNow, task.RecurrenceRule, interval);
        if (task.RecurrenceEndAt is not null && nextDueAt > task.RecurrenceEndAt.Value)
        {
            return null;
        }

        DateTime? nextRemindAt = null;
        if (task.RemindAt is not null)
        {
            nextRemindAt = task.DueAt is not null
                ? DateTime.SpecifyKind(nextDueAt + (task.RemindAt.Value - task.DueAt.Value), DateTimeKind.Utc)
                : AdvanceDate(task.RemindAt.Value, task.RecurrenceRule, interval);
        }

        return (nextDueAt, nextRemindAt, interval);
    }

    private static DateTime AdvanceDate(DateTime dateUtc, RecurrenceRule rule, int interval)
    {
        var normalized = dateUtc.Kind == DateTimeKind.Utc ? dateUtc : dateUtc.ToUniversalTime();
        var next = rule switch
        {
            RecurrenceRule.Daily => normalized.AddDays(interval),
            RecurrenceRule.Weekly => normalized.AddDays(7 * interval),
            RecurrenceRule.Monthly => normalized.AddMonths(interval),
            _ => normalized
        };
        return DateTime.SpecifyKind(next, DateTimeKind.Utc);
    }
}
