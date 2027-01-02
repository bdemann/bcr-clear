// Routine-only scoring (#74, #76): the same routine actions give the same score
// whatever tasks are present, live or through the morning report.

import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import { fileMorningReport } from "./morning-report.js";
import { dailyRoutine, stateWith } from "./paper-fixtures.js";
import { buildDailySheet, sheetRecord } from "./print-sheet.js";
import { dailyLoad, share } from "./scoring.js";
import { startDay } from "./day-start.js";
import { completeTask, logMilestoneProgress, skipTask, tasksOf } from "./task-actions.js";
import { date, makeRecurrence, makeTask } from "./test-fixtures.js";
import type { Task } from "./types.js";

const DAY = "2026-12-28";
const NEXT = "2026-12-29";
const at = new Date(2026, 11, 28, 12);
const docket = { day: DAY, lastClearedDay: "" };

const routines = (): Task[] => [
    dailyRoutine(DAY, { id: "r1", consequenceTier: 1 }),
    dailyRoutine(DAY, { id: "r2", consequenceTier: 2 }),
    dailyRoutine(DAY, { id: "r3", consequenceTier: 3, deadlineType: "flexible" }),
];

/** High-tier recurring and one-time tasks that would otherwise swamp the load. */
const tasks = (): Task[] => [
    makeTask({
        id: "t-rec",
        kind: "task",
        consequenceTier: 1,
        deadlineType: "rigid",
        recurrence: makeRecurrence({ cadence: "daily" }),
        suggestedDate: date(DAY).getTime(),
        currentPeriodStart: date(DAY).getTime(),
    }),
    makeTask({
        id: "t-once",
        kind: "task",
        consequenceTier: 1,
        deadlineType: "rigid",
        suggestedDate: date(DAY).getTime(),
    }),
    makeTask({
        id: "t-mile",
        kind: "task",
        consequenceTier: 1,
        isMilestone: true,
        progressCadence: { cadence: "weekly", frequencyPerPeriod: 3 },
    }),
];


describe("tasks carry no load or share", () => {
    test("dailyLoad ignores tasks; share of a task is 0", () => {
        assert.strictEquals(dailyLoad(tasks()), 0);
        assert.strictEquals(dailyLoad([...routines(), ...tasks()]), dailyLoad(routines()));
        for (const t of tasks()) assert.strictEquals(share(t, 0), 0);
    });
    test("kind, not recurrence, decides", () => {
        const recurringTask = tasks()[0]!;
        const oneTimeRoutine = makeTask({ kind: "routine", consequenceTier: 1 });
        assert.strictEquals(share(recurringTask, 6), 0);
        assert.strictEquals(share(oneTimeRoutine, 6), 0.5);
    });
});

describe("live actions", () => {
    test("routine complete/skip/progress deltas are identical with and without tasks", () => {
        for (const action of ["complete", "skip", "progress"] as const) {
            const run = (all: Task[]) => {
                const id = "r1";
                if (action === "complete") return completeTask(all, 80, id, at, docket).score;
                if (action === "skip") return skipTask(all, 80, id, at).score;
                const withMilestone = all.map((t) => (t.id === id ? { ...t, isMilestone: true } : t));
                return logMilestoneProgress(withMilestone, 80, id, at).score;
            };
            assert.strictEquals(run([...routines(), ...tasks()]), run(routines()));
        }
    });

    test("task actions leave the score alone but still advance task state", () => {
        const all = [...routines(), ...tasks()];
        const rec = completeTask(all, 80, "t-rec", at, docket);
        assert.strictEquals(rec.score, 80);
        assert.isFalse(rec.docketCleared);
        assert.strictEquals(rec.tasks.find((t) => t.id === "t-rec")!.totalCompletions, 1);
        const once = completeTask(all, 80, "t-once", at, docket);
        assert.strictEquals(once.score, 80);
        assert.strictEquals(once.tasks.find((t) => t.id === "t-once")!.completedAt, at.getTime());
        const skipped = skipTask(all, 80, "t-rec", at);
        assert.strictEquals(skipped.score, 80);
        assert.strictEquals(skipped.tasks.find((t) => t.id === "t-rec")!.totalSkips, 1);
        const prog = logMilestoneProgress(all, 80, "t-mile", at);
        assert.strictEquals(prog.score, 80);
        assert.strictEquals(prog.tasks.find((t) => t.id === "t-mile")!.progressCount, 1);
    });

    test("task-only state: zero load, no score or docket effect", () => {
        const only = tasks();
        assert.strictEquals(dailyLoad(only), 0);
        const done = completeTask(only, 80, "t-once", at, docket);
        assert.strictEquals(done.score, 80);
        assert.isFalse(done.docketCleared);
    });
});

describe("docket bonus", () => {
    const orderRun = (order: string[], withTasks: boolean) => {
        const base = [dailyRoutine(DAY, { id: "a" }), dailyRoutine(DAY, { id: "b" })];
        let list = withTasks ? [...base, ...tasks()] : base;
        let score = 50;
        let cleared = 0;
        let lastClearedDay = "";
        for (const id of order) {
            const r = completeTask(list, score, id, at, { day: DAY, lastClearedDay });
            list = r.tasks;
            score = r.score;
            if (r.docketCleared) {
                cleared++;
                lastClearedDay = DAY;
            }
        }
        return { score, cleared };
    };

    test("fires once, on the last mandatory routine, in either order, ignoring tasks", () => {
        const base = orderRun(["a", "b"], false);
        assert.strictEquals(base.cleared, 1);
        assert.strictEquals(orderRun(["b", "a"], false).score, base.score);
        // Task completion interleaved or pending never awards, consumes or blocks it.
        for (const order of [
            ["a", "b", "t-rec", "t-once"],
            ["t-once", "a", "t-rec", "b"],
            ["t-rec", "t-once", "b", "a"],
        ]) {
            const r = orderRun(order, true);
            assert.strictEquals(r.cleared, 1);
            assert.strictEquals(r.score, base.score);
        }
    });

    test("finishing the last mandatory task does not award the bonus", () => {
        const list = [dailyRoutine(DAY, { id: "a", deadlineType: "flexible", consequenceTier: 3 }), ...tasks()];
        const r = completeTask(list, 50, "t-once", at, docket);
        assert.isFalse(r.docketCleared);
    });
});

describe("rollover", () => {
    const noon = new Date(2026, 11, 30, 8);
    test("multi-day rollover misses give the same score with and without tasks", () => {
        const a = startDay(stateWith([...routines(), ...tasks()], { patriotScore: 100, lastActiveDate: DAY }), noon, "2026-12-30");
        const b = startDay(stateWith(routines(), { patriotScore: 100, lastActiveDate: DAY }), noon, "2026-12-30");
        assert.isBelow(b.patriotScore, 100);
        assert.strictEquals(a.patriotScore, b.patriotScore);
    });
    test("tasks alone: misses still recorded, score untouched", () => {
        const out = startDay(stateWith(tasks(), { patriotScore: 100, lastActiveDate: DAY }), noon, "2026-12-30");
        assert.strictEquals(out.patriotScore, 100);
        const once = tasksOf(out.commitments).find((t) => t.id === "t-once")!;
        assert.strictEquals(once.missedAt, date(DAY).getTime());
        assert.strictEquals(once.totalMisses, 1);
    });
});

describe("paper report matches live actions", () => {
    test("filed marks equal the same live actions, tasks present or not", () => {
        const printedAt = new Date(2026, 11, 28, 7);
        const build = (all: Task[]) =>
            stateWith(all, {
                lastActiveDate: DAY,
                patriotScore: 60,
                printedSheet: sheetRecord(buildDailySheet(all, printedAt), all, DAY),
            });
        const next = new Date(2026, 11, 29, 7);
        const marks = { r1: "done", r2: "done", r3: "skipped", "t-rec": "done", "t-once": "done" } as const;
        const mixed = fileMorningReport(build([...routines(), ...tasks()]), marks, next, NEXT);
        const plain = fileMorningReport(build(routines()), marks, next, NEXT);
        assert.strictEquals(mixed.patriotScore, plain.patriotScore);
        const t = tasksOf(mixed.commitments).find((x) => x.id === "t-once")!;
        assert.isNotNull(t.completedAt);
    });
});
