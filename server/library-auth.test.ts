import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDiscordAuthorizeUrl, getPermissions } from "./library-auth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Discord OAuth authorization URL", () => {
  it("uses the official authorization endpoint with identify scope", () => {
    const redirectUri = "https://library.example/api/library/auth/callback";
    const url = new URL(buildDiscordAuthorizeUrl("test-client-id", redirectUri, "test-state"));

    expect(`${url.origin}${url.pathname}`).toBe("https://discord.com/oauth2/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("test-client-id");
    expect(url.searchParams.get("scope")).toBe("identify");
    expect(url.searchParams.get("state")).toBe("test-state");
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri);
  });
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
      canReadConfidential: true,
    });
    expect(getPermissions("42345678901234567")).toEqual({
      isAdmin: false,
      canReadConfidential: true,
    });
  });

  it("grants confidential access to admins and separately listed readers", () => {
    vi.stubEnv("LIBRARY_ADMIN_DISCORD_IDS", "52345678901234567");
    vi.stubEnv("LIBRARY_CONFIDENTIAL_DISCORD_IDS", "62345678901234567");
    expect(getPermissions("52345678901234567")).toEqual({
      isAdmin: true,
      canReadConfidential: true,
    });
    expect(getPermissions("62345678901234567")).toEqual({
      isAdmin: false,
      canReadConfidential: true,
    });
  });
});
