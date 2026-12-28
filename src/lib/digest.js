// src/lib/digest.js - Resumo do dia (0.10.0): a scheduled task of kind "digest" that visits up to 6 sites, only
// reading, and sends one notification joining what each site had ("3 clientes responderam · 2 boletos vencem
// amanhã"). The whole text stays in Programadas. checkDigest is pure; runDigest gets the tab, backend and recording
// helpers of the scheduler as deps (no import cycle).
import { checkTask } from "./schedule.js";

export const MAX_SITES = 6;

/** {task} ready to approve (kind "digest", like a scheduled task with `sites` and `focus`), or {error}. */
export function checkDigest(args, pageUrl, now = Date.now(), makeId) {
  const a = args || {};
  const sites = (Array.isArray(a.sites) ? a.sites : []).map((s) => String(s || "").trim()).filter(Boolean);
  if (!sites.length) return { error: "'sites' precisa de pelo menos um endereço." };
  if (sites.length > MAX_SITES) return { error: `um resumo passa por até ${MAX_SITES} sites.` };
  const bad = sites.find((s) => !/^https?:\/\//i.test(s));
  if (bad) return { error: `'${bad.slice(0, 80)}' não é um endereço http ou https.` };
  const focus = String(a.focus || "").trim();
  const checked = checkTask({ task: focus, summary: a.summary, at: a.at, repeat: a.repeat, url: sites[0] }, pageUrl, now,
    ...(makeId ? [makeId] : []));
  if (checked.error) return { error: checked.error.replace("'task'", "'focus'") };
  return { task: { ...checked.task, kind: "digest", focus: focus.slice(0, 1000), sites: [...new Set(sites)].map((s) => s.slice(0, 2000)) } };
}

export function digestCardLines(task, describeWhen) {
  return [
    task.summary,
    `Quando: ${describeWhen(task.next, task.repeat)}`,
    `Sites: ${task.sites.map((s) => new URL(s).host).join(", ")}`,
    `O que procurar: ${task.focus}`,
    "Em cada site o assistente só lê (nada é clicado nem escrito) e no fim chega uma notificação com o resumo. O "
      + "navegador precisa estar aberto e conectado ao nexStudio.",
  ];
}

/** One line per site: "host: what it had". Pure. */
export function digestText(results) {
  return results.map((r) => `${r.host}: ${String(r.text || "").replace(/\s+/g, " ").trim() || "sem resposta"}`).join("\n");
}

/**
 * Visit each site and ask for its 1-2 lines. deps: {readSite(url) -> {ok, text}} (the scheduler opens the tab, runs
 * a read-only digest turn and records the execution). Returns {ok, text} like a task run.
 */
export async function runDigest(task, deps) {
  const results = [];
  for (const url of task.sites) {
    let host = url;
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* checked when approved */ }
    const out = await deps.readSite(url).catch((err) => ({ ok: false, text: String(err.message || err) }));
    results.push({ host, ok: out.ok, text: out.ok ? out.text : `não li (${out.text})`, lost: out.lost });
  }
  const read = results.filter((r) => r.ok).length;
  return { ok: read > 0, lost: results.some((r) => r.lost), text: digestText(results) };
}
