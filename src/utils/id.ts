// ============================================================================
// ID generator — replaces `uuid` to avoid crypto.getRandomValues() dependency.
// Produces collision-safe IDs for a local-only, single-user app.
// Format: timestamp(base36) + random(8 chars) → e.g. "m5x7k2a1_r9f3h7p2"
// ============================================================================

let counter = 0;

export function generateId(): string {
  const timestamp = Date.now().toString(36);
  const count = (counter++).toString(36);
  const random = Math.random().toString(36).substring(2, 10);
  return `${timestamp}${count}_${random}`;
}
