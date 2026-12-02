// Pause background author enrichment for the original Supabase project's current billing cycle.
export const AUTOMATIC_AUTHOR_RESUME_AT = Date.parse('2026-12-16T00:00:00+08:00');

export function automaticAuthorUpdateDelay(now = Date.now()) {
  return Math.max(0, AUTOMATIC_AUTHOR_RESUME_AT - now);
}
