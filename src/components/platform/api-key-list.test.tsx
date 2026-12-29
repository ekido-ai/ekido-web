// @vitest-environment happy-dom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiKey } from "@/lib/platform/api";
import { ApiKeyList } from "./api-key-list";
import { renderEn } from "./test-intl";

afterEach(cleanup);

describe("ApiKeyList dates", () => {
  it("shows the day it is in India, in the site's language and not the browser's", () => {
    // 20:00 UTC is already the next day in India.
    const key = { key_id: "key_1", name: "Shop app", prefix: "ek_test_ab", scopes: [], mode: "test", created_at: "2026-12-05T20:00:00+00:00", last_used_at: null, revoked_at: null } as unknown as ApiKey;
    renderEn(<ApiKeyList keys={[key]} manage={false} onRevoke={() => undefined} />);
    expect(screen.getByText(/Dec 6, 2026/)).toBeTruthy();
  });
});
