import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import {
    REPORT_HOUR,
    fileMorningReport,
    pendingReport,
    reportItems,
    reportMoment,
    setAsideMorningReport,
} from "./morning-report.js";
import { buildDailySheet, sheetRecord } from "./print-sheet.js";
import { dailyRoutine, stateWith, weeklyLater } from "./paper-fixtures.js";
import { tasksOf } from "./task-actions.js";
import { makeRecurrence, makeTask, date } from "./test-fixtures.js";
import type { AppState, Task } from "./types.js";

const D = "2026-12-28";
const NEXT = "2026-12-29";
const nextMorning = new Date(2026, 11, 29, 7);

/** State as it stands the morning after printing D's sheet (rollover held). */
function printedState(tasks: Task[], overrides: Partial<AppState> = {}): AppState {
    const printedAt = new Date(2026, 11, 28, 7);
    return stateWith(tasks, {
        lastActiveDate: D,
        patriotScore: 50,
        printedSheet: sheetRecord(buildDailySheet(tasks, printedAt), tasks, D),
        ...overrides,
    });
}

const byId = (state: AppState, id: string) => tasksOf(state.commitments).find((t) => t.id === id)!;

describe("pendingReport", () => {
    test("only yesterday's printed sheet is pending", () => {
        const sheet = { day: D, taskIds: [], extraIds: [], activity: {} };
        assert.strictEquals(pendingReport({ printedSheet: sheet }, NEXT), sheet);
        assert.isNull(pendingReport({ printedSheet: sheet }, D));
        assert.isNull(pendingReport({ printedSheet: sheet }, "2026-12-30"));
        assert.isNull(pendingReport({ printedSheet: null }, NEXT));
    });
});

describe("reportMoment", () => {
    test("21:00 local on the sheet's day", () => {
        assert.deepEquals(reportMoment(D), new Date(2026, 11, 28, REPORT_HOUR));
    });
});

describe("reportItems", () => {
    test("sheet order, extra strip last, deleted items dropped, skip only for recurring", () => {
        const tasks = [
            dailyRoutine(D, { id: "a", timeOfDay: "bedtime" }),
            dailyRoutine(D, { id: "b", timeOfDay: "morning" }),
            weeklyLater({ id: "w" }),
            makeTask({ id: "o", suggestedDate: date(D).getTime(), consequenceTier: 1, deadlineType: "rigid" }),
        ];
        const state = printedState(tasks);
        const withoutB = { ...state, commitments: state.commitments.filter((c) => c.id !== "b") };
        const items = reportItems(withoutB, withoutB.printedSheet!);
        assert.deepEquals(
            items.map((i) => [i.task.id, i.extra, i.canSkip, i.alreadyDone]),
            [
                ["a", false, true, false],
                ["o", false, false, false],
                ["w", true, true, false],
            ],
        );
    });

    test("an item acted on in the app after printing is already done", () => {
        const tasks = [dailyRoutine(D, { id: "a" })];
        const state = printedState(tasks);
        const handled = {
            ...state,
            commitments: [{ ...tasks[0]!, totalCompletions: 1 }],
        };
        assert.isTrue(reportItems(handled, handled.printedSheet!)[0]!.alreadyDone);
    });
});

describe("fileMorningReport", () => {
    const tasks = () => [
        dailyRoutine(D, { id: "a" }),
        dailyRoutine(D, { id: "b" }),
        dailyRoutine(D, { id: "c", consequenceTier: 3 }),
    ];

    test("done is completed, skipped is skipped, the rest is missed, then the day starts", () => {
        const state = printedState(tasks());
        const next = fileMorningReport(state, { a: "done", c: "skipped" }, nextMorning, NEXT);
        assert.strictEquals(byId(next, "a").totalCompletions, 1);
        assert.strictEquals(byId(next, "a").totalMisses, 0);
        assert.strictEquals(byId(next, "c").totalSkips, 1);
        assert.strictEquals(byId(next, "c").totalMisses, 0);
        assert.strictEquals(byId(next, "b").totalMisses, 1);
        assert.isNull(next.printedSheet);
        assert.strictEquals(next.lastActiveDate, NEXT);
        assert.strictEquals(byId(next, "a").suggestedDate, date(NEXT).getTime());
    });

    test("filing done items scores better than setting the report aside", () => {
        const state = printedState(tasks());
        const filed = fileMorningReport(state, { a: "done", b: "done", c: "done" }, nextMorning, NEXT);
        const aside = setAsideMorningReport(state, nextMorning, NEXT);
        assert.isAbove(filed.patriotScore, aside.patriotScore);
        assert.strictEquals(filed.docketClearedDate, D);
        assert.strictEquals(aside.docketClearedDate, "");
        assert.isNull(aside.printedSheet);
        assert.strictEquals(byId(aside, "a").totalMisses, 1);
    });

    test("already-handled items, one-time skips and 'none' marks file nothing", () => {
        const base = [
            dailyRoutine(D, { id: "a" }),
            makeTask({ id: "o", suggestedDate: date(D).getTime(), deadlineType: "flexible" }),
        ];
        const state = printedState(base);
        const handled: AppState = {
            ...state,
            commitments: [{ ...base[0]!, totalCompletions: 1, totalMisses: 0 }, base[1]!],
        };
        const next = fileMorningReport(handled, { a: "done", o: "skipped" }, nextMorning, NEXT);
        assert.strictEquals(byId(next, "a").totalCompletions, 1);
        assert.strictEquals(byId(next, "o").totalSkips, 0);
        const none = fileMorningReport(state, { a: "none" }, nextMorning, NEXT);
        assert.strictEquals(byId(none, "a").totalCompletions, 0);
    });

    test("a milestone marked done logs progress; multiple-per-day completes every box", () => {
        const milestone = makeTask({
            id: "m",
            isMilestone: true,
            suggestedDate: date(D).getTime(),
            windowDeadline: date("2026-12-31").getTime(),
        });
        const multi = dailyRoutine(D, {
            id: "x",
            recurrence: makeRecurrence({ cadence: "multiple_per_day", frequencyPerPeriod: 2 }),
        });
        const state = printedState([milestone, multi]);
        const next = fileMorningReport(state, { m: "done", x: "done" }, nextMorning, NEXT);
        assert.strictEquals(byId(next, "m").progressCount, 1);
        assert.strictEquals(byId(next, "m").lastProgressAt, reportMoment(D).getTime());
        assert.strictEquals(byId(next, "x").totalCompletions, 2);
    });

    test("does nothing when no report is pending", () => {
        const state = printedState(tasks());
        assert.strictEquals(fileMorningReport(state, { a: "done" }, nextMorning, D), state);
    });
});
