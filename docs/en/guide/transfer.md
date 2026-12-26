# Import and export tasks

[Documentation](../README.md) · [Tasks and scheduling](tasks.md) · [Member permissions](workspaces.md#who-can-do-what) · [Data and privacy](../data-and-privacy.md)

Select your account at the bottom of the sidebar and open **Settings → Import and export**. Check **Current workspace** below the page title. Members can export standard tasks from this workspace and add tasks to it. On a phone, swipe across the settings navigation to find the page.

## What the file contains

| Content | How the transfer handles it |
| --- | --- |
| Standard tasks with a status of Todo, In Progress, or Done | Includes tasks from Inbox and all projects, regardless of list filters, assignees, or personal views. |
| Title, description, priority, status, deadline, planned start and end times | Uses the seven fields below. Text and links in descriptions are saved in plain text. |
| Archived tasks, tasks in Trash, and tasks with recurrence rules | Skips the entire task. |
| Projects, tags, assignees, subtasks, reminders, attachments, comments, and activity history | Omits these items. Save attachments separately and choose projects and assignees again after importing. |
| Task IDs, creators, creation and completion times, and original order | Discards these values. The person importing the tasks becomes their creator. Completed tasks get the new creation time as their completion time. |

**Each import creates new tasks.** Other members can see them, and channels subscribed to [task creation events](notifications.md#set-up-team-webhooks) may receive messages. Importing the same file twice creates duplicates. To move an entire site, use [backup and restore](../operations.md#test-a-restore-or-move-servers).

## Import from a file

1. Save the file as UTF-8 with a `.csv` or `.json` extension. Each file can contain up to 500 tasks and must be 5 MiB or smaller. Try a few records first to check the format.
2. Under **Import from a file**, select **Choose file**. Your browser reads the file locally for a preview. Selecting a file creates no tasks. Select a task title in the preview to expand its fields and values.
3. Check the total, errors, and destination workspace. One invalid record blocks the entire import. Fix the source file, then select **Choose another file**. In CSV, the header counts as record 1, and quoted multiline notes stay in one record. In JSON, the first array item is record 1.
4. Select the import button, such as **Import 3 tasks**, and stay on the page until the number of tasks added appears. Look in **Inbox** for open tasks and **Completed** for finished tasks.

![Import preview with the first task expanded to show its priority, description, deadline, and planned time](../../assets/en/task-transfer.png)

## File examples

**CSV** uses commas between fields. Put the field names in the first row in any order. Enclose values containing commas, line breaks, or double quotes in double quotes. Double any quotes inside a value. To import titles alone, keep only the `title` column.

```csv
title,description,priority,status,dueAt,plannedStartAt,plannedEndAt
Review the homepage design,Check mobile navigation and spacing,high,in_progress,2027-01-08T16:00:00+08:00,2027-01-08T14:00:00+08:00,2027-01-08T15:00:00+08:00
Organize test feedback,,medium,todo,,,
Verify the launch checklist,,low,done,,,
```

**JSON** uses an array of objects. The first object below matches the first task in the CSV example. The second includes only the required field.

```json
[
  {
    "title": "Review the homepage design",
    "description": "Check mobile navigation and spacing",
    "priority": "high",
    "status": "in_progress",
    "dueAt": "2027-01-08T16:00:00+08:00",
    "plannedStartAt": "2027-01-08T14:00:00+08:00",
    "plannedEndAt": "2027-01-08T15:00:00+08:00"
  },
  { "title": "Organize test feedback" }
]
```

### Field reference

Field names are case-sensitive. Remove unsupported columns or properties, especially IDs, workspace details, and user information from other tools. CSV column names must be unique. Leave optional CSV fields blank or omit optional JSON properties to use the defaults below.

| Field | Accepted values and defaults |
| --- | --- |
| `title` | Required text, 1–200 characters after trimming spaces at both ends |
| `description` | Notes up to 20,000 characters. Defaults to an empty string. |
| `priority` | `none`, `low`, `medium`, `high`, or `urgent`. Defaults to `none`. |
| `status` | `todo`, `in_progress`, or `done`. Defaults to `todo`. |
| `dueAt` | Deadline. Unset by default. JSON accepts `null`. |
| `plannedStartAt`, `plannedEndAt` | Planned start and end. Supply both or leave both unset. The end must be later than the start. JSON accepts `null` for both together. |

Use ISO 8601 timestamps with a date, time, and time zone offset. For example, `2027-01-08T16:00:00+08:00` and `2027-01-08T08:00:00Z` represent the same instant. The preview keeps the original offset. After import, NextTodo displays times in your browser's local time zone. Dates alone and times without a zone are invalid. For a time slot crossing a daylight saving transition, use the offset in effect at each end.

## Export to your device

Under **Export standard tasks**, select **Export CSV** or **Export JSON**. Check the task count after downloading. The filename starts with `nexttodo-tasks-`. Exports can exceed the import limits. To import a large export later, split it into smaller files. Keep the header in each CSV file and a complete array in each JSON file.

- **For spreadsheets**, use CSV and open timestamp columns as text to prevent automatic date conversions. The export prefixes potential formulas with an apostrophe and escapes existing leading apostrophes. Importing the original file restores these values.
- **For transfers between sites**, use JSON to avoid spreadsheet conversions. Check who has access to the destination team and treat the exported file as sensitive.

## Resume after an interruption

NextTodo creates tasks one at a time in preview order. If the connection drops or your permissions change, created tasks remain. NextTodo shows the confirmed count and where it stopped. Leaving the page stops further submissions, but a request already sent may still succeed.

Check the tasks near the stopping point in the destination workspace, including **Completed**. Put only the missing tasks in a new file, preview it, and confirm the import.
