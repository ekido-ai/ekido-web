// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { ACCOUNT_HINT_KEY } from "@/lib/platform/account-hint";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { examples, type ExampleRow, type ExampleSet, type ExampleSetState } from "@/lib/platform/examples";
import en from "../../../messages/en.json";
import hi from "../../../messages/hi.json";
import { ExamplesView } from "./examples-view";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const ME: Me = { user_id: "u-1", email: "asha@example.com", name: "Asha", orgs: [{ org_id: "org-1", name: "Team", role: "owner" }] };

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
    suggest_regenerate: false,
    ...(state === "REVIEW" ? { sample: makeSample() } : {}),
    ...over,
  };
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
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("ExamplesView", () => {
  it("asks a signed-out visitor to sign in without calling the API", async () => {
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

  it("renders approved, training, rejected with refund, and failed with refund states", async () => {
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
    expect(screen.getByRole("status").textContent).toMatch(/refunded in full/i);
    cleanup();

    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("FAILED", { reason: "no device in time" }));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText("Failed")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/refunded in full/i);
    expect(screen.getByText(/no device in time/)).toBeTruthy();
  });

  it("lets members view rows read-only without edit or action buttons", async () => {
    vi.spyOn(platform, "me").mockResolvedValue({ ...ME, orgs: [{ org_id: "org-1", name: "Team", role: "member" }] });
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW"));
    renderEn(<ExamplesView setId="set-1" />);
    expect(await screen.findByText(/Only a team owner or admin/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Mark as bad/ })).toBeNull();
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

    // Mark 6th row (30%) -> suggestion appears.
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 6)" }));
    expect(screen.getByText("6 of 20 marked bad")).toBeTruthy();
    expect(screen.getByText(/More than 25% of these look bad/)).toBeTruthy();

    // Undo 6th row -> back to 25%, suggestion disappears.
    fireEvent.click(screen.getByRole("button", { name: "Undo (Example 6)" }));
    expect(screen.getByText("5 of 20 marked bad")).toBeTruthy();
    expect(screen.queryByText(/More than 25%/)).toBeNull();
  });

  it("allows writing again only once", async () => {
    vi.spyOn(examples, "get").mockResolvedValueOnce(makeSet("REVIEW", { regenerations_left: 1 }));
    const regen = vi.spyOn(examples, "regenerate").mockResolvedValueOnce(makeSet("GENERATING", { regenerations_left: 0 }));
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

  it("sends marked rows on approve and navigates to the training job", async () => {
    const sample = makeSample(20, [0]); // row 1 already removed on server
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW", { sample, removed: 1 }));
    const remove = vi.spyOn(examples, "remove").mockResolvedValue(makeSet("REVIEW", { sample: makeSample(20, [0, 20]), removed: 2 }));
    const approve = vi.spyOn(examples, "approve").mockResolvedValue(makeSet("TRAINING", { job_id: "job-42", training_job_id: "job-42" }));
    renderEn(<ExamplesView setId="set-1" />);
    await screen.findByText("Removed earlier");
    expect(screen.queryByRole("button", { name: /Example 1\)/ })).toBeNull();

    // Mark row 3 (index 20) and row 4 (index 30), undo row 4.
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 3)" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark as bad (Example 4)" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo (Example 4)" }));

    fireEvent.click(screen.getByRole("button", { name: "Approve and start training" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("org-1", "set-1", [20]));
    await waitFor(() => expect(approve).toHaveBeenCalledWith("org-1", "set-1"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/jobs/job-42"));
  });

  it("requires two presses to reject and shows the full refund message", async () => {
    vi.spyOn(examples, "get").mockResolvedValue(makeSet("REVIEW"));
    const reject = vi.spyOn(examples, "reject").mockResolvedValue(makeSet("REJECTED"));
    renderEn(<ExamplesView setId="set-1" />);

    const rejectButton = await screen.findByRole("button", { name: "Reject and refund" });
    expect(screen.getByText(/refunds everything you paid/i)).toBeTruthy();
    fireEvent.click(rejectButton);
    expect(reject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Press again to reject and refund in full" }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith("org-1", "set-1"));
    expect(await screen.findByText(/Everything you paid is refunded in full/)).toBeTruthy();
  });
});

describe("written examples messages", () => {
  it("en.json and hi.json have the same keys for train and examples", () => {
    expect(keyPaths(en.train).sort()).toEqual(keyPaths(hi.train).sort());
    expect(keyPaths(en.examples).sort()).toEqual(keyPaths(hi.examples).sort());
  });
});
