import { verifySignInCode } from "@/app/login/actions";
import { SubmitButton } from "@/components/SubmitButton";

const ERRORS: Record<string, string> = {
  format: "Enter the code from the email. It's 6 digits or more.",
  invalid: "That code didn't work. It may have expired or already been used. Check it, or send a new email.",
};

// "Or type the code" box under the Check-your-email panel on /login and
// /signup. Signs in inside this browser, which is what the iPhone home-screen
// app needs (see verifySignInCode). In the home-screen app (`standalone:`) the
// code is the only way in, so the box drops the "or" and says not to tap the link.
export function SignInCodeForm({
  email,
  from,
  t,
  error,
}: {
  email: string;
  from: "login" | "signup";
  t?: string;
  error?: string;
}) {
  const message = error ? (ERRORS[error] ?? ERRORS.invalid) : null;
  return (
    <form action={verifySignInCode} className="mt-4 border-t border-rule pt-4 space-y-3 standalone:border-t-0 standalone:pt-0" noValidate>
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="from" value={from} />
      {t && <input type="hidden" name="t" value={t} />}
      <label className="block">
        <span className="text-[14px] font-semibold text-ink-dim">
          <span className="standalone:hidden">Or type the code from the email</span>
          <span className="hidden standalone:inline">Code from the email</span>
        </span>
        <input
          type="text"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 \-]*"
          maxLength={12}
          placeholder="••••••"
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? "code-error" : undefined}
          className="mt-1.5 w-full bg-board-3 border border-rule-strong rounded-md px-3 min-h-11 text-[20px] tracking-[0.3em] tabular-nums text-ink placeholder:text-ink-faint placeholder:tracking-[0.3em] focus:outline-2 focus:outline-offset-0 focus:outline-ice focus:border-ice aria-[invalid=true]:border-loss"
        />
      </label>
      {message && (
        <p id="code-error" role="alert" className="text-[14px] text-loss">
          {message}
        </p>
      )}
      <SubmitButton
        pendingLabel="Signing in…"
        className="w-full min-h-11 bg-ice hover:brightness-110 text-board font-bold text-[16px] rounded-md transition disabled:opacity-60"
      >
        Sign in with code
      </SubmitButton>
      <p className="hidden standalone:block text-[14px] leading-5 text-ink-dim">
        Don&apos;t tap the link in the email. It opens your browser, not this app.
      </p>
    </form>
  );
}
