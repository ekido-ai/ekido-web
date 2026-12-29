import { expect, test, type Page } from "@playwright/test";

/**
 * ekido-ai/ekido-internal#201 (2 of 3): the job page (/jobs/<id>), with the Platform and the inference
 * service mocked in the browser.
 *
 * - A running job shows the live training view: the panel is there at once, and the device's numbers
 *   arrive on the mock coordinator's sample stream (the recording's job is job-sample-0001).
 * - A passed job shows Download and the Try panel. If someone removes the Try panel, the second test
 *   goes red: it asks for the panel's heading, its "Make a test key and try" button and its curl block.
 * - A 404 from predict shows the hosting wait ("being put on a server"); once the mock starts answering,
 *   the page asks again by itself and shows the model's answer.
 *
 * The live-training test waits for the sample stream (~11 s to the first training numbers), so it runs
 * once, on the desktop project; everything else here is fast. The Platform is answered by page.route
 * (the stand-in pattern from signed-out-calls.e2e.ts). JobView asks for the job over a WebSocket first
 * and polls the GET only once that socket closes; the mock coordinator has no /v1/jobs/<id>/live
 * endpoint, so each test closes the socket itself (refuseJobSocket) and the page falls back to polling
 * the mocked GET, as it does for real visitors behind a proxy without WebSockets.
 */

const ME = {
  user_id: "u-e2e",
  email: "e2e@example.com",
  name: "E2E",
  orgs: [{ org_id: "org-e2e", name: "E2E Team", role: "owner" }],
};

function customerJob(over: Record<string, unknown>) {
  return {
    job_id: "job-e2e",
    state: "RUNNING",
    stage: "training",
    recipe_id: "ticket-sorter-hinglish",
    recipe_title: "Ticket sorter",
    base_model: null,
    steps_done: 0,
    total_steps: null,
    moved_devices: 0,
    quality: null,
    model_ready: false,
    payment: null,
    ...over,
  };
}

async function mockJob(page: Page, job: Record<string, unknown>) {
  await page.route(`**/v1/jobs/${job.job_id}`, (route) => route.fulfill({ json: job }));
}

/**
 * JobView opens a WebSocket to /v1/jobs/<id>/live before it ever fetches the job, and starts polling
 * only from the socket's close handler (src/components/train/job-view.tsx). Nothing in the test
 * environment answers that endpoint, so close the socket from the test: the close is the signal the
 * page is waiting for, and the routed GET above is then its answer. (The coordinator's own event
 * stream, /ws/jobs/<id>, is a different socket and is left alone.)
 */
async function refuseJobSocket(page: Page) {
  await page.routeWebSocket("**/v1/jobs/*/live", (ws) => ws.close());
}

test("a running job shows the live training view", async ({ page }, testInfo) => {
  testInfo.skip(
    testInfo.project.name !== "desktop",
    "Waits on the mock coordinator's sample stream; run it once, on desktop.",
  );
  test.setTimeout(90_000);
  // Live mode, as in signed-out-calls.e2e.ts: the live training view reads the coordinator's stream.
  await page.addInitScript(() => {
    localStorage.setItem("ekido.notice", "1");
    localStorage.setItem("ekido.source", "live");
  });
  await mockJob(
    page,
    customerJob({ job_id: "job-sample-0001", stage: "training", steps_done: 12, total_steps: 300 }),
  );
  await refuseJobSocket(page);

  await page.goto("/jobs/job-sample-0001");
  await expect(page.getByText("Training on your examples.")).toBeVisible();

  const panel = page.locator("section", { has: page.getByRole("heading", { name: "Live training view" }) });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Waiting for the first training numbers.")).toBeVisible();
  // The sample stream reaches its first training numbers about 11 s in; then the panel fills in.
  await expect(panel.getByRole("region", { name: "GPU now" }).getByText("Provider A", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText("Waiting for the first training numbers.")).toHaveCount(0);
});

test("a passed job shows Download and the Try panel", async ({ page }) => {
  const jobId = "job-e2e-passed";
  await page.route("**/v1/me", (route) => route.fulfill({ json: ME }));
  await mockJob(
    page,
    customerJob({
      job_id: jobId,
      state: "COMPLETED",
      stage: "passed",
      steps_done: 94,
      total_steps: 94,
      quality: { metric: "accuracy", floor: 0.8, score: 0.9, passed: true },
      model_ready: true,
    }),
  );
  await refuseJobSocket(page);

  await page.goto(`/jobs/${jobId}`);
  await expect(page.getByText("Your model passed its quality bar and is ready.")).toBeVisible();

  const download = page.getByRole("link", { name: "Download the model" });
  await expect(download).toBeVisible();
  await expect(download).toHaveAttribute("href", new RegExp(`/v1/models/${jobId}/download$`));

  // The Try panel. Removing it from the job page turns this test red, as #201 asks.
  await expect(page.getByRole("heading", { name: "Use your model" })).toBeVisible();
  await expect(page.getByText("Try your model", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Make a test key and try" })).toBeVisible();
  await expect(page.getByText("The same call from your own code")).toBeVisible();
  await expect(page.locator("pre", { hasText: "curl -X POST" })).toContainText(`/v1/models/${jobId}/predict`);
});

test("predict 404 shows the hosting wait, then the answer once the model is served", async ({ page }) => {
  const jobId = "job-e2e-passed";
  let served = false;
  await page.route("**/v1/me", (route) => route.fulfill({ json: ME }));
  await page.route("**/v1/orgs/org-e2e/api-keys", (route) =>
    route.fulfill({
      status: 201,
      json: {
        key_id: "key-e2e",
        name: `try-${jobId.slice(0, 8)}`,
        mode: "test",
        prefix: "ek_test_e2e",
        scopes: ["models.predict"],
        created_at: "2026-11-29T00:00:00Z",
        last_used_at: null,
        secret: "ek_test_e2e_secret",
      },
    }),
  );
  await page.route(`**/v1/models/${jobId}/predict`, (route) =>
    served
      ? route.fulfill({ json: { outputs: ["complaint"], usage: { latency_ms: 1200 } } })
      : route.fulfill({ status: 404, json: { error: "NOT_FOUND", detail: "No such model." } }),
  );
  await mockJob(
    page,
    customerJob({
      job_id: jobId,
      state: "COMPLETED",
      stage: "passed",
      steps_done: 94,
      total_steps: 94,
      quality: { metric: "accuracy", floor: 0.8, score: 0.9, passed: true },
      model_ready: true,
    }),
  );
  await refuseJobSocket(page);

  await page.goto(`/jobs/${jobId}`);
  await page.getByRole("button", { name: "Make a test key and try" }).click();
  await expect(page.getByText("export EKIDO_KEY=ek_test_e2e_secret")).toBeVisible();

  // The panel asks again by itself every 15 s while the model is being put on a server. Hold the page's clock so the
  // test can step over that wait.
  await page.clock.install();
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByText("Your model passed and is being put on a server.")).toBeVisible();

  served = true;
  await page.clock.fastForward(16_000);
  await expect(page.getByText("complaint", { exact: true })).toBeVisible();
  await expect(page.getByText("Answered in 1.2 s")).toBeVisible();
});
