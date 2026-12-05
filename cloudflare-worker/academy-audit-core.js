// Owner console audit trail: what the owner decided, when, and about whom. Free plan: one capped array in the
// academy Durable Object, written in the same transaction as the decision itself. No message bodies, no code.
export const AUDIT_KEEP = 200;
const clean = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
export function recordAudit(log, entry, now, id) {
  const list = Array.isArray(log) ? log : [];
  const action = clean(entry && entry.action, 60);
  if (!action) return { ok: false, log: list };
  const row = { id: clean(id, 32), action, actorUid: clean(entry.actorUid, 128), targetUid: clean(entry.targetUid, 128), targetId: clean(entry.targetId, 128), reason: clean(entry.reason, 200), createdAt: now };
  list.push(row);
  if (list.length > AUDIT_KEEP) list.splice(0, list.length - AUDIT_KEEP);
  return { ok: true, log: list, row };
}
export function listAudit(log, limit = 50) {
  const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50;
  return (Array.isArray(log) ? log : []).slice(-n).reverse();
}
