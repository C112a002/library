import { afterEach, describe, expect, it, vi } from "vitest";
import { getPermissions } from "./library-auth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Discord ID permissions", () => {
  it("denies both capabilities when no ID lists are configured", () => {
    vi.stubEnv("LIBRARY_ADMIN_DISCORD_IDS", "");
    vi.stubEnv("LIBRARY_CONFIDENTIAL_DISCORD_IDS", "");
    expect(getPermissions("12345678901234567")).toEqual({
      isAdmin: false,
      canReadConfidential: false,
    });
  });

  it("parses comma- and whitespace-separated IDs", () => {
    vi.stubEnv("LIBRARY_ADMIN_DISCORD_IDS", "12345678901234567, 22345678901234567");
    vi.stubEnv("LIBRARY_CONFIDENTIAL_DISCORD_IDS", " 32345678901234567\n42345678901234567 ");
    expect(getPermissions("22345678901234567")).toEqual({
      isAdmin: true,
      canReadConfidential: false,
    });
    expect(getPermissions("42345678901234567")).toEqual({
      isAdmin: false,
      canReadConfidential: true,
    });
  });

  it("does not grant one capability just because an ID has the other", () => {
    vi.stubEnv("LIBRARY_ADMIN_DISCORD_IDS", "52345678901234567");
    vi.stubEnv("LIBRARY_CONFIDENTIAL_DISCORD_IDS", "62345678901234567");
    expect(getPermissions("52345678901234567").canReadConfidential).toBe(false);
    expect(getPermissions("62345678901234567").isAdmin).toBe(false);
  });
});
