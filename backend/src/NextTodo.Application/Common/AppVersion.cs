using System.Reflection;

namespace NextTodo.Application.Common;

public static class AppVersion
{
    // The SDK appends the Git revision after '+' for deployment verification.
    public static string Current { get; } = typeof(AppVersion).Assembly
        .GetCustomAttribute<AssemblyInformationalVersionAttribute>()!.InformationalVersion.Split('+')[0];
}
