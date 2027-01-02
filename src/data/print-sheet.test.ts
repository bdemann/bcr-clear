import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import { activityCount, buildDailySheet, dueHint, sheetRecord } from "./print-sheet.js";
import { dailyRoutine, weeklyLater } from "./paper-fixtures.js";
import { date, makeRecurrence, makeTask } from "./test-fixtures.js";
import type { Task } from "./types.js";

const DAY = "2026-12-28";
const morning = new Date(2026, 11, 28, 8);

describe("buildDailySheet", () => {
    test("groups by time of day with mandatory first, keeping task order", () => {
        const tasks = [
            dailyRoutine(DAY, { id: "a", title: "Shower", timeOfDay: "morning", consequenceTier: 3 }),
            dailyRoutine(DAY, { id: "b", title: "Bedtime floss", timeOfDay: "bedtime" }),
            dailyRoutine(DAY, { id: "c", title: "Prayer", timeOfDay: "morning" }),
            dailyRoutine(DAY, { id: "d", title: "Anytime", timeOfDay: "anytime", consequenceTier: 3 }),
        ];
        const sheet = buildDailySheet(tasks, morning);
        assert.deepEquals(
            sheet.groups.map((g) => [
                g.kind,
                g.sections.map((s) => [s.slot, s.items.map((i) => [i.id, i.mandatory])]),
            ]),
            [
                [
                    "routine",
                    [
                        ["morning", [["c", true], ["a", false]]],
                        ["bedtime", [["b", true]]],
                        ["anytime", [["d", false]]],
                    ],
                ],
            ],
        );
        assert.deepEquals(sheet.extra, []);
    });

    test("radar and backlog go to the extra strip; hidden items are left off", () => {
        const tasks = [
            weeklyLater({ id: "later", title: "Clean kitchen" }),
            dailyRoutine(DAY, { id: "paused", pausedIndefinitely: true }),
        ];
        const sheet = buildDailySheet(tasks, morning);
        assert.deepEquals(sheet.groups, []);
        assert.deepEquals(sheet.extra.map((i) => i.id), ["later"]);
        assert.strictEquals(sheet.extra[0]!.dueHint, "by Sat");
    });

    test("on leave every item is hidden", () => {
        const sheet = buildDailySheet([dailyRoutine(DAY)], morning, true);
        assert.deepEquals(sheet, { groups: [], extra: [] });
    });

    test("multiple-per-day items get one box per remaining completion", () => {
        const task = dailyRoutine(DAY, {
            recurrence: makeRecurrence({ cadence: "multiple_per_day", frequencyPerPeriod: 3 }),
            completionsThisPeriod: 1,
        });
        const [group] = buildDailySheet([task], morning).groups;
        assert.strictEquals(group!.sections[0]!.items[0]!.boxes, 2);
    });
});

const oneOff = (day: string, overrides: Partial<Task> = {}) =>
    makeTask({
        kind: "task",
        deadlineType: "rigid",
        consequenceTier: 1,
        suggestedDate: date(day).getTime(),
        ...overrides,
    });

describe("routines above tasks", () => {
    const tasks = [
        oneOff(DAY, { id: "t-morn-sug", timeOfDay: "morning", consequenceTier: 3, deadlineType: "flexible", windowDeadline: date("2026-12-30").getTime(), windowLengthDays: 7 }),
        dailyRoutine(DAY, { id: "r-eve", timeOfDay: "evening" }),
        oneOff(DAY, { id: "t-morn-man", timeOfDay: "morning" }),
        dailyRoutine(DAY, { id: "r-morn-sug", timeOfDay: "morning", consequenceTier: 3 }),
        oneOff(DAY, { id: "t-any", timeOfDay: "anytime" }),
        dailyRoutine(DAY, { id: "r-morn-man", timeOfDay: "morning" }),
        dailyRoutine(DAY, { id: "r-morn-man2", timeOfDay: "morning" }),
    ];

    test("interleaved kinds print routines first, then tasks, each by slot and mandatory first", () => {
        const sheet = buildDailySheet(tasks, morning);
        assert.deepEquals(
            sheet.groups.map((g) => [g.kind, g.sections.flatMap((s) => s.items.map((i) => i.id))]),
            [
                ["routine", ["r-morn-man", "r-morn-man2", "r-morn-sug", "r-eve"]],
                ["task", ["t-morn-man", "t-morn-sug", "t-any"]],
            ],
        );
    });

    test("kind comes from Task.kind, not recurrence", () => {
        const recurringTask = dailyRoutine(DAY, { id: "rt", kind: "task" });
        const oneTimeRoutine = oneOff(DAY, { id: "or", kind: "routine" });
        const sheet = buildDailySheet([recurringTask, oneTimeRoutine], morning);
        assert.deepEquals(
            sheet.groups.map((g) => [g.kind, g.sections[0]!.items.map((i) => i.id)]),
            [["routine", ["or"]], ["task", ["rt"]]],
        );
    });

    test("empty groups are omitted", () => {
        const onlyTasks = buildDailySheet([oneOff(DAY, { id: "x" })], morning);
        assert.deepEquals(onlyTasks.groups.map((g) => g.kind), ["task"]);
        const onlyRoutines = buildDailySheet([dailyRoutine(DAY)], morning);
        assert.deepEquals(onlyRoutines.groups.map((g) => g.kind), ["routine"]);
    });

    test("extras stay in one strip in radar then backlog order across kinds", () => {
        const sheet = buildDailySheet([weeklyLater({ id: "later" }), ...tasks], morning);
        assert.deepEquals(sheet.extra.map((i) => i.id), ["later"]);
        assert.strictEquals(sheet.groups.length, 2);
    });

    test("the record keeps reading order and group boundaries", () => {
        const all = [...tasks, weeklyLater({ id: "later", progressCount: 2 })];
        const record = sheetRecord(buildDailySheet(all, morning), all, DAY);
        assert.deepEquals(record.taskIds, [
            "r-morn-man",
            "r-morn-man2",
            "r-morn-sug",
            "r-eve",
            "t-morn-man",
            "t-morn-sug",
            "t-any",
        ]);
        assert.deepEquals(record.extraIds, ["later"]);
        assert.deepEquals(record.groups, [
            { kind: "routine", slot: "morning", ids: ["r-morn-man", "r-morn-man2", "r-morn-sug"], mandatoryIds: ["r-morn-man", "r-morn-man2"] },
            { kind: "routine", slot: "evening", ids: ["r-eve"], mandatoryIds: ["r-eve"] },
            { kind: "task", slot: "morning", ids: ["t-morn-man", "t-morn-sug"], mandatoryIds: ["t-morn-man"] },
            { kind: "task", slot: "anytime", ids: ["t-any"], mandatoryIds: ["t-any"] },
        ]);
        assert.deepEquals(record.groups!.flatMap((g) => g.ids), record.taskIds);
        assert.strictEquals(record.activity.later, 2);
    });
});

describe("dueHint", () => {
    test("null for daily items and items due today", () => {
        assert.isNull(dueHint(dailyRoutine(DAY), morning));
        assert.isNull(dueHint(weeklyLater({ windowDeadline: date(DAY).getTime() }), morning));
    });
    test("weekday within six days, month/day beyond", () => {
        assert.strictEquals(dueHint(weeklyLater(), morning), "by Sat");
        assert.strictEquals(
            dueHint(weeklyLater({ windowDeadline: date("2027-01-04").getTime() }), morning),
            "by 1/4",
        );
    });
    test("falls back to the suggested date; null without either", () => {
        const oneTime = makeTask({ suggestedDate: date("2026-12-30").getTime() });
        assert.strictEquals(dueHint(oneTime, morning), "by Wed");
        assert.isNull(dueHint(makeTask(), morning));
    });
});

describe("sheetRecord", () => {
    test("records ids in sheet order and each item's activity count", () => {
        const tasks = [
            dailyRoutine(DAY, { id: "a", timeOfDay: "bedtime", totalCompletions: 4, totalSkips: 1 }),
            dailyRoutine(DAY, { id: "b", timeOfDay: "morning" }),
            weeklyLater({ id: "c", progressCount: 2 }),
            dailyRoutine(DAY, { id: "off", pausedIndefinitely: true }),
        ];
        const record = sheetRecord(buildDailySheet(tasks, morning), tasks, DAY);
        assert.deepEquals(record, {
            day: DAY,
            taskIds: ["b", "a"],
            extraIds: ["c"],
            activity: { a: 5, b: 0, c: 2 },
            groups: [
                { kind: "routine", slot: "morning", ids: ["b"], mandatoryIds: ["b"] },
                { kind: "routine", slot: "bedtime", ids: ["a"], mandatoryIds: ["a"] },
            ],
        });
        assert.strictEquals(activityCount(tasks[0]!), 5);
    });
});
