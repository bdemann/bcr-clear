// ─────────────────────────────────────────────────────────────────────────────
// Day start — the startup rollover. Rolls every task forward to today, charges
// misses, marks lapsed one-time hard-date tasks missed, and updates the app-day
// streak and the reinstatement markers. Pure apart from the day-start dialogue.
// ─────────────────────────────────────────────────────────────────────────────

import {getDialogueFor} from './dialogues.js';
import {
    dayDiff,
    gapCoveredByLeave,
    leaveContextFor,
    normalizeLeave,
} from './leave.js';
import {rolloverIfNeeded} from './recurrence.js';
import {nextReinstatementMarkers} from './reinstatement.js';
import {applyRolloverMisses, dailyLoad, share} from './scoring.js';
import {generateId, startOfDay} from './storage.js';
import {rebuildWithTasks, tasksOf} from './task-actions.js';
import type {AppState, DialogueEntry} from './types.js';
import {getDailyBand} from './urgency.js';

/**
 * Bring `loaded` up to `today` (the app day of `now`). Idempotent within a day.
 * A printed sheet that can no longer be reported on is dropped.
 */
export function startDay(loaded: AppState, now: Date, today: string): AppState {
    // Authorized Leave: clear an expired leave and prune old history, then build
    // the context rollover uses to treat every commitment as paused.
    const leaveFields = normalizeLeave(loaded, today);
    const leave = leaveContextFor(leaveFields, today);
    const todayMidnight = startOfDay(now).getTime();

    // Each task's share comes from the pre-rollover daily load so missed tasks
    // are penalised using the state they were missed in. Penalties apply one at
    // a time in task-list order, since each depends on the running score.
    const loadedTasks = tasksOf(loaded.commitments);
    const load = dailyLoad(loadedTasks, leave.active);
    let runningScore = loaded.patriotScore;

    const updatedTasks = loadedTasks.map((t) => {
        const rolled = rolloverIfNeeded(t, now, leave);

        // Recurring: period rolled over without completion. Band-aware, and at
        // most MAX_MISSED_PERIODS_CHARGED periods are charged per task.
        if (rolled.totalMisses > t.totalMisses) {
            const missDay = new Date(t.suggestedDate ?? todayMidnight - 86_400_000);
            runningScore = applyRolloverMisses(
                runningScore,
                share(t, load),
                getDailyBand(t, missDay, leave.active),
                rolled.totalMisses - t.totalMisses,
                t.skipStreak,
            );
        }

        // One-time hard-date tasks past their date can never be done — mark missed.
        if (
            !rolled.recurrence &&
            rolled.completedAt === null &&
            rolled.missedAt === null &&
            rolled.deadlineType === 'rigid' &&
            rolled.suggestedDate !== null &&
            rolled.suggestedDate < todayMidnight
        ) {
            runningScore = applyRolloverMisses(
                runningScore,
                share(t, load),
                getDailyBand(t, new Date(t.suggestedDate!), leave.active),
                1,
                t.skipStreak,
            );
            return {...rolled, missedAt: rolled.suggestedDate, totalMisses: rolled.totalMisses + 1};
        }
        return rolled;
    });

    // New day: push the day-start dialogue and update the app-day streak.
    let dialogueQueue = loaded.dialogueQueue;
    let completionStreak = loaded.completionStreak;
    const isNewDay = loaded.lastActiveDate !== today;
    if (isNewDay) {
        const dayLine = getDialogueFor('day_start', false);
        const dayEntry: DialogueEntry = {
            id: generateId(),
            character: dayLine.character,
            message: dayLine.message,
            timestamp: now.getTime(),
            dismissed: false,
        };
        dialogueQueue = [dayEntry, ...loaded.dialogueQueue.slice(0, 9)];

        if (loaded.lastActiveDate === '') {
            completionStreak = 1;
        } else if (!leave.active) {
            // On leave the streak neither grows nor resets. A gap made up
            // entirely of leave days does not break it.
            const gap = dayDiff(loaded.lastActiveDate, today);
            completionStreak =
                gap === 1 || gapCoveredByLeave(leave.spans, loaded.lastActiveDate, today)
                    ? loaded.completionStreak + 1
                    : 1;
        }
    }

    return {
        ...loaded,
        commitments: rebuildWithTasks(loaded.commitments, updatedTasks),
        completionStreak,
        dialogueQueue,
        lastActiveDate: today,
        patriotScore: runningScore,
        leaveUntil: leaveFields.leaveUntil,
        leaveHistory: leaveFields.leaveHistory,
        printedSheet: loaded.printedSheet?.day === today ? loaded.printedSheet : null,
        ...(isNewDay ? nextReinstatementMarkers(loaded, runningScore, today) : {}),
    };
}
