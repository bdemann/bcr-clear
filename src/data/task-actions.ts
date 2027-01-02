// ─────────────────────────────────────────────────────────────────────────────
// Task actions — complete, skip and log milestone progress, as pure functions
// of the task list, the score and a moment in time. The app shell calls these
// with `new Date()`; the morning report replays them on the sheet's day.
// ─────────────────────────────────────────────────────────────────────────────

import {
    advanceRecurrence,
    getCurrentPeriod,
    isMultiplePerPeriod,
    isRecurrenceEnded,
} from './recurrence.js';
import {computeRemediationOnComplete, computeRemediationOnSkip} from './remediation.js';
import {
    applyCompletion,
    applyDocketCleared,
    applyMilestoneProgress,
    applyPenalty,
    dailyLoad,
    isScored,
    lossRatioFor,
    share,
} from './scoring.js';
import type {AnyCommitment, Task} from './types.js';
import {getDailyBand} from './urgency.js';

export function tasksOf(commitments: ReadonlyArray<AnyCommitment>): Task[] {
    return commitments.filter((c): c is Task => c.kind === 'routine' || c.kind === 'task');
}

/** Rebuild the commitments array, replacing tasks with the matching updated ones. */
export function rebuildWithTasks(
    commitments: ReadonlyArray<AnyCommitment>,
    updatedTasks: ReadonlyArray<Task>,
): AnyCommitment[] {
    const taskMap = new Map(updatedTasks.map((t) => [t.id, t]));
    return commitments.map((c) =>
        (c.kind === 'task' || c.kind === 'routine') && taskMap.has(c.id) ? taskMap.get(c.id)! : c,
    );
}

export interface ActionResult {
    readonly tasks: Task[];
    readonly score: number;
}

export interface CompleteResult extends ActionResult {
    /** True when this completion cleared the last mandatory item (bonus applied). */
    readonly docketCleared: boolean;
}

/** The task after one completion at `now` (no score change). */
function completedTask(t: Task, now: Date): Task {
    const withCount = {...t, totalCompletions: t.totalCompletions + 1};
    const remediation = computeRemediationOnComplete(t.skipStreak, t.snoozeCount, t.remediationCount);

    // End condition met: permanently retire the task.
    if (isRecurrenceEnded(withCount, now)) {
        return {
            ...withCount,
            completedAt: now.getTime(),
            recurrence: null,
            snoozeCount: 0,
            snoozedUntil: null,
            skipStreak: 0,
            remediationCount: 0,
        };
    }

    // Multiple-per-period: bump the count. The period rolls over at the next
    // boundary via rolloverIfNeeded(); count >= target hides it until then.
    if (isMultiplePerPeriod(t)) {
        const isFullPeriodComplete = t.completionsThisPeriod + 1 >= t.recurrence!.frequencyPerPeriod;
        const newStreak = isFullPeriodComplete ? t.taskCompletionStreak + 1 : t.taskCompletionStreak;
        return {
            ...withCount,
            completionsThisPeriod: t.completionsThisPeriod + 1,
            snoozedUntil: null,
            taskCompletionStreak: newStreak,
            maxTaskCompletionStreak: Math.max(t.maxTaskCompletionStreak, newStreak),
            ...(isFullPeriodComplete
                ? {
                      skipStreak: remediation.skipStreak,
                      snoozeCount: remediation.snoozeCount,
                      remediationCount: remediation.remediationCount,
                  }
                : {}),
        };
    }

    const newStreak = t.taskCompletionStreak + 1;
    const streakFields = {
        taskCompletionStreak: newStreak,
        maxTaskCompletionStreak: Math.max(t.maxTaskCompletionStreak, newStreak),
        skipStreak: remediation.skipStreak,
        snoozeCount: remediation.snoozeCount,
        remediationCount: remediation.remediationCount,
    };

    // Standard recurring: advance to the next period.
    if (t.recurrence) {
        return {...advanceRecurrence(withCount, now), ...streakFields};
    }

    // One-time: mark complete.
    return {...withCount, completedAt: now.getTime(), snoozedUntil: null, ...streakFields};
}

/**
 * Complete `taskId` at `now`. Scores the gain (1.5x from radar/backlog) and the
 * docket-cleared bonus, which fires at most once per app day: pass the app day
 * of `now` and the day it last fired.
 */
export function completeTask(
    tasks: ReadonlyArray<Task>,
    score: number,
    taskId: string,
    now: Date,
    docket: {readonly day: string; readonly lastClearedDay: string},
): CompleteResult {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return {tasks: [...tasks], score, docketCleared: false};

    const mandatoryBefore = tasks.filter(
        (t) => isScored(t) && getDailyBand(t, now) === 'mandatory',
    ).length;
    const next = tasks.map((t) => (t.id === taskId ? completedTask(t, now) : t));
    const mandatoryAfter = next.filter(
        (t) => isScored(t) && getDailyBand(t, now) === 'mandatory',
    ).length;

    const band = getDailyBand(target, now);
    const early = band === 'radar' || band === 'backlog';
    const afterCompletion = applyCompletion(score, share(target, dailyLoad(tasks)), early);
    const docketCleared =
        isScored(target) &&
        docket.lastClearedDay !== docket.day &&
        mandatoryBefore > 0 &&
        mandatoryAfter === 0;
    return {
        tasks: next,
        score: docketCleared ? applyDocketCleared(afterCompletion) : afterCompletion,
        docketCleared,
    };
}

/** Skip a recurring task at `now`: the period advances and the skip penalty applies. */
export function skipTask(
    tasks: ReadonlyArray<Task>,
    score: number,
    taskId: string,
    now: Date,
): ActionResult {
    const target = tasks.find((t) => t.id === taskId);
    if (!target || !target.recurrence) return {tasks: [...tasks], score};

    const skipRemediation = computeRemediationOnSkip(target.skipStreak, target.remediationCount);
    const skipped: Task = {
        ...advanceRecurrence(target, now),
        totalSkips: target.totalSkips + 1,
        skipStreak: skipRemediation.skipStreak,
        remediationCount: skipRemediation.remediationCount,
        taskCompletionStreak: 0,
    };
    return {
        tasks: tasks.map((t) => (t.id === taskId ? skipped : t)),
        score: applyPenalty(
            score,
            share(target, dailyLoad(tasks)),
            lossRatioFor('skip', getDailyBand(target, now)),
            skipped.skipStreak,
        ),
    };
}

/** Log one session of milestone progress at `now` (a quarter of a completion). */
export function logMilestoneProgress(
    tasks: ReadonlyArray<Task>,
    score: number,
    taskId: string,
    now: Date,
): ActionResult {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return {tasks: [...tasks], score};
    const nowMs = now.getTime();

    let progressPeriodUpdates: Partial<Task> = {};
    if (target.progressCadence != null) {
        const period = getCurrentPeriod(target.progressCadence.cadence, now);
        const inCurrentPeriod =
            target.currentProgressPeriodStart != null &&
            target.currentProgressPeriodStart >= period.start;
        progressPeriodUpdates = {
            progressCompletionsThisPeriod: inCurrentPeriod
                ? (target.progressCompletionsThisPeriod ?? 0) + 1
                : 1,
            currentProgressPeriodStart: period.start,
        };
    }
    const progressed: Task = {
        ...target,
        progressCount: target.progressCount + 1,
        // The urgency engine hides the milestone for the rest of that day.
        lastProgressAt: nowMs,
        snoozedUntil: null,
        ...progressPeriodUpdates,
    };
    return {
        tasks: tasks.map((t) => (t.id === taskId ? progressed : t)),
        score: applyMilestoneProgress(score, share(target, dailyLoad(tasks))),
    };
}
