using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Tasks;

internal static class TaskScheduling
{
    public static void Apply(TodoTask task, UpdateTaskRequest patch, DateTime now)
    {
        var oldDue = task.DueAt;
        if (patch.DueAt.HasValue) task.DueAt = patch.DueAt.Value?.UtcDateTime;
        if (patch.PlannedStartAt.HasValue) task.PlannedStartAt = patch.PlannedStartAt.Value?.UtcDateTime;
        if (patch.PlannedEndAt.HasValue) task.PlannedEndAt = patch.PlannedEndAt.Value?.UtcDateTime;
        if (patch.EmailReminder.HasValue) task.EmailReminder = patch.EmailReminder.Value;
        if (patch.RecurrenceRule.HasValue) task.RecurrenceRule = patch.RecurrenceRule.Value;
        if (patch.RecurrenceTimeZone.HasValue) task.RecurrenceTimeZone = patch.RecurrenceTimeZone.Value;
        if (patch.RepeatFromCompletion.HasValue) task.RepeatFromCompletion = patch.RepeatFromCompletion.Value;
        if (patch.RecurrenceRemaining.HasValue) task.RecurrenceRemaining = patch.RecurrenceRemaining.Value;
        if (patch.ReminderOffsets.HasValue && patch.ReminderOffsets.Value is null)
            throw UseCaseException.ValidationField("reminderOffsets", new("请提供提醒列表。", "Provide an array of reminder offsets."));
        if (patch.RecurrenceWeekdays.HasValue && patch.RecurrenceWeekdays.Value is null)
            throw UseCaseException.ValidationField("recurrenceWeekdays", new("请提供星期列表。", "Provide an array of weekdays."));

        int[] offsets = patch.ReminderOffsets.Value ??
            (task.DueAt is null ? [] : RecurrenceSchedule.Decode(task.ReminderOffsets));
        int[] days = patch.RecurrenceWeekdays.Value ??
            (task.RecurrenceRule == RecurrenceRule.WeeklyDays ? RecurrenceSchedule.Decode(task.RecurrenceWeekdays) : []);
        Validate(task, offsets, days, now, oldDue != task.DueAt);
    }

    public static void Validate(TodoTask task, int[] offsets, int[] days, DateTime now, bool dueChanged = true)
    {
        if ((task.PlannedStartAt is null) != (task.PlannedEndAt is null) || task.PlannedStartAt >= task.PlannedEndAt)
            throw UseCaseException.ValidationField("plannedEndAt",
                new("请同时填写计划起止时间，且结束时间须晚于开始时间。", "Set both planned times with the end after the start."));
        if (offsets.Length > 5 || offsets.Any(n => n is < 0 or > 525600) ||
            offsets.Distinct().Count() != offsets.Length || offsets.Length != 0 && task.DueAt is null)
            throw UseCaseException.ValidationField("reminderOffsets",
                new("请设置截止时间，并选择最多 5 个不同的提醒时间（提前 0 至 525600 分钟）。",
                    "Set a deadline and choose up to five distinct reminders, 0–525600 minutes before it."));
        if (days.Length > 7 || days.Any(n => n is < 0 or > 6) || days.Distinct().Count() != days.Length ||
            (days.Length > 0) != (task.RecurrenceRule == RecurrenceRule.WeeklyDays))
            throw UseCaseException.ValidationField("recurrenceWeekdays",
                new("指定星期重复时，请选择一至七个不同的星期。", "Choose 1–7 distinct days for the custom weekly rule only."));
        if (task.RecurrenceRemaining is < 1 or > 3650)
            throw UseCaseException.ValidationField("recurrenceRemaining",
                new("剩余次数应为 1 至 3650。", "Remaining occurrences must be between 1 and 3650."));
        if (task.RecurrenceTimeZone is { } zone && (zone.Length is 0 or > 128 || !TimeZoneInfo.TryFindSystemTimeZoneById(zone, out _)))
            throw UseCaseException.ValidationField("recurrenceTimeZone",
                new("请选择有效的时区。", "Select a valid time zone."));
        if (task.RecurrenceRule == RecurrenceRule.None)
        {
            task.RepeatFromCompletion = false;
            task.RecurrenceRemaining = null;
            task.RecurrenceTimeZone = null;
        }

        task.RecurrenceWeekdays = days.Length == 0 ? null : string.Join(',', days.Order());
        string? encoded = offsets.Length == 0 ? null : string.Join(',', offsets.OrderDescending());
        if (dueChanged || encoded != task.ReminderOffsets)
        {
            task.ReminderOffsets = encoded;
            task.NextRelativeReminderAt = RecurrenceSchedule.NextReminder(task, now);
        }
    }
}
