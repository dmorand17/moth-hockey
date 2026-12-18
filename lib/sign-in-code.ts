// Email sign-in codes. Supabase sends a one-time code with every sign-in or
// signup email (the same OTP as the link's token). Typing it verifies inside
// whatever browser the player is in, which matters for the iPhone home-screen
// app: it keeps its own cookies, and a tapped email link opens in Safari.

/** Supabase email OTPs are 6 digits by default and configurable up to 10. */
const CODE_RE = /^\d{6,10}$/;

/** Digits only (players paste "123 456" or "123-456"), or null if it can't be a code. */
export function normalizeSignInCode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, "");
  return CODE_RE.test(digits) ? digits : null;
}
