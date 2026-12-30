// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { platform } from "@/lib/platform/api";
import { train, type CustomerJob } from "@/lib/platform/train";
import { JobView } from "./job-view";

vi.mock("@/components/train/live-training", () => ({ LiveTraining: () => null }));
vi.mock("@/components/train/try-model", () => ({ TryModel: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function show(status: string, stage: CustomerJob["stage"]) {
  vi.stubGlobal("WebSocket", undefined);
  const me = vi.spyOn(platform, "me").mockResolvedValue({ user_id: "u", email: "a@example.com", name: null, orgs: [{ org_id: "org 1", name: "Acme", role: "owner" }] });
  vi.spyOn(train, "job").mockResolvedValue({
    job_id: "j", state: "COMPLETED", stage, recipe_id: null, recipe_title: "Reviews", base_model: null, steps_done: 1, total_steps: 1, moved_devices: 0,
    quality: null, model_ready: false, payment: { order_id: "o1", status, amount_paise: 8900 },
  });
  renderEn(<JobView jobId="j" />);
  return me;
}

describe("The invoice of a job", () => {
  it("can be downloaded once the payment is final", async () => {
    show("SETTLED", "passed");
    const link = (await screen.findByRole("link", { name: "Download invoice" })) as HTMLAnchorElement;
    expect(new URL(link.href).pathname).toBe("/v1/orgs/org%201/invoices/o1");
  });

  it.each([["HELD", "checking"], ["REFUNDED", "refunded"]] as const)("is not offered while the payment is %s", async (status, stage) => {
    const me = show(status, stage);
    await screen.findByText("Reviews");
    expect(screen.queryByRole("link", { name: "Download invoice" })).toBeNull();
    expect(me).not.toHaveBeenCalled();
  });
});
