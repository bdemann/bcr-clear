import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import { completeTask, logMilestoneProgress, rebuildWithTasks, skipTask, tasksOf } from "./task-actions.js";
import { dailyRoutine, weeklyLater } from "./paper-fixtures.js";
import { date, makeGoal, makeRecurrence, makeTask } from "./test-fixtures.js";

const DAY = "2026-12-28";
const at = new Date(2026, 11, 28, 12);
const docket = { day: DAY, lastClearedDay: "" };

describe("completeTask", () => {
    test("advances a recurring task, raises the score and counts the streak", () => {
        const tasks = [dailyRoutine(DAY, { id: "a", skipStreak: 0 })];
        const result = completeTask(tasks, 50, "a", at, docket);
        const done = result.tasks[0]!;
        assert.strictEquals(done.totalCompletions, 1);
        assert.strictEquals(done.taskCompletionStreak, 1);
        assert.strictEquals(done.suggestedDate, date("2026-12-29").getTime());
        assert.isAbove(result.score, 50);
    });

    test("docket-cleared bonus fires on the last mandatory item, once per day", () => {
        const tasks = [dailyRoutine(DAY, { id: "a" }), dailyRoutine(DAY, { id: "b" })];
        const first = completeTask(tasks, 50, "a", at, docket);
        assert.isFalse(first.docketCleared);
        const second = completeTask(first.tasks, first.score, "b", at, docket);
        assert.isTrue(second.docketCleared);
        const again = completeTask(tasks.slice(0, 1), 50, "a", at, { day: DAY, lastClearedDay: DAY });
        assert.isFalse(again.docketCleared);
    });

    test("radar/backlog completions earn the early bonus", () => {
        const onTime = completeTask([dailyRoutine(DAY, { id: "a", consequenceTier: 3 })], 50, "a", at, docket);
        const early = completeTask([weeklyLater({ id: "a" })], 50, "a", at, docket);
        assert.isAbove(early.score - 50, onTime.score - 50);
    });

    test("one-time tasks are marked complete; multiple-per-day counts up", () => {
        const once = completeTask([makeTask({ id: "o", suggestedDate: at.getTime() })], 50, "o", at, docket);
        assert.strictEquals(once.tasks[0]!.completedAt, at.getTime());
        const multi = dailyRoutine(DAY, {
            id: "m",
            recurrence: makeRecurrence({ cadence: "multiple_per_day", frequencyPerPeriod: 2 }),
            skipStreak: 6,
        });
        const one = completeTask([multi], 50, "m", at, docket).tasks[0]!;
        assert.strictEquals(one.completionsThisPeriod, 1);
        assert.strictEquals(one.skipStreak, 6);
        const two = completeTask([one], 50, "m", at, docket).tasks[0]!;
        assert.strictEquals(two.taskCompletionStreak, 1);
        assert.isAbove(two.remediationCount, 0);
    });

    test("retires a task whose end condition is met", () => {
        const task = dailyRoutine(DAY, {
            id: "e",
            recurrence: makeRecurrence({ cadence: "daily", endMode: "after_count", endAfterCount: 1 }),
        });
        const result = completeTask([task], 50, "e", at, docket).tasks[0]!;
        assert.isNull(result.recurrence);
        assert.strictEquals(result.completedAt, at.getTime());
    });

    test("unknown id changes nothing", () => {
        const result = completeTask([], 50, "x", at, docket);
        assert.deepEquals(result, { tasks: [], score: 50, docketCleared: false });
    });
});

describe("skipTask", () => {
    test("advances the period, counts the skip and lowers the score", () => {
        const result = skipTask([dailyRoutine(DAY, { id: "a", taskCompletionStreak: 3 })], 50, "a", at);
        const t = result.tasks[0]!;
        assert.strictEquals(t.totalSkips, 1);
        assert.strictEquals(t.skipStreak, 1);
        assert.strictEquals(t.taskCompletionStreak, 0);
        assert.isBelow(result.score, 50);
    });
    test("one-time tasks cannot be skipped", () => {
        const tasks = [makeTask({ id: "o" })];
        assert.deepEquals(skipTask(tasks, 50, "o", at), { tasks, score: 50 });
    });
});

describe("logMilestoneProgress", () => {
    test("counts progress, records when, and tracks the progress period", () => {
        const milestone = makeTask({
            id: "m",
            kind: "routine",
            isMilestone: true,
            progressCadence: { cadence: "weekly", frequencyPerPeriod: 3 },
            currentProgressPeriodStart: date("2026-12-27").getTime(),
            progressCompletionsThisPeriod: 1,
        });
        const result = logMilestoneProgress([milestone], 50, "m", at);
        const t = result.tasks[0]!;
        assert.strictEquals(t.progressCount, 1);
        assert.strictEquals(t.lastProgressAt, at.getTime());
        assert.strictEquals(t.progressCompletionsThisPeriod, 2);
        assert.isAbove(result.score, 50);
        const fresh = logMilestoneProgress(
            [{ ...milestone, currentProgressPeriodStart: date("2026-12-01").getTime() }],
            50,
            "m",
            at,
        ).tasks[0]!;
        assert.strictEquals(fresh.progressCompletionsThisPeriod, 1);
        const plain = logMilestoneProgress([makeTask({ id: "p", isMilestone: true })], 50, "p", at).tasks[0]!;
        assert.isUndefined(plain.progressCompletionsThisPeriod);
    });
    test("unknown id changes nothing", () => {
        assert.deepEquals(logMilestoneProgress([], 50, "x", at), { tasks: [], score: 50 });
    });
});

describe("tasksOf / rebuildWithTasks", () => {
    test("filters tasks and replaces them in place", () => {
        const goal = makeGoal();
        const task = makeTask({ id: "t", title: "old" });
        const rebuilt = rebuildWithTasks([task, goal], [{ ...task, title: "new" }]);
        assert.deepEquals(tasksOf(rebuilt).map((t) => t.title), ["new"]);
        assert.strictEquals(rebuilt[1], goal);
    });
});
