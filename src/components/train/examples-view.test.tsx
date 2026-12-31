// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { ACCOUNT_HINT_KEY } from "@/lib/platform/account-hint";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import {
  examples,
  fewExamplesLimits,
  resolveRefundView,
  sampleEntries,
  type ExampleRefund,
  type ExampleRow,
  type ExampleSet,
  type ExampleSetState,
} from "@/lib/platform/examples";
import { train, type Recipe } from "@/lib/platform/train";
import en from "../../../messages/en.json";
import hi from "../../../messages/hi.json";
import { ExamplesView } from "./examples-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const ME: Me = { user_id: "u-1", email: "asha@example.com", name: "Asha", orgs: [{ org_id: "org-1", name: "Team", role: "owner" }] };
const RECIPE: Recipe = {
  few_examples: true,
  recipe_id: "ticket-sorter",
  title: "Ticket sorter",
  task: "classification",
  columns: { input: "text", answer: "label" },
  labels: ["order", "complaint"],
  metric: "accuracy",
  floor: 0.8,
  quality_terms: "80% accuracy or refund",
};

function makeSample(count = 20, removedIndices: number[] = []): ExampleRow[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i * 10,
    removed: removedIndices.includes(i * 10),
    text: `written row ${i + 1}`,
    label: i % 2 === 0 ? "order" : "complaint",
  }));
}

function makeSet(state: ExampleSetState, over: Partial<ExampleSet> = {}): ExampleSet {
  return {
    distillation_id: "set-1",
    order_id: "ord-1",
    state,
    generated_rows: state === "GENERATING" ? 0 : 970,
    removed: 0,
    regenerations_left: 1,
    training_job_id: state === "TRAINING" ? "job-99" : null,
    reason: null,
    recipe_id: RECIPE.recipe_id,
    created_at: "2026-12-30T10:00:00Z",
    columns: RECIPE.columns,
    ...(state === "REVIEW" ? { sample: makeSample(), suggest_regenerate: false } : {}),
    ...over,
  };
}

function mutation(state: ExampleSetState, over: Partial<ExampleSet> = {}) {
  const result = makeSet(state, over);
  delete result.created_at;
  delete result.recipe_id;
  delete result.columns;
  return result;
}

function keyPaths(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
    keyPaths(v, prefix ? `${prefix}.${k}` : k),
  );
}

beforeEach(() => {
  push.mockReset();
  localStorage.setItem(ACCOUNT_HINT_KEY, "1");
  vi.spyOn(platform, "me").mockResolvedValue(ME);
  vi.spyOn(train, "recipes").mockResolvedValue([RECIPE]);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("ExamplesView", () => {
  it("ignores a late error from the previous example set", async () => {
    const old = Promise.withResolvers<ExampleSet>();
    vi.spyOn(examples, "get").mockReturnValueOnce(old.promise).mockResolvedValue(makeSet("REVIEW", { distillation_id: "set-2" }));
    const view = renderEn(<ExamplesView setId="set-1" />);
    await waitFor(() => expect(examples.get).toHaveBeenCalled());
    view.rerender(<ExamplesView setId="set-2" />);
    await screen.findByText("written row 1");
    await act(async () => old.reject(new PlatformError(404, "NOT_FOUND", "missing")));
    expect(screen.queryByText("written row 1")).toBeTruthy();
  });

  it("asks a signed-out visitor to sign in without requesting account data", async () => {
    localStorage.clear();
    const me = vi.spyOn(platform, "me");
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Sign in to review written examples")).toBeTruthy();
    expect(me).not.toHaveBeenCalled();
  });

  it("shows empty state when the user has no team", async () => {
    vi.spyOn(platform, "me").mockResolvedValue({ ...ME, orgs: [] });
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Create a team first")).toBeTruthy();
  });

  it("handles 404, 403, offline, and 429 rate limit errors", async () => {
    vi.spyOn(examples, "get").mockRejectedValueOnce(new PlatformError(404, "NOT_FOUND", "missing"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Written examples not found")).toBeTruthy();
    cleanup();

    vi.spyOn(examples, "get").mockRejectedValueOnce(new PlatformError(403, "FORBIDDEN", "denied"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/This account may not do that/)).toBeTruthy();
    cleanup();

    vi.spyOn(examples, "get").mockRejectedValueOnce(new PlatformError(0, "OFFLINE", "down"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/Can't reach Ekido/)).toBeTruthy();
    cleanup();

    vi.spyOn(examples, "get").mockRejectedValueOnce(new PlatformError(429, "RATE_LIMITED", "slow", 12));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/Wait 12 seconds and try again/)).toBeTruthy();
  });

  it("renders writing state and says the page can be closed", async () => {
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("GENERATING"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Writing")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/never used for writing new ones/i);
    expect(screen.getByRole("status").textContent).toMatch(/close this page/i);
  });

  it("renders approved, training, rejected, and failed states without assuming refund on old servers", async () => {
    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("APPROVED"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Approved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start training" })).toBeTruthy();
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("TRAINING"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Training")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open training job" }).getAttribute("href")).toBe("/jobs/job-99");
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("REJECTED"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Rejected")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("You rejected these written examples.");
    expect(document.body.textContent).not.toMatch(/refund/i);
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("FAILED", { reason: "no device in time" }));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Failed")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Writing the examples did not finish.");
    expect(document.body.textContent).not.toMatch(/refund/i);
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    expect(screen.getByText(/No device was available in time/)).toBeTruthy();
  });

  it("shows task name, date, and server column names/order, and hides sets without an enabled recipe", async () => {
    const sample: ExampleRow[] = [
      { index: 0, removed: false, category: "order", customer_note: "where is my box?", internal_tag: "secret" },
    ];
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("REVIEW", {
        recipe_id: "ticket-sorter",
        created_at: "2026-12-30T10:00:00Z",
        columns: { input: "customer_note", answer: "category" },
        sample,
      }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Ticket sorter · Dec 30, 2026 · 970 written examples ready")).toBeTruthy();
    const terms = Array.from(document.querySelectorAll("dt")).map((el) => el.textContent);
    expect(terms).toEqual(["customer_note", "category"]);
    expect(screen.queryByText("internal_tag")).toBeNull();
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("REVIEW", { recipe_id: "other" }));
    renderEn(<ExamplesView setId="set-1" />);
    await screen.findByText("Back to Train");
    expect(screen.queryByText("written row 1")).toBeNull();
  });

  it("does not request a set when the feature is off", async () => {
    vi.mocked(train.recipes).mockResolvedValue([{ ...RECIPE, few_examples: false }]);
    const get = vi.spyOn(examples, "get");
    renderEn(<ExamplesView setId="set-1" />);
    await screen.findByText("Back to Train");
    expect(get).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/written examples/i);
  });

  it("polls writing and approved states and stops when training starts", async () => {
    vi.useFakeTimers();
    try {
      const get = vi.spyOn(examples, "get")
        .mockResolvedValueOnce(makeSet("GENERATING"))
        .mockResolvedValueOnce(makeSet("APPROVED"))
        .mockResolvedValueOnce(makeSet("TRAINING"));
      await act(async () => { renderEn(<ExamplesView setId="set-1" />); });
      expect(screen.getByText("Writing")).toBeTruthy();
      await act(async () => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText("Approved")).toBeTruthy();
      await act(async () => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText("Training")).toBeTruthy();
      await act(async () => vi.advanceTimersByTimeAsync(6000));
      expect(get).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows refund money from the server for every status and state", async () => {
    // 1. refunded (never promises a day)
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("REJECTED", { refund: { status: "refunded", amount_paise: 17523 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/₹175\.23 has been refunded/)).toBeTruthy();
    expect(document.body.textContent).toMatch(/refunded in full/i);
    expect(document.body.textContent).not.toMatch(/\bday(s)?\b/i);
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    cleanup();

    // 2. refunded with zero amount -> never say refunded
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("FAILED", { refund: { status: "refunded", amount_paise: 0 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Failed")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refund/i);
    cleanup();

    // 3. pending
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("FAILED", { refund: { status: "pending", amount_paise: 17523 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/Your refund of ₹175\.23 is still going through\. We are on it\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refunded/i);
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    cleanup();

    // 4. retry on REJECTED for admin -> shows button, pressing asks again and refreshes
    vi.spyOn(platform, "me").mockResolvedValueOnce({ ...ME, orgs: [{ org_id: "org-1", name: "Team", role: "admin" }] });
    vi.spyOn(examples, "get")
      .mockResolvedValueOnce(makeSet("REJECTED", { refund: { status: "retry", amount_paise: 17523 } }))
      .mockResolvedValueOnce(makeSet("REJECTED", { refund: { status: "refunded", amount_paise: 17523 } }));
    const retryReject = vi.spyOn(examples, "reject").mockResolvedValueOnce(mutation("REJECTED"));
    renderEn(<ExamplesView setId="set-1" />);
    const retryBtn = await screen.findByRole("button", { name: "Retry refund" });
    expect(document.body.textContent).not.toMatch(/refunded/i);
    fireEvent.click(retryBtn);
    await waitFor(() => expect(retryReject).toHaveBeenCalledWith("org-1", "set-1"));
    expect(await screen.findByText(/₹175\.23 has been refunded/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    cleanup();

    // 5. retry on REJECTED for member -> no button, never says refunded
    vi.spyOn(platform, "me").mockResolvedValueOnce({ ...ME, orgs: [{ org_id: "org-1", name: "Team", role: "member" }] });
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("REJECTED", { refund: { status: "retry", amount_paise: 17523 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/A team owner or admin can ask again/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/refunded/i);
    cleanup();

    // 6. retry on FAILED for owner -> NO button, says we are on it and tries automatically
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("FAILED", { refund: { status: "retry", amount_paise: 17523 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/We are on it and will try again automatically/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry refund" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/refunded/i);
    cleanup();

    // 7. none and unknown status -> no sentence about money
    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("REJECTED", { refund: { status: "none", amount_paise: 0 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Rejected")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refund/i);
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(
      makeSet("FAILED", { refund: { status: "mystery" as ExampleRefund["status"], amount_paise: 17523 } }),
    );
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Failed")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refund/i);
  });

  it("shows TOO_FEW_SEEDS in plain words", async () => {
    vi.spyOn(examples, "get").mockRejectedValueOnce(new PlatformError(422, "TOO_FEW_SEEDS", "raw server text"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Ekido writes more examples from at least 30 training rows. Add more examples to ask for them.")).toBeTruthy();
  });

  it("lets members view rows read-only without edit, put back, or action buttons", async () => {
    vi.spyOn(platform, "me").mockResolvedValue({ ...ME, orgs: [{ org_id: "org-1", name: "Team", role: "member" }] });
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW", { sample: makeSample(20, [0]), removed: 1 }));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/Only a team owner or admin/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Mark as bad/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Put back/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Approve and start training/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reject and refund/ })).toBeNull();
  });

  it("renders HTML inside written rows as plain text only", async () => {
    const sample = makeSample(2);
    sample[0].text = '<img src=x onerror=alert(1)> <script>alert("hi")</script>';
    sample[1].label = "<b>bold</b>";
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW", { sample }));
    const { container } = renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText('<img src=x onerror=alert(1)> <script>alert("hi")</script>')).toBeTruthy();
    expect(screen.getByText("<b>bold</b>")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });

  it("marks bad rows, undoes them, and suggests writing again only above 25%", async () => {
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW"));
    renderEn(<ExamplesView setId="set-1" />);
    await screen.findByText("0 of 20 marked bad");

    // Mark 5 rows (exactly 25%) -> no suggestion.
    for (let i = 1; i <= 5; i++) {
      fireEvent.click(screen.getByRole("button", { name: `Mark as bad (Example ${i})` }));
    }
    expect(screen.getByText("5 of 20 marked bad")).toBeTruthy();
    expect(screen.queryByText(/More than 25%/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Write them again" })).toBeNull();

    // Mark 6th row (30%) -> suggestion appears.
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 6)" }));
    expect(screen.getByText("6 of 20 marked bad")).toBeTruthy();
    expect(screen.getByText(/More than 25% of these look bad/)).toBeTruthy();

    // Undo 6th row -> back to 25%, suggestion disappears.
    fireEvent.click(screen.getByRole("button", { name: "Undo (Example 6)" }));
    expect(screen.getByText("5 of 20 marked bad")).toBeTruthy();
    expect(screen.queryByText(/More than 25%/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Write them again" })).toBeNull();
  });

  it("allows writing again only once", async () => {
    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("REVIEW", { sample: makeSample(20, [0, 10, 20, 30, 40, 50]), removed: 6, suggest_regenerate: true }));
    const regen = vi.spyOn(examples, "regenerate").mockResolvedValueOnce(mutation("GENERATING", { regenerations_left: 0 }));
    renderEn(<ExamplesView setId="set-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Write them again" }));
    await waitFor(() => expect(regen).toHaveBeenCalledWith("org-1", "set-1"));
    expect(await screen.findByText("Writing")).toBeTruthy();
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("REVIEW", { regenerations_left: 0 }));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/already used your one chance/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Write them again" })).toBeNull();
  });

  it("recovers an approval when training could not start", async () => {
    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("REVIEW")).mockResolvedValueOnce(makeSet("APPROVED"));
    vi.spyOn(examples, "approve").mockRejectedValueOnce(new PlatformError(502, "JOB_REFUSED", "internal detail"));
    renderEn(<ExamplesView setId="set-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve and start training" }));
    expect(await screen.findByText("Approved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start training" })).toBeTruthy();
    expect(screen.getByText(/The training job could not start/)).toBeTruthy();
    expect(screen.queryByText("internal detail")).toBeNull();
  });

  it("sends marked rows on approve and navigates to the training job", async () => {
    const sample = makeSample(20, [0]); // row 1 already removed on server
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW", { sample, removed: 1 }));
    const remove = vi.spyOn(examples, "remove").mockResolvedValue(mutation("REVIEW", { sample: makeSample(20, [0, 20]), removed: 2 }));
    const approve = vi.spyOn(examples, "approve").mockResolvedValue(mutation("TRAINING", { job_id: "job-42", training_job_id: "job-42" }));
    renderEn(<ExamplesView setId="set-1" />);
    await screen.findByText("Removed earlier");
    expect(screen.queryByRole("button", { name: "Mark as bad (Example 1)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Put back (Example 1)" })).toBeTruthy();

    // Mark row 3 (index 20) and row 4 (index 30), undo row 4.
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 3)" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 4)" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo (Example 4)" }));

    fireEvent.click(screen.getByRole("button", { name: "Approve and start training" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("org-1", "set-1", [20]));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("org-1", "set-1"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/jobs/job-42"));
  });

  it("puts a saved removed row back via restore and keeps task metadata and local marks", async () => {
    const initial = makeSet("REVIEW", {
      recipe_id: "ticket-sorter",
      created_at: "2026-12-30T10:00:00Z",
      columns: { input: "text", answer: "label" },
      sample: makeSample(20, [0]),
      removed: 1,
    });
    vi.spyOn(examples, "get").mockResolvedValue(initial);
    // Server restore returns the shorter view() without recipe_id/created_at/columns.
    const restore = vi.spyOn(examples, "restore").mockResolvedValue(mutation("REVIEW", { sample: makeSample(20, []), removed: 0 }));

    renderEn(<ExamplesView setId="set-1" />);
    await screen.findByText("Ticket sorter · Dec 30, 2026 · 970 written examples ready");
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 2)" }));
    expect(screen.getByText("2 of 20 marked bad")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Put back (Example 1)" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("org-1", "set-1", [0]));
    expect(await screen.findByText("1 of 20 marked bad")).toBeTruthy();
    expect(screen.queryByText("Removed earlier")).toBeNull();
    expect(screen.getByRole("button", { name: "Mark as bad (Example 1)" })).toBeTruthy();
    expect(screen.getByText("Ticket sorter · Dec 30, 2026 · 970 written examples ready")).toBeTruthy();
  });

  it("resyncs to server state and tells the customer when restore fails", async () => {
    const initial = makeSet("REVIEW", { sample: makeSample(20, [0]), removed: 1 });
    const moved = makeSet("APPROVED", { removed: 1 });
    vi.spyOn(examples, "get").mockResolvedValueOnce(initial).mockResolvedValueOnce(moved);
    const restore = vi.spyOn(examples, "restore").mockRejectedValueOnce(new PlatformError(409, "NOT_IN_REVIEW", "moved"));

    renderEn(<ExamplesView setId="set-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Put back (Example 1)" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("org-1", "set-1", [0]));
    expect(await screen.findByText(/no longer waiting for review/i)).toBeTruthy();
    expect(await screen.findByText("Approved")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Put back/ })).toBeNull();
    cleanup();

    // If restore fails and the re-fetch also fails, keep the row marked as removed and tell the customer.
    vi.spyOn(examples, "get")
      .mockResolvedValueOnce(makeSet("REVIEW", { sample: makeSample(20, [0]), removed: 1 }))
      .mockRejectedValueOnce(new PlatformError(0, "OFFLINE", "down"));
    vi.spyOn(examples, "restore").mockRejectedValueOnce(new PlatformError(0, "OFFLINE", "down"));

    renderEn(<ExamplesView setId="set-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Put back (Example 1)" }));
    expect(await screen.findByText(/Can't reach Ekido/)).toBeTruthy();
    expect(screen.getByText("Removed earlier")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Put back (Example 1)" })).toBeTruthy();
  });

  it("requires two presses to reject, refreshes refund status, and shows retry on gateway failure", async () => {
    vi.spyOn(examples, "get")
      .mockResolvedValueOnce(makeSet("REVIEW"))
      .mockResolvedValueOnce(makeSet("REJECTED", { refund: { status: "refunded", amount_paise: 17523 } }));
    const reject = vi.spyOn(examples, "reject").mockResolvedValueOnce(mutation("REJECTED"));
    renderEn(<ExamplesView setId="set-1" />);

    const rejectButton = await screen.findByRole("button", { name: "Reject and refund" });
    expect(screen.getByText(/cancels the order before training starts and requests a full refund/i)).toBeTruthy();
    fireEvent.click(rejectButton);
    expect(reject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Press again to reject and refund in full" }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith("org-1", "set-1"));
    expect(await screen.findByText(/₹175\.23 has been refunded/)).toBeTruthy();
    cleanup();

    // Reject succeeds, but follow-up status check fails -> no false "refunded" message.
    vi.spyOn(examples, "get")
      .mockResolvedValueOnce(makeSet("REVIEW"))
      .mockRejectedValueOnce(new PlatformError(0, "OFFLINE", "down"));
    vi.spyOn(examples, "reject").mockResolvedValueOnce(mutation("REJECTED"));
    renderEn(<ExamplesView setId="set-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    fireEvent.click(screen.getByRole("button", { name: "Press again to reject and refund in full" }));
    expect(await screen.findByText(/Couldn't check the refund status right now/)).toBeTruthy();
    expect(screen.getByText("Rejected")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refunded/i);
    cleanup();

    // Reject throws GATEWAY_UNREACHABLE after server moved to REJECTED (retry) -> shows Retry refund.
    vi.spyOn(examples, "get")
      .mockResolvedValueOnce(makeSet("REVIEW"))
      .mockResolvedValueOnce(makeSet("REJECTED", { refund: { status: "retry", amount_paise: 17523 } }));
    vi.spyOn(examples, "reject").mockRejectedValueOnce(new PlatformError(502, "GATEWAY_UNREACHABLE", "gateway down"));
    renderEn(<ExamplesView setId="set-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject and refund" }));
    fireEvent.click(screen.getByRole("button", { name: "Press again to reject and refund in full" }));
    expect(await screen.findByRole("button", { name: "Retry refund" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/refunded/i);
  });
});

describe("examples helpers", () => {
  it("falls back when limits are missing or invalid and uses server limits when valid", () => {
    expect(fewExamplesLimits(undefined)).toEqual({ min_train_rows: 30, max_train_rows: 100, min_test_rows: 20 });
    expect(fewExamplesLimits({ min_train_rows: 0, max_train_rows: -5, min_test_rows: 1.5 })).toEqual({
      min_train_rows: 30,
      max_train_rows: 100,
      min_test_rows: 20,
    });
    expect(fewExamplesLimits({ min_train_rows: 15, max_train_rows: 60, min_test_rows: 25 })).toEqual({
      min_train_rows: 30,
      max_train_rows: 60,
      min_test_rows: 25,
    });
  });

  it("maps refund states safely", () => {
    expect(resolveRefundView("REVIEW", { status: "refunded", amount_paise: 100 })).toEqual({ kind: "none" });
    expect(resolveRefundView("REJECTED", undefined)).toEqual({ kind: "none" });
    expect(resolveRefundView("REJECTED", { status: "none", amount_paise: 0 })).toEqual({ kind: "none" });
    expect(resolveRefundView("REJECTED", { status: "refunded", amount_paise: 100 })).toEqual({ kind: "refunded", amountPaise: 100 });
    expect(resolveRefundView("FAILED", { status: "refunded", amount_paise: 0 })).toEqual({ kind: "none" });
    expect(resolveRefundView("FAILED", { status: "pending", amount_paise: 500 })).toEqual({ kind: "pending", amountPaise: 500 });
    expect(resolveRefundView("REJECTED", { status: "retry", amount_paise: 500 })).toEqual({ kind: "retry-button", amountPaise: 500 });
    expect(resolveRefundView("FAILED", { status: "retry", amount_paise: 500 })).toEqual({ kind: "retry-auto", amountPaise: 500 });
  });

  it("reads columns from server metadata without guessing from row keys", () => {
    const row: ExampleRow = { index: 0, removed: false, b: "ans", a: "inp", extra: "x" };
    expect(sampleEntries(row, { input: "a", answer: "b" })).toEqual([
      { key: "a", value: "inp" },
      { key: "b", value: "ans" },
    ]);
    expect(sampleEntries(row)).toEqual([
      { key: "b", value: "ans" },
      { key: "a", value: "inp" },
      { key: "extra", value: "x" },
    ]);
  });
});

describe("written examples messages", () => {
  it("en.json and hi.json have the same keys for train and examples", () => {
    expect(keyPaths(en.train).sort()).toEqual(keyPaths(hi.train).sort());
    expect(keyPaths(en.examples).sort()).toEqual(keyPaths(hi.examples).sort());
  });

  it("does not promise a refund day or assume refunds in explain.REJECTED/FAILED", () => {
    expect(en.examples.explain.REJECTED).not.toMatch(/refund/i);
    expect(en.examples.explain.FAILED).not.toMatch(/refund/i);
    expect(hi.examples.explain.REJECTED).not.toMatch(/रिफ़ंड/);
    expect(hi.examples.explain.FAILED).not.toMatch(/रिफ़ंड/);
    expect(en.examples.refund.refunded).not.toMatch(/\bday(s)?\b/i);
    expect(hi.examples.refund.refunded).not.toMatch(/दिन/);
  });
});
