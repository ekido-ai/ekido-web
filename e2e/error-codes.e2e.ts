import { expect, test, type Page } from "@playwright/test";

/**
 * ekido-ai/ekido-internal#201 (3 of 3): every error code shows its sentence.
 *
 * There is no explain-error.ts in ekido-web: the codes live where the client raises them
 * (src/lib/platform/api.ts, assistant.ts, try-model.ts) and the sentences are the Platform's `detail`
 * or the words in messages/en.json. This table walks each code the new screens can meet to the
 * sentence the visitor actually sees. If a code is added, add its row here; if a sentence changes,
 * the row goes red.
 *
 * The Platform is answered by page.route (the stand-in pattern from signed-out-calls.e2e.ts).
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

test("SIGN_IN_REQUIRED: /v1/me refuses, /assistant shows the sign-in panel", async ({ page }) => {
  await page.route("**/v1/me", (route) =>
    route.fulfill({ status: 401, json: { error: "SIGN_IN_REQUIRED", detail: "Sign in first." } }),
  );
  await page.goto("/assistant");
  await expect(page.getByRole("heading", { name: "Sign in to talk to the assistant" })).toBeVisible();
});

test("TOO_MANY_LINKS: the sign-in form shows the wait sentence", async ({ page }) => {
  await page.route("**/v1/me", (route) =>
    route.fulfill({ status: 401, json: { error: "SIGN_IN_REQUIRED", detail: "Sign in first." } }),
  );
  await page.route("**/v1/auth/email/start", (route) =>
    route.fulfill({
      status: 429,
      json: { error: "TOO_MANY_LINKS", detail: "Too many sign-in links.", retry_after: 3600 },
    }),
  );
  await page.goto("/assistant");
  await page.getByLabel("Work email").fill("e2e@example.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Check your inbox first")).toBeVisible();
  await expect(
    page.getByText(
      "We have sent a few sign-in links to this address in the last hour. The newest one still works for 15 minutes from when it was sent.",
    ),
  ).toBeVisible();
});

test("a refused assistant call shows the Platform's sentence for its code", async ({ page }) => {
  await rememberSignIn(page);
  await page.route("**/v1/me", (route) => route.fulfill({ json: ME }));
  await page.route("**/v1/assistant/messages", (route) =>
    route.fulfill({
      status: 429,
      json: { error: "ASSISTANT_BUSY", detail: "The assistant is busy. Wait a minute and try again." },
    }),
  );
  await page.goto("/assistant");
  await page.getByLabel("Describe the job").fill("Sort customer messages into complaint, order or question");
  await page.getByRole("button", { name: "Send" }).click();
  // The assistant renders its error as a <p role="alert"> (assistant-chat.tsx). A bare getByRole("alert")
  // also matches Next's empty route announcer (<div role="alert" id="__next-route-announcer__">), which is
  // a strict-mode violation, so aim at the paragraph itself.
  await expect(page.locator("p[role='alert']")).toHaveText("The assistant is busy. Wait a minute and try again.");
});

test("OFFLINE: an unreachable assistant shows the connection sentence", async ({ page }) => {
  await rememberSignIn(page);
  await page.route("**/v1/me", (route) => route.fulfill({ json: ME }));
  await page.route("**/v1/assistant/messages", (route) => route.abort("connectionrefused"));
  await page.goto("/assistant");
  await page.getByLabel("Describe the job").fill("Sort customer messages into complaint, order or question");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator("p[role='alert']")).toHaveText("Couldn't reach Ekido. Check your connection and try again.");
});

test("JOB_NOT_FOUND: an unknown job id shows the no-such-job sentence", async ({ page }) => {
  await page.route("**/v1/jobs/job-e2e-missing", (route) =>
    route.fulfill({ status: 404, json: { error: "JOB_NOT_FOUND", detail: "No such job." } }),
  );
  // JobView asks for the job over a WebSocket first and only polls this GET once the socket closes
  // (src/components/train/job-view.tsx); the mock coordinator has no /v1/jobs/<id>/live endpoint to
  // refuse it. Close the socket here so the page takes its polling path, as it does behind a proxy
  // without WebSockets.
  await page.routeWebSocket("**/v1/jobs/*/live", (ws) => ws.close());
  await page.goto("/jobs/job-e2e-missing");
  await expect(page.getByText("Couldn't load this job")).toBeVisible();
  await expect(page.getByText("There's no such job in your team.")).toBeVisible();
});
