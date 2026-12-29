// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { takeReturn } from "@/lib/auth-return";
import { ACCOUNT_HINT_KEY } from "@/lib/platform/account-hint";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { isUsableModel, train, type TeamModel } from "@/lib/platform/train";
import { ModelsList } from "./models-list";

const ORG: Me["orgs"][number] = { org_id: "org-1", name: "Sharma Electronics", role: "owner" };
const ME_WITH_TEAM: Me = { user_id: "u-1", email: "asha@example.com", name: "Asha", orgs: [ORG] };
const ME_NO_TEAM: Me = { user_id: "u-1", email: "asha@example.com", name: "Asha", orgs: [] };

function makeModel(overrides: Partial<TeamModel> = {}): TeamModel {
  return {
    model_id: "00000000-0000-4000-8000-000000000101",
    job_id: "00000000-0000-4000-8000-000000000101",
    state: "SETTLED",
    stage: "passed",
    recipe_id: "ticket-sorter-hinglish",
    recipe_title: "Support ticket sorter (Hinglish)",
    base_model: "Qwen/Qwen2.5-0.5B-Instruct",
    steps_done: 60,
    total_steps: 60,
    moved_devices: 1,
    quality: { metric: "accuracy", floor: 0.8, score: 0.86, passed: true },
    model_ready: true,
    timing: {
      waiting_for_device: false,
      training_seconds: 185,
      steps_per_second: 0.32,
      checking_seconds: null,
      checks_answered: 2,
      check_progress: null,
    },
    payment: { order_id: "ord_1", status: "SETTLED", amount_paise: 118000 },
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(ACCOUNT_HINT_KEY, "1");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("isUsableModel", () => {
  it("keeps settled and checking ready models that did not fail quality", () => {
    expect(isUsableModel(makeModel())).toBe(true);
    expect(
      isUsableModel(
        makeModel({
          state: "COMPLETED",
          stage: "checking",
          quality: { metric: "accuracy", floor: 0.8, score: null, passed: null },
        }),
      ),
    ).toBe(true);
  });

  it("never treats a refunded, failed, cancelled, or non-ready job as a model", () => {
    expect(isUsableModel(makeModel({ state: "REFUNDED", stage: "refunded", model_ready: false }))).toBe(false);
    expect(isUsableModel(makeModel({ state: "REFUNDED", stage: "refunded", model_ready: true }))).toBe(false);
    expect(isUsableModel(makeModel({ state: "FAILED", stage: "refunded", model_ready: true }))).toBe(false);
    expect(isUsableModel(makeModel({ state: "CANCELLED", stage: "cancelled", model_ready: true }))).toBe(false);
    expect(isUsableModel(makeModel({ state: "RUNNING", stage: "training", model_ready: false }))).toBe(false);
    expect(
      isUsableModel(
        makeModel({
          state: "SETTLED",
          stage: "passed",
          model_ready: true,
          quality: { metric: "accuracy", floor: 0.8, score: 0.62, passed: false },
        }),
      ),
    ).toBe(false);
  });
});

describe("ModelsList", () => {
  it("shows signed-out without calling /v1/me when there is no account hint", async () => {
    localStorage.removeItem(ACCOUNT_HINT_KEY);
    const meSpy = vi.spyOn(platform, "me");
    const modelsSpy = vi.spyOn(train, "models");

    renderEn(<ModelsList />);

    expect(await screen.findByText("Sign in to see your models")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login");
    fireEvent.click(screen.getByRole("link", { name: "Sign in" }));
    expect(takeReturn()).toBe("/models");
    expect(meSpy).not.toHaveBeenCalled();
    expect(modelsSpy).not.toHaveBeenCalled();
  });

  it("shows signed-out when /v1/me returns 401", async () => {
    vi.spyOn(platform, "me").mockRejectedValue(new PlatformError(401, "SIGN_IN_REQUIRED", "Sign in."));
    renderEn(<ModelsList />);

    expect(await screen.findByText("Sign in to see your models")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login");
  });

  it("shows the loading state before the API responds", () => {
    vi.spyOn(platform, "me").mockReturnValue(new Promise(() => {}));
    renderEn(<ModelsList />);

    expect(screen.getByRole("status").textContent).toContain("your team's models");
  });

  it("shows the no-team state when the user has no organisation", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_NO_TEAM);
    const modelsSpy = vi.spyOn(train, "models");
    renderEn(<ModelsList />);

    expect(await screen.findByText("Make a team first")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Settings" }).getAttribute("href")).toBe("/settings");
    expect(modelsSpy).not.toHaveBeenCalled();
  });

  it("shows the empty state with one clear action when there are no models", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_WITH_TEAM);
    vi.spyOn(train, "models").mockResolvedValue([]);
    renderEn(<ModelsList />);

    expect(await screen.findByText("No models yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Train your first model" }).getAttribute("href")).toBe("/train");
  });

  it("never shows a refunded or failed job as a model and shows empty state when only refunded jobs arrive", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_WITH_TEAM);
    vi.spyOn(train, "models").mockResolvedValue([
      makeModel({
        model_id: "refunded-1",
        job_id: "refunded-1",
        recipe_title: "Refunded ticket sorter",
        state: "REFUNDED",
        stage: "refunded",
        model_ready: false,
        quality: { metric: "accuracy", floor: 0.8, score: 0.55, passed: false },
      }),
      makeModel({
        model_id: "failed-1",
        job_id: "failed-1",
        recipe_title: "Failed invoice reader",
        state: "FAILED",
        stage: "refunded",
        model_ready: true,
        quality: { metric: "exact_match", floor: 0.8, score: 0.4, passed: false },
      }),
    ]);

    renderEn(<ModelsList />);

    expect(await screen.findByText("No models yet")).toBeTruthy();
    expect(screen.queryByText("Refunded ticket sorter")).toBeNull();
    expect(screen.queryByText("Failed invoice reader")).toBeNull();
  });

  it("renders usable models with exact quality scores and links, while excluding refunded jobs", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_WITH_TEAM);
    vi.spyOn(train, "models").mockResolvedValue([
      makeModel({
        model_id: "model-aaaa1111",
        job_id: "model-aaaa1111",
        recipe_title: "Support ticket sorter (Hinglish)",
        state: "SETTLED",
        stage: "passed",
        quality: { metric: "accuracy", floor: 0.8, score: 0.8634, passed: true },
        model_ready: true,
      }),
      makeModel({
        model_id: "refunded-bbbb2222",
        job_id: "refunded-bbbb2222",
        recipe_title: "Should never appear",
        state: "REFUNDED",
        stage: "refunded",
        model_ready: true,
        quality: { metric: "accuracy", floor: 0.8, score: 0.5, passed: false },
      }),
      makeModel({
        model_id: "00000000-0000-4000-8000-000000000102",
        job_id: "00000000-0000-4000-8000-000000000102",
        recipe_title: "Review sentiment",
        state: "COMPLETED",
        stage: "checking",
        quality: { metric: "accuracy", floor: 0.8, score: null, passed: null },
        model_ready: true,
      }),
    ]);

    renderEn(<ModelsList />);

    expect(await screen.findByText("Support ticket sorter (Hinglish)")).toBeTruthy();
    expect(screen.getByText("Review sentiment")).toBeTruthy();
    expect(screen.getByText("ID model-aaaa1111")).toBeTruthy();
    expect(screen.getByText("ID 00000000…0102")).toBeTruthy();
    expect(screen.queryByText("Should never appear")).toBeNull();
    expect(screen.getByText("Quality test (accuracy): 86.34% (bar 80%), passed.")).toBeTruthy();
    expect(screen.getByText("Quality test (accuracy): waiting for score (bar 80%).")).toBeTruthy();
    expect(screen.getByText("Ready")).toBeTruthy();
    expect(screen.getByText("Checking")).toBeTruthy();
    expect(screen.getByText(/Sharma Electronics/)).toBeTruthy();
    expect(screen.getByText(/2 models/)).toBeTruthy();

    const downloadLinks = screen.getAllByRole("link", { name: "Download" });
    expect(downloadLinks[0].getAttribute("href")).toContain("/models/model-aaaa1111/download");
    const tryLinks = screen.getAllByRole("link", { name: "Try it" });
    expect(tryLinks[0].getAttribute("href")).toBe("/jobs/model-aaaa1111#try-model");
    const openLinks = screen.getAllByRole("link", { name: "Open job" });
    expect(openLinks[0].getAttribute("href")).toBe("/jobs/model-aaaa1111");
  });

  it("shows API unavailable with working retry when the API cannot be reached", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_WITH_TEAM);
    const modelsSpy = vi
      .spyOn(train, "models")
      .mockRejectedValueOnce(new PlatformError(503, "UNAVAILABLE", "down"))
      .mockResolvedValueOnce([makeModel()]);

    renderEn(<ModelsList />);

    expect(await screen.findByText("Ekido is unavailable right now")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Support ticket sorter (Hinglish)")).toBeTruthy();
    expect(modelsSpy).toHaveBeenCalledTimes(2);
  });

  it("shows the error state with working retry on other errors", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_WITH_TEAM);
    const modelsSpy = vi
      .spyOn(train, "models")
      .mockRejectedValueOnce(new PlatformError(500, "INTERNAL_ERROR", "boom"))
      .mockResolvedValueOnce([]);

    renderEn(<ModelsList />);

    expect(await screen.findByText("Couldn't load your models")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(screen.getByText("No models yet")).toBeTruthy());
    expect(modelsSpy).toHaveBeenCalledTimes(2);
  });

  it("shows the finish date when the API gives one, and nothing when it does not", async () => {
    vi.spyOn(platform, "me").mockResolvedValue(ME_WITH_TEAM);
    const other = "00000000-0000-4000-8000-000000000102";
    vi.spyOn(train, "models").mockResolvedValue([
      makeModel({ finished_at: "2026-12-05T10:00:00+00:00" }),
      makeModel({ model_id: other, job_id: other, finished_at: null }),
      makeModel({ model_id: `${other}3`, job_id: `${other}3` }),
    ]);
    renderEn(<ModelsList />);
    await waitFor(() => expect(screen.getAllByText(/^ID /)).toHaveLength(3));
    expect(screen.getAllByText(/Finished .*2026/)).toHaveLength(1);
  });
});
