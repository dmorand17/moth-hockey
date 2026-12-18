// Pure helpers for the "Get the app" guide: which phone the visitor is on and
// which browser, so the guide can lead with the steps that apply to them.

export type InstallPlatform = "ios" | "android" | "other";
export type IosBrowser = "safari" | "chrome" | "other";

/**
 * Platform from the user agent. iPadOS 13+ reports a desktop Mac user agent,
 * so a "Macintosh" with touch points counts as iOS.
 */
export function detectPlatform(ua: string, maxTouchPoints = 0): InstallPlatform {
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  if (/Macintosh/.test(ua) && maxTouchPoints > 1) return "ios";
  if (/Android/.test(ua)) return "android";
  return "other";
}

/**
 * Browser on iOS. Since iOS 16.4 Chrome and Edge can add to the home screen
 * too, through the share button in their address bar; in-app browsers
 * (Instagram, Facebook, Gmail…) can't, and need "Open in Safari" first.
 */
export function detectIosBrowser(ua: string): IosBrowser {
  if (/FBAN|FBAV|Instagram|GSA\/|Line\/|Twitter|LinkedInApp/.test(ua)) return "other";
  if (/CriOS|EdgiOS/.test(ua)) return "chrome";
  if (/FxiOS/.test(ua)) return "other";
  if (/Safari\//.test(ua)) return "safari";
  return "other";
}
