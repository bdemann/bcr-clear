import { assert } from "@augment-vir/assert";
import { describe, test } from "node:test";
import {
    REINSTATEMENT_PAUSE_DAYS,
    REINSTATEMENT_SCORE,
    commitmentsForReview,
    fileReinstatement,
    isReviewComplete,
    nextReinstatementMarkers,
    reinstatementEligibility,
} from "./reinstatement.js";
import { dailyRoutine, stateWith } from "./paper-fixtures.js";
import { tasksOf } from "./task-actions.js";
import { date, makeIdea, makeTask } from "./test-fixtures.js";

const TODAY = "2026-12-28";
const midnight = date(TODAY).getTime();
const eligibleMarkers = { lowScoreSince: "2026-12-21", absenceReturnedOn: null, lastReinstatedOn: null };

describe("nextReinstatementMarkers", () => {
    test("starts and keeps a low run, clears it when the score recovers", () => {
        const before = { lowScoreSince: null, absenceReturnedOn: null, lastActiveDate: "2026-12-27" };
        assert.strictEquals(nextReinstatementMarkers(before, 10, TODAY).lowScoreSince, TODAY);
        assert.strictEquals(
            nextReinstatementMarkers({ ...before, lowScoreSince: "2026-12-01" }, 10, TODAY).lowScoreSince,
            "2026-12-01",
        );
        assert.isNull(nextReinstatementMarkers({ ...before, lowScoreSince: "2026-12-01" }, 40, TODAY).lowScoreSince);
    });
    test("records a return after 14+ days away, otherwise keeps the old marker", () => {
        const away = { lowScoreSince: null, absenceReturnedOn: null, lastActiveDate: "2026-12-14" };
        assert.strictEquals(nextReinstatementMarkers(away, 100, TODAY).absenceReturnedOn, TODAY);
        const recent = { ...away, lastActiveDate: "2026-12-15", absenceReturnedOn: "2026-12-20" };
        assert.strictEquals(nextReinstatementMarkers(recent, 100, TODAY).absenceReturnedOn, "2026-12-20");
        const firstRun = { ...away, lastActiveDate: "" };
        assert.isNull(nextReinstatementMarkers(firstRun, 100, TODAY).absenceReturnedOn);
    });
});

describe("reinstatementEligibility", () => {
    test("low score for 7 days qualifies; 6 does not", () => {
        assert.deepEquals(reinstatementEligibility(eligibleMarkers, TODAY), { eligible: true, reason: "low-score" });
        assert.deepEquals(
            reinstatementEligibility({ ...eligibleMarkers, lowScoreSince: "2026-12-22" }, TODAY),
            { eligible: false, availableOn: null },
        );
    });
    test("a return from absence qualifies for 14 days", () => {
        const base = { lowScoreSince: null, lastReinstatedOn: null };
        assert.deepEquals(
            reinstatementEligibility({ ...base, absenceReturnedOn: "2026-12-15" }, TODAY),
            { eligible: true, reason: "absence" },
        );
        assert.isFalse(reinstatementEligibility({ ...base, absenceReturnedOn: "2026-12-14" }, TODAY).eligible);
    });
    test("120-day cooldown after the last reinstatement", () => {
        assert.deepEquals(
            reinstatementEligibility({ ...eligibleMarkers, lastReinstatedOn: "2026-09-01" }, TODAY),
            { eligible: false, availableOn: "2026-12-30" },
        );
        assert.isTrue(
            reinstatementEligibility({ ...eligibleMarkers, lastReinstatedOn: "2026-08-30" }, TODAY).eligible,
        );
    });
});

describe("commitmentsForReview / isReviewComplete", () => {
    test("open commitments with any record are reviewed", () => {
        const tasks = [
            dailyRoutine(TODAY, { id: "skip", skipStreak: 3 }),
            dailyRoutine(TODAY, { id: "clean" }),
            makeTask({ id: "snoozed", snoozeCount: 2 }),
            makeTask({ id: "missed", missedAt: midnight - 86_400_000 }),
            makeTask({ id: "done", completedAt: 1, remediationCount: 2 }),
        ];
        const review = commitmentsForReview(tasks);
        assert.deepEquals(review.map((t) => t.id), ["skip", "snoozed", "missed"]);
        assert.isFalse(isReviewComplete(review, { skip: { action: "remove" } }));
        assert.isTrue(
            isReviewComplete(review, {
                skip: { action: "remove" },
                snoozed: { action: "pause" },
                missed: { action: "keep", tier: 2 },
            }),
        );
    });
});

describe("fileReinstatement", () => {
    const tasks = () => [
        dailyRoutine(TODAY, { id: "keep", skipStreak: 40, remediationCount: 3, snoozeCount: 1, consequenceTier: 1 }),
        dailyRoutine(TODAY, { id: "pause", skipStreak: 9 }),
        dailyRoutine(TODAY, { id: "remove", skipStreak: 60 }),
        makeTask({ id: "missed", missedAt: midnight - 5 * 86_400_000, suggestedDate: midnight - 5 * 86_400_000 }),
        dailyRoutine(TODAY, { id: "clean" }),
    ];
    const decisions = {
        keep: { action: "keep", tier: 2 },
        pause: { action: "pause" },
        remove: { action: "remove" },
        missed: { action: "keep", tier: 3 },
    } as const;

    test("applies every decision, clears records and raises the score", () => {
        const idea = makeIdea();
        const state = stateWith([...tasks()], { ...eligibleMarkers, patriotScore: 8 });
        const next = fileReinstatement(
            { ...state, commitments: [...state.commitments, idea] },
            decisions,
            TODAY,
            midnight,
        )!;
        const byId = new Map(tasksOf(next.commitments).map((t) => [t.id, t]));
        assert.isFalse(byId.has("remove"));
        assert.isTrue(next.commitments.includes(idea));
        const kept = byId.get("keep")!;
        assert.deepEquals(
            [kept.consequenceTier, kept.skipStreak, kept.remediationCount, kept.snoozeCount],
            [2, 0, 0, 0],
        );
        assert.strictEquals(byId.get("pause")!.pausedUntil, midnight + REINSTATEMENT_PAUSE_DAYS * 86_400_000);
        assert.strictEquals(byId.get("pause")!.skipStreak, 0);
        assert.isNull(byId.get("missed")!.missedAt);
        assert.strictEquals(byId.get("missed")!.suggestedDate, midnight);
        assert.strictEquals(next.patriotScore, REINSTATEMENT_SCORE);
        assert.strictEquals(next.lastReinstatedOn, TODAY);
        assert.isNull(next.lowScoreSince);
        assert.isNull(next.absenceReturnedOn);
    });

    test("ignores decisions for commitments that are not under review", () => {
        const state = stateWith(tasks(), eligibleMarkers);
        const next = fileReinstatement(
            state,
            { ...decisions, clean: { action: "remove" } },
            TODAY,
            midnight,
        )!;
        assert.isTrue(tasksOf(next.commitments).some((t) => t.id === "clean"));
    });

    test("never lowers a higher score", () => {
        const state = stateWith(tasks(), { ...eligibleMarkers, patriotScore: 90 });
        assert.strictEquals(fileReinstatement(state, decisions, TODAY, midnight)!.patriotScore, 90);
    });

    test("refuses when ineligible or a decision is missing", () => {
        const notEligible = stateWith(tasks(), { lowScoreSince: null });
        assert.isNull(fileReinstatement(notEligible, decisions, TODAY, midnight));
        const state = stateWith(tasks(), eligibleMarkers);
        assert.isNull(fileReinstatement(state, { keep: decisions.keep }, TODAY, midnight));
    });
});
