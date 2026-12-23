// src/lib/settings.js - Settings of the extension (chrome.storage.local) and the test keys (chrome.storage.session).
//
// Test keys exist only for the local console mode and live in session memory: they are gone when the browser closes
// and are never sent to nexStudio. In nexStudio mode the person's key stays in nexStudio.
export const DEFAULTS = {
  server: "studio",
  studioUrl: "https://estudio.cbrpromotora.com",
  issuer: "https://id.nexnation.ai",
  clientId: "nex-navigator",
  consoleUrl: "http://127.0.0.1:8792",
  provider: "gemini",
  model: "",
  mode: "ask",
};
export const KEY_NAMES = { gemini: "GOOGLE_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };

export async function loadSettings() {
  const stored = await chrome.storage.local.get("settings");
  return { ...DEFAULTS, ...(stored.settings || {}) };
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
