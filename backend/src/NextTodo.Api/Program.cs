using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<JwtOptions>(builder.Configuration.GetSection(JwtOptions.SectionName));
builder.Services.Configure<ReminderOptions>(builder.Configuration.GetSection(ReminderOptions.SectionName));
builder.Services.TryAddSingleton(TimeProvider.System);
builder.Services.AddHttpContextAccessor();

builder.Services.AddSingleton<SqliteForeignKeyInterceptor>();
builder.Services.AddDbContext<NextTodoDbContext>((sp, options) =>
{
    var config = sp.GetRequiredService<IConfiguration>();
    var env = sp.GetRequiredService<IHostEnvironment>();
    var connectionString = DatabaseInitializer.ResolveConnectionString(
        config.GetConnectionString("Default"),
        env.ContentRootPath);
    options.UseSqlite(connectionString);
    options.AddInterceptors(sp.GetRequiredService<SqliteForeignKeyInterceptor>());
});

builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
builder.Services.AddSingleton<JwtTokenService>();
builder.Services.AddSingleton<AuthCookieService>();
builder.Services.AddScoped<WorkspaceAccessService>();
builder.Services.AddScoped<InviteCodeGenerator>();
builder.Services.AddScoped<RecurrenceService>();
builder.Services.AddScoped<DemoDataSeeder>();
builder.Services.AddScoped<IReminderScanner, ReminderScanner>();
builder.Services.AddHostedService<ReminderScannerService>();

builder.Services.AddCors();
builder.Services.AddOptions<CorsOptions>()
    .Configure<IConfiguration>((options, config) =>
    {
        var allowedOrigins = config.GetSection("Cors:AllowedOrigins").Get<string[]>();
        if (allowedOrigins is null || allowedOrigins.Length == 0)
        {
            allowedOrigins = ["http://localhost:5173"];
        }

        options.AddPolicy("NextTodoCors", policy =>
        {
            policy.WithOrigins(allowedOrigins)
                .AllowAnyHeader()
                .AllowAnyMethod()
                .AllowCredentials();
        });
    });

builder.Services
    .AddControllers(options =>
    {
        options.SuppressImplicitRequiredAttributeForNonNullableReferenceTypes = true;
    })
    .AddJsonOptions(options =>
    {
        ConfigureJsonSerializer(options.JsonSerializerOptions);
    });

builder.Services.Configure<ApiBehaviorOptions>(options =>
{
    // Let the API status-code handler format bodyless MVC client errors such as 415.
    options.SuppressMapClientErrors = true;
    options.InvalidModelStateResponseFactory = context =>
    {
        var locale = LocaleHelper.ResolveRequestLocale(context.HttpContext);
        var details = new Dictionary<string, string[]>(StringComparer.Ordinal);
        foreach (var (rawKey, entry) in context.ModelState)
        {
            if (entry.Errors.Count == 0)
            {
                continue;
            }

            var key = NormalizeModelStateKey(rawKey);
            var reason = key == "locale" ? BackendMessages.InvalidLocale : BackendMessages.InvalidValue;
            details[key] = [reason.In(locale)];
        }

        var payload = new ApiErrorResponse(new ApiErrorBody(
            "VALIDATION_ERROR",
            BackendMessages.ValidationFailed.In(locale),
            details.Count > 0 ? details : null));

        return new BadRequestObjectResult(payload);
    };
});

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer();

builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<JwtOptions>, TimeProvider>((options, jwtOptsAccessor, timeProvider) =>
    {
        var jwtOptions = jwtOptsAccessor.Value;
        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.SigningKey));

        options.TimeProvider = timeProvider;
        options.MapInboundClaims = false;
        var clockSkew = TimeSpan.FromMinutes(1);
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtOptions.Issuer,
            ValidateAudience = true,
            ValidAudience = jwtOptions.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = signingKey,
            ValidateLifetime = true,
            ClockSkew = clockSkew,
            LifetimeValidator = (notBefore, expires, _, _) =>
            {
                var now = timeProvider.GetUtcNow().UtcDateTime;
                if (notBefore.HasValue && now + clockSkew < notBefore.Value)
                {
                    return false;
                }

                if (expires.HasValue && now - clockSkew > expires.Value)
                {
                    return false;
                }

                return true;
            }
        };
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                if (context.Request.Cookies.TryGetValue(AuthCookieService.CookieName, out var token)
                    && !string.IsNullOrWhiteSpace(token))
                {
                    context.Token = token;
                }

                return Task.CompletedTask;
            },
            OnChallenge = async context =>
            {
                context.HandleResponse();
                if (context.Response.HasStarted)
                {
                    return;
                }

                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                context.Response.ContentType = "application/json; charset=utf-8";
                var jsonOpts = context.HttpContext.RequestServices
                    .GetRequiredService<IOptions<JsonOptions>>().Value.JsonSerializerOptions;
                var payload = new ApiErrorResponse(new ApiErrorBody(
                    "UNAUTHORIZED",
                    BackendMessages.AuthenticationRequired.In(LocaleHelper.ResolveRequestLocale(context.HttpContext))));
                await JsonSerializer.SerializeAsync(context.Response.Body, payload, jsonOpts);
            },
            OnForbidden = async context =>
            {
                if (context.Response.HasStarted)
                {
                    return;
                }

                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.ContentType = "application/json; charset=utf-8";
                var jsonOpts = context.HttpContext.RequestServices
                    .GetRequiredService<IOptions<JsonOptions>>().Value.JsonSerializerOptions;
                var payload = new ApiErrorResponse(new ApiErrorBody(
                    "FORBIDDEN",
                    BackendMessages.PermissionDenied.In(LocaleHelper.ResolveRequestLocale(context.HttpContext))));
                await JsonSerializer.SerializeAsync(context.Response.Body, payload, jsonOpts);
            }
        };
    });

builder.Services.AddAuthorization();

var app = builder.Build();

var resolvedJwtOptions = app.Services.GetRequiredService<IOptions<JwtOptions>>().Value;
resolvedJwtOptions.ValidateOrThrow(app.Environment.IsDevelopment());

var resolvedConnectionString = DatabaseInitializer.ResolveConnectionString(
    app.Configuration.GetConnectionString("Default"),
    app.Environment.ContentRootPath);
var enableDemoSeed = app.Configuration.GetValue<bool>("Seed:EnableDemoData");
await DatabaseInitializer.InitializeAsync(app.Services, resolvedConnectionString, enableDemoSeed);

app.UseMiddleware<ApiExceptionMiddleware>();

app.UseStatusCodePages(async statusContext =>
{
    var httpContext = statusContext.HttpContext;
    if (!httpContext.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase))
    {
        return;
    }

    if (httpContext.Response.HasStarted)
    {
        return;
    }

    var statusCode = httpContext.Response.StatusCode;
    var (code, message) = statusCode switch
    {
        StatusCodes.Status404NotFound => ("NOT_FOUND", BackendMessages.NotFound),
        StatusCodes.Status405MethodNotAllowed => ("METHOD_NOT_ALLOWED", BackendMessages.MethodNotAllowed),
        StatusCodes.Status415UnsupportedMediaType => ("UNSUPPORTED_MEDIA_TYPE", BackendMessages.UnsupportedMediaType),
        _ => ("HTTP_ERROR", BackendMessages.HttpError(statusCode))
    };

    httpContext.Response.ContentType = "application/json; charset=utf-8";
    var jsonOpts = httpContext.RequestServices
        .GetRequiredService<IOptions<JsonOptions>>().Value.JsonSerializerOptions;
    var payload = new ApiErrorResponse(new ApiErrorBody(code, message.In(LocaleHelper.ResolveRequestLocale(httpContext))));
    await JsonSerializer.SerializeAsync(httpContext.Response.Body, payload, jsonOpts);
});

app.UseRouting();
app.UseCors("NextTodoCors");
app.UseMiddleware<CsrfHeaderMiddleware>();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();

app.Run();

static void ConfigureJsonSerializer(JsonSerializerOptions serializerOptions)
{
    serializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    serializerOptions.DictionaryKeyPolicy = JsonNamingPolicy.CamelCase;
    serializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
    serializerOptions.PropertyNameCaseInsensitive = true;
    serializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower, allowIntegerValues: false));
    serializerOptions.Converters.Add(new OptionalJsonConverterFactory());
}

static string NormalizeModelStateKey(string rawKey)
{
    if (string.IsNullOrWhiteSpace(rawKey) || rawKey == "$")
    {
        return "body";
    }

    var trimmed = rawKey.StartsWith("$.", StringComparison.Ordinal) ? rawKey[2..] : rawKey;
    if (trimmed.Length == 0)
    {
        return "body";
    }

    return char.ToLowerInvariant(trimmed[0]) + trimmed[1..];
}

public partial class Program;
