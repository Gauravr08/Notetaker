import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const [screen, path] of Object.entries({
  Shelf: "/",
  Editor: "/?binder=1&page=1",
  Desk: "/?view=revision",
  Library: "/?binder=1&page=1",
  Contents: "/?binder=1&view=index",
})) {
  test(screen + " accessibility", async ({ page }) => {
    await page.goto(path);
    const search = page.getByRole("button", { name: "Search and library" });
    await expect(search).toBeVisible();
    if (screen === "Library") {
      await search.click();
      await expect(page.getByRole("dialog")).toBeVisible();
    }
    if (screen === "Editor" || screen === "Desk")
      await expect(
        page.locator('[contenteditable="true"]').first(),
      ).toBeVisible();
    const findings = [];
    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 850 });
      if (width === 390 && (screen === "Editor" || screen === "Contents"))
        await expect(page.locator("#folio-sidebar")).toHaveAttribute(
          "aria-hidden",
          "true",
        );
      if (width === 390)
        await page.screenshot({
          animations: "disabled",
          path: "test-results/" + screen + ".png",
        });
      const report = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      for (const v of report.violations)
        findings.push([
          width,
          v.id,
          v.nodes[0].html.slice(0, 145),
          v.nodes[0].failureSummary?.slice(0, 170),
        ]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    expect(findings).toEqual([]);
  });
}
