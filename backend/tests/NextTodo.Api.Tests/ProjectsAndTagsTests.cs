using System.Net;
using NextTodo.Application.Contracts;

namespace NextTodo.Api.Tests;

public sealed class ProjectsAndTagsTests
{
    [Fact]
    public async Task Projects_CrudPermissionsOpenTaskCountAndDeleteMovesTasksToInbox()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("projadmin@team.dev", "Password123!", "Proj Admin");
        await member.RegisterAsync("projmember@team.dev", "Password123!", "Proj Member");
        var ws = adminAuth.Workspaces[0];
        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws.InviteCode });

        // Member cannot create project
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new
        {
            name = "Unauthorized",
            color = "#000000"
        })).StatusCode);

        // Admin creates project
        var createRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new
        {
            name = "Launch",
            color = "#4F46E5",
            description = "Initial notes"
        });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        var project = await TestApiClient.ReadJsonAsync<ProjectDto>(createRes);
        Assert.Equal("Initial notes", project.Description);
        Assert.Equal(0, project.OpenTaskCount);

        // Create one open and one done task in project
        var openTask = await TestApiClient.ReadJsonAsync<TaskDto>(await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Open task",
            projectId = project.Id
        }));
        await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new
        {
            title = "Done task",
            projectId = project.Id,
            status = "done"
        });

        // List projects verifies openTaskCount == 1
        var listRes = await member.GetAsync($"/api/workspaces/{ws.Id}/projects");
        Assert.Equal(HttpStatusCode.OK, listRes.StatusCode);
        var listed = Assert.Single((await TestApiClient.ReadJsonAsync<ListResponse<ProjectDto>>(listRes)).Items);
        Assert.Equal(1, listed.OpenTaskCount);

        // PATCH project with omitted description keeps it, then explicit null clears it
        var patchKeep = await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/projects/{project.Id}", """{"isArchived": true}""");
        var keptDto = await TestApiClient.ReadJsonAsync<ProjectDto>(patchKeep);
        Assert.True(keptDto.IsArchived);
        Assert.Equal("Initial notes", keptDto.Description);

        var patchClear = await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/projects/{project.Id}", """{"description": null}""");
        var clearedDto = await TestApiClient.ReadJsonAsync<ProjectDto>(patchClear);
        Assert.Null(clearedDto.Description);
        Assert.True(clearedDto.IsArchived);

        // Member cannot update or delete project
        Assert.Equal(HttpStatusCode.Forbidden, (await member.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/projects/{project.Id}", """{"name":"No"}""")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.DeleteAsync($"/api/workspaces/{ws.Id}/projects/{project.Id}")).StatusCode);

        // Admin deletes project -> task moves to Inbox (projectId == null)
        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/workspaces/{ws.Id}/projects/{project.Id}")).StatusCode);

        var taskAfterDelete = await TestApiClient.ReadJsonAsync<TaskDto>(
            await admin.GetAsync($"/api/workspaces/{ws.Id}/tasks/{openTask.Id}"));
        Assert.Null(taskAfterDelete.ProjectId);
    }

    [Fact]
    public async Task Tags_UniqueCaseInsensitivePerWorkspaceAndRoleProtected()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var member = factory.CreateApiClient();

        var adminAuth = await admin.RegisterAsync("tagadmin@team.dev", "Password123!", "Tag Admin");
        await member.RegisterAsync("tagmember@team.dev", "Password123!", "Tag Member");
        var ws1 = adminAuth.Workspaces[0];
        await member.PostJsonAsync("/api/workspaces/join", new { inviteCode = ws1.InviteCode });

        var ws2 = await TestApiClient.ReadJsonAsync<WorkspaceSummaryDto>(
            await admin.PostJsonAsync("/api/workspaces", new { name = "Second Workspace" }));

        Assert.Equal(HttpStatusCode.Forbidden, (await member.PostJsonAsync($"/api/workspaces/{ws1.Id}/tags", new
        {
            name = "backend",
            color = "#0EA5E9"
        })).StatusCode);

        var tagRes = await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tags", new
        {
            name = "Backend",
            color = "#0EA5E9"
        });
        Assert.Equal(HttpStatusCode.Created, tagRes.StatusCode);
        var tag = await TestApiClient.ReadJsonAsync<TagDto>(tagRes);

        // Duplicate CI name in same workspace returns 409
        var dupRes = await admin.PostJsonAsync($"/api/workspaces/{ws1.Id}/tags", new
        {
            name = "backend",
            color = "#10B981"
        });
        Assert.Equal(HttpStatusCode.Conflict, dupRes.StatusCode);
        Assert.Equal("TAG_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(dupRes)).Error.Code);

        // Same name in different workspace succeeds
        Assert.Equal(HttpStatusCode.Created, (await admin.PostJsonAsync($"/api/workspaces/{ws2.Id}/tags", new
        {
            name = "backend",
            color = "#10B981"
        })).StatusCode);

        // Update tag color & delete tag
        var updatedTag = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PatchRawJsonAsync($"/api/workspaces/{ws1.Id}/tags/{tag.Id}", """{"color":"#EF4444"}"""));
        Assert.Equal("Backend", updatedTag.Name);
        Assert.Equal("#EF4444", updatedTag.Color);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/workspaces/{ws1.Id}/tags/{tag.Id}")).StatusCode);
    }

    [Fact]
    public async Task ProjectsAndTags_EnforceStrictHexColorValidation()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("hexcolor@team.dev", "Password123!", "Hex Color Admin");
        var ws = auth.Workspaces[0];

        // Invalid colors rejected with 400 VALIDATION_ERROR on project and tag creation
        foreach (var badColor in new[] { "not-a-color", "4F46E5", "#12", "#1234", "#GGGGGG", "rgb(0,0,0)" })
        {
            var badProjRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new
            {
                name = "Bad Color Project",
                color = badColor
            });
            Assert.Equal(HttpStatusCode.BadRequest, badProjRes.StatusCode);
            var projErr = await TestApiClient.ReadErrorAsync(badProjRes);
            Assert.Equal("VALIDATION_ERROR", projErr.Error.Code);
            Assert.True(projErr.Error.Details?.ContainsKey("color"));

            var badTagRes = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tags", new
            {
                name = "bad-color",
                color = badColor
            });
            Assert.Equal(HttpStatusCode.BadRequest, badTagRes.StatusCode);
            var tagErr = await TestApiClient.ReadErrorAsync(badTagRes);
            Assert.Equal("VALIDATION_ERROR", tagErr.Error.Code);
            Assert.True(tagErr.Error.Details?.ContainsKey("color"));
        }

        // Valid 3-, 6-, and 8-digit hex colors accepted
        var proj3 = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/projects", new { name = "Hex3", color = "#abc" });
        Assert.Equal(HttpStatusCode.Created, proj3.StatusCode);
        var createdProj = await TestApiClient.ReadJsonAsync<ProjectDto>(proj3);

        var tag8 = await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tags", new { name = "hex8", color = "#4F46E5CC" });
        Assert.Equal(HttpStatusCode.Created, tag8.StatusCode);
        var createdTag = await TestApiClient.ReadJsonAsync<TagDto>(tag8);

        // PATCH rejects invalid color on project and tag
        var badProjPatch = await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/projects/{createdProj.Id}", """{"color":"not-a-color"}""");
        Assert.Equal(HttpStatusCode.BadRequest, badProjPatch.StatusCode);
        Assert.Equal("VALIDATION_ERROR", (await TestApiClient.ReadErrorAsync(badProjPatch)).Error.Code);

        var badTagPatch = await admin.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tags/{createdTag.Id}", """{"color":"not-a-color"}""");
        Assert.Equal(HttpStatusCode.BadRequest, badTagPatch.StatusCode);
        Assert.Equal("VALIDATION_ERROR", (await TestApiClient.ReadErrorAsync(badTagPatch)).Error.Code);
    }

    [Fact]
    public async Task ConcurrentTagCreation_SameNormalizedName_ReturnsOneCreatedAndRestConflict()
    {
        await using var factory = new TestWebApplicationFactory();
        var admin = factory.CreateApiClient();
        var auth = await admin.RegisterAsync("tagrace@team.dev", "Password123!", "Tag Race Admin");
        var ws = auth.Workspaces[0];

        var names = new[] { "Urgent", "urgent", "URGENT", "uRgEnT" };
        var responses = await Task.WhenAll(names.Select(name =>
            admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tags", new { name, color = "#EF4444" })));

        Assert.Equal(1, responses.Count(r => r.StatusCode == HttpStatusCode.Created));
        Assert.Equal(3, responses.Count(r => r.StatusCode == HttpStatusCode.Conflict));

        foreach (var conflict in responses.Where(r => r.StatusCode == HttpStatusCode.Conflict))
        {
            Assert.Equal("TAG_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(conflict)).Error.Code);
        }

        // Renaming another tag to collide with an existing tag name returns 409 TAG_ALREADY_EXISTS
        var otherTag = await TestApiClient.ReadJsonAsync<TagDto>(
            await admin.PostJsonAsync($"/api/workspaces/{ws.Id}/tags", new { name = "Other", color = "#0EA5E9" }));
        var renameConflict = await admin.PatchRawJsonAsync(
            $"/api/workspaces/{ws.Id}/tags/{otherTag.Id}",
            """{"name":"URGENT"}""");
        Assert.Equal(HttpStatusCode.Conflict, renameConflict.StatusCode);
        Assert.Equal("TAG_ALREADY_EXISTS", (await TestApiClient.ReadErrorAsync(renameConflict)).Error.Code);
    }
}
