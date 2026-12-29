// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { predict } from "@/lib/platform/try-model";
import { train, type CustomerJob } from "@/lib/platform/train";
import { JobView } from "./job-view";
import { TryModel } from "./try-model";

vi.mock("@/lib/platform/try-model", async (original) => ({ ...(await original<object>()), predict: vi.fn() }));
vi.mock("./live-training", () => ({ LiveTraining: () => null }));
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
  vi.unstubAllGlobals();
  ask.mockReset();
});

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function openAndAsk(serving?: "ready", keyMode?: "test" | "live") {
  const view = renderEn(<TryModel jobId="job-12345678" recipeId="review-sentiment" serving={serving} keyMode={keyMode} />);
  fireEvent.click(screen.getByRole("button"));
  await settle();
  fireEvent.submit(screen.getByRole("textbox").closest("form")!);
  await settle();
  return view;
}

describe("TryModel", () => {
  it.each(["test", "live"] as const)("makes the %s key a ready model accepts and never repeats a 404", async (mode) => {
    ask.mockRejectedValue(notServed());
    await openAndAsk("ready", mode);
    expect(platform.createKey).toHaveBeenCalledWith("o1", "try-job-1234", mode, ["models.predict"]);
    await settle(30_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain("isn’t being served");
  });

  it("asks again while the model is being hosted, then shows the answer", async () => {
    ask.mockRejectedValueOnce(notServed()).mockResolvedValueOnce({ output: "positive", latencyMs: 900 });
    await openAndAsk();
    expect(platform.createKey).toHaveBeenCalledWith("o1", "try-job-1234", "test", ["models.predict"]);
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

describe("JobView after training", () => {
  const job = { job_id: "j", stage: "passed", model_ready: true, serving: "pending" } as CustomerJob;

  it("checks the job after the finished stream closes and stops when ready", async () => {
    let socket: WebSocket;
    vi.stubGlobal("WebSocket", class {
      constructor() { socket = this as unknown as WebSocket; }
      close() {}
    });
    const read = vi.spyOn(train, "job").mockResolvedValue({ ...job, serving: "ready", serving_key: "live" });
    renderEn(<JobView jobId="j" />);
    act(() => {
      socket.onmessage!(new MessageEvent("message", { data: JSON.stringify({ type: "job", job }) }));
      socket.onclose!(new CloseEvent("close"));
    });
    expect(screen.getByRole("status").textContent).toContain("is being put on a server");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link").getAttribute("href")).toContain("/models/j/download");
    await settle(14_999);
    expect(read).not.toHaveBeenCalled();
    await settle(1);
    expect(screen.getByRole("button").textContent).toContain("live key");
    await settle(30_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(platform.createKey).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("stops checking after ten minutes even with a missed check", async () => {
    vi.stubGlobal("WebSocket", undefined);
    const read = vi.spyOn(train, "job").mockResolvedValue(job).mockResolvedValueOnce(job).mockRejectedValueOnce(new Error());
    renderEn(<JobView jobId="j" />);
    await settle();
    await settle(700_000);
    expect(read).toHaveBeenCalledTimes(41);
    expect(screen.getByRole("status").textContent).toContain("not being served yet");
  });

  it.each(["unavailable", undefined] as const)("keeps downloads and stops polling for %s", async (serving) => {
    vi.stubGlobal("WebSocket", undefined);
    const read = vi.spyOn(train, "job").mockResolvedValue({ ...job, serving });
    renderEn(<JobView jobId="j" />);
    await settle();
    await settle(30_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link").textContent).toContain("Download");
    if (serving === "unavailable") {
      expect(screen.getByRole("status").textContent).toContain("you can download it");
      expect(screen.queryByRole("button")).toBeNull();
    } else {
      expect(screen.getByRole("button").textContent).toContain("test key");
    }
  });

  it("resets the check counter when jobId changes", async () => {
    vi.stubGlobal("WebSocket", undefined);
    vi.spyOn(train, "job").mockImplementation(async (id) => ({ ...job, job_id: id }));
    const view = renderEn(<JobView jobId="j1" />);
    await settle();
    expect(screen.getByRole("status").textContent).toContain("try 1");
    await settle(30_000);
    expect(screen.getByRole("status").textContent).toContain("try 3");

    view.rerender(<JobView jobId="j2" />);
    expect(screen.getByRole("status").textContent).toContain("try 1");
    await settle();
    expect(screen.getByRole("status").textContent).toContain("try 1");
  });
});
