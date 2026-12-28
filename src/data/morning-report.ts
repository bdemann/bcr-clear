// ─────────────────────────────────────────────────────────────────────────────
// Morning report — file yesterday's printed sheet before the day rolls over.
// See docs/paper-sheet-and-reinstatement.md.
// ─────────────────────────────────────────────────────────────────────────────

import {startDay} from './day-start.js';
import {addDays} from './leave.js';
import {isMultiplePerPeriod} from './recurrence.js';
import {completeTask, logMilestoneProgress, skipTask, tasksOf, rebuildWithTasks} from './task-actions.js';
import type {AppState, PrintedSheet, Task} from './types.js';
import {activityCount} from './print-sheet.js';

export type ReportMark = 'done' | 'skipped' | 'none';

export interface ReportItem {
    readonly task: Task;
    /** In the "If there's time" strip rather than a time-of-day section. */
    readonly extra: boolean;
    /** Acted on in the app after printing: shown as handled, not changeable. */
    readonly alreadyDone: boolean;
    /** Only recurring, non-milestone items can be skipped. */
    readonly canSkip: boolean;
}

/** Marks are replayed at this hour on the sheet's day. */
export const REPORT_HOUR = 21;

/** The sheet waiting to be reported on `today`: yesterday's, if one was printed. */
export function pendingReport(state: Pick<AppState, 'printedSheet'>, today: string): PrintedSheet | null {
    const sheet = state.printedSheet;
    return sheet && sheet.day === addDays(today, -1) ? sheet : null;
}

/** The moment the sheet's marks are filed at: 21:00 local on its day. */
export function reportMoment(day: string): Date {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y!, m! - 1, d!, REPORT_HOUR);
}

/** The sheet's items that still exist, in sheet order. */
export function reportItems(state: AppState, sheet: PrintedSheet): ReportItem[] {
    const byId = new Map(tasksOf(state.commitments).map((t) => [t.id, t]));
    const items: ReportItem[] = [];
    const add = (ids: ReadonlyArray<string>, extra: boolean) => {
        for (const id of ids) {
            const task = byId.get(id);
            if (!task) continue;
            items.push({
                task,
                extra,
                alreadyDone:
                    sheet.activity[id] !== undefined && sheet.activity[id] !== activityCount(task),
                canSkip: task.recurrence !== null && !task.isMilestone,
            });
        }
    };
    add(sheet.taskIds, false);
    add(sheet.extraIds, true);
    return items;
}

/**
 * File the marks as of 21:00 on the sheet's day, then run the normal day start
 * for `today`, which charges whatever was left undone as ordinary misses.
 * Returns the state unchanged when no report is pending.
 */
export function fileMorningReport(
    state: AppState,
    marks: Readonly<Record<string, ReportMark | undefined>>,
    now: Date,
    today: string,
): AppState {
    const sheet = pendingReport(state, today);
    if (!sheet) return state;
    const moment = reportMoment(sheet.day);

    let tasks = tasksOf(state.commitments);
    let score = state.patriotScore;
    let docketClearedDate = state.docketClearedDate;
    for (const item of reportItems(state, sheet)) {
        const mark = marks[item.task.id];
        if (item.alreadyDone || !mark || mark === 'none') continue;
        const id = item.task.id;
        if (mark === 'skipped') {
            if (!item.canSkip) continue;
            ({tasks, score} = skipTask(tasks, score, id, moment));
        } else if (item.task.isMilestone) {
            ({tasks, score} = logMilestoneProgress(tasks, score, id, moment));
        } else {
            const current = tasks.find((t) => t.id === id)!;
            const times = isMultiplePerPeriod(current)
                ? current.recurrence!.frequencyPerPeriod - current.completionsThisPeriod
                : 1;
            for (let i = 0; i < times; i++) {
                const result = completeTask(tasks, score, id, moment, {
                    day: sheet.day,
                    lastClearedDay: docketClearedDate,
                });
                tasks = result.tasks;
                score = result.score;
                if (result.docketCleared) docketClearedDate = sheet.day;
            }
        }
    }

    return startDay(
        {
            ...state,
            commitments: rebuildWithTasks(state.commitments, tasks),
            patriotScore: score,
            docketClearedDate,
            printedSheet: null,
        },
        now,
        today,
    );
}

/** Set the report aside: nothing is filed and the normal day start runs. */
export function setAsideMorningReport(state: AppState, now: Date, today: string): AppState {
    return startDay({...state, printedSheet: null}, now, today);
}
