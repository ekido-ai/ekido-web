// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import hindi from "../../../messages/hi.json";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderEn } from "@/components/platform/test-intl";
import { platform, PlatformError, type Me } from "@/lib/platform/api";
import { examples } from "@/lib/platform/examples";
import { train, type Dataset, type Quote, type Recipe } from "@/lib/platform/train";
import { loadPiiStripper, loadPiiStripperFromBytes } from "@/lib/pii/strip";
import { TrainFlow } from "./train-flow";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/pii/strip", async (original) => {
  const mod = await original<typeof import("@/lib/pii/strip")>();
  return { ...mod, loadPiiStripper: vi.fn(() => Promise.resolve()) };
});

const mockedLoad = vi.mocked(loadPiiStripper);

const LABEL_RECIPE: Recipe = {
  recipe_id: "ticket-sorter",
  title: "Ticket sorter",
  task: "classification",
  columns: { input: "text", answer: "label" },
  labels: ["complaint", "order", "Rahul Sharma"],
  metric: "accuracy",
  floor: 0.8,
  quality_terms: "80% accuracy or refund",
};

const OPEN_RECIPE: Recipe = {
  recipe_id: "invoice-extractor",
  title: "Invoice extractor",
  task: "extraction",
  columns: { input: "text", answer: "answer" },
  labels: [],
  metric: "exact_match",
  floor: 0.8,
  quality_terms: "80% match or refund",
};

const csvFile = (rows: { text: string; answer: string; split: "train" | "test" }[], answerHeader = "label", name = "data.csv") => {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [`text,${answerHeader},split`, ...rows.map((r) => `${escape(r.text)},${escape(r.answer)},${r.split}`)];
  return new File([lines.join("\n")], name, { type: "text/csv" });
};

const makeRows = (count: number, split: "train" | "test", text: (i: number) => string, answer: (i: number) => string = () => "order") =>
  Array.from({ length: count }, (_, i) => ({ text: text(i), answer: answer(i), split }));

async function openRecipe(title = LABEL_RECIPE.title) {
  renderEn(<TrainFlow />);
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(title) }));
}

function chooseFile(file: File) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

beforeAll(() => {
  loadPiiStripperFromBytes(readFileSync(join(process.cwd(), "src/lib/pii/wasm/ekido_pii_bg.wasm")));
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("ekido.account", "1");
  mockedLoad.mockReset().mockResolvedValue(undefined);
  vi.spyOn(platform, "me").mockResolvedValue({ user_id: "u1", email: "a@example.com", name: null, orgs: [{ org_id: "org1", name: "Acme", role: "owner" }] } as Me);
  vi.spyOn(examples, "list").mockResolvedValue([]);
  vi.spyOn(train, "recipes").mockResolvedValue([LABEL_RECIPE, OPEN_RECIPE]);
  vi.spyOn(train, "upload").mockResolvedValue({ dataset_id: "ds1", recipe_id: LABEL_RECIPE.recipe_id, sha256: "abc", bytes: 100, train_rows: 2, test_rows: 20 } as Dataset);
  vi.spyOn(train, "quote").mockResolvedValue({
    quote_id: "q1",
    dataset_id: "ds1",
    total_paise: 11800,
    training_paise: 10000,
    gst_paise: 1800,
    eta_minutes: 5,
    expires_at: new Date(Date.now() + 600_000).toISOString(),
    quality_terms: { metric: "accuracy", floor: 0.8, plain_words: "80% accuracy" },
    refund_policy: "Full refund if it misses.",
    prices_provisional: true,
  } as Quote);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TrainFlow PII stripping (C16)", () => {
  it("strips train and test rows before upload by default, shows counts and <details> preview with safety note, and uploads nothing until clicked", async () => {
    await openRecipe();
    const file = csvFile([
      ...makeRows(2, "train", (i) => (i === 0 ? "Mera naam Rahul Sharma hai, call 9876543210" : `train item ${i}`)),
      ...makeRows(20, "test", (i) => (i === 0 ? "mail me at asha@example.com" : `test item ${i}`)),
    ]);
    chooseFile(file);

    await screen.findByText(/Removed before upload: 1 name, 1 phone number, 1 email address\./);
    expect(screen.getByText(/safety net, not a guarantee/i)).toBeTruthy();
    expect(train.upload).not.toHaveBeenCalled();

    const details = screen.getByText(/Show 3 removed details/).closest("details")!;
    expect(details).toBeTruthy();
    expect(within(details).getAllByRole("cell", { name: "Training" })).toHaveLength(2);
    expect(within(details).getAllByRole("cell", { name: "Test" })).toHaveLength(1);
    expect(within(details).getByRole("cell", { name: "Rahul Sharma" })).toBeTruthy();
    expect(within(details).getByRole("cell", { name: "9876543210" })).toBeTruthy();
    expect(within(details).getByRole("cell", { name: "asha@example.com" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));

    const payload = vi.mocked(train.upload).mock.calls[0][1];
    expect(payload.recipe_id).toBe(LABEL_RECIPE.recipe_id);
    expect(payload.train[0]).toEqual({ text: "Mera naam [NAME] hai, call [PHONE]", label: "order" });
    expect(payload.test[0]).toEqual({ text: "mail me at [EMAIL]", label: "order" });
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toMatch(/Rahul Sharma|9876543210|asha@example\.com/);
  });

  it("caps the preview table at the first 200 removals", async () => {
    await openRecipe();
    const file = csvFile([
      ...makeRows(190, "train", (i) => `train ${i} call 9876543210`),
      ...makeRows(20, "test", (i) => `test ${i} call 9123456789`),
    ]);
    chooseFile(file);

    const summary = await screen.findByText(/Show 210 removed details/);
    const details = summary.closest("details")!;
    expect(details.querySelectorAll("tbody tr")).toHaveLength(200);
    expect(within(details).getByText("Showing the first 200 of 210.")).toBeTruthy();
  });

  it("shows one line when no personal details are found", async () => {
    await openRecipe();
    const file = csvFile([
      ...makeRows(2, "train", (i) => `ORD${100 + i} aaya nahi`),
      ...makeRows(20, "test", (i) => `Status check for box ${i}`),
    ]);
    chooseFile(file);

    await screen.findByText("No personal details were found.");
    expect(document.querySelector("details")).toBeNull();
    expect(screen.getByRole("button", { name: /Upload and see the price/ }).hasAttribute("disabled")).toBe(false);
  });

  it("uploads original rows when the keep-details choice is checked and warns plainly", async () => {
    await openRecipe();
    const file = csvFile([
      ...makeRows(2, "train", (i) => (i === 0 ? "call 9876543210" : `train item ${i}`)),
      ...makeRows(20, "test", (i) => `test item ${i}`),
    ]);
    chooseFile(file);
    await screen.findByText(/Removed before upload: 1 phone number\./);

    const checkbox = screen.getByRole("checkbox", { name: /Keep personal details/ });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    fireEvent.click(checkbox);
    expect(screen.getByText(/Your original rows will be sent as they are/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));

    const payload = vi.mocked(train.upload).mock.calls[0][1];
    expect(payload.train[0].text).toBe("call 9876543210");
  });

  it("never changes the answer column for a recipe with fixed labels, and strips it for open-ended recipes", async () => {
    await openRecipe(LABEL_RECIPE.title);
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => `call 9876543210 item ${i}`, () => "Rahul Sharma"),
      ...makeRows(20, "test", (i) => `test item ${i}`, () => "order"),
    ]));
    await screen.findByText(/Removed before upload: 2 phone numbers\./);
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(train.upload).mock.calls[0][1].train[0]).toEqual({ text: "call [PHONE] item 0", label: "Rahul Sharma" });

    cleanup();
    vi.mocked(train.upload).mockClear();

    await openRecipe(OPEN_RECIPE.title);
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => `invoice ${i}`, () => "call 9876543210"),
      ...makeRows(20, "test", (i) => `test invoice ${i}`, () => "clean answer"),
    ], "answer"));
    await screen.findByText(/Removed before upload: 2 phone numbers\./);
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(train.upload).mock.calls[0][1].train[0]).toEqual({ text: "invoice 0", answer: "call [PHONE]" });
  });

  it("blocks upload when stripping makes rows fail checkRows (for example duplicates)", async () => {
    await openRecipe();
    chooseFile(csvFile([
      { text: "Call 9876543210", answer: "order", split: "train" },
      { text: "Other train row", answer: "order", split: "train" },
      { text: "Call 9123456789", answer: "order", split: "test" },
      ...makeRows(19, "test", (i) => `unique test ${i}`),
    ]));

    await screen.findByText("1 problem after removing personal details");
    expect(screen.getByText(/1 test examples also appear in the training examples/)).toBeTruthy();
    const uploadButton = screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement;
    expect(uploadButton.disabled).toBe(true);
    expect(train.upload).not.toHaveBeenCalled();

    // Turning on keep-details explicitly lets the customer send the originals (which passed checkRows).
    fireEvent.click(screen.getByRole("checkbox", { name: /Keep personal details/ }));
    expect(uploadButton.disabled).toBe(false);
    fireEvent.click(uploadButton);
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(train.upload).mock.calls[0][1].train[0].text).toBe("Call 9876543210");
    expect(vi.mocked(train.upload).mock.calls[0][1].test[0].text).toBe("Call 9123456789");
  });

  it("blocks upload when the stripper fails to load and lets the customer retry or keep originals", async () => {
    mockedLoad.mockRejectedValueOnce(new Error("wasm failed"));
    await openRecipe();
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => (i === 0 ? "call 9876543210" : `train item ${i}`)),
      ...makeRows(20, "test", (i) => `test item ${i}`),
    ]));

    await screen.findByText(/Couldn't load the personal-detail remover/);
    const uploadButton = screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement;
    expect(uploadButton.disabled).toBe(true);
    expect(train.upload).not.toHaveBeenCalled();

    // Retry succeeds and strips the rows.
    mockedLoad.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText(/Removed before upload: 1 phone number\./);
    expect(uploadButton.disabled).toBe(false);
    fireEvent.click(uploadButton);
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(train.upload).mock.calls[0][1].train[0].text).toBe("call [PHONE]");
  });

  it("allows keeping originals after a stripper load failure", async () => {
    mockedLoad.mockRejectedValueOnce(new Error("wasm failed"));
    await openRecipe();
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => (i === 0 ? "call 9876543210" : `train item ${i}`)),
      ...makeRows(20, "test", (i) => `test item ${i}`),
    ]));

    await screen.findByText(/Couldn't load the personal-detail remover/);
    const uploadButton = screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement;
    expect(uploadButton.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: /Keep personal details/ }));
    expect(uploadButton.disabled).toBe(false);
    fireEvent.click(uploadButton);
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(vi.mocked(train.upload).mock.calls[0][1].train[0].text).toBe("call 9876543210");
  });

  it("resets choice and results when a new file or recipe is chosen", async () => {
    await openRecipe();
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => (i === 0 ? "call 9876543210" : `train item ${i}`)),
      ...makeRows(20, "test", (i) => `test item ${i}`),
    ], "label", "first.csv"));
    await screen.findByText(/Removed before upload: 1 phone number\./);

    const checkbox = screen.getByRole("checkbox", { name: /Keep personal details/ }) as HTMLInputElement;
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);

    // Choose a second file -> checkbox and results reset.
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => `clean train ${i}`),
      ...makeRows(20, "test", (i) => `clean test ${i}`),
    ], "label", "second.csv"));
    await screen.findByText("No personal details were found.");
    expect((screen.getByRole("checkbox", { name: /Keep personal details/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText(/Your original rows will be sent/)).toBeNull();

    // Check keep again, go back, pick another recipe -> file, choice and results are gone.
    fireEvent.click(screen.getByRole("checkbox", { name: /Keep personal details/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(OPEN_RECIPE.title) }));
    expect(screen.queryByText("No personal details were found.")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Keep personal details/ })).toBeNull();
  });
});

describe("TrainFlow account hint handling", () => {
  const cleanFile = () =>
    csvFile([
      ...makeRows(2, "train", (i) => `ORD${100 + i} aaya nahi`),
      ...makeRows(20, "test", (i) => `Status check for box ${i}`),
    ]);

  it("does not call /v1/me on load when there is no account hint, and still jumps to ?recipe=", async () => {
    localStorage.clear();
    window.history.replaceState({}, "", "/train?recipe=ticket-sorter");
    const meSpy = vi.spyOn(platform, "me");

    renderEn(<TrainFlow />);
    await screen.findByText("Your examples for Ticket sorter");
    expect(meSpy).not.toHaveBeenCalled();
  });

  it("checks /v1/me on load when the hint is present and lets a signed-in user with a team upload", async () => {
    localStorage.setItem("ekido.account", "1");
    await openRecipe();
    expect(platform.me).toHaveBeenCalledTimes(1);

    chooseFile(cleanFile());
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(platform.me).toHaveBeenCalledTimes(1);
  });

  it("shows the create-team panel when signed in with no team yet", async () => {
    localStorage.setItem("ekido.account", "1");
    vi.spyOn(platform, "me").mockResolvedValue({ user_id: "u1", email: "a@example.com", name: null, orgs: [] } as Me);

    renderEn(<TrainFlow />);
    await screen.findByText("One last thing: name your team");
    expect(platform.me).toHaveBeenCalledTimes(1);
  });

  it("treats an expired session (401 with hint) as signed out and forgets the hint on upload", async () => {
    localStorage.setItem("ekido.account", "1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "SIGN_IN_REQUIRED", detail: "Sign in first." }), { status: 401 }),
    );
    vi.spyOn(platform, "me").mockRestore();

    await openRecipe();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem("ekido.account")).toBeNull();

    chooseFile(cleanFile());
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await screen.findByText("Sign in to upload your examples");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ekido.signin-return")).toContain("/train?recipe=ticket-sorter");
    expect(train.upload).not.toHaveBeenCalled();
  });

  it("rechecks /v1/me on continue when the hint is missing while a session exists, and uploads without asking to sign in", async () => {
    localStorage.clear();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ user_id: "u1", email: "a@example.com", name: null, orgs: [{ org_id: "org1", name: "Acme", role: "owner" }] }),
        { status: 200 },
      ),
    );
    vi.spyOn(platform, "me").mockRestore();

    await openRecipe();
    expect(fetchSpy).not.toHaveBeenCalled();

    chooseFile(cleanFile());
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));

    await waitFor(() => expect(train.upload).toHaveBeenCalledTimes(1));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ekido.account")).toBe("1");
    expect(screen.queryByText("Sign in to upload your examples")).toBeNull();
  });

  it("shows the create-team panel when the hint is missing and the active session has no team", async () => {
    localStorage.clear();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ user_id: "u1", email: "a@example.com", name: null, orgs: [] }), { status: 200 }),
    );
    vi.spyOn(platform, "me").mockRestore();

    await openRecipe();
    expect(fetchSpy).not.toHaveBeenCalled();

    chooseFile(cleanFile());
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));

    await screen.findByText("One last thing: name your team");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ekido.account")).toBe("1");
    expect(train.upload).not.toHaveBeenCalled();
  });

  it("shows the sign-in form and remembers return path when the hint is missing and /v1/me returns 401 on continue", async () => {
    localStorage.clear();
    vi.spyOn(platform, "me").mockRejectedValueOnce(new PlatformError(401, "SIGN_IN_REQUIRED", "Sign in first."));

    await openRecipe();
    expect(platform.me).not.toHaveBeenCalled();

    chooseFile(cleanFile());
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));

    await screen.findByText("Sign in to upload your examples");
    expect(platform.me).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ekido.signin-return")).toContain("/train?recipe=ticket-sorter");
    expect(train.upload).not.toHaveBeenCalled();

    // Clicking again does not repeat the /v1/me call.
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    expect(platform.me).toHaveBeenCalledTimes(1);
  });
});

it("shows the model descriptions in Hindi only for the recipe offering 1.5B", async () => {
  vi.mocked(train.recipes).mockResolvedValue([{ ...LABEL_RECIPE, base_models: ["qwen2.5-0.5b-instruct", "qwen2.5-1.5b-instruct"] }]);
  render(<NextIntlClientProvider locale="hi" messages={hindi} timeZone="Asia/Kolkata"><TrainFlow /></NextIntlClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: /Ticket sorter/ }));
  expect(screen.getByRole("radio", { name: /छोटा और तेज़/ })).toBeTruthy();
  expect(screen.getByRole("radio", { name: /बड़ा, धीमा/ })).toBeTruthy();
});

it("quotes the selected model and orders that exact quote", async () => {
  vi.mocked(train.recipes).mockResolvedValue([{ ...LABEL_RECIPE, base_models: ["qwen2.5-0.5b-instruct", "qwen2.5-1.5b-instruct"] }]);
  const proposal = { recipe_id: LABEL_RECIPE.recipe_id, dataset_id: "ds1", base_model: "qwen2.5-1.5b-instruct" } as const;
  const price = await train.quote("org1", proposal);
  vi.mocked(train.quote).mockRestore();
  const send = vi.fn().mockResolvedValueOnce(Response.json({ ...price, proposal, quote_id: "large", total_paise: 23600 }))
    .mockResolvedValueOnce(Response.json({ detail: "Payment cancelled" }, { status: 400 }));
  vi.stubGlobal("fetch", send);
  await openRecipe();
  expect((screen.getByRole("radio", { name: /smaller and faster/ }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: /bigger, slower/ }));
  chooseFile(csvFile([...makeRows(2, "train", (i) => `train ${i}`), ...makeRows(20, "test", (i) => `test ${i}`)]));
  await screen.findByText("No personal details were found.");
  fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Pay .*236/ }));
  expect(send).toHaveBeenCalledWith(expect.stringMatching(/orgs\/org1\/quotes$/), expect.objectContaining({
    method: "POST", body: JSON.stringify(proposal),
  }));
  expect(send).toHaveBeenCalledWith(expect.stringMatching(/quotes\/large\/orders$/), expect.objectContaining({
    method: "POST", body: undefined,
  }));
  await screen.findByText("Payment cancelled");
});

describe("TrainFlow few examples", () => {
  const FEW_RECIPE: Recipe = { ...LABEL_RECIPE, recipe_id: "few-recipe", title: "Few example sorter", few_examples: true };

  it("hides the choice when few_examples is missing or false and quotes without distill", async () => {
    vi.spyOn(train, "recipes").mockResolvedValue([LABEL_RECIPE, { ...OPEN_RECIPE, few_examples: false }]);
    await openRecipe(LABEL_RECIPE.title);
    expect(screen.queryByRole("group", { name: /How many examples/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: /bigger, slower/ })).toBeNull();
    expect(examples.list).not.toHaveBeenCalled();
    chooseFile(csvFile([
      ...makeRows(2, "train", (i) => `train ${i}`),
      ...makeRows(20, "test", (i) => `test ${i}`),
    ]));
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await waitFor(() => expect(train.quote).toHaveBeenCalledWith("org1", { recipe_id: LABEL_RECIPE.recipe_id, dataset_id: "ds1", base_model: "qwen2.5-0.5b-instruct" }));
  });

  it("keeps separate files apart and blocks 19 test rows before upload", async () => {
    vi.mocked(train.recipes).mockResolvedValue([FEW_RECIPE]);
    await openRecipe(FEW_RECIPE.title);
    fireEvent.click(screen.getByLabelText("I only have a few"));
    fireEvent.click(screen.getByLabelText("Use separate training and test files"));
    const [training, testing] = document.querySelectorAll('input[type="file"]');
    const choose = (input: Element, name: string, count: number) => {
      const data = Array.from({ length: count }, (_, i) => name + i + ",order");
      fireEvent.change(input, { target: { files: [new File([["text,label", ...data].join("\n")], name + ".csv")] } });
    };
    choose(training, "seed", 30);
    choose(testing, "test", 19);
    await screen.findByText(/this file gives 19/i);
    const submit = screen.getByRole("button", { name: /Upload and see the price/ });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(train.quote).not.toHaveBeenCalled();
    choose(testing, "test", 20);
    await screen.findByText("No personal details were found.");
    fireEvent.click(submit);
    await waitFor(() => expect(train.upload).toHaveBeenCalled());
    const data = vi.mocked(train.upload).mock.calls[0][1];
    expect(data.train).toHaveLength(30);
    expect(data.test).toHaveLength(20);
    expect(data.train.every((row) => row.text.startsWith("seed"))).toBe(true);
    expect(data.test.every((row) => row.text.startsWith("test"))).toBe(true);
  });

  it("holds back 20 of 50 rows without a split and refuses an ordinary quote", async () => {
    vi.mocked(train.recipes).mockResolvedValue([FEW_RECIPE]);
    await openRecipe(FEW_RECIPE.title);
    fireEvent.click(screen.getByLabelText("I only have a few"));
    const data = Array.from({ length: 50 }, (_, i) => "row " + i + ",order");
    chooseFile(new File([["text,label", ...data].join("\n")], "rows.csv"));
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    await screen.findByText(/price does not match your choice/i);
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
    const rows = vi.mocked(train.upload).mock.calls[0][1];
    expect(rows.train).toHaveLength(30);
    expect(rows.test).toHaveLength(20);
    expect(rows.test[0].text).toBe("row 30");
  });

  it("shows the choice when few_examples is true, states limits, and requests a distill quote", async () => {
    vi.spyOn(train, "recipes").mockResolvedValue([FEW_RECIPE]);
    vi.spyOn(train, "quote").mockResolvedValue({
      quote_id: "q2",
      dataset_id: "ds1",
      distill: true,
      compute_paise: 10000,
      distillation_paise: 4850,
      training_paise: 14850,
      gst_paise: 2673,
      total_paise: 17523,
      eta_minutes: 8,
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      quality_terms: { metric: "accuracy", floor: 0.8, plain_words: "80% accuracy" },
      refund_policy: "Full refund if it misses.",
      prices_provisional: true,
      plan: { train_rows: 1000, generated_rows: 970, epochs: 3, logical_batch_size: 16, max_seq_length: 256, total_logical_steps: 188 },
    } as Quote);

    await openRecipe(FEW_RECIPE.title);
    expect(screen.getByText(/30 to 100 training examples/i)).toBeTruthy();
    expect(screen.getByText(/at least 20 test examples/i)).toBeTruthy();
    expect(screen.getByText(/never used for writing new ones/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "I only have a few" }));

    chooseFile(csvFile([
      ...makeRows(30, "train", (i) => `train ${i}`),
      ...makeRows(20, "test", (i) => `test ${i}`),
    ]));
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));

    await waitFor(() => expect(train.quote).toHaveBeenCalledWith("org1", { recipe_id: FEW_RECIPE.recipe_id, dataset_id: "ds1", base_model: "qwen2.5-0.5b-instruct", distill: true }));
    expect(await screen.findByText("Written examples (970)")).toBeTruthy();
    expect(screen.getByText("₹48.50")).toBeTruthy();
    expect(screen.getByText("₹100.00")).toBeTruthy();

    vi.spyOn(train, "order").mockResolvedValue({ ...held, amount_paise: 17523 });
    vi.spyOn(train, "orderStatus").mockResolvedValue({ order_id: "o1", status: "HELD", job_id: null });
    const fetchStart = vi.fn().mockResolvedValue(Response.json({
      distillation_id: "set-1", order_id: "o1", state: "GENERATING", generated_rows: 0,
      removed: 0, regenerations_left: 1, training_job_id: null, reason: null,
    }, { status: 201 }));
    vi.stubGlobal("fetch", fetchStart);
    fireEvent.click(screen.getByRole("button", { name: /^Pay / }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/train/examples/set-1"));
    expect(fetchStart).toHaveBeenCalledWith(expect.stringMatching(/\/v1\/orgs\/org1\/distillations$/), expect.objectContaining({
      method: "POST", body: JSON.stringify({ order_id: "o1" }),
    }));
  });

  it("blocks uploading more than 100 training examples when few examples is chosen (fallback limits)", async () => {
    vi.spyOn(train, "recipes").mockResolvedValue([FEW_RECIPE]);
    await openRecipe(FEW_RECIPE.title);
    fireEvent.click(screen.getByRole("radio", { name: "I only have a few" }));

    chooseFile(csvFile([
      ...makeRows(101, "train", (i) => `train ${i}`),
      ...makeRows(20, "test", (i) => `test ${i}`),
    ]));
    expect(await screen.findByText(/This file has 101 training examples/)).toBeTruthy();
    expect(screen.getByText(/at most 100/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("blocks uploading fewer than 30 training examples on an older server without few_examples_limits", async () => {
    vi.spyOn(train, "recipes").mockResolvedValue([FEW_RECIPE]);
    await openRecipe(FEW_RECIPE.title);
    fireEvent.click(screen.getByRole("radio", { name: "I only have a few" }));

    chooseFile(csvFile([
      ...makeRows(29, "train", (i) => `train ${i}`),
      ...makeRows(20, "test", (i) => `test ${i}`),
    ]));
    expect(await screen.findByText(/This file has 29 training examples\. Written examples need at least 30\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(train.upload).not.toHaveBeenCalled();
  });

  it("uses recipe few_examples_limits for hint and pre-upload validation", async () => {
    const CUSTOM_RECIPE: Recipe = {
      ...FEW_RECIPE,
      few_examples_limits: { min_train_rows: 35, max_train_rows: 50, min_test_rows: 25 },
    };
    vi.spyOn(train, "recipes").mockResolvedValue([CUSTOM_RECIPE]);
    await openRecipe(CUSTOM_RECIPE.title);
    expect(screen.getByText(/35 to 50 training examples, and at least 25 test examples/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "I only have a few" }));

    // Too few train rows
    chooseFile(csvFile([
      ...makeRows(14, "train", (i) => `train ${i}`),
      ...makeRows(25, "test", (i) => `test ${i}`),
    ]));
    expect(await screen.findByText(/This file has 14 training examples\. Written examples need at least 35\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement).disabled).toBe(true);

    // Too many train rows
    chooseFile(csvFile([
      ...makeRows(51, "train", (i) => `train ${i}`),
      ...makeRows(25, "test", (i) => `test ${i}`),
    ]));
    expect(await screen.findByText(/This file has 51 training examples\. Written examples work with at most 50\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement).disabled).toBe(true);

    // Too few test rows
    chooseFile(csvFile([
      ...makeRows(35, "train", (i) => `train ${i}`),
      ...makeRows(24, "test", (i) => `test ${i}`),
    ]));
    expect(await screen.findByText(/This file has 24 test examples\. Written examples need at least 25\./)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement).disabled).toBe(true);

    // Valid within custom limits -> enabled
    chooseFile(csvFile([
      ...makeRows(35, "train", (i) => `train ${i}`),
      ...makeRows(25, "test", (i) => `test ${i}`),
    ]));
    await screen.findByText("No personal details were found.");
    expect((screen.getByRole("button", { name: /Upload and see the price/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows server TOO_FEW_SEEDS in plain words", async () => {
    const CUSTOM_RECIPE: Recipe = {
      ...FEW_RECIPE,
      few_examples_limits: { min_train_rows: 35, max_train_rows: 50, min_test_rows: 20 },
    };
    vi.spyOn(train, "recipes").mockResolvedValue([CUSTOM_RECIPE]);
    vi.spyOn(train, "quote").mockRejectedValueOnce(new PlatformError(422, "TOO_FEW_SEEDS", "raw server detail"));
    await openRecipe(CUSTOM_RECIPE.title);
    fireEvent.click(screen.getByRole("radio", { name: "I only have a few" }));

    chooseFile(csvFile([
      ...makeRows(35, "train", (i) => `train ${i}`),
      ...makeRows(20, "test", (i) => `test ${i}`),
    ]));
    await screen.findByText("No personal details were found.");
    fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
    expect(await screen.findByText("Ekido writes more examples from at least 35 training rows. Add more examples to ask for them.")).toBeTruthy();
  });

  it("shows a set waiting for review when returning to /train", async () => {
    vi.mocked(train.recipes).mockResolvedValue([{ ...LABEL_RECIPE, few_examples: true }]);
    vi.spyOn(examples, "list").mockResolvedValue([
      {
        distillation_id: "set-wait",
        order_id: "ord-1",
        recipe_id: LABEL_RECIPE.recipe_id,
        state: "REVIEW",
        suggest_regenerate: false,
        generated_rows: 970,
        removed: 0,
        regenerations_left: 1,
        training_job_id: null,
        reason: null,
        created_at: "2026-12-30T10:00:00Z",
      },
    ]);
    renderEn(<TrainFlow />);
    expect(await screen.findByText("A set of written examples is waiting for your review")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Review" });
    expect(link.getAttribute("href")).toBe("/train/examples/set-wait");
  });
});

async function payQuote(distill = false) {
  const quote = await train.quote("org1", { recipe_id: LABEL_RECIPE.recipe_id, dataset_id: "ds1", base_model: "qwen2.5-0.5b-instruct" });
  vi.mocked(train.quote).mockResolvedValue({ ...quote, distill, ...(distill ? { compute_paise: 8000, distillation_paise: 2000 } : {}) });
  if (distill) vi.mocked(train.recipes).mockResolvedValue([{ ...LABEL_RECIPE, few_examples: true }]);
  await openRecipe();
  if (distill) fireEvent.click(screen.getByRole("radio", { name: "I only have a few" }));
  chooseFile(csvFile([...makeRows(distill ? 30 : 2, "train", i => `train ${i}`), ...makeRows(20, "test", i => `test ${i}`)]));
  await screen.findByText("No personal details were found.");
  fireEvent.click(screen.getByRole("button", { name: /Upload and see the price/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Pay / }));
}

it("ignores a paid status after leaving training", async () => {
  vi.spyOn(train, "order").mockResolvedValue(held);
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof train.orderStatus>>>();
  vi.spyOn(train, "orderStatus").mockReturnValue(pending.promise);
  const start = vi.spyOn(train, "start").mockResolvedValue({ job_id: "j1" });
  await payQuote();
  await waitFor(() => expect(train.orderStatus).toHaveBeenCalled());
  cleanup();
  push.mockClear();
  pending.resolve({ ...held, job_id: null });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(start).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

const held = { order_id: "o1", status: "HELD", key_id: "key", gateway_order_id: "g1", amount_paise: 11800, currency: "INR" };

it.each(["HELD", "SETTLED"])("retries a paid %s order without checkout", async (status) => {
  vi.spyOn(train, "order").mockResolvedValue({ ...held, status });
  vi.spyOn(train, "orderStatus").mockResolvedValue({ order_id: "o1", status, job_id: null });
  const start = status === "HELD" ? vi.spyOn(train, "start") : vi.spyOn(examples, "start");
  start.mockRejectedValue(new Error("Try again"));
  await payQuote(status === "SETTLED");
  await screen.findByText("You have already paid. Nothing is charged again.");
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2));
});

it("retries a failed start with just one checkout", async () => {
  const opened = vi.fn();
  vi.stubGlobal("Razorpay", class {
    constructor(private options: { handler: () => void }) {}
    on() {}
    open() {
      opened();
      this.options.handler();
    }
  });
  vi.spyOn(train, "order").mockResolvedValueOnce({ ...held, status: "CREATED" }).mockResolvedValue(held);
  vi.spyOn(train, "orderStatus").mockResolvedValue({ ...held, job_id: null });
  vi.spyOn(train, "start").mockRejectedValueOnce(new Error("Try again")).mockResolvedValue({ job_id: "j1" });
  await payQuote();
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/jobs/j1"));
  expect(opened).toHaveBeenCalledTimes(1);
});

it("does not open checkout for a replacement order after a refund", async () => {
  vi.spyOn(train, "order").mockResolvedValueOnce(held).mockResolvedValue({ ...held, order_id: "o2", status: "CREATED" });
  vi.spyOn(train, "orderStatus").mockResolvedValue({ ...held, job_id: null });
  vi.spyOn(train, "start").mockRejectedValue(new Error("Try again"));
  await payQuote();
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  await screen.findByText(/previous payment was refunded/i);
  expect(screen.getByRole("button", { name: /^Pay / })).toBeTruthy();
});
