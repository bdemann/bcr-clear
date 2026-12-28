import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import { startDay } from "./day-start.js";
import { dailyRoutine, stateWith } from "./paper-fixtures.js";
import { tasksOf } from "./task-actions.js";
import { date, makeTask } from "./test-fixtures.js";

const sheet = (day: string) => ({ day, taskIds: [], extraIds: [], activity: {} });

describe("startDay", () => {
    test("rolls a missed routine forward, charges it and starts the day", () => {
        const state = stateWith([dailyRoutine("2026-12-27", { id: "a" })], {
            lastActiveDate: "2026-12-27",
            patriotScore: 100,
            completionStreak: 4,
        });
        const next = startDay(state, new Date(2026, 11, 28, 8), "2026-12-28");
        const a = tasksOf(next.commitments)[0]!;
        assert.strictEquals(a.totalMisses, 1);
        assert.isBelow(next.patriotScore, 100);
        assert.strictEquals(next.completionStreak, 5);
        assert.strictEquals(next.lastActiveDate, "2026-12-28");
        assert.strictEquals(next.dialogueQueue.length, 1);
    });

    test("a lapsed one-time hard-date task is marked missed", () => {
        const state = stateWith(
            [makeTask({ id: "o", deadlineType: "rigid", suggestedDate: date("2026-12-26").getTime() })],
            { lastActiveDate: "2026-12-27" },
        );
        const next = startDay(state, new Date(2026, 11, 28, 8), "2026-12-28");
        assert.strictEquals(tasksOf(next.commitments)[0]!.missedAt, date("2026-12-26").getTime());
    });

    test("keeps today's printed sheet and drops older ones", () => {
        const now = new Date(2026, 11, 28, 8);
        const today = stateWith([], { lastActiveDate: "2026-12-28", printedSheet: sheet("2026-12-28") });
        assert.deepEquals(startDay(today, now, "2026-12-28").printedSheet, sheet("2026-12-28"));
        const old = stateWith([], { lastActiveDate: "2026-12-27", printedSheet: sheet("2026-12-27") });
        assert.isNull(startDay(old, now, "2026-12-28").printedSheet);
    });

    test("a gap resets the streak; the first day ever starts it at 1", () => {
        const now = new Date(2026, 11, 28, 8);
        const gap = stateWith([], { lastActiveDate: "2026-12-20", completionStreak: 9 });
        assert.strictEquals(startDay(gap, now, "2026-12-28").completionStreak, 1);
        const first = stateWith([], { lastActiveDate: "" });
        assert.strictEquals(startDay(first, now, "2026-12-28").completionStreak, 1);
    });

    test("updates the reinstatement markers only on a new day", () => {
        const now = new Date(2026, 11, 28, 8);
        const low = stateWith([], { lastActiveDate: "2026-12-27", patriotScore: 10 });
        assert.strictEquals(startDay(low, now, "2026-12-28").lowScoreSince, "2026-12-28");
        const sameDay = stateWith([], { lastActiveDate: "2026-12-28", patriotScore: 10 });
        assert.isNull(startDay(sameDay, now, "2026-12-28").lowScoreSince);
    });
});
