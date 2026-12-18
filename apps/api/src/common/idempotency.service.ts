import { Injectable, ConflictException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";

/**
 * DB-backed idempotency reservations for sensitive POSTs (10/10 Phase 2).
 *
 * Flow: `begin` atomically reserves (userId, endpoint, key) — the unique
 * constraint is the race arbiter. A COMPLETED row replays its stored response
 * (handler never re-executes: no duplicate rows/notifications/audits); the
 * same key with a different payload hash is a 409; a PENDING row means the
 * original request is still in flight (409). `abandon` deletes the reservation
 * when the handler fails so the client can retry the same key. Rows expire
 * after 24h (opportunistic sweep on each begin).
 */
const TTL_MS = 24 * 60 * 60 * 1000;

export type BeginResult =
  | { kind: "replay"; response: any }
  | { kind: "proceed"; recordId: string };

@Injectable()
export class IdempotencyService {
  constructor(private db: PrismaService) {}

  private where(userId: string, endpoint: string, key: string) {
    return { userId_endpoint_key: { userId, endpoint, key } };
  }

  async begin(userId: string, endpoint: string, key: string, hash: string): Promise<BeginResult> {
    // Opportunistic TTL sweep (bounded by the expiresAt index).
    await this.db.idempotencyKey.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});

    const existing = await this.db.idempotencyKey.findUnique({ where: this.where(userId, endpoint, key) });
    if (existing) return this.decide(existing, hash);

    try {
      const row = await this.db.idempotencyKey.create({
        data: { userId, endpoint, key, hash, status: "PENDING", expiresAt: new Date(Date.now() + TTL_MS) },
      });
      return { kind: "proceed", recordId: row.id };
    } catch (e: any) {
      // Lost the reservation race: re-read the winner's row and decide on it.
      if (e?.code === "P2002") {
        const winner = await this.db.idempotencyKey.findUnique({ where: this.where(userId, endpoint, key) });
        if (winner) return this.decide(winner, hash);
      }
      throw e;
    }
  }

  private decide(row: { status: string; hash: string; response: any }, hash: string): BeginResult {
    if (row.hash !== hash)
      throw new ConflictException("Idempotency-Key was already used with a different payload");
    if (row.status === "PENDING")
      throw new ConflictException("A request with this Idempotency-Key is still in progress");
    return { kind: "replay", response: row.response };
  }

  async complete(recordId: string, response: any): Promise<void> {
    await this.db.idempotencyKey.update({
      where: { id: recordId },
      // Round-trip through JSON so Dates etc. are stored exactly as the client received them.
      data: { status: "COMPLETED", response: JSON.parse(JSON.stringify(response ?? null)) },
    });
  }

  async abandon(recordId: string): Promise<void> {
    await this.db.idempotencyKey.delete({ where: { id: recordId } }).catch(() => {});
  }
}

/** Stable JSON stringify (sorted keys) so payload hashing ignores key order. */
export function stableStringify(value: any): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}
