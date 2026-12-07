namespace NextTodo.Api.Infrastructure;

public static class TimeZoneHelper
{
    public const int MinOffsetMinutes = -840;
    public const int MaxOffsetMinutes = 840;

    public static int ClampOffsetMinutes(int? tzOffsetMinutes)
        => Math.Clamp(tzOffsetMinutes ?? 0, MinOffsetMinutes, MaxOffsetMinutes);

    /// <summary>
    /// Computes the UTC instant corresponding to the start of the user's local tomorrow (00:00:00 local).
    /// tzOffsetMinutes is signed minutes EAST of UTC (e.g. +480 for UTC+8).
    /// </summary>
    public static DateTime GetLocalTomorrowStartUtc(DateTime utcNow, int? tzOffsetMinutes)
    {
        var normalizedUtcNow = utcNow.Kind == DateTimeKind.Utc ? utcNow : utcNow.ToUniversalTime();
        var clampedMinutes = ClampOffsetMinutes(tzOffsetMinutes);
        var offset = TimeSpan.FromMinutes(clampedMinutes);

        var localNow = normalizedUtcNow + offset;
        var localTomorrowStart = localNow.Date.AddDays(1);
        return DateTime.SpecifyKind(localTomorrowStart - offset, DateTimeKind.Utc);
    }
}
