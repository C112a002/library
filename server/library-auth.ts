import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { parse as parseCookie } from "cookie";
import type { Express, Request, Response } from "express";
import * as libraryDb from "./library-db";

const SESSION_COOKIE = "imperial_library_session";
const STATE_COOKIE = "imperial_library_oauth_state";
const CALLBACK_COOKIE = "imperial_library_oauth_callback";
const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 14;
const STATE_LIFETIME_MS = 10 * 60 * 1000;
const DISCORD_API = "https://discord.com/api/v10";
const DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize";

export type LibraryIdentity = {
  discordId: string;
  username: string;
  avatarUrl: string | null;
  csrfToken: string;
  expiresAt: Date;
  isAdmin: boolean;
  canReadConfidential: boolean;
};

function discordIdsFromEnv(name: string): Set<string> {
  return new Set(
    (process.env[name] ?? "")
      .split(/[\s,;]+/)
      .map((id) => id.trim())
      .filter((id) => /^\d{17,20}$/.test(id)),
  );
}

export function getPermissions(discordId: string) {
  const isAdmin = discordIdsFromEnv("LIBRARY_ADMIN_DISCORD_IDS").has(discordId);
  const isConfidentialReader = discordIdsFromEnv("LIBRARY_CONFIDENTIAL_DISCORD_IDS").has(discordId);

  return {
    isAdmin,
    canReadConfidential: isAdmin || isConfidentialReader,
  };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieValue(req: Request, name: string): string | undefined {
  try {
    const value = parseCookie(req.headers.cookie ?? "")[name];
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

export async function getLibraryIdentity(req: Request): Promise<LibraryIdentity | null> {
  const token = cookieValue(req, SESSION_COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const session = await libraryDb.getSession(hashToken(token));
  if (!session || session.expiresAt.getTime() <= Date.now()) return null;
  return {
    discordId: session.discordId,
    username: session.username,
    avatarUrl: session.avatarUrl,
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    ...getPermissions(session.discordId),
  };
}

function sendError(res: Response, status: number, message: string) {
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json({ error: message });
}

function sameSecret(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function clearOAuthCookies(res: Response) {
  const base = { httpOnly: true, secure: true, sameSite: "none" as const, path: "/" };
  res.clearCookie(STATE_COOKIE, base);
  res.clearCookie(CALLBACK_COOKIE, base);
}

function configuredOAuth() {
  const clientId = process.env.LIBRARY_DISCORD_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.LIBRARY_DISCORD_CLIENT_SECRET?.trim() ?? "";
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function buildDiscordAuthorizeUrl(clientId: string, redirectUri: string, state: string) {
  const authorizeUrl = new URL(DISCORD_AUTHORIZE_URL);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("scope", "identify");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  return authorizeUrl.toString();
}

export function registerLibraryAuthRoutes(app: Express) {
  app.post("/api/library/auth/login", (req: Request, res: Response) => {
    const oauth = configuredOAuth();
    if (!oauth) {
      sendError(res, 503, "Discord 登入尚未設定 OAuth 憑證。請由網站管理者完成安全設定後再試。");
      return;
    }

    const browserOrigin = typeof req.body?.origin === "string" ? req.body.origin : "";
    const requestOrigin = req.get("origin") ?? "";
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(browserOrigin);
    } catch {
      sendError(res, 400, "無效的登入來源。請從圖書館網站重新開始登入。");
      return;
    }
    const localHttp = parsedOrigin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsedOrigin.hostname);
    if (
      browserOrigin !== requestOrigin ||
      parsedOrigin.origin !== browserOrigin ||
      (!localHttp && parsedOrigin.protocol !== "https:")
    ) {
      sendError(res, 400, "登入來源驗證失敗。請重新整理頁面後再試。");
      return;
    }

    const nonce = randomBytes(32).toString("base64url");
    const redirectUri = `${parsedOrigin.origin}/api/library/auth/callback`;
    const cookieOptions = {
      httpOnly: true,
      secure: !localHttp,
      sameSite: "none" as const,
      path: "/",
      maxAge: STATE_LIFETIME_MS,
    };
    res.cookie(STATE_COOKIE, nonce, cookieOptions);
    res.cookie(CALLBACK_COOKIE, Buffer.from(redirectUri).toString("base64url"), cookieOptions);

    res.setHeader("Cache-Control", "no-store");
    res.json({ authorizationUrl: buildDiscordAuthorizeUrl(oauth.clientId, redirectUri, nonce) });
  });

  app.get("/api/library/auth/callback", async (req: Request, res: Response) => {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const issuer = typeof req.query.iss === "string" ? req.query.iss : "";
    const savedState = cookieValue(req, STATE_COOKIE) ?? "";
    const callbackEncoded = cookieValue(req, CALLBACK_COOKIE) ?? "";
    clearOAuthCookies(res);

    if (!state || !code || !savedState || !sameSecret(state, savedState) || issuer !== "https://discord.com") {
      sendError(res, 403, "Discord 登入驗證逾時或無效，請重新開始登入。");
      return;
    }
    const oauth = configuredOAuth();
    if (!oauth) {
      sendError(res, 503, "Discord 登入憑證尚未設定。");
      return;
    }

    let redirectUri: string;
    try {
      redirectUri = Buffer.from(callbackEncoded, "base64url").toString("utf8");
      const parsed = new URL(redirectUri);
      if (
        parsed.pathname !== "/api/library/auth/callback" ||
        parsed.search ||
        parsed.hash ||
        !["https:", "http:"].includes(parsed.protocol)
      ) throw new Error("invalid callback");
    } catch {
      sendError(res, 403, "登入回呼驗證失敗，請重新開始登入。");
      return;
    }

    try {
      const tokenResponse = await fetch(`${DISCORD_API}/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: oauth.clientId,
          client_secret: oauth.clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!tokenResponse.ok) {
        await tokenResponse.text().catch(() => "");
        sendError(res, 502, "Discord 無法完成登入授權，請確認 OAuth 回呼網址設定後再試。");
        return;
      }
      const tokenData = (await tokenResponse.json()) as { access_token?: unknown; token_type?: unknown };
      if (typeof tokenData.access_token !== "string" || tokenData.token_type !== "Bearer") {
        sendError(res, 502, "Discord 回傳的登入授權資料不完整。");
        return;
      }

      const profileResponse = await fetch(`${DISCORD_API}/users/@me`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(12_000),
      });
      if (!profileResponse.ok) {
        await profileResponse.text().catch(() => "");
        sendError(res, 502, "無法從 Discord 讀取帳號資料，請稍後重試。");
        return;
      }
      const profile = (await profileResponse.json()) as {
        id?: unknown;
        username?: unknown;
        global_name?: unknown;
        avatar?: unknown;
      };
      if (typeof profile.id !== "string" || !/^\d{17,20}$/.test(profile.id)) {
        sendError(res, 502, "Discord 帳號識別資料格式無效。");
        return;
      }
      const username =
        (typeof profile.global_name === "string" && profile.global_name) ||
        (typeof profile.username === "string" && profile.username) ||
        "Discord 使用者";
      const avatarUrl =
        typeof profile.avatar === "string"
          ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png?size=96`
          : null;
      const sessionToken = randomBytes(32).toString("base64url");
      const csrfToken = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + SESSION_LIFETIME_SECONDS * 1000);
      await libraryDb.createSession({
        tokenHash: hashToken(sessionToken),
        discordId: profile.id,
        username: username.slice(0, 100),
        avatarUrl,
        csrfToken,
        expiresAt,
      });
      res.cookie(SESSION_COOKIE, sessionToken, {
        httpOnly: true,
        secure: new URL(redirectUri).protocol === "https:",
        sameSite: "none",
        path: "/",
        maxAge: SESSION_LIFETIME_SECONDS * 1000,
      });
      res.setHeader("Cache-Control", "no-store");
      res.redirect(303, "/");
    } catch (error) {
      console.error("[Library auth] Discord callback failed:", error instanceof Error ? error.message : "unknown error");
      sendError(res, 500, "登入程序暫時無法完成，請稍後再試。");
    }
  });

  app.get("/api/library/auth/me", async (req: Request, res: Response) => {
    try {
      const identity = await getLibraryIdentity(req);
      res.setHeader("Cache-Control", "no-store");
      if (!identity) {
        res.json({ authenticated: false, isAdmin: false, canReadConfidential: false });
        return;
      }
      res.json({
        authenticated: true,
        username: identity.username,
        avatarUrl: identity.avatarUrl,
        isAdmin: identity.isAdmin,
        canReadConfidential: identity.canReadConfidential,
        csrfToken: identity.csrfToken,
        expiresAt: identity.expiresAt.toISOString(),
      });
    } catch {
      sendError(res, 503, "登入狀態暫時無法讀取，請重新整理頁面。");
    }
  });

  app.post("/api/library/auth/logout", async (req: Request, res: Response) => {
    try {
      const identity = await getLibraryIdentity(req);
      if (identity && req.get("x-library-csrf") !== identity.csrfToken) {
        sendError(res, 403, "安全驗證失敗，請重新整理頁面後再登出。");
        return;
      }
      const token = cookieValue(req, SESSION_COOKIE);
      if (token) await libraryDb.deleteSession(hashToken(token));
      res.clearCookie(SESSION_COOKIE, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        path: "/",
      });
      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true });
    } catch {
      sendError(res, 500, "登出暫時無法完成，請再試一次。");
    }
  });
}
