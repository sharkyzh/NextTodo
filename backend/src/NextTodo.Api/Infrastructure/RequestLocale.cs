using System.Globalization;
using System.Text.RegularExpressions;
using NextTodo.Application.Common;
using static NextTodo.Application.Common.LocaleHelper;

namespace NextTodo.Api.Infrastructure;

public static class RequestLocale
{
    private const int MaxAcceptLanguageLength = 16 * 1024;
    private static readonly Regex LanguageRangePattern = new(@"\A(?:\*|[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*)\z");
    private static readonly Regex QualityPattern = new(@"\A(?:0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)\z");

    public static string Resolve(HttpContext? httpContext)
    {
        if (httpContext is null)
        {
            return DefaultLocale;
        }

        var bestLocale = DefaultLocale;
        var bestQuality = 0d;
        var headerValues = httpContext.Request.Headers.AcceptLanguage;
        var remainingLength = MaxAcceptLanguageLength - Math.Max(0, headerValues.Count - 1);
        foreach (var headerValue in headerValues)
        {
            var header = headerValue.AsSpan();
            remainingLength -= header.Length;
            if (remainingLength < 0)
            {
                return DefaultLocale;
            }

            foreach (var range in header.Split(','))
            {
                var entry = header[range];
                var parameterStart = entry.IndexOf(';');
                var tag = (parameterStart < 0 ? entry : entry[..parameterStart]).Trim(" \t");
                if (!LanguageRangePattern.IsMatch(tag))
                {
                    continue;
                }

                var quality = 1d;
                if (parameterStart >= 0 && !TryParseQuality(entry[(parameterStart + 1)..], out quality))
                {
                    continue;
                }

                // Keep the first supported range at each quality.
                if (quality <= bestQuality)
                {
                    continue;
                }

                if (MatchesLanguage(tag, "zh"))
                {
                    bestLocale = DefaultLocale;
                }
                else if (MatchesLanguage(tag, "en"))
                {
                    bestLocale = EnglishLocale;
                }
                else
                {
                    continue;
                }

                bestQuality = quality;
            }
        }

        return bestLocale;
    }

    private static bool TryParseQuality(ReadOnlySpan<char> parameter, out double quality)
    {
        quality = 0d;
        parameter = parameter.Trim(" \t");
        return parameter.StartsWith("q=", StringComparison.OrdinalIgnoreCase)
            && QualityPattern.IsMatch(parameter[2..])
            && double.TryParse(parameter[2..], NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out quality);
    }

    private static bool MatchesLanguage(ReadOnlySpan<char> tag, ReadOnlySpan<char> language)
        => tag.StartsWith(language, StringComparison.OrdinalIgnoreCase)
            && (tag.Length == language.Length || tag[language.Length] is '-' or '_');
}

internal static class HttpMessages
{
    public static readonly BackendMessage BadRequest = new("请求无效。", "Invalid HTTP request.");
    public static readonly BackendMessage InvalidJson = new("JSON 请求体格式错误或内容无效。", "Malformed or invalid JSON payload.");
    public static readonly BackendMessage UnexpectedError = new("发生意外错误。", "An unexpected error occurred.");
    public static readonly BackendMessage NotFound = new("未找到请求的资源。", "The requested resource was not found.");
    public static readonly BackendMessage MethodNotAllowed = new("此接口不支持该 HTTP 方法。", "HTTP method is not allowed for this endpoint.");
    public static readonly BackendMessage UnsupportedMediaType = new("不支持此 Content-Type 请求头。", "Unsupported Content-Type header.");

    public static BackendMessage MissingCsrfHeader(string header, string expectedValue)
        => new($"缺少请求头 {header} 或其值无效，应为 {expectedValue}。",
            $"Missing or invalid '{header}' header. Expected '{expectedValue}'.");

    public static BackendMessage HttpError(int statusCode)
        => new($"请求失败，状态码为 {statusCode}。", $"Request failed with status code {statusCode}.");
}
