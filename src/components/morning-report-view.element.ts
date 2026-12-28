import { css, defineElement, defineElementEvent, html, listen, nothing } from "element-vir";
import type { ReportItem, ReportMark } from "../data/morning-report.js";
import { timeOfDayLabel } from "../data/types.js";

// ─────────────────────────────────────────────────────────────────────────────
// MorningReportView — file yesterday's printed sheet before the day rolls over
// (docs/paper-sheet-and-reinstatement.md). Items are listed in sheet order so
// they can be read straight off the paper. Tapping a row cycles
// not done → done → skipped (recurring only) → not done.
// ─────────────────────────────────────────────────────────────────────────────

export type ReportMarks = Readonly<Record<string, ReportMark>>;

function nextMark(mark: ReportMark, canSkip: boolean): ReportMark {
    if (mark === "none") return "done";
    if (mark === "done") return canSkip ? "skipped" : "none";
    return "none";
}

const MARK_LABEL: Record<ReportMark, string> = {
    none: "NOT DONE",
    done: "DONE",
    skipped: "SKIPPED",
};

export const MorningReportViewElement = defineElement<{
    items: ReadonlyArray<ReportItem>;
    /** e.g. "Mon 28 Dec". */
    dayLabel: string;
}>()({
    tagName: "morning-report-view",

    events: {
        filed: defineElementEvent<ReportMarks>(),
        setAside: defineElementEvent<unknown>(),
    },

    state: () => ({
        marks: {} as Record<string, ReportMark>,
        confirmingSetAside: false,
    }),

    styles: css`
        :host {
            display: block;
            max-width: 640px;
            margin: 0 auto;
            padding: 16px 16px 120px;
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
            margin: 0 0 16px;
            font-family: var(--font-accent);
            font-size: 0.95rem;
            color: var(--color-text-muted);
        }

        h2 {
            margin: 18px 0 4px;
            padding-bottom: 4px;
            border-bottom: 1px solid var(--color-border);
            font-family: var(--font-display);
            font-size: 0.8rem;
            letter-spacing: 0.16em;
            color: var(--color-text-muted);
        }

        .row {
            display: flex;
            align-items: center;
            gap: 12px;
            width: 100%;
            min-height: 48px;
            padding: 6px 4px;
            border: none;
            border-bottom: 1px solid var(--color-border-subtle);
            background: none;
            color: var(--color-text);
            font: inherit;
            text-align: left;
            cursor: pointer;
        }

        .row:disabled {
            cursor: default;
            opacity: 0.6;
        }

        .row:focus-visible {
            outline: 3px solid var(--color-primary);
            outline-offset: -3px;
        }

        .title {
            flex: 1;
            min-width: 0;
            font-size: 1rem;
        }

        .mark {
            flex: none;
            min-width: 96px;
            padding: 6px 8px;
            border: 1px solid var(--color-border-strong);
            font-family: var(--font-mono);
            font-size: 0.72rem;
            letter-spacing: 0.08em;
            text-align: center;
            color: var(--color-text-muted);
        }

        .mark.done {
            border-color: var(--color-success);
            background: var(--color-success);
            color: var(--color-surface);
        }

        .mark.skipped {
            border-color: var(--color-warning);
            color: var(--color-text);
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
        .aside-btn {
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

        .aside-btn {
            border: 1px solid var(--color-border-strong);
            background: none;
            color: var(--color-text);
        }

        .confirm {
            width: 100%;
            margin: 0;
            font-family: var(--font-accent);
            font-size: 0.85rem;
            color: var(--color-danger);
        }
    `,

    render({ inputs, state, updateState, dispatch, events }) {
        const markOf = (item: ReportItem): ReportMark => state.marks[item.task.id] ?? "none";
        const open = inputs.items.filter((i) => !i.alreadyDone);
        const done = open.filter((i) => markOf(i) === "done").length;
        const skipped = open.filter((i) => markOf(i) === "skipped").length;

        const heading = (item: ReportItem, index: number) => {
            const label = item.extra ? "If there's time" : timeOfDayLabel(item.task.timeOfDay ?? "anytime");
            const prev = inputs.items[index - 1];
            const prevLabel = prev
                ? prev.extra
                    ? "If there's time"
                    : timeOfDayLabel(prev.task.timeOfDay ?? "anytime")
                : null;
            return label === prevLabel ? nothing : html`<h2>${label.toUpperCase()}</h2>`;
        };

        return html`
            <h1>YESTERDAY'S REPORT</h1>
            <p class="lede">
                File ${inputs.dayLabel}'s sheet. Tap each item to match the paper. Anything left
                not done is charged as a normal miss.
            </p>

            ${inputs.items.map(
                (item, index) => html`
                    ${heading(item, index)}
                    <button
                        class="row"
                        data-testid="report-row"
                        ?disabled=${item.alreadyDone}
                        ${listen("click", () => {
                            updateState({
                                marks: {
                                    ...state.marks,
                                    [item.task.id]: nextMark(markOf(item), item.canSkip),
                                },
                                confirmingSetAside: false,
                            });
                        })}
                    >
                        <span class="title">${item.task.title}</span>
                        <span
                            class="mark ${item.alreadyDone ? "done" : markOf(item)}"
                            data-testid="report-mark"
                            >${item.alreadyDone ? "IN APP" : MARK_LABEL[markOf(item)]}</span
                        >
                    </button>
                `,
            )}

            <div class="bar">
                <div class="bar-inner">
                    <span class="tally">${done} done · ${skipped} skipped · ${open.length - done - skipped} not done</span>
                    <button
                        class="aside-btn"
                        data-testid="report-set-aside"
                        ${listen("click", () => {
                            if (state.confirmingSetAside) {
                                dispatch(new events.setAside({ detail: undefined }));
                            } else {
                                updateState({ confirmingSetAside: true });
                            }
                        })}
                    >
                        ${state.confirmingSetAside ? "CONFIRM SET ASIDE" : "SET ASIDE"}
                    </button>
                    <button
                        class="file-btn"
                        data-testid="report-file"
                        ${listen("click", () =>
                            dispatch(new events.filed({ detail: { ...state.marks } })),
                        )}
                    >
                        FILE REPORT
                    </button>
                    ${state.confirmingSetAside
                        ? html`<p class="confirm">
                              Set aside files nothing: every item on the sheet is charged as missed.
                          </p>`
                        : nothing}
                </div>
            </div>
        `;
    },
});
