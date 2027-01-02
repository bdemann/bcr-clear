// ─────────────────────────────────────────────────────────────────────────────
// Printed daily sheet — what goes on paper for one app day.
// See docs/paper-sheet-and-reinstatement.md.
// ─────────────────────────────────────────────────────────────────────────────

import {isMultiplePerPeriod} from './recurrence.js';
import {startOfDay} from './storage.js';
import {
    TIME_OF_DAY_SLOTS,
    type ItemKind,
    type PrintedSheet,
    type Task,
    type TimeOfDay,
} from './types.js';
import {getDailyBand} from './urgency.js';

export interface SheetItem {
    readonly id: string;
    readonly title: string;
    readonly mandatory: boolean;
    /** "by Fri" / "by 1/3" for window items not due today; null otherwise. */
    readonly dueHint: string | null;
    /** One checkbox per remaining completion (more than 1 only for multiple-per-day). */
    readonly boxes: number;
}

export interface SheetSection {
    readonly slot: TimeOfDay;
    readonly items: ReadonlyArray<SheetItem>;
}

/** All of one kind's sections, in time-of-day order. Empty groups are never built. */
export interface SheetGroup {
    readonly kind: ItemKind;
    readonly sections: ReadonlyArray<SheetSection>;
}

/** Printed order: routines first, then tasks. */
export const SHEET_KIND_ORDER: ReadonlyArray<ItemKind> = ['routine', 'task'];

export interface DailySheet {
    readonly groups: ReadonlyArray<SheetGroup>;
    /** Radar and backlog: the "If there's time" strip. */
    readonly extra: ReadonlyArray<SheetItem>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "by Fri" within the next 6 days, "by 1/3" further out, null when due today or daily. */
export function dueHint(task: Task, today: Date): string | null {
    const cadence = task.recurrence?.cadence;
    if (cadence === 'daily' || cadence === 'multiple_per_day') return null;
    const deadline = task.windowDeadline ?? task.suggestedDate;
    if (deadline === null) return null;
    const due = startOfDay(new Date(deadline));
    const days = Math.round((due.getTime() - startOfDay(today).getTime()) / 86_400_000);
    if (days <= 0) return null;
    if (days < 7) return `by ${WEEKDAYS[due.getDay()]}`;
    return `by ${due.getMonth() + 1}/${due.getDate()}`;
}

function remainingBoxes(task: Task): number {
    if (!isMultiplePerPeriod(task)) return 1;
    return Math.max(1, task.recurrence!.frequencyPerPeriod - task.completionsThisPeriod);
}

function toItem(task: Task, mandatory: boolean, today: Date): SheetItem {
    return {
        id: task.id,
        title: task.title,
        mandatory,
        dueHint: dueHint(task, today),
        boxes: remainingBoxes(task),
    };
}

/**
 * The sheet for the day containing `today`, independent of any Today view filter: routines then
 * tasks (by `Task.kind`, never inferred from recurrence); within each, time-of-day sections with
 * mandatory items first, then suggested, each in the user's task order. Then radar and backlog.
 */
export function buildDailySheet(tasks: ReadonlyArray<Task>, today: Date, onLeave = false): DailySheet {
    const banded = tasks.map((task) => ({task, band: getDailyBand(task, today, onLeave)}));
    const groups: SheetGroup[] = [];
    for (const kind of SHEET_KIND_ORDER) {
        const sections: SheetSection[] = [];
        for (const slot of TIME_OF_DAY_SLOTS) {
            const inSlot = banded.filter(
                ({task}) => task.kind === kind && (task.timeOfDay ?? 'anytime') === slot,
            );
            const items = [
                ...inSlot.filter(({band}) => band === 'mandatory').map(({task}) => toItem(task, true, today)),
                ...inSlot.filter(({band}) => band === 'suggested').map(({task}) => toItem(task, false, today)),
            ];
            if (items.length) sections.push({slot, items});
        }
        if (sections.length) groups.push({kind, sections});
    }
    const extra = [
        ...banded.filter(({band}) => band === 'radar'),
        ...banded.filter(({band}) => band === 'backlog'),
    ].map(({task}) => toItem(task, false, today));
    return {groups, extra};
}

/** Completions, skips and progress logs so far: changes whenever the task is acted on. */
export function activityCount(task: Pick<Task, 'totalCompletions' | 'totalSkips' | 'progressCount'>): number {
    return task.totalCompletions + task.totalSkips + task.progressCount;
}

/** The record kept when a sheet is printed, so the morning report can file it. */
export function sheetRecord(sheet: DailySheet, tasks: ReadonlyArray<Task>, day: string): PrintedSheet {
    const sections = sheet.groups.flatMap((g) => g.sections.map((section) => ({kind: g.kind, section})));
    const taskIds = sections.flatMap(({section}) => section.items.map((i) => i.id));
    const extraIds = sheet.extra.map((i) => i.id);
    const onSheet = new Set([...taskIds, ...extraIds]);
    const activity: Record<string, number> = {};
    for (const t of tasks) if (onSheet.has(t.id)) activity[t.id] = activityCount(t);
    const groups = sections.map(({kind, section}) => ({
        kind,
        slot: section.slot,
        ids: section.items.map((i) => i.id),
        mandatoryIds: section.items.filter((i) => i.mandatory).map((i) => i.id),
    }));
    return {day, taskIds, extraIds, activity, groups};
}
