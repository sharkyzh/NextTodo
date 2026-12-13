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
        if (AdvanceDate(task.DueAt ?? utcNow, task.RecurrenceRule, interval) is not { } nextDueAt)
        {
            return null;
        }
        if (task.RecurrenceEndAt is not null && nextDueAt > task.RecurrenceEndAt.Value)
        {
            return null;
        }

        DateTime? nextRemindAt = null;
        if (task.RemindAt is { } reminder)
        {
            if (task.DueAt is { } due)
            {
                var offset = reminder - due;
                if (offset >= DateTime.MinValue - nextDueAt && offset <= DateTime.MaxValue - nextDueAt)
                {
                    nextRemindAt = nextDueAt + offset;
                }
            }
            else
            {
                nextRemindAt = AdvanceDate(reminder, task.RecurrenceRule, interval);
            }
        }

        return (nextDueAt, nextRemindAt, interval);
    }

    private static DateTime? AdvanceDate(DateTime dateUtc, RecurrenceRule rule, int interval)
    {
        var normalized = dateUtc.Kind == DateTimeKind.Utc ? dateUtc : dateUtc.ToUniversalTime();
        if (rule == RecurrenceRule.Monthly)
        {
            var monthsLeft = (DateTime.MaxValue.Year - normalized.Year) * 12 + 12 - normalized.Month;
            return interval <= monthsLeft ? normalized.AddMonths(interval) : null;
        }

        var days = rule == RecurrenceRule.Weekly ? 7L * interval : interval;
        return days <= (DateTime.MaxValue - normalized).Days ? normalized.AddDays(days) : null;
    }
}
