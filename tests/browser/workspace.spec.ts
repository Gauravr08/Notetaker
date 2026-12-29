import { test, expect } from "@playwright/test";
test("search, edit, reload and restore", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Search and library" }).click();
  await page.getByLabel("Search notes").fill("hierarchy");
  await page.getByRole("link", { name: /Visual hierarchy/ }).click();
  const editor = page.locator('[contenteditable="true"]').first();
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Test marker");
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(editor).toContainText("Test marker");
  await page.getByRole("button", { name: "Search and library" }).click();
  await page.getByRole("button", { name: "History" }).click();
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: /Restore/ })
    .first()
    .click();
  await expect(editor).not.toContainText("Test marker");
});

test("restore a deleted page from trash", async ({ page }) => {
  await page.goto("/?binder=1&page=1");
  await page.getByRole("button", { name: "Delete Typography basics" }).click();
  await page.getByRole("button", { name: "Delete page", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Delete Typography basics" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Search and library" }).click();
  await page.getByRole("button", { name: "Trash", exact: true }).click();
  await page
    .getByRole("button", { name: /Restore page.*Typography basics/ })
    .click();
  await expect(
    page.getByRole("button", { name: "Delete Typography basics" }),
  ).toHaveCount(1);
});
test("exported snapshot opens as an independent database", async ({
  request,
}, testInfo) => {
  const { DatabaseSync } = await import("node:sqlite");
  const { writeFileSync } = await import("node:fs");
  const file = testInfo.outputPath("restored.db");
  const response = await request.get("/api/backup");
  expect(response.ok()).toBeTruthy();
  writeFileSync(file, await response.body());
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    expect(db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
      "ok",
    );
    expect(db.prepare("SELECT title FROM pages WHERE id=1").get()?.title).toBe(
      "Visual hierarchy",
    );
  } finally {
    db.close();
  }
});

test("FSRS grade records study activity and schedules the next review", async ({
  page,
}) => {
  await page.goto("/?view=revision");
  await expect(
    page.getByRole("button", { name: "Good", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Good", exact: true }).click();
  await expect(page.getByRole("progressbar")).not.toHaveAttribute(
    "aria-valuenow",
    "0",
  );
  await page.getByRole("button", { name: "Search and library" }).click();
  await page.getByRole("button", { name: "Study", exact: true }).click();
  await expect(page.getByText("Active days", { exact: false })).toBeVisible();
  await expect(page.locator("time").first()).toBeVisible();
});

test("streamed preview validates source excerpts and shows the diff", async ({
  page,
}) => {
  await page.goto("/?binder=1&page=1");
  await page.getByRole("button", { name: "Organize Fair from Rough" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Generate preview" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.locator("blockquote")).toContainText("Look at the poster");
  await expect(modal).not.toContainText("Invented statement");
  await expect(modal.locator("ins").first()).toBeVisible();
  await expect(modal.locator("del").first()).toBeVisible();
  await modal.getByText(/Choose which blocks/).click();
  await modal.getByRole("checkbox", { name: "Contrast" }).uncheck();
  await expect(modal.locator(".ProseMirror")).not.toContainText("Contrast");
  await expect(modal.locator(".ProseMirror")).toContainText(
    "Compare two layouts.",
  );
});
test("phone navigation, focus and dismiss", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?binder=1&page=1");
  await page.getByRole("button", { name: "Show page list" }).click();
  await page.getByRole("button", { name: /p.2.*Typography basics/ }).click();
  await expect(page.getByLabel("Page title")).toHaveValue("Typography basics");
  const library = page.getByRole("button", { name: "Search and library" });
  await library.click();
  await expect(page.getByLabel("Search notes")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("source notes keep verified citations only", async ({ request }) => {
  const result = await request.post("/api/ai/source-notes", {
    data: {
      binderId: 3,
      title: "Geometry",
      text: "A triangle has three sides.",
    },
  });
  expect(result.ok()).toBeTruthy();
  const { page } = await result.json();
  expect(page.fairContent).toContain("triangle has three sides");
  expect(page.fairContent).not.toContain("fake reference");
});
test("failed save survives a network outage and can be recovered", async ({
  page,
}) => {
  await page.goto("/?binder=2&page=4");
  const editor = page.locator('[contenteditable="true"]').first();
  await expect(editor).toBeVisible();
  await page.route("**/*", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await editor.press("Control+End");
  await page.keyboard.type(" Recover this observation");
  await expect(page.getByText(/Save failed/)).toBeVisible({ timeout: 8000 });
  // Close the offline tab before a blur retry. Reopen with the same IndexedDB.
  const fresh = await page.context().newPage();
  await page.close();
  page = fresh;
  await page.goto("/?binder=2&page=4");
  await page.getByRole("button", { name: "Search and library" }).click();
  await page.getByRole("button", { name: "Recovery" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Recover this observation",
  );
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Recover draft" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('[contenteditable="true"]').first()).toContainText(
    "Recover this observation",
  );
});
