namespace NextTodo.Domain;

public static class RecurrenceSchedule
{
    public static (DateTime DueAt, DateTime? RemindAt, int Interval)? Next(TodoTask task, DateTime utcNow)
    {
        if (task.RecurrenceRule == RecurrenceRule.None || task.RecurrenceSpawnedTaskId is not null || task.RecurrenceRemaining <= 1)
        {
            return null;
        }

        var interval = Math.Max(1, task.RecurrenceInterval);
        var anchor = task.RepeatFromCompletion ? utcNow : task.DueAt ?? task.PlannedStartAt ?? utcNow;
        if (AdvanceDate(anchor, task, interval) is not { } nextDueAt)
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
                nextRemindAt = AdvanceDate(reminder, task, interval);
            }
        }

        return (nextDueAt, nextRemindAt, interval);
    }

    public static int[] Decode(string? values)
        => string.IsNullOrEmpty(values) ? [] : values.Split(',').Select(int.Parse).ToArray();

    public static DateTime? NextReminder(TodoTask task, DateTime from)
    {
        if (task.DueAt is not { } due) return null;
        // Offsets are persisted in descending order. Never replay earlier reminders on an edit.
        foreach (var minutes in Decode(task.ReminderOffsets))
        {
            var offset = TimeSpan.FromMinutes(minutes);
            if (due - from >= offset) return due - offset;
        }
        return null;
    }

    private static DateTime? AdvanceDate(DateTime dateUtc, TodoTask task, int interval)
    {
        var zone = TimeZoneInfo.Utc;
        if (task.RecurrenceTimeZone is { } id && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var stored))
            zone = stored;
        var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(dateUtc, DateTimeKind.Utc), zone);
        try
        {
            var next = task.RecurrenceRule switch
            {
                RecurrenceRule.Daily => local.AddDays(interval),
                RecurrenceRule.Weekly => local.AddDays(7L * interval),
                RecurrenceRule.Monthly => local.AddMonths(interval),
                RecurrenceRule.Yearly => local.AddYears(interval),
                RecurrenceRule.Weekdays => AdvanceWeekdays(local, interval),
                RecurrenceRule.WeeklyDays => AdvanceToSelectedDay(local, interval, Decode(task.RecurrenceWeekdays)),
                RecurrenceRule.MonthEnd or RecurrenceRule.LastWeekday or RecurrenceRule.FirstMonday
                    => AdvanceMonthly(local, interval, task.RecurrenceRule),
                _ => throw new InvalidOperationException("Unexpected recurrence rule.")
            };
            // A local time inside a daylight-saving gap moves to the next valid minute.
            while (zone.IsInvalidTime(next)) next = next.AddMinutes(1);
            var result = TimeZoneInfo.ConvertTimeToUtc(next, zone);
            return result > dateUtc ? result : null;
        }
        catch (ArgumentOutOfRangeException)
        {
            // The last representable occurrence still completes successfully.
            return null;
        }
    }

    private static DateTime AdvanceWeekdays(DateTime date, int interval)
    {
        while (interval > 0)
        {
            date = date.AddDays(1);
            if (date.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)) interval--;
        }
        return date;
    }

    private static DateTime AdvanceToSelectedDay(DateTime date, int interval, int[] days)
    {
        // Weeks start on Monday. Finish this week's selected days before skipping weeks.
        var today = ((int)date.DayOfWeek + 6) % 7;
        var selected = days.Select(d => (d + 6) % 7).Order().ToArray();
        var target = selected.FirstOrDefault(d => d > today, selected[0] + 7 * interval);
        return date.AddDays(target - today);
    }

    private static DateTime AdvanceMonthly(DateTime date, int interval, RecurrenceRule rule)
    {
        var first = date.AddDays(1 - date.Day).AddMonths(interval);
        if (rule == RecurrenceRule.FirstMonday)
            return first.AddDays((8 - (int)first.DayOfWeek) % 7);
        var last = first.AddDays(DateTime.DaysInMonth(first.Year, first.Month) - 1);
        if (rule == RecurrenceRule.LastWeekday)
            while (last.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday) last = last.AddDays(-1);
        return last;
    }
}
