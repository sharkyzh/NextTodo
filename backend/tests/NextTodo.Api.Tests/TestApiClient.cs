using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using NextTodo.Api.Contracts;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;

namespace NextTodo.Api.Tests;

public sealed class TestApiClient
{
    public static readonly JsonSerializerOptions JsonOptions = CreateJsonOptions();

    public HttpClient Http { get; }
    private readonly bool _includeCsrfHeader;

    public TestApiClient(HttpClient http, bool includeCsrfHeader = true)
    {
        Http = http;
        _includeCsrfHeader = includeCsrfHeader;
    }

    public async Task<HttpResponseMessage> GetAsync(string url)
        => await Http.GetAsync(url);

    public async Task<HttpResponseMessage> PostJsonAsync<TBody>(string url, TBody body, bool? includeCsrf = null)
        => await SendJsonAsync(HttpMethod.Post, url, body, includeCsrf);

    public async Task<HttpResponseMessage> PostEmptyAsync(string url, bool? includeCsrf = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, url);
        ApplyCsrf(request, includeCsrf);
        return await Http.SendAsync(request);
    }

    public async Task<HttpResponseMessage> PatchRawJsonAsync(string url, string rawJson, bool? includeCsrf = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Patch, url)
        {
            Content = new StringContent(rawJson, Encoding.UTF8, "application/json")
        };
        ApplyCsrf(request, includeCsrf);
        return await Http.SendAsync(request);
    }

    public async Task<HttpResponseMessage> PatchJsonAsync<TBody>(string url, TBody body, bool? includeCsrf = null)
        => await SendJsonAsync(HttpMethod.Patch, url, body, includeCsrf);

    public async Task<HttpResponseMessage> PutJsonAsync<TBody>(string url, TBody body)
        => await SendJsonAsync(HttpMethod.Put, url, body, null);

    public async Task<HttpResponseMessage> DeleteAsync(string url, bool? includeCsrf = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, url);
        ApplyCsrf(request, includeCsrf);
        return await Http.SendAsync(request);
    }

    public async Task<AuthResponse> RegisterAsync(string email, string password, string displayName, string? username = null)
    {
        username ??= Guid.NewGuid().ToString("N");
        var response = await PostJsonAsync("/api/auth/register", new { email, username, password, displayName });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<AuthResponse>(JsonOptions))!;
    }

    public async Task<AuthResponse> LoginAsync(string email, string password)
    {
        var response = await PostJsonAsync("/api/auth/login", new { email, password });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<AuthResponse>(JsonOptions))!;
    }

    public static async Task<T> ReadJsonAsync<T>(HttpResponseMessage response)
    {
        if (!response.IsSuccessStatusCode)
        {
            var raw = await response.Content.ReadAsStringAsync();
            throw new Xunit.Sdk.XunitException($"Expected success status code, got {(int)response.StatusCode} ({response.StatusCode}): {raw}");
        }

        var payload = await response.Content.ReadFromJsonAsync<T>(JsonOptions);
        Assert.NotNull(payload);
        return payload;
    }

    public static async Task<ApiErrorResponse> ReadErrorAsync(HttpResponseMessage response)
    {
        var payload = await response.Content.ReadFromJsonAsync<ApiErrorResponse>(JsonOptions);
        Assert.NotNull(payload);
        return payload;
    }

    private async Task<HttpResponseMessage> SendJsonAsync<TBody>(
        HttpMethod method,
        string url,
        TBody body,
        bool? includeCsrf)
    {
        var json = JsonSerializer.Serialize(body, JsonOptions);
        using var request = new HttpRequestMessage(method, url)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };
        ApplyCsrf(request, includeCsrf);
        return await Http.SendAsync(request);
    }

    private void ApplyCsrf(HttpRequestMessage request, bool? includeCsrf)
    {
        if (includeCsrf ?? _includeCsrfHeader)
        {
            request.Headers.Add(CsrfHeaderMiddleware.HeaderName, CsrfHeaderMiddleware.ExpectedValue);
        }
    }

    private static JsonSerializerOptions CreateJsonOptions()
    {
        var opts = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DictionaryKeyPolicy = JsonNamingPolicy.CamelCase,
            PropertyNameCaseInsensitive = true
        };
        opts.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower, allowIntegerValues: false));
        opts.Converters.Add(new OptionalJsonConverterFactory());
        return opts;
    }
}
