"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { requestLoginLink } from "./actions";

const COOLDOWN_S = 30;

// Sends the same address another link. Waits 30 s after each send (the page
// remounts this with a new key on every send), so a double tap can't spam.
export function ResendLink({ email }: { email: string }) {
  const [left, setLeft] = useState(COOLDOWN_S);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  return (
    <form action={requestLoginLink}>
      <input type="hidden" name="email" value={email} />
      <ResendButton left={left} />
    </form>
  );
}

function ResendButton({ left }: { left: number }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={left > 0 || pending}
      className="min-h-11 px-4 rounded-md border border-ice/40 bg-ice/10 text-ice text-[14px] font-semibold tabular-nums hover:bg-ice/20 disabled:opacity-50 disabled:hover:bg-ice/10"
    >
      {pending ? "Sending…" : left > 0 ? `Resend in ${left}s` : "Resend link"}
    </button>
  );
}
