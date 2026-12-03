import { boolean, index, int, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/** Core application user table retained for the template's existing auth helpers. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const librarySessions = mysqlTable(
  "library_sessions",
  {
    tokenHash: varchar("tokenHash", { length: 64 }).primaryKey(),
    discordId: varchar("discordId", { length: 20 }).notNull(),
    username: varchar("username", { length: 100 }).notNull(),
    avatarUrl: varchar("avatarUrl", { length: 512 }),
    csrfToken: varchar("csrfToken", { length: 64 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => ({
    discordIndex: index("library_sessions_discord_idx").on(table.discordId),
    expiryIndex: index("library_sessions_expiry_idx").on(table.expiresAt),
  }),
);

export const books = mysqlTable(
  "library_books",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    title: varchar("title", { length: 180 }).notNull(),
    description: text("description").notNull(),
    isConfidential: boolean("isConfidential").default(false).notNull(),
    fileKey: varchar("fileKey", { length: 512 }).notNull(),
    fileSizeBytes: int("fileSizeBytes").notNull(),
    publisherDiscordId: varchar("publisherDiscordId", { length: 20 }).notNull(),
    publishedAt: timestamp("publishedAt").defaultNow().notNull(),
    deletedAt: timestamp("deletedAt"),
  },
  (table) => ({
    publishedIndex: index("library_books_published_idx").on(table.publishedAt),
    confidentialityIndex: index("library_books_confidential_idx").on(table.isConfidential),
  }),
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type LibrarySession = typeof librarySessions.$inferSelect;
export type LibraryBook = typeof books.$inferSelect;
export type InsertLibraryBook = typeof books.$inferInsert;
