import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, migrate } from "../../src/lib/settings.js";

test("new installs use the AI of nexStudio, with no key", () => {
  assert.equal(migrate({}).provider, "nexstudio");
  assert.equal(DEFAULTS.studioUrl, "https://studio.nexnation.ai");
});

test("settings saved with the old Gemini default move to the AI of nexStudio", () => {
  const old = { server: "studio", studioUrl: "https://studio.nexnation.ai", provider: "gemini", model: "gemini-x" };
  const next = migrate(old);
  assert.equal(next.provider, "nexstudio");
  assert.equal(next.model, "");
  assert.equal(next.version, 2);
  assert.equal(next.studioUrl, "https://studio.nexnation.ai");
});

test("a provider picked on purpose is kept, and version 2 settings are never touched", () => {
  assert.equal(migrate({ provider: "anthropic", model: "claude-x" }).provider, "anthropic");
  assert.equal(migrate({ provider: "anthropic", model: "claude-x" }).model, "claude-x");
  assert.equal(migrate({ provider: "gemini", version: 2 }).provider, "gemini");
});
