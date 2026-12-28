import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import { activityCount, buildDailySheet, dueHint, sheetRecord } from "./print-sheet.js";
import { dailyRoutine, weeklyLater } from "./paper-fixtures.js";
import { date, makeRecurrence, makeTask } from "./test-fixtures.js";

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
            sheet.sections.map((s) => [s.slot, s.items.map((i) => [i.id, i.mandatory])]),
            [
                ["morning", [["c", true], ["a", false]]],
                ["bedtime", [["b", true]]],
                ["anytime", [["d", false]]],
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
        assert.deepEquals(sheet.sections, []);
        assert.deepEquals(sheet.extra.map((i) => i.id), ["later"]);
        assert.strictEquals(sheet.extra[0]!.dueHint, "by Sat");
    });

    test("on leave every item is hidden", () => {
        const sheet = buildDailySheet([dailyRoutine(DAY)], morning, true);
        assert.deepEquals(sheet, { sections: [], extra: [] });
    });

    test("multiple-per-day items get one box per remaining completion", () => {
        const task = dailyRoutine(DAY, {
            recurrence: makeRecurrence({ cadence: "multiple_per_day", frequencyPerPeriod: 3 }),
            completionsThisPeriod: 1,
        });
        const [section] = buildDailySheet([task], morning).sections;
        assert.strictEquals(section!.items[0]!.boxes, 2);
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
        });
        assert.strictEquals(activityCount(tasks[0]!), 5);
    });
});
