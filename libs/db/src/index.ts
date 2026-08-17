export * from '../generated/client';
import { PrismaClient } from '../generated/client';

let client: PrismaClient | undefined;

/** Singleton compartido por api y receptor. Todo estado vive en Postgres (ADR-004). */
export function getPrisma(): PrismaClient {
  if (!client) {
    client = new PrismaClient();
  }
  return client;
}
