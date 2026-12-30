import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealLiveSource } from "./real-source";

/** A socket that never opens, like one aimed at a job the coordinator no longer has. */
class DeadSocket {
  static opened: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    DeadSocket.opened.push(url);
  }
  close() {}
}

const provider = (id: string, name: string) => ({ provider_id: id, name, status: "online", gpu: {}, price_per_step_usdc: "0.001" });
const job = "11111111-2222-3333-4444-555555555555";
const selected = "22222222-2222-3333-4444-555555555555";
const event = { id: 1, job_id: job, type: "job.state_changed", ts: "2026-11-07T07:00:00Z", provenance: "SYNTHETIC", data: { from: "ASSIGNED", to: "RUNNING", reason: "" } };

describe("RealLiveSource after a coordinator restart", () => {
  let jobs: unknown[];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", DeadSocket);
    jobs = [{ job_id: job }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        const body = path === "/providers" ? [provider("aaaa", "Provider A")] : path === "/jobs" ? jobs :
          path === `/jobs/${selected}` ? { job_id: selected } :
          path === `/jobs/${selected}/timeline` ? [{ ...event, job_id: selected }] :
          path.endsWith("/timeline") ? [event] : {};
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("drops the old job and reads as connected when the new coordinator has no jobs", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(4500);
    // Following the job, but its socket never opened: the polls answer, so the page is live without it.
    expect(source.getSnapshot().connection).toBe("live");
    expect(source.getSnapshot().state.jobState).toBe("RUNNING");
    expect(source.getSnapshot().noJobs).toBe(false);

    jobs = []; // restarted, empty database
    await vi.advanceTimersByTimeAsync(3500);
    expect(source.getSnapshot().connection).toBe("live");
    // Only the new provider list is left: no job, nothing from the old run.
    expect(source.getSnapshot().state.jobId).toBeNull();
    expect(source.getSnapshot().noJobs).toBe(true); // the screens then show the recorded run
    expect(source.getSnapshot().state.log.every((e) => e.type === "provider.updated")).toBe(true);
    source.stop();
  });

  it("keeps watching the selected job while the latest job is different", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(4500);
    expect(source.getSnapshot().state.jobId).toBe(job);
    source.selectJob(selected);
    await vi.advanceTimersByTimeAsync(8000);
    expect(source.getSnapshot().state.jobId).toBe(selected);
    expect(DeadSocket.opened.at(-1)).toContain(selected);
    source.stop();
  });
});

describe("RealLiveSource on a public server that keeps providers private", () => {
  let providersStatus: number;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", DeadSocket);
    providersStatus = 401;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === "/providers") return new Response(JSON.stringify({ error: "API_LOCKED" }), { status: providersStatus });
        const body = path === "/jobs" ? [{ job_id: job }] : path.endsWith("/timeline") ? [event] : {};
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("still follows the job when the provider list is refused", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(4500);
    expect(source.getSnapshot().connection).not.toBe("offline");
    expect(source.getSnapshot().connection).not.toBe("reconnecting");
    expect(source.getSnapshot().state.jobId).toBe(job);
    expect(source.getSnapshot().state.jobState).toBe("RUNNING");
    source.stop();
  });

  it("still reports a real outage as unreachable", async () => {
    providersStatus = 502;
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(30000);
    expect(["offline", "reconnecting"]).toContain(source.getSnapshot().connection);
    source.stop();
  });
});

describe("RealLiveSource when the coordinator asks it to slow down", () => {
  let calls: string[];
  let limited: boolean;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", DeadSocket);
    calls = [];
    limited = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        calls.push(path);
        if (path === "/providers") return new Response(JSON.stringify({ error: "API_LOCKED" }), { status: 401 });
        if (limited) return new Response(JSON.stringify({ error: "RATE_LIMITED" }), { status: 429, headers: { "Retry-After": "20" } });
        const body = path === "/jobs" ? [{ job_id: job }] : path.endsWith("/timeline") ? [event] : {};
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for a private provider list once, not on every poll", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls.filter((c) => c === "/providers")).toHaveLength(1);
    expect(source.getSnapshot().connection).not.toBe("offline");
    source.stop();
  });

  it("treats a 429 as a pause, not a lost connection, and resumes after Retry-After", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(4500);
    limited = true;
    await vi.advanceTimersByTimeAsync(3100);
    const during = calls.length;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(calls.length).toBe(during);
    expect(source.getSnapshot().connection).not.toBe("offline");
    expect(source.getSnapshot().connection).not.toBe("reconnecting");
    expect(source.getSnapshot().error).toMatch(/slow down/);
    limited = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls.length).toBeGreaterThan(during);
    expect(source.getSnapshot().error).toBeNull();
    source.stop();
  });
});

/** A socket that a browser shield or network refuses: it closes straight away, every time. */
class BlockedSocket {
  static attempts = 0;
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    BlockedSocket.attempts += 1;
    setTimeout(() => {
      this.onerror?.();
      this.onclose?.();
    }, 50);
  }
  close() {}
}

describe("RealLiveSource when the browser blocks the WebSocket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    BlockedSocket.attempts = 0;
    vi.stubGlobal("WebSocket", BlockedSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === "/providers") return new Response(JSON.stringify({ error: "API_LOCKED" }), { status: 401 });
        const body = path === "/jobs" ? [{ job_id: job }] : path.endsWith("/timeline") ? [event] : {};
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("stays live on polling instead of reporting a lost connection", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    const seen = new Set<string>();
    source.subscribe(() => seen.add(source.getSnapshot().connection));
    source.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(source.getSnapshot().connection).toBe("live");
    expect(source.getSnapshot().state.jobState).toBe("RUNNING");
    expect(seen.has("reconnecting")).toBe(false);
    expect(seen.has("offline")).toBe(false);
    source.stop();
  });

  it("backs off between socket attempts instead of retrying every 1.5 s", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(BlockedSocket.attempts).toBeLessThanOrEqual(8);
    expect(BlockedSocket.attempts).toBeGreaterThanOrEqual(3);
    source.stop();
  });
});

describe("RealLiveSource for a signed-out visitor (ekido-ai/ekido-internal#93)", () => {
  let calls: string[];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", DeadSocket);
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        calls.push(path);
        if (path === "/providers") return new Response(JSON.stringify([provider("aaaa", "Provider A")]), { status: 200 });
        const body = path === "/jobs" ? [{ job_id: job }] : path.endsWith("/timeline") ? [event] : {};
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("never asks for the provider list, and still follows the job", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.setProvidersReadable(false);
    source.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).not.toContain("/providers");
    expect(calls).toContain("/jobs");
    expect(source.getSnapshot().state.jobId).toBe(job);
    expect(source.getSnapshot().connection).toBe("live");
    source.stop();
  });

  it("asks again once the visitor signs in", async () => {
    const source = new RealLiveSource("http://127.0.0.1:8000");
    source.setProvidersReadable(false);
    source.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).not.toContain("/providers");
    source.setProvidersReadable(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls).toContain("/providers");
    source.stop();
  });
});
