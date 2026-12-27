// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { predict } from "@/lib/platform/try-model";
import { TryModel } from "./try-model";

vi.mock("@/lib/platform/try-model", async (original) => ({ ...(await original<object>()), predict: vi.fn() }));
const ask = vi.mocked(predict);
const notServed = () => new PlatformError(404, "NOT_FOUND", "no such model");

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(platform, "me").mockResolvedValue({ orgs: [{ org_id: "o1" }] } as unknown as Me);
  vi.spyOn(platform, "createKey").mockResolvedValue({ secret: "ek_test_x" } as never);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  ask.mockReset();
});

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function openAndAsk() {
  const view = renderEn(<TryModel jobId="job-12345678" recipeId="review-sentiment" />);
  fireEvent.click(screen.getByRole("button"));
  await settle();
  fireEvent.submit(screen.getByRole("textbox").closest("form")!);
  await settle();
  return view;
}

describe("TryModel", () => {
  it("asks again while the model is being hosted, then shows the answer", async () => {
    ask.mockRejectedValueOnce(notServed()).mockResolvedValueOnce({ output: "positive", latencyMs: 900 });
    await openAndAsk();
    expect(screen.getByRole("status").textContent).toContain("is being put on a server");
    await settle(15_000);
    expect(screen.getByText("positive")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("after ten minutes says the model is not served yet, not that the link is wrong", async () => {
    ask.mockImplementation(async () => { throw notServed(); });
    await openAndAsk();
    await settle(40 * 15_000);
    expect(ask).toHaveBeenCalledTimes(41);
    expect(screen.getByText(/not being served yet/)).toBeTruthy();
    expect(screen.queryByText(/Check the link/)).toBeNull();
  });

  it("stops asking once the page is left", async () => {
    ask.mockImplementation(async () => { throw notServed(); });
    const view = await openAndAsk();
    view.unmount();
    await settle(5 * 15_000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("any other refusal is explained at once, without asking again", async () => {
    ask.mockRejectedValueOnce(new PlatformError(401, "INVALID_KEY", "x"));
    await openAndAsk();
    expect(screen.getByText(/not valid or was revoked/)).toBeTruthy();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("without a team it says to make one", async () => {
    vi.spyOn(platform, "me").mockResolvedValue({ orgs: [] } as unknown as Me);
    renderEn(<TryModel jobId="job-12345678" recipeId={null} />);
    fireEvent.click(screen.getByRole("button"));
    await settle();
    expect(screen.getByText("Make a team first.")).toBeTruthy();
  });
});
