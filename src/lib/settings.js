// src/lib/settings.js - Settings of the extension (chrome.storage.local) and the test keys (chrome.storage.session).
//
// Test keys exist only for the local console mode and live in session memory: they are gone when the browser closes
// and are never sent to nexStudio. In nexStudio mode the default provider is the AI of nexStudio itself ("nexstudio",
// plugin 0.4.0 / contract 1.5): no key at all. With Gemini, OpenAI or Claude the person's key stays in nexStudio.
export const SETTINGS_VERSION = 2;
export const DEFAULTS = {
  server: "studio",
  studioUrl: "https://studio.nexnation.ai",
  consoleUrl: "http://127.0.0.1:8792",
  provider: "nexstudio",
  model: "",
  mode: "ask",
  version: SETTINGS_VERSION,
};
export const KEY_NAMES = { gemini: "GOOGLE_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };

export async function loadSettings() {
  const stored = await chrome.storage.local.get("settings");
  return migrate(stored.settings || {});
}

// Settings saved before version 2 had Gemini as the default provider: move them to the AI of nexStudio, keeping a
// provider the person picked on purpose (OpenAI or Claude) and a model only if it was not tied to the old default.
export function migrate(saved) {
  const next = { ...DEFAULTS, ...saved };
  if ((saved.version || 1) < 2) {
    if (!saved.provider || saved.provider === "gemini") {
      next.provider = "nexstudio";
      next.model = "";
    }
    next.version = SETTINGS_VERSION;
  }
  return next;
}

export async function saveSettings(settings) {
  const clean = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, settings[k] ?? DEFAULTS[k]]));
  await chrome.storage.local.set({ settings: clean });
  return clean;
}

export async function loadKeys() {
  const stored = await chrome.storage.session.get("testKeys");
  return stored.testKeys || {};
}

export async function saveKeys(keys) {
  await chrome.storage.session.set({ testKeys: keys });
}
