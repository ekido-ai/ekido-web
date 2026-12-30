// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { platform } from "@/lib/platform/api";
import type { ChainProof } from "@/lib/platform/proof";
import { ChainProofLine } from "./chain-proof";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const anchored: ChainProof = { status: "anchored", record: { job_id: "j" }, index: 0, tree_size: 1, path: [], batch: { status: "ANCHORED", tx_hash: "0xabc" } };

function show(load: (orgId: string) => Promise<ChainProof>) {
  vi.spyOn(platform, "me").mockResolvedValue({ user_id: "u", email: "a@example.com", name: null, orgs: [{ org_id: "org1", name: "Acme", role: "owner" }] });
  return renderEn(<ChainProofLine id="j" load={load} />).container;
}

describe("The proof on the chain", () => {
  it("links to the transaction and offers the proof as a file once it is written", async () => {
    show(async () => anchored);
    const link = (await screen.findByRole("link", { name: "See it on the chain" })) as HTMLAnchorElement;
    expect(link.href).toBe("https://sepolia.basescan.org/tx/0xabc");
    expect(screen.getByRole("button", { name: "Save the proof" })).toBeTruthy();
  });

  it("says it is waiting until then", async () => {
    show(async () => ({ status: "waiting" }));
    expect(await screen.findByText(/waiting to be written/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it.each([
    ["there is none", async (): Promise<ChainProof> => ({ status: "none" })],
    ["it can't be asked for", async (): Promise<ChainProof> => { throw new Error("404"); }],
  ])("shows nothing when %s", async (_, answer) => {
    const load = vi.fn(answer);
    const container = show(load);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(container.textContent).toBe("");
  });
});
