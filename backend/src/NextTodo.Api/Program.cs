using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using ModelContextProtocol.AspNetCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Mcp;
using NextTodo.Application.Accounts;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Application.Persistence;
using NextTodo.Application.Projects;
using NextTodo.Application.Tags;
using NextTodo.Application.Tasks;
using NextTodo.Application.Workspaces;
using NextTodo.Infrastructure;
using NextTodo.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<JwtOptions>(builder.Configuration.GetSection(JwtOptions.SectionName));
builder.Services.TryAddSingleton(TimeProvider.System);
builder.Services.AddHttpContextAccessor();

builder.Services.AddNextTodoInfrastructure(builder.Configuration);
builder.Services.AddSingleton<JwtTokenService>();
builder.Services.AddSingleton<AuthCookieService>();
builder.Services.AddSingleton<McpOAuth>();
builder.Services.AddSingleton(sp =>
{
    var configuration = sp.GetRequiredService<IConfiguration>();
    var mode = configuration["Registration:Mode"]?.Trim().ToLowerInvariant() switch
    {
        null or "open" => RegistrationMode.Open,
        "inviteonly" => RegistrationMode.InviteOnly,
        "disabled" => RegistrationMode.Disabled,
        _ => throw new InvalidOperationException("Registration:Mode must be Open, InviteOnly or Disabled.")
    };
    return new SiteDefaults(new SiteSettings
    {
        RegistrationMode = mode,
        ReviewRequired = configuration.GetValue("Registration:ReviewRequired", true)
    }, configuration.GetSection("SystemAdmin:UserIds").Get<Guid[]>()?.ToHashSet() ?? []);
});
builder.Services.AddScoped<SitePolicy>();
builder.Services.AddScoped<ISitePolicy>(sp => sp.GetRequiredService<SitePolicy>());
builder.Services.AddScoped<AdministrationService>();
builder.Services.AddScoped<AdminDashboard>();
builder.Services.AddScoped<IAdminMail, AdminMail>();
builder.Services.AddScoped<AccountUseCases>();
builder.Services.AddScoped<WorkspaceAccessService>();
builder.Services.AddScoped<WorkspaceUseCases>();
builder.Services.AddScoped<MemberUseCases>();
builder.Services.AddScoped<SummaryUseCases>();
builder.Services.AddScoped<InviteCodeGenerator>();
builder.Services.AddScoped<ProjectUseCases>();
builder.Services.AddScoped<TagUseCases>();
builder.Services.AddScoped<TaskUseCases>();
builder.Services.AddScoped<WorkspaceLibrary>();
builder.Services.AddScoped<TaskCollaboration>();
builder.Services.AddHostedService<TrashCleanupService>();
builder.Services.AddScoped<IReminderMail, ReminderMail>();
builder.Services.AddScoped<AttachmentUseCases>();
builder.Services.AddScoped<SubtaskUseCases>();
builder.Services.AddScoped<RecurrenceService>();
builder.Services.AddScoped<NotificationUseCases>();
builder.Services.AddScoped<IReminderScanner, ReminderScanner>();

builder.Services.AddCors();
builder.Services.AddOptions<CorsOptions>()
    .Configure<IConfiguration>((options, config) =>
    {
        var allowedOrigins = config.GetSection("Cors:AllowedOrigins").Get<string[]>();
        if (allowedOrigins is null || allowedOrigins.Length == 0)
        {
            allowedOrigins = ["http://localhost:15173"];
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
        var locale = RequestLocale.Resolve(context.HttpContext);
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
    .AddScheme<Microsoft.AspNetCore.Authentication.AuthenticationSchemeOptions, McpAuthenticationHandler>(
        McpAuthenticationHandler.SchemeName, _ => { })
    .AddJwtBearer();

builder.Services.AddMcpServer()
    .WithHttpTransport(options => options.SessionMode = HttpServerSessionMode.Stateless)
    .WithTools<NextTodoTools>();

builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<JwtOptions>, TimeProvider>((options, jwtOptsAccessor, timeProvider) =>
    {
        var jwtOptions = jwtOptsAccessor.Value;
        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.SigningKey));

        options.TimeProvider = timeProvider;
        options.MapInboundClaims = false;
        options.ForwardDefaultSelector = context => McpEndpoint.Matches(context) ? McpAuthenticationHandler.SchemeName : null;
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
            OnTokenValidated = async context =>
            {
                var http = context.HttpContext;
                if (context.Principal is not { } principal || CurrentUser.FindId(principal) is not { } userId)
                {
                    context.Fail("Missing user ID.");
                    return;
                }

                var users = http.RequestServices.GetRequiredService<IUserStore>();
                var (version, maintenance) = await users.GetSessionStateAsync(userId, http.RequestAborted);
                if (maintenance) http.Items[typeof(SiteSettings)] = true;
                if (version != CurrentUser.TokenVersion(principal))
                {
                    if (HttpMethods.IsGet(http.Request.Method) && http.Request.Path == "/api/auth/me")
                    {
                        http.RequestServices.GetRequiredService<AuthCookieService>().ClearAuthCookie(http);
                    }
                    context.Fail("Session is no longer valid.");
                }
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
                    BackendMessages.AuthenticationRequired.In(RequestLocale.Resolve(context.HttpContext))));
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
                    BackendMessages.PermissionDenied.In(RequestLocale.Resolve(context.HttpContext))));
                await JsonSerializer.SerializeAsync(context.Response.Body, payload, jsonOpts);
            }
        };
    });

builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("invite-preview", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
    options.AddPolicy("mcp-oauth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 120, Window = TimeSpan.FromMinutes(1) }));
});

var app = builder.Build();

var resolvedJwtOptions = app.Services.GetRequiredService<IOptions<JwtOptions>>().Value;
resolvedJwtOptions.ValidateOrThrow(app.Environment.IsDevelopment());
_ = app.Services.GetRequiredService<SiteDefaults>();
_ = app.Services.GetRequiredService<McpOAuth>();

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
        StatusCodes.Status404NotFound => ("NOT_FOUND", HttpMessages.NotFound),
        StatusCodes.Status405MethodNotAllowed => ("METHOD_NOT_ALLOWED", HttpMessages.MethodNotAllowed),
        StatusCodes.Status415UnsupportedMediaType => ("UNSUPPORTED_MEDIA_TYPE", HttpMessages.UnsupportedMediaType),
        _ => ("HTTP_ERROR", HttpMessages.HttpError(statusCode))
    };

    httpContext.Response.ContentType = "application/json; charset=utf-8";
    var jsonOpts = httpContext.RequestServices
        .GetRequiredService<IOptions<JsonOptions>>().Value.JsonSerializerOptions;
    var payload = new ApiErrorResponse(new ApiErrorBody(code, message.In(RequestLocale.Resolve(httpContext))));
    await JsonSerializer.SerializeAsync(httpContext.Response.Body, payload, jsonOpts);
});

app.UseRouting();
app.UseCors("NextTodoCors");
app.UseRateLimiter();
app.UseWhen(context => !McpEndpoint.Matches(context)
    && context.GetEndpoint()?.Metadata.GetMetadata<McpProtocolAttribute>() is null,
    branch => branch.UseMiddleware<CsrfHeaderMiddleware>());
app.UseAuthentication();
app.UseAuthorization();
app.Use(async (context, next) =>
{
    if (context.Items.ContainsKey(typeof(SiteSettings)) && context.User.Identity?.IsAuthenticated == true
        && CurrentUser.FindId(context.User) is Guid id
        && context.GetEndpoint()?.Metadata.GetMetadata<Microsoft.AspNetCore.Authorization.IAllowAnonymous>() is null
        && !context.Request.Path.Equals("/api/auth/logout", StringComparison.OrdinalIgnoreCase)
        && !context.RequestServices.GetRequiredService<SiteDefaults>().Roots.Contains(id))
    {
        throw UseCaseException.Forbidden("MAINTENANCE", new("系统维护中，请稍后再试。", "Maintenance in progress. Try again later."));
    }
    await next(context);
});
app.MapControllers();
app.MapMcp("/api/mcp").WithMetadata(new McpEndpoint()).RequireAuthorization();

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
