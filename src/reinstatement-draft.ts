import type { ReviewDecision } from "./data/reinstatement.js";

const DRAFT_KEY = "bureau-reinstatement-draft";

/**
 * Decisions made so far in an unfinished reinstatement review, so a long review
 * survives the app being closed. Cleared when the review is filed.
 */
export function loadReinstatementDraft(): Record<string, ReviewDecision> {
    try {
        const parsed = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}");
        const out: Record<string, ReviewDecision> = {};
        for (const [id, d] of Object.entries(parsed ?? {})) {
            const decision = d as ReviewDecision;
            if (decision?.action === "pause" || decision?.action === "remove") out[id] = decision;
            else if (decision?.action === "keep" && [1, 2, 3, 4].includes(decision.tier)) out[id] = decision;
        }
        return out;
    } catch {
        return {};
    }
}

export function saveReinstatementDraft(decisions: Readonly<Record<string, ReviewDecision>> | null): void {
    try {
        if (decisions) localStorage.setItem(DRAFT_KEY, JSON.stringify(decisions));
        else localStorage.removeItem(DRAFT_KEY);
    } catch {
        // Storage unavailable — ignore.
    }
}
