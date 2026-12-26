# Four ways to use NextTodo

[Documentation](../README.md) · [Quick start](quick-start.md) · [Tasks and scheduling](tasks.md) · [Data and privacy](../data-and-privacy.md)

## Plan your week

A design is due Friday at 17:00, and you need 90 minutes on Thursday to review it. Record those times separately so you can move the review and keep the deadline.

1. In **Inbox**, create “Deliver the homepage design,” assign it to yourself, and set **Due Date** to Friday at 17:00.
2. Set **Planned time** to Thursday from 14:00 to 15:30. Choose **Reminder → 1h before**.
3. Check **Week plan** for conflicts on Thursday. Drag the review to another slot if needed, then switch to **Month** and check that the deadline is still on Friday.

If the task is still open at 16:00 on Friday, the assignee gets a reminder. To get a heads-up before Thursday's review as well, set a [separate reminder](notifications.md#set-task-reminders).

## Track a release on a board

For a release that involves design, engineering, and testing, first check that everyone involved should have access to all tasks in the workspace. Ask a workspace admin to create a “Product launch” project.

1. Add “Finalize launch copy,” “Check mobile screenshots,” and “Verify the upgrade process” to the project. Assign each task to one person and list the acceptance checks as subtasks.
2. Switch to **Board** and group by status. Move cards to **In Progress** when work starts and **Done** when the checks pass. These moves update task status.
3. Mention a teammate in a comment when you need their approval. Before the next team meeting, open **Dashboard → Team** and refresh it to check project progress and see who has open tasks.

![Team dashboard with completion trends, today's priorities, project progress, and open tasks by member](../../assets/en/team-dashboard.png)

**Need a column for “Awaiting design approval”?** [Create a custom board](tasks.md#create-a-custom-board). Moving cards between custom columns changes only that board's layout. Mark the task complete when the work is done.

## Schedule recurring checks

1. Create “Verify backup recovery” with three subtasks, “Check the backup time,” “Restore in an isolated environment,” and “Download an existing attachment.”
2. If the check must happen every Monday, set a weekly schedule for Mondays. If the next check should be seven days after you finish the last one, select **Repeat from completion** and set an interval of seven days.
3. Set the next deadline and reminder. Check the time zone and any end date or remaining count. Once you finish the check, find the next occurrence in your open tasks and verify its date.

The remaining count includes the current occurrence. Skipping one also uses up an occurrence. If you only need the checklist occasionally, [save it as a task template](tasks.md#repeat-or-reuse-a-task).

## Ask an AI assistant to organize your tasks

Get your team's agreement first. Even read-only access lets the client read other members' tasks and notes in the selected workspace. If your team handles confidential information, try a separate demo workspace first.

1. Follow the [MCP guide](mcp.md) to connect your client with read-only access. [Verify which workspace it can access](mcp.md#verify-the-connection).
2. Try this prompt in the client.

   > List open tasks assigned to me in the current workspace, sorted by deadline. Group overdue tasks, tasks due today, and tasks without a deadline separately. Summarize the results without changing any tasks.

3. In NextTodo, open **All Tasks** and filter by assignee and open status to spot-check the results. When you're finished, [revoke the token](mcp.md#revoke-access) under **Settings → MCP access tokens → My tokens**.

Grant permission to create tasks only when you need it. A client with write access can make changes directly. Creating or completing tasks may also send notifications to the team.
