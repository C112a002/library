import { randomUUID } from "node:crypto";
import express, { type Express, type Request, type Response } from "express";
import * as libraryDb from "./library-db";
import { getLibraryIdentity } from "./library-auth";
import { storageGetSignedUrl, storagePutPrivate } from "./storage";

const MAX_PDF_BYTES = 20 * 1024 * 1024;

type BookMetadata = {
  title: string;
  description: string;
  isConfidential: boolean;
};

function sendError(res: Response, status: number, message: string) {
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json({ error: message });
}

async function requireAdmin(req: Request, res: Response) {
  let identity;
  try {
    identity = await getLibraryIdentity(req);
  } catch {
    sendError(res, 503, "登入服務暫時無法使用，請稍後重試。");
    return null;
  }
  if (!identity) {
    sendError(res, 401, "請先使用 Discord 登入。");
    return null;
  }
  if (!identity.isAdmin) {
    sendError(res, 403, "此功能僅供圖書館管理員使用。");
    return null;
  }
  if (req.get("x-library-csrf") !== identity.csrfToken) {
    sendError(res, 403, "安全驗證失敗，請重新整理頁面後再試。");
    return null;
  }
  return identity;
}

function parseMetadata(value: string | undefined): BookMetadata | null {
  if (!value || value.length > 12000 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Record<string, unknown>;
    if (
      typeof parsed.title !== "string" ||
      typeof parsed.description !== "string" ||
      typeof parsed.isConfidential !== "boolean"
    ) return null;
    const title = parsed.title.trim();
    const description = parsed.description.trim();
    if (!title || title.length > 180 || description.length > 1200) return null;
    return { title, description, isConfidential: parsed.isConfidential };
  } catch {
    return null;
  }
}

export function registerLibraryApiRoutes(app: Express) {
  app.get("/api/library/books", async (req: Request, res: Response) => {
    try {
      let identity = null;
      try {
        identity = await getLibraryIdentity(req);
      } catch {
        identity = null;
      }
      const query = typeof req.query.q === "string" ? req.query.q : "";
      const rows = await libraryDb.listBooks({
        query,
        includeConfidential: Boolean(identity?.canReadConfidential),
      });
      res.setHeader("Cache-Control", "no-store");
      res.json({ books: rows, count: rows.length });
    } catch {
      sendError(res, 503, "館藏目錄暫時無法載入，請稍後重試。");
    }
  });

  app.post(
    "/api/library/books/upload",
    express.raw({ type: "application/pdf", limit: MAX_PDF_BYTES }),
    async (req: Request, res: Response) => {
      const admin = await requireAdmin(req, res);
      if (!admin) return;
      if (req.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/pdf") {
        sendError(res, 415, "檔案格式必須為 PDF。");
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.byteLength < 8 || req.body.byteLength > MAX_PDF_BYTES) {
        sendError(res, 400, "請選擇有效的 PDF，檔案上限為 20 MiB。");
        return;
      }
      if (!req.body.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
        sendError(res, 415, "檔案內容不是有效的 PDF 文件。");
        return;
      }
      const metadata = parseMetadata(req.get("x-library-metadata"));
      if (!metadata) {
        sendError(res, 400, "書名或書籍說明格式無效，請檢查後重試。");
        return;
      }

      try {
        const id = randomUUID();
        const stored = await storagePutPrivate(`books/${id}.pdf`, req.body, "application/pdf");
        await libraryDb.createBook({
          id,
          title: metadata.title,
          description: metadata.description,
          isConfidential: metadata.isConfidential,
          fileKey: stored.key,
          fileSizeBytes: req.body.byteLength,
          publisherDiscordId: admin.discordId,
        });
        res.setHeader("Cache-Control", "no-store");
        res.status(201).json({ success: true, id, title: metadata.title });
      } catch (error) {
        console.error("[Library] PDF publication failed:", error instanceof Error ? error.message : "unknown error");
        sendError(res, 502, "PDF 暫時無法保存或發佈，請稍後重試。");
      }
    },
  );

  app.get("/api/library/books/:id/download", async (req: Request, res: Response) => {
    try {
      const id = typeof req.params.id === "string" ? req.params.id : "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        sendError(res, 404, "找不到此書籍。");
        return;
      }
      const book = await libraryDb.getBook(id);
      if (!book) {
        sendError(res, 404, "找不到此書籍。");
        return;
      }
      if (book.isConfidential) {
        const identity = await getLibraryIdentity(req).catch(() => null);
        if (!identity?.canReadConfidential) {
          sendError(res, 404, "找不到此書籍。");
          return;
        }
      }
      const signedUrl = await storageGetSignedUrl(book.fileKey, 300);
      res.setHeader("Cache-Control", "no-store");
      res.redirect(302, signedUrl);
    } catch {
      sendError(res, 503, "下載連結暫時無法建立，請稍後再試。");
    }
  });
}
