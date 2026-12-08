using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using NextTodo.Application.Notifications;

namespace NextTodo.Infrastructure.Background;

public sealed class ReminderOptions
{
    public const string SectionName = "Reminders";

    public bool EnableBackgroundScanner { get; set; } = true;
    public int ScanIntervalSeconds { get; set; } = 15;
}

public sealed class ReminderScannerService(
    IServiceScopeFactory scopeFactory,
    IOptions<ReminderOptions> options,
    ILogger<ReminderScannerService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var cfg = options.Value;
        if (!cfg.EnableBackgroundScanner)
        {
            logger.LogInformation("Background reminder scanner is disabled via configuration.");
            return;
        }

        var intervalSeconds = Math.Max(1, cfg.ScanIntervalSeconds);

        await RunScanSafelyAsync(stoppingToken);

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(intervalSeconds));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (!await timer.WaitForNextTickAsync(stoppingToken))
                {
                    break;
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }

            await RunScanSafelyAsync(stoppingToken);
        }
    }

    private async Task RunScanSafelyAsync(CancellationToken stoppingToken)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var scanner = scope.ServiceProvider.GetRequiredService<IReminderScanner>();
            var count = await scanner.ScanDueRemindersAsync(stoppingToken);
            if (count > 0)
            {
                logger.LogInformation("Dispatched {Count} due task reminder notification(s).", count);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Normal shutdown.
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Error while scanning due task reminders.");
        }
    }
}
