import type { Env } from "../types";

export interface AuditInput {
  userId: string | null;
  shopId?: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  metadata?: Record<string, unknown>;
  at?: string;
}

export function auditStatement(env: Env, input: AuditInput): D1PreparedStatement {
  return env.DB
    .prepare(
      `INSERT INTO audit_log
       (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      input.userId,
      input.shopId ?? null,
      input.action,
      input.entity,
      input.entityId,
      JSON.stringify(input.metadata ?? {}),
      input.at ?? new Date().toISOString()
    );
}

export async function writeAudit(env: Env, input: AuditInput): Promise<void> {
  await auditStatement(env, input).run();
}
