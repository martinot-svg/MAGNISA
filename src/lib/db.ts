import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & {
  magniboxPrisma?: PrismaClient;
};

export const db =
  globalForPrisma.magniboxPrisma ??
  new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.magniboxPrisma = db;
}
