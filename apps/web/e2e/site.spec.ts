/**
 * The company pages (/business, /pricing, /book) and the Phase 3 fixes to the
 * checker: the invented-person label, the "whole city to one spot" replay,
 * and the export steps.
 */
import { expect, test, type Request } from "@playwright/test";
import { openApp } from "./helpers";

const PAGES = [
  ["/business/", /masked location data may still show where your users live/],
  ["/pricing/", /Free for people\. Paid checks for companies\./],
  ["/book/", /Book a location leak check/],
] as const;

for (const [path, heading] of PAGES) {
  test(`${path} loads, stays on this site and makes no compliance claim`, async ({ page, context, baseURL }) => {
    const seen: Request[] = [];
    context.on("request", (r) => seen.push(r));
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Site" })).toBeVisible();
    await expect(page.getByText("isn't legal advice", { exact: false })).toBeVisible();
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(csp).toContain("connect-src 'none'");

    const text = (await page.locator("body").innerText()).toLowerCase();
    expect(text).not.toMatch(/\b(dpdp|gdpr)[- ]compliant\b|\bensures? compliance\b|\bcertif(y|ies|ied) (that|you)\b|\banonymous\b/);

    const origin = new URL(baseURL!).origin;
    for (const r of seen) expect(new URL(r.url()).origin, r.url()).toBe(origin);
    expect(errors).toEqual([]);
  });
}

test("every page links to the others", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "For companies" }).click();
  await expect(page).toHaveURL(/\/business\/$/);
  const nav = page.getByRole("navigation", { name: "Site" });
  await nav.getByRole("link", { name: "Pricing" }).click();
  await expect(page).toHaveURL(/\/pricing\/$/);
  await expect(nav.getByRole("link", { name: "Pricing" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Book a check" }).first().click();
  await expect(page).toHaveURL(/\/book\/$/);
  await nav.getByRole("link", { name: "Check a file" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("pricing keeps a person's own check free and sells nothing that isn't built", async ({ page }) => {
  await page.goto("/pricing/");
  const plans = page.locator(".plan");
  await expect(plans).toHaveCount(3);
  await expect(plans.nth(0)).toContainText("Free");
  await expect(plans.nth(0)).toContainText("never behind a payment");
  await expect(plans.nth(1)).toContainText("₹15,000");
  await expect(plans.nth(1)).toContainText("₹25,000 to ₹50,000");
  await expect(plans.nth(2)).toContainText("Not available yet");
  await expect(plans.nth(2).getByRole("link")).toHaveCount(0);
  await page.getByText("Could someone get paid features for free?").click();
  await expect(page.getByText("could be unlocked by someone who edits the page's code", { exact: false })).toBeVisible();
  await expect(plans.nth(2)).not.toContainText("GitHub Action");
  await page.getByText("What's free for companies?").click();
  await expect(page.getByText("The command-line leak test and the GitHub Action are free and open source", { exact: false })).toBeVisible();
});

test("the business page offers the invented 20-user sample from this site", async ({ page, baseURL }) => {
  await page.goto("/business/");
  const link = page.getByRole("link", { name: "Download the invented 20-user sample" });
  expect(new URL((await link.getAttribute("href"))!, baseURL).origin).toBe(new URL(baseURL!).origin);
  const download = page.waitForEvent("download");
  await link.click();
  expect((await download).suggestedFilename()).toBe("sample-company-20-users.csv");
});

test.describe("booking form", () => {
  test("writes an email draft and sends nothing itself", async ({ page, context }) => {
    const sent: string[] = [];
    context.on("request", (r) => {
      if (r.method() !== "GET" || r.postData()) sent.push(`${r.method()} ${r.url()}`);
    });
    await page.goto("/book/");
    await expect(page.getByText("Bookings aren't open")).toHaveCount(0);
    await expect(page.getByText("Don't attach or paste any location data")).toBeVisible();

    await page.getByLabel("Your name").fill("Asha Rao");
    await page.getByLabel("Work email").fill("asha@example.com");
    await page.getByLabel("Company", { exact: true }).fill("Example Deliveries & Co");
    await page.getByLabel("What kind of location data").selectOption("Delivery or quick commerce");
    await page.getByLabel("Roughly how many users").selectOption("10,000 to 100,000");
    await page.getByLabel("When would you like the check?").selectOption("Within a month");
    await page.getByLabel("Anything else").fill("We round to 3 decimals.");

    // The ownership box is required: no draft without it.
    await page.getByRole("button", { name: "Write the email" }).click();
    await expect(page.getByRole("heading", { name: "Your email is ready" })).toHaveCount(0);

    await page.getByLabel("This data belongs to our company").check();
    await page.getByRole("button", { name: "Write the email" }).click();
    await expect(page.getByRole("heading", { name: "Your email is ready" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your email is ready" })).toBeFocused();

    const href = (await page.getByRole("link", { name: "Open in my email app" }).getAttribute("href"))!;
    const url = new URL(href);
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe("bookings@example.com");
    expect(url.searchParams.get("subject")).toBe("Location leak check: Example Deliveries & Co");
    expect(url.searchParams.get("body")).toContain("Users covered: 10,000 to 100,000");
    await expect(page.getByLabel("The email")).toHaveValue(/To: bookings@example\.com/);
    await expect(page.getByLabel("The email")).toHaveValue(/We round to 3 decimals\./);

    expect(sent).toEqual([]);
  });

  test("works with the keyboard alone", async ({ page }) => {
    await page.goto("/book/");
    await page.getByLabel("Your name").focus();
    // Tab reaches every control in order; selects are set once focused (arrow keys differ by platform).
    const order: [string, string | null][] = [
      ["Your name", "Asha Rao"],
      ["Work email", "asha@example.com"],
      ["Company", "Example"],
      ["Your role", null],
      ["What kind of location data do you hold?", "Fitness or sport"],
      ["Roughly how many users does it cover?", "Not sure"],
      ["When would you like the check?", "Just exploring"],
      ["Anything else we should know?", null],
    ];
    for (const [i, [label, value]] of order.entries()) {
      if (i > 0) await page.keyboard.press("Tab");
      const field = page.getByLabel(label, { exact: true });
      await expect(field).toBeFocused();
      if (value === null) continue;
      if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption(value);
      else await page.keyboard.type(value);
    }
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("This data belongs to our company")).toBeFocused();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Write the email" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Your email is ready" })).toBeVisible();
  });
});

test("the invented person is labelled as not you, and the label stays in view while scrolling", async ({ page }) => {
  await openApp(page);
  const banner = page.getByRole("note");
  await expect(banner).toContainText("This is an invented person, not you.");
  await page.mouse.wheel(0, 2500);
  await page.waitForTimeout(300);
  const box = await banner.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeLessThan(10);
  await expect(banner).toBeInViewport();
});

test("the export help gives Google's current steps for Android and iPhone", async ({ page }) => {
  await openApp(page);
  await page.getByText("How do I get my file?").click();
  await expect(page.getByText("Tap Location, then Location services, then Timeline.")).toBeVisible();
  await expect(page.getByText("Tap Location & Privacy, then Export Timeline data.")).toBeVisible();
  await expect(page.getByText(/location-history\.json/)).toBeVisible();
  const links = page.getByRole("link", { name: /Google's instructions for/ });
  await expect(links).toHaveCount(2);
  for (const href of await links.evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))) expect(href).toMatch(/^https:\/\/support\.google\.com\/maps\/answer\/6258979/);
});

test.describe("from a whole city to one spot", () => {
  test("steps from every point to one spot, and only then shows the home", async ({ page }) => {
    await openApp(page);
    const panel = page.locator(".narrow");
    await expect(panel.locator("li.current")).toContainText(/Start with all [\d,]+ points/);
    await expect(page.getByText(/probably live within/)).toHaveCount(0);

    await panel.getByRole("button", { name: "Next step (this shows the likely home)" }).click();
    await expect(panel.locator("li.current")).toContainText("recorded at night");
    // Going on counts as revealing the home in the report too.
    await expect(page.getByText(/probably live within/)).toBeVisible();

    await panel.getByRole("button", { name: "Next step" }).click();
    await panel.getByRole("button", { name: "Next step" }).click();
    await expect(panel.locator("li.current")).toContainText(/One spot: the middle of that circle\. It's \d+ m from the likely home/);
    await expect(panel.getByRole("button", { name: "Next step" })).toBeDisabled();
  });

  test("plays through by itself", async ({ page }) => {
    await openApp(page);
    const panel = page.locator(".narrow");
    await panel.getByRole("button", { name: "Play it (this shows the likely home)" }).click();
    await expect(panel.locator("li.current")).toContainText("One spot", { timeout: 15_000 });
    await expect(panel.getByRole("button", { name: "Play again" })).toBeVisible();
  });

  test("still works with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openApp(page);
    const panel = page.locator(".narrow");
    for (let i = 0; i < 3; i++) await panel.getByRole("button", { name: /^Next step/ }).click();
    await expect(panel.locator("li.current")).toContainText("One spot");
  });
});
