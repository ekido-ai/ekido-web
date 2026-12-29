import { expect, test } from "@playwright/test";
import { useFakeChain } from "./fake-chain";
import { REMOTE, ROUTES } from "./routes";

/**
 * Page smoke tests (ticket P1): one test per route under src/app/.
 * Each test checks the page loads with status 200, has no console errors, shows its main heading
 * and doesn't scroll sideways. The "phone" project (Pixel 7, 412 px) and a 375 px pass below cover small screens.
 *
 * The routes live in e2e/routes.ts.
 */
/** Routes that fail because of a real bug: the test is marked test.fail() with the issue, and turns red once it's fixed. */
const KNOWN_BUGS: Record<string, string> = {};

// Against the local build, Base Sepolia RPC traffic goes to a fake (e2e/fake-chain.ts) so the run doesn't depend on
// public servers that rate-limit. Against a deployed site (E2E_BASE_URL) the real chain is read, as users see it.
for (const path of ROUTES) {
  test(`${path} loads cleanly`, async ({ page }) => {
    if (KNOWN_BUGS[path]) test.fail(true, `known bug ${KNOWN_BUGS[path]}`);

    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    const unanswered = REMOTE ? [] : await useFakeChain(page);
    page.on("pageerror", (error) => errors.push(error.message));
    // "Failed to load resource" console errors don't name the URL, so record failing responses alongside them.
    const badResponses: string[] = [];
    page.on("response", (response) => {
      if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
    });

    // The ticket asks for no sideways scroll at 375 px, narrower than the Pixel 7 profile.
    if (test.info().project.name === "phone") await page.setViewportSize({ width: 375, height: 812 });

    const response = await page.goto(path);
    expect(response?.status(), "HTTP status").toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first(), "main heading").toBeVisible();

    await page.waitForLoadState("networkidle");
    // React reports a text the server wrote differently only once that part of the page is live, a moment after the network is quiet.
    await page.waitForTimeout(1500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "the page scrolls sideways").toBeLessThanOrEqual(0);
    expect(unanswered, "RPC calls the fake chain couldn't answer (add them to e2e/fake-chain.ts)").toEqual([]);
    expect(errors, `console errors (failing responses: ${[...new Set(badResponses)].join(", ") || "none"})`).toEqual([]);
  });
}

// /chain has two ways to read history: the coordinator's index (one request) or a scan of the chain. The smoke
// test above only proves the page loads; this proves the index path is taken and its result reconciles.
test("/chain reads history from the index and reconciles", async ({ page }) => {
  test.skip(REMOTE, "Needs the mock coordinator's index and the fake chain.");
  const unanswered = await useFakeChain(page);
  const indexCalls: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/chain/logs") indexCalls.push(request.url());
  });

  await page.goto("/chain");
  await expect(page.getByText(/Event history came from our index in one request/)).toBeVisible();
  await expect(page.getByText(/^\d+ of \d+ agree$/)).toBeVisible();
  expect(indexCalls, "one request to the index").toHaveLength(1);
  expect(unanswered, "RPC calls the fake chain couldn't answer").toEqual([]);
});
