import { expect, test, type Page } from "@playwright/test";

/**
 * ekido-ai/ekido-internal#201 (1 of 3): the /assistant screen, with the Platform mocked in the browser.
 *
 * - Signed out, the screen asks for sign-in instead of showing the chat.
 * - Signed in, sending a message gets the assistant's reply, and the reply's "Start this job" button
 *   goes to /train?recipe=<id>.
 *
 * The Platform is answered by page.route (the stand-in pattern from signed-out-calls.e2e.ts), so these
 * run in the default local setup against the mock coordinator: no real account and no real assistant.
 */

const ME = {
  user_id: "u-e2e",
  email: "e2e@example.com",
  name: "E2E",
  orgs: [{ org_id: "org-e2e", name: "E2E Team", role: "owner" }],
};

/** The page asks /v1/me only when this browser remembers a sign-in (src/lib/platform/account-hint.ts). */
async function rememberSignIn(page: Page) {
  await page.addInitScript(() => localStorage.setItem("ekido.account", "1"));
}

test("signed out, /assistant asks for sign-in", async ({ page }) => {
  await page.route("**/v1/me", (route) =>
    route.fulfill({ status: 401, json: { error: "SIGN_IN_REQUIRED", detail: "Sign in first." } }),
  );
  await page.goto("/assistant");
  await expect(page.getByRole("heading", { name: "Sign in to talk to the assistant" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Email me a sign-in link" })).toBeVisible();
  await expect(page.getByLabel("Describe the job")).toHaveCount(0);
});

test("signed in, a message gets a reply and Start this job goes to /train?recipe=<id>", async ({ page }) => {
  await rememberSignIn(page);
  let sent: { message?: string; org_id?: string } | undefined;
  await page.route("**/v1/me", (route) => route.fulfill({ json: ME }));
  await page.route("**/v1/assistant/messages", async (route) => {
    sent = route.request().postDataJSON() as { message?: string; org_id?: string };
    await route.fulfill({
      json: {
        reply: "Ticket sorter fits: it sorts each message into complaint, order, question, refund or other.",
        conversation_id: "conv-e2e",
        proposal: { recipe_id: "ticket-sorter-hinglish", next: "upload" },
      },
    });
  });

  await page.goto("/assistant");
  await page.getByLabel("Describe the job").fill("Sort customer messages into complaint, order or question");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(
    page.getByText("Ticket sorter fits: it sorts each message into complaint, order, question, refund or other."),
  ).toBeVisible();
  expect(sent?.org_id, "the message went to the signed-in team").toBe("org-e2e");
  expect(sent?.message, "the message sent is the one typed").toContain("Sort customer messages");

  const start = page.getByRole("link", { name: "Start this job" });
  await expect(start).toHaveAttribute("href", "/train?recipe=ticket-sorter-hinglish");
  await start.click();
  await expect(page).toHaveURL(/\/train\?recipe=ticket-sorter-hinglish$/);
});
