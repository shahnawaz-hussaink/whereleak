/**
 * Edge cases for settings from environment variables.
 */
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config";

describe("PORT", () => {
  it("accepts 1 and 65535, defaults to 8787", () => {
    expect(loadConfig({ PORT: "1" }).port).toBe(1);
    expect(loadConfig({ PORT: "65535" }).port).toBe(65535);
    expect(loadConfig({}).port).toBe(8787);
  });

  it("refuses 0, 65536, negative, fractional, empty and non-numbers", () => {
    for (const p of ["0", "65536", "-1", "80.5", "", "abc", "NaN", "Infinity"])
      expect(() => loadConfig({ PORT: p }), JSON.stringify(p)).toThrow(ConfigError);
  });

  it("the default PUBLIC_URL follows PORT", () => {
    expect(loadConfig({ PORT: "9000" }).publicUrl).toBe("http://localhost:9000");
  });
});

describe("PUBLIC_URL", () => {
  it("strips trailing slashes", () => {
    expect(loadConfig({ PUBLIC_URL: "https://api.example.com/" }).publicUrl).toBe("https://api.example.com");
    expect(loadConfig({ PUBLIC_URL: "https://api.example.com///" }).publicUrl).toBe("https://api.example.com");
  });

  it("accepts http and https with a port", () => {
    expect(loadConfig({ PUBLIC_URL: "http://localhost:8787" }).publicUrl).toBe("http://localhost:8787");
    expect(loadConfig({ PUBLIC_URL: "https://api.example.com:8443" }).publicUrl).toBe("https://api.example.com:8443");
  });

  it("refuses a path, another scheme, no host, and no scheme", () => {
    for (const u of ["https://api.example.com/v1", "ftp://api.example.com", "https://", "https:///", "api.example.com", "//api.example.com", "javascript:alert(1)", ""])
      expect(() => loadConfig({ PUBLIC_URL: u }), JSON.stringify(u)).toThrow(ConfigError);
  });

  // The callback URL is `${publicUrl}/billing/return`, so any of these makes it broken.
  it("refuses a query string, a fragment or whitespace in the host", () => {
    for (const u of ["https://api.example.com?x=1", "https://api.example.com#top", "https://api example.com", "https://api.example.com\n"])
      expect(() => loadConfig({ PUBLIC_URL: u }), JSON.stringify(u)).toThrow(ConfigError);
  });
});

describe("MAX_UPLOAD_MB", () => {
  it("converts megabytes to bytes, defaults to 200, accepts 2048", () => {
    expect(loadConfig({}).maxUploadBytes).toBe(200 * 1024 * 1024);
    expect(loadConfig({ MAX_UPLOAD_MB: "1" }).maxUploadBytes).toBe(1024 * 1024);
    expect(loadConfig({ MAX_UPLOAD_MB: "2048" }).maxUploadBytes).toBe(2048 * 1024 * 1024);
  });

  it("refuses 0, negative, over 2048, empty and non-numbers", () => {
    for (const v of ["0", "-1", "2048.5", "2049", "", "abc", "Infinity", "NaN"])
      expect(() => loadConfig({ MAX_UPLOAD_MB: v }), JSON.stringify(v)).toThrow(ConfigError);
  });
});

describe("other settings", () => {
  it("defaults HOST to loopback and DATABASE_PATH to a local file", () => {
    const c = loadConfig({});
    expect(c.host).toBe("127.0.0.1");
    expect(c.databasePath).toBe("whereleak-api.db");
  });

  it("treats empty Razorpay variables as not set", () => {
    expect(loadConfig({ RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", RAZORPAY_WEBHOOK_SECRET: "" }).razorpay).toBeNull();
  });

  it("refuses a secret without a key id, and a webhook secret alone", () => {
    expect(() => loadConfig({ RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" })).toThrow(/test keys/);
    expect(() => loadConfig({ RAZORPAY_WEBHOOK_SECRET: "w" })).toThrow(ConfigError);
  });

  it("refuses a test key id that is missing one of the two secrets", () => {
    expect(() => loadConfig({ RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "s" })).toThrow(/together/);
    expect(() => loadConfig({ RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_WEBHOOK_SECRET: "w" })).toThrow(/together/);
  });

  it("the live-key check is case-sensitive: 'RZP_TEST_' is refused", () => {
    expect(() => loadConfig({ RAZORPAY_KEY_ID: "RZP_TEST_x", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" })).toThrow(ConfigError);
  });
});
