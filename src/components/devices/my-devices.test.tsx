// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { ACCOUNT_HINT_KEY } from "@/lib/platform/account-hint";
import { PlatformError } from "@/lib/platform/api";
import { earned, myDevices, type MyDevice, type MyDevices as Mine } from "@/lib/platform/my-devices";
import { MyDevices } from "./my-devices";

const phone: MyDevice = { id: "d1", kind: "pieces", linked_at: "2026-12-30T09:00:00Z", name: "Test phone", platform: "android", state: "online", today_milli_paise: 2000, total_milli_paise: 18000, done: 72, proofs: [] };
const pc: MyDevice = { ...phone, id: "d2", kind: "training", name: "RTX 4060", platform: "computer", state: "offline", today_milli_paise: 0, total_milli_paise: 9_000_000, done: 2,
  proofs: [{ job_id: "j2", earned_paise: 4000, status: "WAITING", tx_hash: null }, { job_id: "j1", earned_paise: 5000, status: "ANCHORED", tx_hash: "0xabc/?#" }] };
const serve = (over: Partial<Mine> = {}) => vi.spyOn(myDevices, "list").mockResolvedValue({ devices: [phone, pc], today_milli_paise: 2000, total_milli_paise: 9_018_000, complete: true, ...over });

beforeEach(() => localStorage.setItem(ACCOUNT_HINT_KEY, "1"));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("MyDevices", () => {
  it("shows a phone and a computer with one total, and only real proofs", async () => {
    serve();
    renderEn(<MyDevices />);
    expect(await screen.findByText("₹90.18")).toBeTruthy();
    expect(screen.getByText("Test phone")).toBeTruthy();
    expect(screen.getByText("Offline")).toBeTruthy();
    const proofs = screen.getAllByRole("link", { name: /proven on the public ledger/ });
    expect(proofs.map((a) => a.getAttribute("href"))).toEqual([expect.stringMatching(/\/tx\/0xabc%2F%3F%23$/)]);
    expect(screen.queryByText(/leaves it out/)).toBeNull();
  });

  it("asks a signed-out visitor to sign in without calling the API", async () => {
    localStorage.clear();
    const list = serve();
    renderEn(<MyDevices />);
    expect(await screen.findByText("Sign in to see your devices")).toBeTruthy();
    expect(list).not.toHaveBeenCalled();
  });

  it("says how to add the first device", async () => {
    serve({ devices: [], today_milli_paise: 0, total_milli_paise: 0 });
    renderEn(<MyDevices />);
    expect(await screen.findByText("No devices yet")).toBeTruthy();
  });

  it("says when a total misses a device it couldn't check", async () => {
    serve({ devices: [{ ...phone, name: null, state: "unknown", today_milli_paise: null, total_milli_paise: null, done: null }, pc], complete: false });
    renderEn(<MyDevices />);
    expect(await screen.findByText(/leaves it out/)).toBeTruthy();
    expect(screen.getByText("Can't check now")).toBeTruthy();
  });

  it("removes a device only after a second press", async () => {
    serve();
    const remove = vi.spyOn(myDevices, "remove").mockResolvedValue(null);
    renderEn(<MyDevices />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Remove from my account" }))[0]);
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Press again to remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("d1"));
  });

  it("asks to sign in again when the session is over", async () => {
    vi.spyOn(myDevices, "list").mockRejectedValue(new PlatformError(401, "SIGN_IN_REQUIRED", "Sign in."));
    renderEn(<MyDevices />);
    expect(await screen.findByText("Sign in to see your devices")).toBeTruthy();
  });

  it("never rounds a small sum to nothing", () => {
    expect([earned(0), earned(2000), earned(9_018_000)]).toEqual(["₹0.00", "₹0.02", "₹90.18"]);
    expect(earned(250)).toBe("₹0.0025");
  });
});
