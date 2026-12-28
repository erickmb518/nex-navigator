// src/lib/memory.js - Memória por site (0.9.9): tips the assistant saved about a site ("Boletos ficam em Financeiro >
// 2ª via"), sent back to the model on the next turns on that site so it takes the short way. Kept in
// chrome.storage.local ("siteNotes": {host: [text]}), only in this browser; the person sees and deletes them in
// Atalhos. The model is told never to save personal data; the plugin frames the tips as hints, not orders.
export const MAX_NOTES = 20;
export const MAX_NOTE = 200;
export const MAX_HOSTS = 200;
const KEY = "siteNotes";

/** The host the tips belong to ("www." dropped), or "" for pages that are not http(s). */
export function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

/** The list after saving `note` (replace = 1-based number, 0 = new). Returns {notes} or {error}. Pure. */
export function applyNote(notes, note, replace = 0) {
  const text = String(note || "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
  if (text.length < 5) return { error: "a dica está vazia ou curta demais." };
  const list = [...(notes || [])];
  const index = Number(replace) || 0;
  if (index) {
    if (index < 1 || index > list.length) return { error: `não existe a dica ${index}; há ${list.length}.` };
    list[index - 1] = text;
    return { notes: list };
  }
  if (list.some((n) => n.toLowerCase() === text.toLowerCase())) return { notes: list };
  return { notes: [...list, text].slice(-MAX_NOTES) }; // the oldest goes when the site is full
}

async function all() {
  return (await chrome.storage.local.get(KEY))[KEY] || {};
}

export async function notesFor(host) {
  return host ? (await all())[host] || [] : [];
}

export async function saveNote(host, note, replace = 0) {
  if (!host) return { error: "esta página não guarda dicas (não é um site http ou https)." };
  const store = await all();
  const out = applyNote(store[host], note, replace);
  if (out.error) return out;
  delete store[host];
  store[host] = out.notes; // most recent site last, so the oldest sites go first
  const hosts = Object.keys(store);
  for (const old of hosts.slice(0, Math.max(0, hosts.length - MAX_HOSTS))) delete store[old];
  await chrome.storage.local.set({ [KEY]: store });
  return out;
}

export async function removeNote(host, index) {
  const store = await all();
  const list = (store[host] || []).filter((_, i) => i !== index);
  if (list.length) store[host] = list; else delete store[host];
  await chrome.storage.local.set({ [KEY]: store });
}
