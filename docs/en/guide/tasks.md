# Tasks, views, and scheduling

[Documentation](../README.md) · [Quick start](quick-start.md) · [Teamwork](workspaces.md) · [Notifications](notifications.md)

## Create your first task

Check your workspace first. **Everyone in the workspace can see and edit tasks.** Open **Inbox**, switch to **List**, and select **+ New Task** at the top. On a narrow screen, tap **+**. You can also press `N`.

Type “Review the homepage design” in the quick add box and select **Add**. Open the new task to set a project, assignee, priority, and schedule. If you want a reminder, check [who will receive it](notifications.md#set-task-reminders).

Quick add recognizes numeric dates and Chinese phrases for dates, relative times, and recurrence. For English titles, use a numeric date instead of a phrase like “tomorrow.” Check the preview before adding the task. Dismiss any field you want to keep as plain text.

| Quick add text | What to expect |
| --- | --- |
| `2027-01-08 15:00 Review the homepage !high` | Due January 8, 2027 at 15:00, with high priority |
| `明天下午3点 评审首页设计稿 !高` | Review the homepage design, due tomorrow at 15:00 with high priority |
| `30分钟后提醒我 回复客户` | Reply to the customer, due in 30 minutes with a reminder at the same time |
| `每周一上午9点 整理周报` | Prepare the weekly report every Monday at 09:00 |
| `评审首页设计稿 #产品设计 @林雅` | Add the review to the project named `产品设计` and assign it to `林雅` |

Use `#` followed by the exact project name and `@` followed by the member's display name in your workspace. Leave a space before any text that follows. If members share a name, check the assignee in the task details. A date without a time, such as `明天` (tomorrow), defaults to 23:59 in your browser's local time zone.

**To add several tasks at once**, paste one task per line into an empty quick add box. Check the preview before submitting. If some tasks fail, retry only those entries to avoid duplicates.

## Check off subtasks

Open a task such as “Finalize the launch page copy.” In **Add a subtask...**, enter “Proofread the headline and subtitle,” “Check mobile screenshots,” and “Get final approval from Lin Ya” one at a time. Select **Add** after each entry.

![Two of the three checks are complete and the copy is awaiting final approval](../../assets/en/task-details.png)

Select the text of a subtask to rename it. Drag the handle on the left or use the **…** menu on the right to reorder the steps. Check off each step to update the progress under the title. **After the last check, select Mark complete at the top** to move the task to **Completed**.

## Set a deadline, a time slot, and a reminder

Suppose the design is due on Friday at 17:00. You plan to review it on Thursday afternoon and want a reminder one hour before delivery.

**A deadline alone won't trigger a reminder.** In the task details, choose **Reminder → 1h before**. To get a notification when the task is due, choose **At deadline**.

| Task setting | Example | Where to check |
| --- | --- | --- |
| **Due Date** | Friday at 17:00 | **Month** and **Week** show the task on its due date. |
| **Planned time** | Thursday from 14:00 to 15:30 | **Day plan** and **Week plan** show the reserved time. |
| **Reminder** | One hour before the deadline | At 16:00 on Friday, the assignee gets a reminder. If the task is unassigned, the creator gets it. |

Select **Apply** after editing a time. In a plan, drag or resize a task in 30-minute increments. For more precise start and end times, use the task details. If you see a scheduling conflict, check which tasks overlap for the same assignee.

Moving a time slot keeps the original deadline. Changing the deadline shifts reminders set relative to it. NextTodo skips reminder times that have already passed. For an extra alert before Thursday's review, set a separate reminder. [Choose how to receive notifications](notifications.md#set-task-reminders).

## Choose a view

| Goal | What to do |
| --- | --- |
| Sort unfiled tasks | Open **Inbox** and choose a project for tasks that don't have one. |
| See what's due | **Today** includes tasks due today and overdue tasks. **Upcoming** shows tasks due after today. |
| Reorder a list | Drag the six-dot handle on the left of a task within **Todo** or **In Progress**. |
| Change status in a list | Drag a task into another group. Empty groups appear at the end of the list while you drag. Press `Esc` before dropping to cancel. |
| Assign work | Switch to **Board**, group by assignee, and drag a card into a member's column. |
| Change status or priority | Group the board by that field and move a card across columns to update the task. |
| Check progress | Switch between **Personal** and **Team** in **Dashboard** to check completion trends, project progress, workloads, and overdue tasks. |

The **Personal** dashboard covers tasks assigned to you and unassigned tasks you created. Statistics use your browser's local date, with weeks starting on Monday. Reopening, deleting, restoring, or reassigning a task can change past trends.

### Create a custom board

A personal board is visible only to you. The tasks on it remain visible to [everyone in the workspace](workspaces.md#who-can-do-what). Personal saved views work the same way.

1. Select **+** beside **Boards** in the sidebar and enter a name. Choose **All tasks**, a project, or **Add tasks manually**. From a task page, you can also choose **Current scope and filters except status** to reuse your filters.
2. Choose **Custom columns** and who can see the board. Save it, then select **Add column**. New tasks that match the board's rules start in **Ungrouped**. On a manual board, use **Manage cards** to add or remove existing tasks.
3. Drag cards to reorder them or move them between columns. You can also pick a column from the card menu. On desktop, drag the handle beside a column title to reorder columns. On a phone, set the position when editing the column. Deleting a column returns its cards to **Ungrouped**.

A task can appear on multiple boards. Each board saves its own custom column positions and card order. Moving cards between custom columns leaves task status unchanged. Completing, editing, or deleting a task affects every board that uses it. Deleting a board keeps the tasks.

Members can move cards on a shared board. Only the creator can manage its columns or delete the board. Select **Refresh board** to see other members' changes. On boards grouped by status, assignee, or priority, moving a card across columns updates that field. Use **Save view** to keep the grouping.

### Save a filter

1. Start with the right scope. To find all open, unassigned tasks in a workspace, select **All** in the sidebar to open **All Tasks**.
2. Open **Advanced filters** and choose projects, assignees, or tags. A task can match any selected value within a group. Across groups, choose **All conditions** or **Any condition**. Exclusions always apply.
3. Select **Apply**, check the results, then select **Save view**. Choose **This browser**, **My account**, or **Entire workspace**.
4. Reopen the filter under **Saved views**. In a shared view, “me” refers to whoever is viewing it. The same **Assigned to me** view works for everyone on the team.

To reschedule, assign, or change projects, tags, or priorities for several tasks, filter the list first. Open **Bulk actions** and check the selection, especially before completing, archiving, or deleting tasks. Changes go through one task at a time. If some fail, check why and retry only those tasks.

## Repeat or reuse a task

- **Repeat on a schedule** for meetings or reports with fixed dates. Choose daily, weekly, monthly, yearly, multiple weekdays, or the end of the month. Weekdays mean Monday through Friday, regardless of public holidays or weekend workdays.
- **Repeat from completion** for inspections or maintenance where the next interval starts when you finish. Check the time zone, end date, and remaining count. The count includes the current occurrence. **Skip occurrence** also uses one.
- **Reuse a checklist** by duplicating a task or saving it as a personal or team template. Create tasks from **Templates** and set a relative deadline in days if needed.

A duplicate includes the title, notes, project, tags, priority, and unchecked copies of the subtasks. Check the assignee, schedule, and reminders on the new task. Attachments, discussions, and completion history stay with the original. Templates skip projects and tags that are no longer available.

## Archive and restore tasks

You can archive a task from **Completed**. Tasks move to **Archived** automatically 30 days after completion.

If you delete a task, you can undo the deletion immediately. The creator or a workspace admin can also open **Trash** and select **Restore** within **30 days**. Restoring a task brings back its subtasks, attachments, and discussion. Choose a new project or assignee if the project was deleted or the assignee left. Attachments in **Trash** still count toward storage. Once the retention period expires and cleanup runs, you can't recover the task.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `N` | Create a task |
| `Ctrl + K` or `⌘ + K` | Open the command palette to search tasks or run commands |
| `1` through `5` | Open Inbox, Today, Upcoming, All Tasks, or Completed, respectively |
| `V` | Switch between list and board |
| `Space`, `↑` or `↓`, then `Space` | With focus on a drag handle, pick up, move, and drop a task or subtask |
| `Esc` | Cancel a drag or close the current overlay |

Finish editing text before using single-key shortcuts. See **Settings → Shortcuts** for the full list.
