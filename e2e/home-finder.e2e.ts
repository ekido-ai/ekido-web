import { expect, test } from "@playwright/test";

/*
 * The homepage box (Eval 1 feedback). Two things matter and are easy to break: the page must make no API call for a visitor who has
 * done nothing (ekido-ai/ekido-internal#93), and the finder must work without any server answer, from its own word lists.
 */
test("the homepage makes no /v1 call until the visitor asks, and then finds the job from their words", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/v1/")) calls.push(`${request.method()} ${url.pathname}`);
  });
  await page.goto("/", { waitUntil: "networkidle" });
  expect(calls, "a signed-out visitor who has done nothing").toEqual([]);

  await page.getByRole("textbox", { name: /in your own words/i }).fill("Mere support tickets ko complaint aur refund mein baant do");
  await page.getByRole("button", { name: /find my job/i }).click();
  await expect(page.getByText("Sort support tickets (Hinglish)").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /start with this/i })).toHaveAttribute("href", "/train?recipe=ticket-sorter-hinglish");
  expect(calls.filter((c) => !c.startsWith("GET"))).toEqual([]); // only reads; the typed text is never sent
});

test("a job Ekido cannot do yet says so, and gibberish asks", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const box = page.getByRole("textbox", { name: /in your own words/i });
  await box.fill("Translate my website into Hindi");
  await page.getByRole("button", { name: /find my job/i }).click();
  await expect(page.getByText(/can't do that yet/i)).toBeVisible();
  await box.fill("asdf qwerty zxcv");
  await page.getByRole("button", { name: /find my job/i }).click();
  await expect(page.getByText(/Which of these is closest/i)).toBeVisible();
});
