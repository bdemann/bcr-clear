import { css, defineElement, defineElementEvent, html, listen, nothing } from "element-vir";
import {
    REINSTATEMENT_PAUSE_DAYS,
    REINSTATEMENT_SCORE,
    isReviewComplete,
    type ReviewDecision,
} from "../data/reinstatement.js";
import type { Area, ConsequenceTier, Task } from "../data/types.js";
import { tierShortLabel } from "../data/types.js";
import { loadReinstatementDraft, saveReinstatementDraft } from "../reinstatement-draft.js";

// ─────────────────────────────────────────────────────────────────────────────
// ReinstatementView — the review that is the price of a reinstatement
// (docs/paper-sheet-and-reinstatement.md). Every commitment with a record
// needs a decision before the review can be filed.
// ─────────────────────────────────────────────────────────────────────────────

export type ReviewDecisions = Readonly<Record<string, ReviewDecision>>;

const TIERS: ReadonlyArray<ConsequenceTier> = [1, 2, 3, 4];

function recordLine(t: Task): string {
    const parts: string[] = [];
    if (t.missedAt !== null) parts.push("missed");
    if (t.skipStreak > 0) parts.push(`${t.skipStreak} missed in a row`);
    if (t.snoozeCount > 0) parts.push(`snoozed ×${t.snoozeCount}`);
    if (t.remediationCount > 0) parts.push(`${t.remediationCount} to make good`);
    return parts.join(" · ");
}

export const ReinstatementViewElement = defineElement<{
    review: ReadonlyArray<Task>;
    areas: ReadonlyArray<Area>;
}>()({
    tagName: "reinstatement-view",

    events: {
        filed: defineElementEvent<ReviewDecisions>(),
        cancelled: defineElementEvent<unknown>(),
    },

    state: () => ({
        decisions: loadReinstatementDraft(),
    }),

    styles: css`
        :host {
            display: block;
            padding: 16px 16px 140px;
            color: var(--color-text);
        }

        h1 {
            margin: 8px 0 4px;
            font-family: var(--font-display);
            font-size: 1.3rem;
            letter-spacing: 0.12em;
            color: var(--color-primary);
        }

        .lede {
            margin: 0 0 8px;
            font-family: var(--font-accent);
            font-size: 0.95rem;
            color: var(--color-text-muted);
        }

        .terms {
            margin: 0 0 16px;
            padding-left: 20px;
            font-size: 0.85rem;
            color: var(--color-text-muted);
        }

        .item {
            padding: 10px 0;
            border-bottom: 1px solid var(--color-border-subtle);
        }

        .item-head {
            display: flex;
            justify-content: space-between;
            gap: 8px;
        }

        .item-title {
            font-weight: 700;
        }

        .item-area,
        .item-record {
            font-family: var(--font-mono);
            font-size: 0.72rem;
            color: var(--color-text-muted);
        }

        .choices {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin-top: 8px;
        }

        .keep-label {
            align-self: center;
            font-family: var(--font-mono);
            font-size: 0.7rem;
            letter-spacing: 0.08em;
            color: var(--color-text-muted);
        }

        .choice {
            min-height: 44px;
            padding: 0 12px;
            border: 1px solid var(--color-border-strong);
            background: none;
            color: var(--color-text);
            font-family: var(--font-display);
            font-size: 0.75rem;
            letter-spacing: 0.08em;
            cursor: pointer;
        }

        .choice[aria-pressed="true"] {
            border-color: var(--color-primary);
            background: var(--color-primary);
            color: var(--color-surface);
        }

        .choice.tier {
            min-width: 44px;
            padding: 0 8px;
            font-family: var(--font-mono);
        }

        .choice:focus-visible {
            outline: 3px solid var(--color-primary);
            outline-offset: 2px;
        }

        .bar {
            position: fixed;
            left: 0;
            right: 0;
            bottom: 0;
            display: flex;
            justify-content: center;
            padding: 12px 16px max(12px, env(safe-area-inset-bottom, 0px));
            background: var(--color-surface);
            border-top: 2px solid var(--color-primary);
            z-index: 250;
        }

        .bar-inner {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 12px;
            width: 100%;
            max-width: 608px;
        }

        .tally {
            flex: 1;
            font-family: var(--font-mono);
            font-size: 0.78rem;
            color: var(--color-text-muted);
        }

        .file-btn,
        .cancel-btn {
            min-height: 48px;
            padding: 0 18px;
            font-family: var(--font-display);
            font-size: 0.9rem;
            letter-spacing: 0.1em;
            cursor: pointer;
        }

        .file-btn {
            border: 2px solid var(--color-primary);
            background: var(--color-primary);
            color: var(--color-surface);
        }

        .file-btn:disabled {
            opacity: 0.45;
            cursor: not-allowed;
        }

        .cancel-btn {
            border: 1px solid var(--color-border-strong);
            background: none;
            color: var(--color-text);
        }
    `,

    render({ inputs, state, updateState, dispatch, events }) {
        const decide = (id: string, decision: ReviewDecision) => {
            const decisions = { ...state.decisions, [id]: decision };
            saveReinstatementDraft(decisions);
            updateState({ decisions });
        };
        const decided = inputs.review.filter((t) => state.decisions[t.id]).length;
        const complete = isReviewComplete(inputs.review, state.decisions);
        const areaName = (id: string | null) => inputs.areas.find((a) => a.id === id)?.name ?? "";

        return html`
            <h1>REINSTATEMENT REVIEW</h1>
            <p class="lede">
                Rule on every commitment with a record. Keep it (at the tier it really deserves),
                pause it for ${REINSTATEMENT_PAUSE_DAYS / 7} weeks, or remove it.
            </p>
            <ul class="terms">
                <li>Every skip streak, snooze count and make-good count is cleared.</li>
                <li>Kept one-time items that were marked missed come back for today.</li>
                <li>The score is raised to ${REINSTATEMENT_SCORE} if it is lower.</li>
                <li>The next reinstatement is possible in 120 days at the earliest.</li>
            </ul>

            ${inputs.review.map((t) => {
                const d = state.decisions[t.id];
                const keptTier = d?.action === "keep" ? d.tier : null;
                return html`
                    <div class="item" data-testid="review-item">
                        <div class="item-head">
                            <span class="item-title">${t.title}</span>
                            <span class="item-area">${areaName(t.areaId)}</span>
                        </div>
                        <div class="item-record">${recordLine(t)}</div>
                        <div class="choices">
                            <span class="keep-label">KEEP AT</span>
                            ${TIERS.map(
                                (tier) => html`
                                    <button
                                        class="choice tier"
                                        aria-pressed=${keptTier === tier ? "true" : "false"}
                                        aria-label="Keep at ${tierShortLabel(tier)}"
                                        data-testid="review-keep-${tier}"
                                        ${listen("click", () => decide(t.id, { action: "keep", tier }))}
                                    >
                                        ${tierShortLabel(tier).replace("TIER ", "")}${tier === t.consequenceTier
                                            ? "•"
                                            : nothing}
                                    </button>
                                `,
                            )}
                            <button
                                class="choice"
                                aria-pressed=${d?.action === "pause" ? "true" : "false"}
                                data-testid="review-pause"
                                ${listen("click", () => decide(t.id, { action: "pause" }))}
                            >
                                PAUSE ${REINSTATEMENT_PAUSE_DAYS / 7} WK
                            </button>
                            <button
                                class="choice"
                                aria-pressed=${d?.action === "remove" ? "true" : "false"}
                                data-testid="review-remove"
                                ${listen("click", () => decide(t.id, { action: "remove" }))}
                            >
                                REMOVE
                            </button>
                        </div>
                    </div>
                `;
            })}

            <div class="bar">
                <div class="bar-inner">
                    <span class="tally">${decided} of ${inputs.review.length} ruled on · • = current tier</span>
                    <button
                        class="cancel-btn"
                        ${listen("click", () => dispatch(new events.cancelled({ detail: undefined })))}
                    >
                        NOT NOW
                    </button>
                    <button
                        class="file-btn"
                        data-testid="review-file"
                        ?disabled=${!complete}
                        ${listen("click", () => {
                            if (!complete) return;
                            saveReinstatementDraft(null);
                            dispatch(new events.filed({ detail: { ...state.decisions } }));
                        })}
                    >
                        FILE REVIEW
                    </button>
                </div>
            </div>
        `;
    },
});
