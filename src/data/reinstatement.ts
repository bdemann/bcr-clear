// ─────────────────────────────────────────────────────────────────────────────
// Reinstatement review — the gated recovery from a long collapse.
// See docs/paper-sheet-and-reinstatement.md. Pure; must not import storage.ts
// (storage imports the constants below for migration).
// ─────────────────────────────────────────────────────────────────────────────

import {addDays, dayDiff} from './leave.js';
import type {AnyCommitment, AppState, ConsequenceTier, Task} from './types.js';

/** A score under this at the start of an app day counts as low. */
export const REINSTATEMENT_SCORE_THRESHOLD = 40;
/** Consecutive low days before reinstatement is offered. */
export const REINSTATEMENT_LOW_SCORE_DAYS = 7;
/** Days unopened that count as an absence. */
export const REINSTATEMENT_ABSENCE_DAYS = 14;
/** How long after returning from an absence the offer stays open. */
export const REINSTATEMENT_ABSENCE_OFFER_DAYS = 14;
/** Minimum days between reinstatements. */
export const REINSTATEMENT_COOLDOWN_DAYS = 120;
/** The score is raised to this when lower. The bottom of Citizen. */
export const REINSTATEMENT_SCORE = 70;
/** How long "Pause 4 weeks" pauses a commitment. */
export const REINSTATEMENT_PAUSE_DAYS = 28;

type Markers = Pick<AppState, 'lowScoreSince' | 'absenceReturnedOn'>;

/**
 * The eligibility markers for a new app day `today`, given the state before the
 * day started and the score after rollover.
 */
export function nextReinstatementMarkers(
    before: Pick<AppState, 'lowScoreSince' | 'absenceReturnedOn' | 'lastActiveDate'>,
    scoreAtDayStart: number,
    today: string,
): Markers {
    const lowScoreSince =
        scoreAtDayStart < REINSTATEMENT_SCORE_THRESHOLD ? (before.lowScoreSince ?? today) : null;
    const wasAbsent =
        before.lastActiveDate !== '' &&
        dayDiff(before.lastActiveDate, today) >= REINSTATEMENT_ABSENCE_DAYS;
    return {
        lowScoreSince,
        absenceReturnedOn: wasAbsent ? today : before.absenceReturnedOn,
    };
}

export type ReinstatementEligibility =
    | {readonly eligible: true; readonly reason: 'low-score' | 'absence'}
    | {readonly eligible: false; readonly availableOn: string | null};

/** Whether the reinstatement review can be filed today. */
export function reinstatementEligibility(
    state: Pick<AppState, 'lowScoreSince' | 'absenceReturnedOn' | 'lastReinstatedOn'>,
    today: string,
): ReinstatementEligibility {
    if (
        state.lastReinstatedOn !== null &&
        dayDiff(state.lastReinstatedOn, today) < REINSTATEMENT_COOLDOWN_DAYS
    ) {
        return {
            eligible: false,
            availableOn: addDays(state.lastReinstatedOn, REINSTATEMENT_COOLDOWN_DAYS),
        };
    }
    if (
        state.lowScoreSince !== null &&
        dayDiff(state.lowScoreSince, today) >= REINSTATEMENT_LOW_SCORE_DAYS
    ) {
        return {eligible: true, reason: 'low-score'};
    }
    if (
        state.absenceReturnedOn !== null &&
        dayDiff(state.absenceReturnedOn, today) < REINSTATEMENT_ABSENCE_OFFER_DAYS
    ) {
        return {eligible: true, reason: 'absence'};
    }
    return {eligible: false, availableOn: null};
}

/** Open commitments carrying a record the review must rule on. */
export function commitmentsForReview(tasks: ReadonlyArray<Task>): Task[] {
    return tasks.filter((t) => {
        const isOpen = t.completedAt === null || t.recurrence !== null;
        const hasRecord =
            t.skipStreak > 0 || t.snoozeCount > 0 || t.remediationCount > 0 || t.missedAt !== null;
        return isOpen && hasRecord;
    });
}

export type ReviewDecision =
    | {readonly action: 'keep'; readonly tier: ConsequenceTier}
    | {readonly action: 'pause'}
    | {readonly action: 'remove'};

/** True when every commitment under review has a decision. */
export function isReviewComplete(
    review: ReadonlyArray<Task>,
    decisions: Readonly<Record<string, ReviewDecision | undefined>>,
): boolean {
    return review.every((t) => decisions[t.id] !== undefined);
}

/**
 * File the review on `today` (`todayMidnight` is its local midnight in ms).
 * Returns null when not eligible or when a commitment under review has no
 * decision.
 */
export function fileReinstatement(
    state: AppState,
    decisions: Readonly<Record<string, ReviewDecision | undefined>>,
    today: string,
    todayMidnight: number,
): AppState | null {
    if (!reinstatementEligibility(state, today).eligible) return null;
    const tasks = state.commitments.filter(
        (c): c is Task => c.kind === 'routine' || c.kind === 'task',
    );
    const review = commitmentsForReview(tasks);
    if (!isReviewComplete(review, decisions)) return null;
    // Only commitments under review are ruled on; a stale decision for anything else is ignored.
    const underReview = new Set(review.map((t) => t.id));

    const commitments: AnyCommitment[] = [];
    for (const c of state.commitments) {
        if (c.kind !== 'routine' && c.kind !== 'task') {
            commitments.push(c);
            continue;
        }
        const decision = underReview.has(c.id) ? decisions[c.id] : undefined;
        if (decision?.action === 'remove') continue;
        let t: Task = {
            ...c,
            skipStreak: 0,
            remediationCount: 0,
            snoozeCount: 0,
            snoozedUntil: null,
        };
        if (decision?.action === 'keep') {
            t = {...t, consequenceTier: decision.tier};
            // A kept one-time task that was marked missed is revived for today.
            if (t.missedAt !== null) {
                const suggestedDate =
                    t.suggestedDate !== null && t.suggestedDate < todayMidnight
                        ? todayMidnight
                        : t.suggestedDate;
                t = {...t, missedAt: null, suggestedDate};
            }
        } else if (decision?.action === 'pause') {
            t = {
                ...t,
                pausedIndefinitely: false,
                pausedUntil: todayMidnight + REINSTATEMENT_PAUSE_DAYS * 86_400_000,
            };
        }
        commitments.push(t);
    }

    return {
        ...state,
        commitments,
        patriotScore: Math.max(state.patriotScore, REINSTATEMENT_SCORE),
        lowScoreSince: null,
        absenceReturnedOn: null,
        lastReinstatedOn: today,
    };
}
