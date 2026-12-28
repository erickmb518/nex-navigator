// src/lib/shortcuts.js - Atalhos de pedidos (0.9.9): a request the person repeats, saved with {Campo} placeholders
// and run with one click (the panel asks the fields and sends the filled text). Kept in chrome.storage.local
// ("shortcuts"), only in this browser. The pure part is tested under node --test.
import { randomId } from "./schedule.js";

export const MAX_SHORTCUTS = 30;
const KEY = "shortcuts";

/** The {Campo} names of a request, in order, without repetition. */
export function fieldsOf(text) {
  return [...new Set([...String(text || "").matchAll(/\{([^{}]{1,40})\}/g)].map((m) => m[1].trim()).filter(Boolean))];
}

/** The request with each {Campo} replaced (case of the name ignored). */
export function fillShortcut(text, values) {
  const byName = Object.fromEntries(Object.entries(values || {}).map(([k, v]) => [k.trim().toLowerCase(), v]));
  return String(text || "").replace(/\{([^{}]{1,40})\}/g, (all, name) => {
    const value = byName[name.trim().toLowerCase()];
    return value === undefined ? all : String(value);
  });
}

/** {shortcut} ready to save, or {error} for the model. */
export function checkShortcut(args, makeId = randomId) {
  const a = args || {};
  const name = String(a.name || "").trim().slice(0, 40);
  const text = String(a.text || "").trim();
  if (!name) return { error: "'name' é obrigatório: um nome curto para o atalho." };
  if (text.length < 5) return { error: "'text' precisa trazer o pedido completo." };
  if (text.length > 2000) return { error: "'text' passa de 2000 caracteres; resuma o pedido." };
  return { shortcut: { id: makeId(), name, text, mode: a.mode === "act" ? "act" : "ask", fields: fieldsOf(text) } };
}

export async function listShortcuts() {
  return (await chrome.storage.local.get(KEY))[KEY] || [];
}

/** Save (a shortcut with the same name is replaced). Returns false when the limit was reached. */
export async function saveShortcut(shortcut) {
  const list = (await listShortcuts()).filter((s) => s.name.toLowerCase() !== shortcut.name.toLowerCase());
  if (list.length >= MAX_SHORTCUTS) return false;
  await chrome.storage.local.set({ [KEY]: [...list, shortcut].sort((a, b) => a.name.localeCompare(b.name)) });
  return true;
}

export async function removeShortcut(id) {
  await chrome.storage.local.set({ [KEY]: (await listShortcuts()).filter((s) => s.id !== id) });
}
