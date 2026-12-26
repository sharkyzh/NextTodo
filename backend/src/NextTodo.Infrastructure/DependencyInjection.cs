using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using NextTodo.Application.Accounts;
using NextTodo.Application.Persistence;
using NextTodo.Domain;
using NextTodo.Infrastructure.Background;
using NextTodo.Infrastructure.Persistence;
using NextTodo.Infrastructure.Security;

namespace NextTodo.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddNextTodoInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<SqliteForeignKeyInterceptor>();
        services.AddDataProtection();
        services.AddSingleton<ISmtpSecretProtector, DataProtectionSmtpSecretProtector>();
        services.AddDbContext<NextTodoDbContext>((sp, options) =>
        {
            var config = sp.GetRequiredService<IConfiguration>();
            var environment = sp.GetRequiredService<IHostEnvironment>();
            var connectionString = DatabaseInitializer.ResolveConnectionString(
                config.GetConnectionString("Default"), environment.ContentRootPath);
            options.UseSqlite(connectionString);
            options.AddInterceptors(sp.GetRequiredService<SqliteForeignKeyInterceptor>());
        });

        services.AddScoped<EfNextTodoStore>();
        services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<IUserStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<IWorkspaceStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<IProjectStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<ITagStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<ITaskStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<ITaskAttachmentStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddSingleton<LocalAttachmentFileStore>();
        services.AddSingleton<IAttachmentFileStore>(sp => sp.GetRequiredService<LocalAttachmentFileStore>());
        services.AddScoped<ISubtaskStore>(sp => sp.GetRequiredService<EfNextTodoStore>());
        services.AddScoped<INotificationStore>(sp => sp.GetRequiredService<EfNextTodoStore>());

        services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddScoped<IAccountPasswordHasher, AccountPasswordHasher>();
        services.AddScoped<DemoDataSeeder>();
        services.Configure<ReminderOptions>(configuration.GetSection(ReminderOptions.SectionName));
        services.AddHostedService<ReminderScannerService>();
        // Provider URLs contain credentials. Do not log request URIs or follow redirects.
        services.AddHttpClient("push", client =>
        {
            client.Timeout = TimeSpan.FromSeconds(10);
            client.MaxResponseContentBufferSize = 65536;
        }).RemoveAllLoggers().ConfigurePrimaryHttpMessageHandler(() =>
            new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false, ActivityHeadersPropagator = null });
        services.AddHttpClient("webhook", client => client.Timeout = TimeSpan.FromSeconds(10))
            .RemoveAllLoggers().ConfigurePrimaryHttpMessageHandler(WebhookTarget.Handler);
        services.AddScoped<PushSettings>();
        services.AddScoped<PushBindings>();
        services.AddScoped<DirectPushClient>();
        services.AddMemoryCache();
        services.AddScoped<TelegramBot>();
        services.AddHostedService<TelegramBotService>();
        services.AddScoped<PushSender>();
        services.AddScoped<PushDispatcher>();
        services.AddHostedService<PushDeliveryService>();

        return services;
    }
}
