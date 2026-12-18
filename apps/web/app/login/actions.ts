"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { normalizeSignInCode } from "@/lib/sign-in-code";

export async function requestLoginLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!email) {
    redirect("/login?error=missing_email");
  }

  const supabase = await createSupabaseServerClient();
  const origin = (await headers()).get("origin") ?? "";

  // shouldCreateUser: false → if the email isn't registered, the user gets a
  // generic "we sent a link if it exists" experience without leaking signup state.
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${origin}/auth/callback?next=/account`,
    },
  });

  if (error) {
    redirect(`/login?error=${encodeURIComponent(error.message)}`);
  }

  // `t` changes on every send, so a resend restarts the page's Resend cooldown.
  redirect(`/login?sent=1&email=${encodeURIComponent(email)}&t=${Date.now()}`);
}

// Signs in with the code from the sign-in or signup email instead of the link.
// The session cookie lands in whichever browser submits this form, so a player
// in the iPhone home-screen app stays signed in there (a tapped link would open
// Safari). `type: "email"` covers both new signups and existing accounts.
export async function verifySignInCode(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const from = formData.get("from") === "signup" ? "signup" : "login";
  const t = String(formData.get("t") ?? "");

  if (!email) {
    redirect(from === "signup" ? "/signup" : "/login?error=missing_email");
  }

  const back = (reason: string) =>
    `/${from}?sent=1&email=${encodeURIComponent(email)}${t ? `&t=${encodeURIComponent(t)}` : ""}&code_error=${reason}`;

  const code = normalizeSignInCode(String(formData.get("code") ?? ""));
  if (!code) {
    redirect(back("format"));
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });

  if (error) {
    redirect(back("invalid"));
  }

  redirect("/account");
}
