import { describe, expect, it } from "vitest";
import { getTaskCalendarDays, getTaskCalendarRange, moveTaskDeadline, stepTaskCalendar } from "@/lib/taskCalendar";

describe("task calendar dates", () => {
  it("includes the visible Monday-to-Sunday weeks when a month crosses years", () => {
    const selected = new Date(2027, 0, 31, 12);
    const { start, end } = getTaskCalendarRange(selected, "month");
    expect(start).toEqual(new Date(2026, 11, 28));
    expect(end).toEqual(new Date(2027, 1, 1));
    expect(getTaskCalendarDays(selected, "week")).toEqual([
      new Date(2027, 0, 25), new Date(2027, 0, 26), new Date(2027, 0, 27),
      new Date(2027, 0, 28), new Date(2027, 0, 29), new Date(2027, 0, 30), new Date(2027, 0, 31),
    ]);
    expect(stepTaskCalendar(selected, "month", 1)).toEqual(new Date(2027, 1, 28, 12));
  });

  it("uses local day boundaries and preserves the clock time across a DST transition", () => {
    const source = new Date(2026, 2, 7, 13, 5, 18, 123);
    const targetDay = new Date(2026, 2, 8);
    const expected = new Date(2026, 2, 8, 13, 5, 18, 123);
    expect(moveTaskDeadline(source.toISOString(), targetDay)).toBe(expected.toISOString());
    expect(getTaskCalendarRange(targetDay, "week").end).toEqual(new Date(2026, 2, 9));

    const earlySource = new Date(2026, 2, 7, 2, 30);
    const moved = moveTaskDeadline(earlySource.toISOString(), targetDay);
    switch (Intl.DateTimeFormat().resolvedOptions().timeZone) {
      case "America/New_York":
        expect(moved).toBeNull();
        expect(getTaskCalendarRange(targetDay, "week").end.toISOString()).toBe("2026-03-09T04:00:00.000Z");
        break;
      case "Asia/Shanghai":
        expect(moved).toBe("2026-03-07T18:30:00.000Z");
        expect(getTaskCalendarRange(targetDay, "week").end.toISOString()).toBe("2026-03-08T16:00:00.000Z");
        break;
    }
  });
});
