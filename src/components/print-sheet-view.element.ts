import { css, defineElement, defineElementEvent, html, listen, nothing } from "element-vir";
import type { DailySheet, SheetItem } from "../data/print-sheet.js";
import { timeOfDayLabel } from "../data/types.js";

// ─────────────────────────────────────────────────────────────────────────────
// PrintSheetView — the paper daily sheet (docs/paper-sheet-and-reinstatement.md).
// On screen: a Print button above a preview. In print: only the sheet, one
// Letter page, Routines above Tasks, each two columns by time of day, mandatory items in bold.
// ─────────────────────────────────────────────────────────────────────────────

export const PrintSheetViewElement = defineElement<{
    sheet: DailySheet;
    /** e.g. "Mon 28 Dec 2026". */
    dayLabel: string;
    score: number;
    hideScore: boolean;
}>()({
    tagName: "print-sheet-view",

    events: {
        /** The user pressed Print; the app records the sheet before the dialog opens. */
        printRequested: defineElementEvent<unknown>(),
        back: defineElementEvent<unknown>(),
    },

    styles: css`
        :host {
            display: block;
            padding: 16px;
            color: var(--color-text);
        }

        .screen-only {
            max-width: 8.5in;
            margin: 0 auto 16px;
        }

        .actions {
            display: flex;
            align-items: center;
            gap: 16px;
            flex-wrap: wrap;
        }

        .print-btn {
            min-height: 48px;
            padding: 0 24px;
            border: 2px solid var(--color-primary);
            background: var(--color-primary);
            color: var(--color-surface);
            font-family: var(--font-display);
            font-size: 1rem;
            letter-spacing: 0.12em;
            cursor: pointer;
        }

        .back-btn {
            min-height: 48px;
            padding: 0 16px;
            border: 1px solid var(--color-border-strong);
            background: none;
            color: var(--color-text);
            font-family: var(--font-display);
            font-size: 0.85rem;
            letter-spacing: 0.1em;
            cursor: pointer;
        }

        :is(button):focus-visible {
            outline: 3px solid var(--color-primary);
            outline-offset: 2px;
        }

        .note {
            margin: 8px 0 0;
            font-family: var(--font-mono);
            font-size: 0.75rem;
            color: var(--color-text-muted);
        }

        /* The sheet is paper on screen too: black on white whatever the skin. */
        .sheet {
            max-width: 8.5in;
            margin: 0 auto;
            padding: 0.4in;
            box-sizing: border-box;
            background: #ffffff;
            color: #000000;
            border: 1px solid var(--color-border);
            font-family: "Helvetica Neue", Arial, sans-serif;
        }

        header {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 12pt;
            border-bottom: 2px solid #000000;
            padding-bottom: 3pt;
            margin-bottom: 6pt;
        }

        .title {
            font-size: 15pt;
            font-weight: 800;
            letter-spacing: 0.02em;
        }

        .date {
            margin-left: 6pt;
            font-size: 11pt;
            font-weight: 400;
        }

        .meta {
            font-size: 8.5pt;
            text-align: right;
        }

        .cols {
            column-count: 2;
            column-gap: 0.3in;
        }

        .group-title {
            margin: 8pt 0 0;
            padding: 1.5pt 4pt;
            background: #000000;
            color: #ffffff;
            font-size: 10pt;
            font-weight: 800;
            letter-spacing: 0.14em;
            text-transform: uppercase;
            break-after: avoid;
        }

        .group:first-of-type .group-title {
            margin-top: 0;
        }

        /* Sections flow between the two columns; only rows and headings stay whole. */
        section {
            break-inside: auto;
        }

        h2 {
            margin: 7pt 0 2pt;
            padding-bottom: 1pt;
            border-bottom: 0.8pt solid #000000;
            font-size: 9pt;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            break-after: avoid;
        }

        .row {
            display: flex;
            align-items: center;
            gap: 5pt;
            padding: 1.6pt 0;
            font-size: 10.5pt;
            break-inside: avoid;
        }

        .row.mandatory .t {
            font-weight: 700;
        }

        .boxes {
            display: flex;
            gap: 2pt;
            flex: none;
        }

        .box {
            width: 10pt;
            height: 10pt;
            box-sizing: border-box;
            border: 1.2pt solid #000000;
        }

        .t {
            flex: 1;
            min-width: 0;
        }

        .due {
            font-size: 7.5pt;
            white-space: nowrap;
        }

        .extra {
            column-count: 3;
            column-gap: 0.25in;
        }

        .extra .row {
            font-size: 9pt;
        }

        /* Heavy days: tighten so one Letter page holds as much as it can. Extreme loads overflow
           onto a second page rather than clipping. */
        .sheet.dense .row {
            padding: 0.8pt 0;
            font-size: 9.5pt;
        }

        .sheet.dense h2 {
            margin-top: 4pt;
        }

        .sheet.dense .box {
            width: 9pt;
            height: 9pt;
        }

        .official {
            margin-top: 3pt;
            font-size: 7pt;
            font-weight: 700;
            letter-spacing: 0.2em;
            text-align: center;
        }

        .empty {
            font-size: 10.5pt;
            padding: 12pt 0;
        }

        footer {
            display: flex;
            justify-content: space-between;
            gap: 12pt;
            margin-top: 8pt;
            padding-top: 4pt;
            border-top: 1pt solid #000000;
            font-size: 8.5pt;
        }

        .notes {
            flex: 1;
            display: flex;
            align-items: flex-end;
            gap: 6pt;
        }

        .line {
            flex: 1;
            height: 12pt;
            border-bottom: 0.6pt solid #000000;
        }

        @media print {
            :host {
                padding: 0;
            }

            .screen-only {
                display: none;
            }

            .sheet {
                max-width: none;
                padding: 0;
                border: none;
            }
        }

        @page {
            size: letter;
            margin: 0.4in;
        }
    `,

    render({ inputs, dispatch, events }) {
        const { sheet } = inputs;

        const row = (item: SheetItem) => html`
            <div class="row ${item.mandatory ? "mandatory" : ""}" data-testid="sheet-row">
                <span class="boxes" aria-hidden="true">
                    ${Array.from({ length: item.boxes }, () => html`<span class="box"></span>`)}
                </span>
                <span class="t">${item.title}</span>
                ${item.dueHint ? html`<span class="due">${item.dueHint}</span>` : nothing}
            </div>
        `;

        const isEmpty = sheet.groups.length === 0 && sheet.extra.length === 0;
        const itemCount =
            sheet.groups.reduce((n, g) => n + g.sections.reduce((m, s) => m + s.items.length, 0), 0) +
            sheet.groups.reduce((n, g) => n + g.sections.length, 0);
        const dense = itemCount > 30;

        return html`
            <div class="screen-only">
                <div class="actions">
                    <button
                        class="print-btn"
                        data-testid="print-sheet-print"
                        ${listen("click", () => {
                            dispatch(new events.printRequested({ detail: undefined }));
                            globalThis.print();
                        })}
                    >
                        PRINT
                    </button>
                    <button
                        class="back-btn"
                        data-testid="print-sheet-back"
                        ${listen("click", () => dispatch(new events.back({ detail: undefined })))}
                    >
                        BACK TO TODAY
                    </button>
                </div>
                <p class="note">
                    Printing records this sheet. Tomorrow morning the app asks for its results
                    before the day rolls over. To save a PDF, choose Save as PDF in the print dialog.
                </p>
            </div>

            <article class="sheet ${dense ? "dense" : ""}" aria-label="Daily sheet">
                <header>
                    <div class="title">
                        Daily Docket <span class="date">${inputs.dayLabel}</span>
                    </div>
                    <div class="meta">
                        ${inputs.hideScore ? nothing : html`Score ${Math.round(inputs.score)} · `}<b>Bold</b>
                        = mandatory · ✓ done · ✕ skipped · blank = not done
                    </div>
                </header>
                ${isEmpty
                    ? html`<p class="empty">Nothing is due today.</p>`
                    : html`
                          ${sheet.groups.map(
                              (group) => html`
                                  <div class="group" data-testid="sheet-group-${group.kind}">
                                      <div class="group-title">
                                          ${group.kind === "routine" ? "Routines" : "Tasks"}
                                      </div>
                                      <div class="cols">
                                          ${group.sections.map(
                                              (section) => html`
                                                  <section>
                                                      <h2>${timeOfDayLabel(section.slot)}</h2>
                                                      ${section.items.map(row)}
                                                  </section>
                                              `,
                                          )}
                                      </div>
                                  </div>
                              `,
                          )}
                          ${sheet.extra.length
                              ? html`
                                    <h2>If there's time</h2>
                                    <div class="extra">${sheet.extra.map(row)}</div>
                                `
                              : nothing}
                      `}
                <footer>
                    <div class="notes">
                        Notes <span class="line"></span><span class="line"></span>
                    </div>
                    <div>Tomorrow morning: open the app and file this report.</div>
                </footer>
                <div class="official">FOR OFFICIAL USE ONLY</div>
            </article>
        `;
    },
});
