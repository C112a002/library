import { and, desc, eq, gt, isNull, like, or } from "drizzle-orm";
import { books, librarySessions } from "../drizzle/schema";
import { getDb } from "./db";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Library database is unavailable");
  return db;
}

export async function createSession(session: typeof librarySessions.$inferInsert) {
  const db = await requireDb();
  await db.insert(librarySessions).values(session);
}

export async function getSession(tokenHash: string) {
  const db = await requireDb();
  const rows = await db
    .select()
    .from(librarySessions)
    .where(and(eq(librarySessions.tokenHash, tokenHash), gt(librarySessions.expiresAt, new Date())))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteSession(tokenHash: string) {
  const db = await requireDb();
  await db.delete(librarySessions).where(eq(librarySessions.tokenHash, tokenHash));
}

export async function listBooks(options: { query?: string; includeConfidential: boolean }) {
  const db = await requireDb();
  const conditions = [isNull(books.deletedAt)];
  if (!options.includeConfidential) conditions.push(eq(books.isConfidential, false));

  const query = options.query?.trim().slice(0, 100);
  if (query) {
    const escaped = query.replace(/[\\%_]/g, (match) => `\\${match}`);
    conditions.push(or(like(books.title, `%${escaped}%`), like(books.description, `%${escaped}%`))!);
  }

  return db
    .select({
      id: books.id,
      title: books.title,
      description: books.description,
      isConfidential: books.isConfidential,
      fileSizeBytes: books.fileSizeBytes,
      publishedAt: books.publishedAt,
    })
    .from(books)
    .where(and(...conditions))
    .orderBy(desc(books.publishedAt))
    .limit(100);
}

export async function createBook(book: typeof books.$inferInsert) {
  const db = await requireDb();
  await db.insert(books).values(book);
}

export async function getBook(id: string) {
  const db = await requireDb();
  const rows = await db
    .select()
    .from(books)
    .where(and(eq(books.id, id), isNull(books.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}
