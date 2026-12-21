/**
 * Conversation focus (plan §3.6): while a dialogue is open the stage drops and dulls,
 * other music and voices drop, and ambience dips a little, so the partner is easy to
 * follow. The partner's own sound (Sunny's guitar) is exempt. Pure functions; the engine
 * smooths the amount and applies the offsets per source next to attention (§0.14).
 */

export interface ConversationConfig {
  /** Seconds to ramp in when a dialogue opens, and out after it closes. */
  tau_open: number;
  tau_close: number;
  /** Per category at full focus: gain change (dB) and an optional lowpass (Hz). */
  duck: Readonly<Record<string, { db: number; lpf?: number | undefined }>>;
  /** Ambience bus (beds and spots) at full focus, dB. */
  ambience_db: number;
}

/** One-pole smoothing towards 1 (open) or 0 (closed), faster in than out. */
export function stepConversation(prev: number, open: boolean, dt: number, cfg: ConversationConfig): number {
  const target = open ? 1 : 0;
  const tau = open ? cfg.tau_open : cfg.tau_close;
  return tau <= 0 ? target : prev + (target - prev) * (1 - Math.exp(-Math.max(0, dt) / tau));
}

/** Offsets for one source at focus `amount` (0..1); the partner's sources are untouched. */
export function conversationOffsets(category: string, isPartner: boolean, amount: number, cfg: ConversationConfig): { db: number; cutoff: number } {
  const duck = cfg.duck[category];
  if (isPartner || !duck || amount <= 0) return { db: 0, cutoff: 20000 };
  const a = Math.min(amount, 1);
  return { db: duck.db * a, cutoff: duck.lpf === undefined ? 20000 : 20000 * (duck.lpf / 20000) ** a };
}

/**
 * Attention and conversation both push sounds back; they overlap (you face the person
 * you talk to), so the stronger of the two applies rather than their sum.
 */
export function combineDucks(a: { db: number; cutoff: number }, b: { db: number; cutoff: number }): { db: number; cutoff: number } {
  return { db: Math.min(a.db, b.db), cutoff: Math.min(a.cutoff, b.cutoff) };
}
