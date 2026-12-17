using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using NextTodo.Api.Infrastructure;
using NextTodo.Application.Contracts;
using NextTodo.Infrastructure.Persistence;

namespace NextTodo.Api.Tests;

public sealed class TaskAttachmentTests
{
    private const string Password = "Attachment-test-" + "42!";
    private static readonly byte[] Png = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nN8AAAAASUVORK5CYII=");

    [Fact]
    public async Task FilesKeepTheirDateExtensionAndBytesAcrossRestart_AndStartupCleansOrphans()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 9, 23, 59, 0, TimeSpan.Zero));
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        string route;
        TaskAttachmentDto photo;
        var datePath = Path.Combine(factory.AttachmentRootPath, "2026", "12", "09");

        await using (var firstHost = factory.WithWebHostBuilder(_ => { }))
        {
            var client = new TestApiClient(firstHost.CreateClient());
            var auth = await client.RegisterAsync("restart@attachments.test", Password, "Attachments");
            var task = await CreateTaskAsync(client, auth.Workspaces[0].Id);
            route = Route(task);

            photo = await UploadAsync(client, route, "现场照片.jpg", [0xff, 0xd8, 0xff, 0xd9]);
            var sameName = await UploadAsync(client, route, "现场照片.jpg", [0xff, 0xd8, 0xff, 0xd9, 1]);
            var archive = await UploadAsync(client, route, "资料.TAR.GZ", [2]);
            var noExtension = await UploadAsync(client, route, "LICENSE", [3]);
            var unicodeExtension = await UploadAsync(client, route, "资料.报告", [4]);
            var unsafeExtension = await UploadAsync(client, route, "资料.final draft", [5]);

            Assert.NotEqual(photo.Id, sameName.Id);
            Assert.Equal("现场照片.jpg", photo.FileName);
            Assert.True(photo.CanPreview);
            Assert.True(File.Exists(Path.Combine(datePath, $"{photo.Id:N}.jpg")));
            Assert.True(File.Exists(Path.Combine(datePath, $"{sameName.Id:N}.jpg")));
            Assert.True(File.Exists(Path.Combine(datePath, $"{archive.Id:N}.TAR.GZ")));
            Assert.True(File.Exists(Path.Combine(datePath, $"{noExtension.Id:N}")));
            Assert.True(File.Exists(Path.Combine(datePath, $"{unicodeExtension.Id:N}.报告")));
            Assert.True(File.Exists(Path.Combine(datePath, $"{unsafeExtension.Id:N}")));

            clock.Advance(TimeSpan.FromMinutes(2));
            var afterMidnight = await UploadAsync(client, route, "extra.txt", [6]);
            Assert.True(File.Exists(Path.Combine(factory.AttachmentRootPath, "2026", "12", "10", $"{afterMidnight.Id:N}.txt")));
        }

        var orphan = Path.Combine(datePath, $"{Guid.NewGuid():N}.jpg");
        var unrelated = Path.Combine(datePath, "keep.txt");
        var staged = Path.Combine(factory.AttachmentRootPath, ".staging", $"{Guid.NewGuid():N}.tmp");
        await File.WriteAllTextAsync(orphan, "orphan");
        await File.WriteAllTextAsync(staged, "interrupted upload");
        await File.WriteAllTextAsync(unrelated, "unrelated");

        var restarted = factory.CreateApiClient();
        await restarted.LoginAsync("restart@attachments.test", Password);
        using var download = await restarted.GetAsync($"{route}/{photo.Id}/download");
        Assert.Equal(HttpStatusCode.OK, download.StatusCode);
        Assert.Equal("application/octet-stream", download.Content.Headers.ContentType?.MediaType);
        Assert.Equal("现场照片.jpg", download.Content.Headers.ContentDisposition?.FileNameStar);
        Assert.Equal("attachment", download.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal(new byte[] { 0xff, 0xd8, 0xff, 0xd9 }, await download.Content.ReadAsByteArrayAsync());
        Assert.False(File.Exists(orphan));
        Assert.False(File.Exists(staged));
        Assert.True(File.Exists(unrelated));
        Assert.Equal(7, (await ListAsync(restarted, route)).Count);

        var quarantine = Path.Combine(factory.AttachmentRootPath, ".quarantine");
        var isolated = Assert.Single(Directory.EnumerateFiles(quarantine, Path.GetFileName(orphan), SearchOption.AllDirectories));
        Assert.Equal("orphan", await File.ReadAllTextAsync(isolated));
        clock.Advance(TimeSpan.FromDays(8));
        await using var later = factory.WithWebHostBuilder(_ => { });
        using var laterClient = later.CreateClient();
        Assert.False(File.Exists(isolated));
        Assert.True(File.Exists(Path.Combine(datePath, $"{photo.Id:N}.jpg")));
    }

    [Fact]
    public async Task Startup_DoesNotMoveFilesWhenTheAttachmentTableIsEmpty()
    {
        await using var factory = new TestWebApplicationFactory();
        await using (var initial = factory.WithWebHostBuilder(_ => { }))
        {
            using var client = initial.CreateClient();
        }

        var folder = Directory.CreateDirectory(Path.Combine(factory.AttachmentRootPath, "2026", "12", "10"));
        var file = Path.Combine(folder.FullName, $"{Guid.NewGuid():N}.txt");
        await File.WriteAllTextAsync(file, "keep");
        using var restarted = factory.CreateClient();
        Assert.Equal("keep", await File.ReadAllTextAsync(file));
        Assert.False(Directory.Exists(Path.Combine(factory.AttachmentRootPath, ".quarantine")));
    }

    [Fact]
    public async Task Startup_RejectsUnrelatedDatabaseWithoutTouchingAttachments()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("storage@attachment.test", Password, "Storage");
        var route = Route(await CreateTaskAsync(client, auth.Workspaces[0].Id));
        var attachment = await UploadAsync(client, route, "keep.txt", [1, 2, 3]);

        await using var empty = new TestWebApplicationFactory();
        await using var wrongHost = empty.WithWebHostBuilder(builder => builder.ConfigureAppConfiguration((_, config) =>
            config.AddInMemoryCollection(new Dictionary<string, string?> { ["Attachments:RootPath"] = factory.AttachmentRootPath })));
        var error = Assert.Throws<InvalidOperationException>(() => wrongHost.CreateClient());
        Assert.Contains("another database", error.Message);

        using var download = await client.GetAsync($"{route}/{attachment.Id}/download");
        Assert.Equal(HttpStatusCode.OK, download.StatusCode);
        Assert.Equal(new byte[] { 1, 2, 3 }, await download.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task MembersCanRead_OnlyCreatorOrAdminCanWrite_AndEveryRouteIsScoped()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var creator = factory.CreateApiClient();
        var member = factory.CreateApiClient();
        var outsider = factory.CreateApiClient();
        var adminAuth = await admin.RegisterAsync("admin@attachments.test", Password, "Admin");
        var creatorAuth = await creator.RegisterAsync("creator@attachments.test", Password, "Creator");
        await member.RegisterAsync("member@attachments.test", Password, "Member");
        await outsider.RegisterAsync("outsider@attachments.test", Password, "Outsider");
        var workspace = adminAuth.Workspaces[0];
        foreach (var client in new[] { creator, member })
        {
            using var joined = await client.PostJsonAsync("/api/workspaces/join", new { inviteCode = workspace.InviteCode });
            joined.EnsureSuccessStatusCode();
        }

        var task = await CreateTaskAsync(creator, workspace.Id);
        var route = Route(task);
        using var missingCsrf = await SendFileAsync(creator, route, "photo.png", Png, includeCsrf: false);
        Assert.Equal("CSRF_HEADER_MISSING", (await TestApiClient.ReadErrorAsync(missingCsrf)).Error.Code);
        var image = await UploadAsync(creator, route, "photo.png", Png);
        var disguised = await UploadAsync(admin, route, "fake.png", "<html>"u8.ToArray());
        Assert.True(image.CanPreview);
        Assert.False(disguised.CanPreview);

        using var preview = await member.GetAsync($"{route}/{image.Id}/preview");
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        Assert.Equal("image/png", preview.Content.Headers.ContentType?.MediaType);
        Assert.Equal("nosniff", Assert.Single(preview.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal(Png, await preview.Content.ReadAsByteArrayAsync());
        Assert.Equal(2, (await ListAsync(member, route)).Count);
        Assert.Equal(HttpStatusCode.OK, (await member.GetAsync($"{route}/{disguised.Id}/download")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await member.GetAsync($"{route}/{disguised.Id}/preview")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await SendFileAsync(member, route, "photo.png", Png)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.DeleteAsync($"{route}/{image.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await outsider.GetAsync($"{route}/{image.Id}/download")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateApiClient().GetAsync(route)).StatusCode);

        var sibling = await CreateTaskAsync(admin, workspace.Id);
        var foreign = await CreateTaskAsync(creator, creatorAuth.Workspaces[0].Id);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"{Route(sibling)}/{image.Id}/preview")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await creator.GetAsync($"{Route(foreign)}/{image.Id}/download")).StatusCode);

        var imagePath = Assert.Single(Directory.EnumerateFiles(factory.AttachmentRootPath, $"{image.Id:N}.png", SearchOption.AllDirectories));
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"{route}/{image.Id}")).StatusCode);
        Assert.False(File.Exists(imagePath));
        Assert.Single(await ListAsync(member, route));
    }

    [Fact]
    public async Task UploadEnforcesByteAndCountLimits_AndTrashRetainsFilesUntilExpiry()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("limits@attachments.test", Password, "Limits");
        var task = await CreateTaskAsync(client, auth.Workspaces[0].Id);
        var route = Route(task);

        Assert.Equal(HttpStatusCode.BadRequest, (await SendFileAsync(client, route, "empty.txt", [])).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SendFileAsync(client, route, "large.txt", new byte[10_000_001])).StatusCode);
        var max = await UploadAsync(client, route, "max.txt", new byte[10_000_000]);
        Assert.Equal(10_000_000, max.SizeBytes);

        for (var index = 0; index < 8; index++)
        {
            await UploadAsync(client, route, $"file-{index}.txt", [1]);
        }

        var results = await Task.WhenAll(SendFileAsync(client, route, "file-a.txt", [2]), SendFileAsync(client, route, "file-b.txt", [3]));
        Assert.Single(results, response => response.StatusCode == HttpStatusCode.Created);
        var rejected = Assert.Single(results, response => response.StatusCode == HttpStatusCode.Conflict);
        Assert.Equal("ATTACHMENT_LIMIT_REACHED", (await TestApiClient.ReadErrorAsync(rejected)).Error.Code);
        Assert.Equal(10, (await ListAsync(client, route)).Count);
        var marker = Path.Combine(factory.AttachmentRootPath, ".nexttodo-store");
        Assert.True(File.Exists(marker));
        Assert.Equal(10, Directory.EnumerateFiles(factory.AttachmentRootPath, "*", SearchOption.AllDirectories).Count(path => path != marker));

        var taskUri = $"/api/workspaces/{task.WorkspaceId}/tasks/{task.Id}";
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(taskUri)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(route)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"{route}/{max.Id}/download")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostEmptyAsync($"{taskUri}/restore")).StatusCode);
        Assert.Equal(10, (await ListAsync(client, route)).Count);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"{route}/{max.Id}/download")).StatusCode);

        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(taskUri)).StatusCode);
        using var scope = factory.Services.CreateScope();
        var trash = scope.ServiceProvider.GetRequiredService<TaskCollaboration>();
        clock.Advance(TimeSpan.FromDays(29));
        await trash.PurgeExpiredAsync(default);
        Assert.Single(await trash.TrashAsync(auth.User.Id, task.WorkspaceId, default));
        Assert.Equal(10, Directory.EnumerateFiles(factory.AttachmentRootPath, "*", SearchOption.AllDirectories).Count(path => path != marker));
        clock.Advance(TimeSpan.FromDays(1));
        Assert.Empty(await trash.TrashAsync(auth.User.Id, task.WorkspaceId, default));
        await trash.PurgeExpiredAsync(default);
        Assert.Equal(marker, Assert.Single(Directory.EnumerateFiles(factory.AttachmentRootPath, "*", SearchOption.AllDirectories)));
        await using var db = new SqliteConnection($"Data Source={factory.DatabasePath}");
        await db.OpenAsync();
        await using var count = db.CreateCommand();
        count.CommandText = "SELECT COUNT(*) FROM TaskAttachments;";
        Assert.Equal(0L, await count.ExecuteScalarAsync());
    }

    [Fact]
    public async Task LegacyDatabaseAddsAttachmentTable_AndRepeatingTaskKeepsAttachmentsOnOriginal()
    {
        var clock = new FakeTimeProvider(new DateTimeOffset(2026, 12, 9, 0, 0, 0, TimeSpan.Zero));
        await using var factory = new TestWebApplicationFactory(customTimeProvider: clock);
        TaskDto task;
        await using (var firstHost = factory.WithWebHostBuilder(_ => { }))
        {
            var client = new TestApiClient(firstHost.CreateClient());
            var auth = await client.RegisterAsync("legacy@attachments.test", Password, "Legacy");
            task = await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync($"/api/workspaces/{auth.Workspaces[0].Id}/tasks", new
            {
                title = "Repeating task",
                recurrenceRule = "daily",
                dueAt = clock.GetUtcNow()
            }));
        }

        await using (var db = new SqliteConnection($"Data Source={factory.DatabasePath}"))
        {
            await db.OpenAsync();
            await using var drop = db.CreateCommand();
            drop.CommandText = "DROP TABLE TaskAttachments; PRAGMA user_version = 0;";
            await drop.ExecuteNonQueryAsync();
        }

        var restarted = factory.CreateApiClient();
        await restarted.LoginAsync("legacy@attachments.test", Password);
        Assert.Empty(await ListAsync(restarted, Route(task)));
        var attachment = await UploadAsync(restarted, Route(task), "report.txt", [1]);
        var updated = await TestApiClient.ReadJsonAsync<TaskMutationResponse>(await restarted.PatchJsonAsync(
            $"/api/workspaces/{task.WorkspaceId}/tasks/{task.Id}", new { status = "done" }));
        Assert.NotNull(updated.SpawnedRecurringTask);
        Assert.Empty(await ListAsync(restarted, Route(updated.SpawnedRecurringTask)));
        Assert.Equal(attachment.Id, Assert.Single(await ListAsync(restarted, Route(task))).Id);
    }

    private static string Route(TaskDto task) => $"/api/workspaces/{task.WorkspaceId}/tasks/{task.Id}/attachments";

    private static async Task<TaskDto> CreateTaskAsync(TestApiClient client, Guid workspaceId)
        => await TestApiClient.ReadJsonAsync<TaskDto>(await client.PostJsonAsync($"/api/workspaces/{workspaceId}/tasks", new { title = "Task" }));

    private static async Task<IReadOnlyList<TaskAttachmentDto>> ListAsync(TestApiClient client, string route)
        => (await TestApiClient.ReadJsonAsync<ListResponse<TaskAttachmentDto>>(await client.GetAsync(route))).Items;

    private static async Task<TaskAttachmentDto> UploadAsync(TestApiClient client, string route, string fileName, byte[] content)
    {
        using var response = await SendFileAsync(client, route, fileName, content);
        var attachment = await TestApiClient.ReadJsonAsync<TaskAttachmentDto>(response);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return attachment;
    }

    private static async Task<HttpResponseMessage> SendFileAsync(TestApiClient client, string route, string fileName, byte[] content, bool includeCsrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, route);
        using var body = new MultipartFormDataContent();
        body.Add(new ByteArrayContent(content), "file", fileName);
        request.Content = body;
        if (includeCsrf)
        {
            request.Headers.Add(CsrfHeaderMiddleware.HeaderName, CsrfHeaderMiddleware.ExpectedValue);
        }
        return await client.Http.SendAsync(request);
    }
}
