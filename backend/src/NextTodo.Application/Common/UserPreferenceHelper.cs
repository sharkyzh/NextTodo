namespace NextTodo.Application.Common;

public static class UserPreferenceHelper
{
    public static bool TryNormalizeStrictThemeMode(string? raw, out string value)
        => TryNormalize(raw is "system" or "light" or "dark" ? raw : null, "system", out value);

    public static bool TryNormalizeStrictThemePalette(string? raw, out string value)
        => TryNormalize(raw is "indigo" or "teal" or "amber" or "rose" or "liquid-glass" ? raw : null, "indigo", out value);

    public static bool TryNormalizeStrictTaskDetailsPlacement(string? raw, out string value)
        => TryNormalize(raw is "center" or "right" ? raw : null, "center", out value);

    public static bool TryNormalizeStrictTaskDetailsWidth(string? raw, out string value)
        => TryNormalize(raw is "standard" or "wide" ? raw : null, "wide", out value);

    public static bool TryNormalizeStrictListDensity(string? raw, out string value)
        => TryNormalize(raw is "comfortable" or "compact" ? raw : null, "comfortable", out value);

    public static bool TryNormalizeStrictDefaultView(string? raw, out string value)
        => TryNormalize(raw is "inbox" or "today" or "upcoming" or "all" ? raw : null, "today", out value);

    public static string NormalizeStoredThemeMode(string? raw)
    {
        TryNormalizeStrictThemeMode(raw, out var value);
        return value;
    }

    public static string NormalizeStoredThemePalette(string? raw)
    {
        TryNormalizeStrictThemePalette(raw, out var value);
        return value;
    }

    public static string NormalizeStoredTaskDetailsPlacement(string? raw)
    {
        TryNormalizeStrictTaskDetailsPlacement(raw, out var value);
        return value;
    }

    public static string NormalizeStoredTaskDetailsWidth(string? raw)
    {
        TryNormalizeStrictTaskDetailsWidth(raw, out var value);
        return value;
    }

    public static string NormalizeStoredListDensity(string? raw)
    {
        TryNormalizeStrictListDensity(raw, out var value);
        return value;
    }

    public static string NormalizeStoredDefaultView(string? raw)
    {
        TryNormalizeStrictDefaultView(raw, out var value);
        return value;
    }

    private static bool TryNormalize(string? validValue, string fallback, out string value)
    {
        value = validValue ?? fallback;
        return validValue is not null;
    }
}
