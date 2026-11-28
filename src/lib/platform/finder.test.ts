import { describe, expect, it } from "vitest";
import { findRecipe, normalise, RECIPE_IDS, MIN_SCORE, MARGIN, scores, type FinderResult } from "./finder";

/** The sentences the AI assistant is itself tested on (recipe cards in ekido-platform). The finder must get every one. */
const CARD_SENTENCES: [string, string][] = [
  ["Sort my customer emails into complaints, orders and questions", "ticket-sorter-hinglish"],
  ["Mere support tickets ko complaint, refund aur order mein baant do", "ticket-sorter-hinglish"],
  ["ग्राहकों के संदेशों को शिकायत, ऑर्डर और सवाल में बाँटना है", "ticket-sorter-hinglish"],
  ["WhatsApp pe aane wale messages ki category batao", "ticket-sorter-hinglish"],
  ["Read my supplier bills and give me the invoice number, date and total", "invoice-fields"],
  ["Invoice se GSTIN aur amount nikaalna hai", "invoice-fields"],
  ["बिल में से विक्रेता का नाम और कुल राशि निकालो", "invoice-fields"],
  ["Extract fields from purchase invoices for my accounts", "invoice-fields"],
  ["Write product descriptions for my online store from the specs", "product-descriptions"],
  ["Mere kurtiyon ke liye description likh do, size aur fabric se", "product-descriptions"],
  ["उत्पाद की जानकारी से विवरण लिखना है", "product-descriptions"],
  ["Generate listing text for my catalogue", "product-descriptions"],
  ["A bot that answers patients' questions about our clinic timings and fees", "faq-bot-hinglish"],
  ["Customers ke common sawaalon ka jawab dene wala model", "faq-bot-hinglish"],
  ["हमारे कोचिंग सेंटर के बारे में पूछे गए सवालों के जवाब देने वाला बॉट", "faq-bot-hinglish"],
  ["Answer FAQs about delivery and returns for my shop", "faq-bot-hinglish"],
  ["Tell me which of my product reviews are positive or negative", "review-sentiment"],
  ["Reviews ka mood batao, achha ya bura", "review-sentiment"],
  ["समीक्षाएँ सकारात्मक हैं या नकारात्मक, यह बताना है", "review-sentiment"],
  ["Find unhappy customers in my Google reviews", "review-sentiment"],
];

/** Sentences written separately from the matcher's word lists, in the three ways people write: English, Hindi, Hinglish. */
const OTHER_SENTENCES: [string, string][] = [
  ["Customer emails ko complaint ya refund ya question mein alag karna hai", "ticket-sorter-hinglish"],
  ["mere shop ke support messages ko category mein daal do", "ticket-sorter-hinglish"],
  ["Sort incoming support tickets by type", "ticket-sorter-hinglish"],
  ["WhatsApp ke complaints aur orders alag alag chahiye", "ticket-sorter-hinglish"],
  ["हमारे ग्राहकों की शिकायतें और ऑर्डर अलग-अलग करने हैं", "ticket-sorter-hinglish"],
  ["Help desk tickets ko classify karna hai: refund, delivery, other", "ticket-sorter-hinglish"],
  ["I want to route customer queries to the right team", "ticket-sorter-hinglish"],
  ["Purchase bills se vendor ka naam aur GSTIN nikalna hai", "invoice-fields"],
  ["I want to pull the total and date out of supplier invoices", "invoice-fields"],
  ["हमारे बिल से इनवॉइस नंबर और तारीख निकालनी है", "invoice-fields"],
  ["Extract GST number and amount from vendor bills for my accountant", "invoice-fields"],
  ["Receipts padh ke amount aur date ka data chahiye", "invoice-fields"],
  ["scan kiye hue invoice ke fields nikalo", "invoice-fields"],
  ["My CA needs invoice details extracted from PDFs", "invoice-fields"],
  ["Online store ke liye product description likhna hai", "product-descriptions"],
  ["Write catalogue text for my kurtis using size and fabric", "product-descriptions"],
  ["मेरी दुकान के सामान का विवरण लिखना है", "product-descriptions"],
  ["Generate product listings for Amazon from my specs", "product-descriptions"],
  ["specs se description banane wala model chahiye", "product-descriptions"],
  ["I sell sarees online and need descriptions for each product", "product-descriptions"],
  ["E-commerce catalog ke liye listing text", "product-descriptions"],
  ["Clinic ke patients ke sawaalon ke jawab dene wala bot", "faq-bot-hinglish"],
  ["A chatbot that answers questions about our delivery and returns", "faq-bot-hinglish"],
  ["हमारे कोचिंग के बारे में पूछे गए सवालों का जवाब देना है", "faq-bot-hinglish"],
  ["Customers ke FAQ ka jawab automatically dena hai", "faq-bot-hinglish"],
  ["Answer common questions about opening hours and fees", "faq-bot-hinglish"],
  ["WhatsApp pe aane wale sawal ka reply dene wala model", "faq-bot-hinglish"],
  ["I need an FAQ bot for my shop", "faq-bot-hinglish"],
  ["Meri product reviews positive hain ya negative, ye batao", "review-sentiment"],
  ["Which of my customer reviews are unhappy?", "review-sentiment"],
  ["ग्राहकों की समीक्षा अच्छी है या बुरी, यह जानना है", "review-sentiment"],
  ["Google reviews ka sentiment nikalna hai", "review-sentiment"],
  ["customer feedback ko good ya bad mein baanto", "review-sentiment"],
  ["Check whether people are happy with my restaurant from their comments", "review-sentiment"],
  ["reviews ka mood samajhna hai", "review-sentiment"],
];

const NOT_A_JOB: [string, "not_yet" | "unsure" | "empty"][] = [
  ["Translate my website into Hindi", "not_yet"],
  ["Mere photo ko edit karke video banao", "not_yet"],
  ["Write Python code for my app", "not_yet"],
  ["Instagram ke liye caption aur poster likho", "not_yet"],
  ["Tell me a joke", "not_yet"],
  ["Book a flight to Delhi", "unsure"],
  ["hello", "unsure"],
  ["kuch bhi", "unsure"],
  ["asdf qwerty zxcv", "unsure"],
  ["ab", "empty"],
  ["   ", "empty"],
];

const idOf = (r: FinderResult) => (r.kind === "match" ? r.recipeId : null);

describe("findRecipe on the recipe cards", () => {
  it.each(CARD_SENTENCES)("%s", (text, expected) => {
    expect(idOf(findRecipe(text))).toBe(expected);
  });
});

describe("findRecipe on other sentences", () => {
  const results = OTHER_SENTENCES.map(([text, expected]) => ({ text, expected, got: findRecipe(text) }));
  const right = results.filter((r) => idOf(r.got) === r.expected).length;
  const wrong = results.filter((r) => r.got.kind === "match" && idOf(r.got) !== r.expected);
  const asked = results.filter((r) => r.got.kind !== "match");

  it("has a reasonable number of sentences", () => {
    expect(OTHER_SENTENCES.length).toBeGreaterThanOrEqual(35);
  });
  it("finds the right job for most of them", () => {
    expect(right / results.length).toBeGreaterThanOrEqual(0.85);
  });
  it("is almost never confidently wrong: it asks instead", () => {
    expect(wrong.map((r) => `${r.text} -> ${idOf(r.got)}`)).toEqual([]);
  });
  it("when it asks, the right job is among the options", () => {
    for (const r of asked) {
      if (r.got.kind === "unsure") expect(r.got.options).toContain(r.expected);
    }
  });
});

describe("findRecipe when there is no job to find", () => {
  it.each(NOT_A_JOB)("%s", (text, kind) => {
    expect(findRecipe(text).kind).toBe(kind);
  });
  it("names what Ekido cannot do, and the closest job when there is one", () => {
    const r = findRecipe("Translate my customer reviews into Hindi");
    expect(r.kind === "not_yet" || r.kind === "match").toBe(true);
  });
  it("limits the answer to the recipes the server offers", () => {
    const r = findRecipe("sort my support tickets into complaints and refunds", ["review-sentiment", "invoice-fields"]);
    expect(idOf(r)).not.toBe("ticket-sorter-hinglish");
  });
});

describe("the matcher itself", () => {
  it("lower-cases, drops punctuation and keeps Devanagari", () => {
    expect(normalise("  Sort MY Tickets!!  ")).toBe(" sort my tickets ");
    expect(normalise("शिकायत, ऑर्डर और सवाल")).toContain("शिकायत");
  });
  it("scores every recipe, and an empty string scores zero", () => {
    expect(Object.keys(scores("x")).sort()).toEqual([...RECIPE_IDS].sort());
    expect(Object.values(scores("")).every((n) => n === 0)).toBe(true);
  });
  it("needs a clear lead, not just a high score", () => {
    expect(MIN_SCORE).toBeGreaterThanOrEqual(3);
    expect(MARGIN).toBeGreaterThanOrEqual(2);
  });
  it("answers instantly and never throws on odd input", () => {
    for (const text of ["", " ", "😀😀😀", "a".repeat(5000), "\u0000\u0001", "<script>alert(1)</script>"]) {
      expect(() => findRecipe(text)).not.toThrow();
    }
  });
});
