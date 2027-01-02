# Paper Daily Sheet, Morning Report and Reinstatement

> Decided 2026-12-28. The record for the printable daily sheet, the morning report that files it,
> and the reinstatement review that recovers from a long collapse.

---

## Why

Working the day from paper keeps the phone off, especially in the hour before bed. The paper has
to feed back into the score, so the next morning the results are entered in the app before the
day rolls over.

Separately: after a long stretch where nothing could be attended to (illness, for example), the
score, skip streaks and remediation counts bury the daily view, and climbing out took months.
Recovery has to be reachable without becoming a reset button.

None of this adds a commitment type, field on a commitment, window type, cadence or band. The
sheet is a view of the existing daily bands; the report replays existing actions (complete, skip,
log progress) on the sheet's day; reinstatement clears existing counters.

---

## The printed sheet

- One Letter page, portrait. **Routines above Tasks** (by `Task.kind`, never inferred from
  recurrence); each group is two columns grouped by time of day (Morning, Afternoon, Evening,
  Bedtime, Anytime), and an empty group is omitted. Within each slot, mandatory items come first
  in bold, then suggested, in stable task order. The sheet is the full day, independent of the
  Today view's Routines/Tasks/Both filter. The vertical split between groups flexes with content.
  Heavy days tighten spacing; extreme loads overflow to a second page, never clipped or dropped.
- Header carries "FOR OFFICIAL USE ONLY".
- Radar and backlog items go in a small "If there's time" strip at the bottom.
- Window items not due today carry a short hint ("by Fri", "by 1/3").
- Multiple-per-day items get one box per remaining completion.
- Marks: ✓ done, ✕ skipped on purpose, blank = not done.
- Printing (the Print button) records the sheet: `AppState.printedSheet = {day, taskIds,
  extraIds, activity, groups?}`: the app day and the ids on it in exact reading order (routines
  then tasks). `groups` is optional (absent on older records) and lists each kind + slot section
  with its `ids` and `mandatoryIds`, so the report can mirror the paper.

## The morning report

- Offered only for **yesterday's sheet**, and only when a sheet was printed for yesterday. The
  paper is the record, so the report is not a general undo.
- While a report is pending, startup **does not roll over**: the app opens on the report screen,
  and the day's rollover runs after it is filed or set aside.
- Each sheet item is marked done, skipped (recurring only) or not done; the screen lists items in
  the sheet's order so it can be read straight off the paper. Items already done in the app that
  day show as done and cannot be changed.
- Filing replays the marks as of 21:00 on the sheet's day: done → the normal completion (milestones
  log progress instead), skipped → the normal skip, with the same scoring, remediation, streak and
  docket-cleared rules as tapping them in the app on that day. Then the normal rollover runs, so
  everything left "not done" is charged as an ordinary miss.
- "Set aside" files nothing and runs the normal rollover. Either way the sheet is cleared.
- A sheet older than yesterday is dropped at startup with no report.

## Reinstatement review

**Eligible** when the last reinstatement was at least 120 days ago (or never), and either:

- the score has been under 40 at the start of every app day for 7 or more days in a row
  (`AppState.lowScoreSince`), or
- the app was reopened after 14 or more days unopened, within the 14 days after that return
  (`AppState.absenceReturnedOn`).

When eligible, the daily view shows an offer so it can't be forgotten for months. It is not
reachable otherwise.

**The review is the price.** Every open commitment with a skip streak, snooze count, remediation
count or a miss is listed, and each needs a decision before the review can be filed:

- **Keep** (optionally at a different tier),
- **Pause 4 weeks** (comes back on its own),
- **Remove** (deleted).

**Filing** then, for every commitment: clears skip streak, remediation count, snooze count and
snooze; one-time tasks that were marked missed and kept are revived for today. The score is raised
to 70 (the bottom of Citizen) if it is lower. `lastReinstatedOn` is set to today and the eligibility
markers are cleared.

**Migration (schema 8):** a score already under 40 when tracking starts is treated as having been
low for 7 days, so a long-standing collapse is eligible straight away.
