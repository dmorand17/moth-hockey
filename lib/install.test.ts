import { describe, expect, test } from "bun:test";
import { detectIosBrowser, detectPlatform } from "./install";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const IPHONE_INSTAGRAM =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.0";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("detectPlatform", () => {
  test("iPhone is iOS", () => expect(detectPlatform(IPHONE_SAFARI)).toBe("ios"));
  test("iPad with a desktop user agent is iOS when it has touch", () => {
    expect(detectPlatform(IPAD_DESKTOP_UA, 5)).toBe("ios");
  });
  test("a Mac without touch is other", () => expect(detectPlatform(MAC_CHROME, 0)).toBe("other"));
  test("Android phone is android", () => expect(detectPlatform(ANDROID_CHROME, 5)).toBe("android"));
});

describe("detectIosBrowser", () => {
  test("Safari", () => expect(detectIosBrowser(IPHONE_SAFARI)).toBe("safari"));
  test("Chrome on iOS", () => expect(detectIosBrowser(IPHONE_CHROME)).toBe("chrome"));
  test("in-app browser", () => expect(detectIosBrowser(IPHONE_INSTAGRAM)).toBe("other"));
});
