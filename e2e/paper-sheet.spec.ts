import { expect, test, type Page } from "@playwright/test";
import { fillTitle, openMakeCommitment, readScore } from "./helpers";

// Paper daily sheet, morning report and reinstatement
// (docs/paper-sheet-and-reinstatement.md). Mirrors TESTING.md's "Paper sheet"
// section. Scoring and rollover rules are unit tested in src/data.

const DAY1 = "2026-06-10T09:00:00";
const DAY2 = "2026-06-11T07:30:00";

async function addRoutine(page: Page, title: string) {
    await openMakeCommitment(page);
    await page.getByText("Routine", { exact: true }).click();
    await fillTitle(page, title);
    await page.getByText("T1", { exact: true }).click();
    await page.getByText("COMMIT ROUTINE", { exact: true }).click();
    await page.waitForTimeout(300);
}

async function addTask(page: Page, title: string) {
    await openMakeCommitment(page);
    await page.getByText("Task", { exact: true }).click();
    await fillTitle(page, title);
    await page.getByText("ADD TASK", { exact: true }).click();
    await page.waitForTimeout(300);
}

async function printSheet(page: Page) {
    // window.print() would block headless Chromium; the app only needs the click.
    await page.evaluate(() => {
        window.print = () => undefined;
    });
    await page.getByTestId("print-sheet-open").click();
    await page.getByTestId("print-sheet-print").click();
}

test.describe("Paper sheet", () => {
    test.beforeEach(async ({ page }) => {
        await page.clock.install({ time: new Date(DAY1) });
        await page.goto("/");
    });

    test("routines print above tasks, even when the task was added first", async ({ page }) => {
        await addTask(page, "File taxes");
        await addRoutine(page, "Take medication");
        await page.getByTestId("print-sheet-open").click();
        const routines = page.getByTestId("sheet-group-routine");
        const tasks = page.getByTestId("sheet-group-task");
        await expect(routines.getByTestId("sheet-row")).toHaveText(/Take medication/);
        await expect(tasks.getByTestId("sheet-row")).toHaveText(/File taxes/);
        const r = (await routines.boundingBox())!;
        const t = (await tasks.boundingBox())!;
        expect(r.y + r.height).toBeLessThanOrEqual(t.y + 1);
        await expect(page.getByText("FOR OFFICIAL USE ONLY")).toBeVisible();
    });

    test("the sheet lists today's items with mandatory ones in bold, and back returns to Today", async ({ page }) => {
        await addRoutine(page, "Take medication");
        await page.getByTestId("print-sheet-open").click();
        const row = page.getByTestId("sheet-row").filter({ hasText: "Take medication" });
        await expect(row).toBeVisible();
        await expect(row).toHaveClass(/mandatory/);
        await expect(page.locator("bureau-bottom-nav")).toHaveCount(0);
        await page.getByTestId("print-sheet-back").click();
        await expect(page.getByTestId("print-sheet-open")).toBeVisible();
    });

    test("next morning the report comes first; filing a done item avoids the miss", async ({ page }) => {
        await addRoutine(page, "Take medication");
        await addRoutine(page, "Floss");
        await printSheet(page);

        await page.clock.setSystemTime(new Date(DAY2));
        await page.reload({ waitUntil: "networkidle" });
        await expect(page.getByText("YESTERDAY'S REPORT")).toBeVisible();
        const rows = page.getByTestId("report-row");
        await expect(rows).toHaveCount(2);

        const meds = rows.filter({ hasText: "Take medication" });
        await meds.click();
        await expect(meds.getByTestId("report-mark")).toHaveText("DONE");
        const floss = rows.filter({ hasText: "Floss" });
        await floss.click();
        await floss.click();
        await expect(floss.getByTestId("report-mark")).toHaveText("SKIPPED");
        await page.getByTestId("report-file").click();

        await expect(page.getByText("YESTERDAY'S REPORT")).toHaveCount(0);
        await expect(page.getByTestId("print-sheet-open")).toBeVisible();
        // Filed once: a reload does not bring the report back.
        await page.reload({ waitUntil: "networkidle" });
        await expect(page.getByText("YESTERDAY'S REPORT")).toHaveCount(0);
    });

    test("setting the report aside needs a second tap and charges the misses", async ({ page }) => {
        await addRoutine(page, "Take medication");
        const before = await readScore(page);
        await printSheet(page);

        await page.clock.setSystemTime(new Date(DAY2));
        await page.reload({ waitUntil: "networkidle" });
        await page.getByTestId("report-set-aside").click();
        await expect(page.getByText("YESTERDAY'S REPORT")).toBeVisible();
        await page.getByTestId("report-set-aside").click();
        await expect(page.getByText("YESTERDAY'S REPORT")).toHaveCount(0);
        expect(await readScore(page)).toBeLessThan(before);
    });

    test("no sheet printed: the next day starts normally", async ({ page }) => {
        await addRoutine(page, "Take medication");
        await page.clock.setSystemTime(new Date(DAY2));
        await page.reload({ waitUntil: "networkidle" });
        await expect(page.getByText("YESTERDAY'S REPORT")).toHaveCount(0);
    });
});

test.describe("Reinstatement", () => {
    test("offered when the score has been low for a week; the review must be complete to file", async ({ page }) => {
        await page.clock.install({ time: new Date(DAY1) });
        await page.goto("/");
        await addRoutine(page, "Take medication");
        await expect(page.getByTestId("reinstatement-offer")).toHaveCount(0);

        // Seed a collapse: low score for a week and a long skip streak.
        await page.evaluate(() => {
            const state = JSON.parse(localStorage.getItem("bureau_v1")!);
            state.patriotScore = 8;
            state.lowScoreSince = "2026-06-03";
            state.commitments = state.commitments.map((c: any) => ({ ...c, skipStreak: 40 }));
            localStorage.setItem("bureau_v1", JSON.stringify(state));
        });
        await page.reload({ waitUntil: "networkidle" });

        await page.getByTestId("reinstatement-offer").getByRole("button").click();
        await expect(page.getByText("REINSTATEMENT REVIEW")).toBeVisible();
        await expect(page.getByTestId("review-file")).toBeDisabled();
        await page.getByTestId("review-item").first().getByTestId("review-keep-2").click();
        await page.getByTestId("review-file").click();

        await expect(page.getByTestId("reinstatement-offer")).toHaveCount(0);
        expect(await readScore(page)).toBe(70);
    });
});
