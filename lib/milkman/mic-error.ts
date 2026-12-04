// What the panel says when a session can't start. The browser's own microphone
// errors ("Permission denied") give no next step, so name the fix instead.
const MIC: Record<string, string> = {
  NotAllowedError: "Microphone blocked. Allow it in your browser's site settings, then tap Start again.",
  NotFoundError: "No microphone found. Plug one in or use your phone.",
};

export function startErrorMessage(e: unknown): string {
  if (!(e instanceof Error)) return "Couldn't start the Milkman.";
  return MIC[e.name] ?? e.message;
}
