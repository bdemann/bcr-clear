// Fixtures shared by the paper-sheet, morning-report, task-action and reinstatement tests.

import { DEFAULT_STATE } from "./storage.js";
import { date, makeRecurrence, makeTask } from "./test-fixtures.js";
import type { AppState, Task } from "./types.js";

/** A daily routine whose current period is `day` (rigid T1 → mandatory, T3 → suggested). */
export function dailyRoutine(day: string, overrides: Partial<Task> = {}): Task {
    return makeTask({
        kind: "routine",
        recurrence: makeRecurrence({ cadence: "daily" }),
        suggestedDate: date(day).getTime(),
        currentPeriodStart: date(day).getTime(),
        deadlineType: "rigid",
        consequenceTier: 1,
        ...overrides,
    });
}

/** A weekly flexible routine suggested for a later day of its week (backlog). */
export function weeklyLater(overrides: Partial<Task> = {}): Task {
    return makeTask({
        kind: "routine",
        recurrence: makeRecurrence({ cadence: "weekly" }),
        consequenceTier: 3,
        deadlineType: "flexible",
        suggestedDate: date("2026-12-31").getTime(),
        currentPeriodStart: date("2026-12-27").getTime(),
        windowDeadline: date("2027-01-02").getTime(),
        windowLengthDays: 7,
        ...overrides,
    });
}

export function stateWith(tasks: ReadonlyArray<Task>, overrides: Partial<AppState> = {}): AppState {
    return { ...structuredClone(DEFAULT_STATE), commitments: [...tasks], ...overrides };
}
