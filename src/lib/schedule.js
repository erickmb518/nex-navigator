// src/lib/schedule.js - Scheduled tasks: checking what the model asked, computing the next run and the unattended
// approval rule. Pure functions (no `chrome`), tested under node --test.
//
// The person approves a task in the panel when it is scheduled (`schedule_task`). At the scheduled time it runs with
// nobody watching (src/lib/scheduler.js): a sensitive action runs only when the approved task asks for that kind of
// action (sending, buying, deleting...), and typing a password or card number is always refused.
import { plain } from "./sensitive.js";

export const REPEATS = ["none", "daily", "weekdays", "weekly"];
export const REPEAT_LABEL = { none: "uma vez", daily: "todo dia", weekdays: "de segunda a sexta", weekly: "toda semana" };
export const LATE_LIMIT_MS = 15 * 60 * 1000; // a run more late than this (browser closed, computer asleep) is skipped
export const MAX_AHEAD_MS = 29 * 24 * 3600 * 1000; // the nexStudio authorization of a task lasts 30 days
export const MAX_TASKS = 30;
const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

const pad = (n) => String(n).padStart(2, "0");

/** "sábado, 26/12/2026 16:16, America/Sao_Paulo": the time sent to the model so it can compute `at`. */
export function formatNow(date = new Date(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  return `${WEEKDAYS[date.getDay()]}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}${zone ? `, ${zone}` : ""}`;
}

/** Local "AAAA-MM-DDTHH:MM" (seconds allowed) as a Date, or null. */
export function parseLocal(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(text || "").trim());
  if (!m) return null;
  const date = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return date.getMonth() === +m[2] - 1 && date.getDate() === +m[3] ? date : null;
}

const weekend = (date) => date.getDay() === 0 || date.getDay() === 6;

/** The first run at or after `date` that the repetition allows (weekdays skip Saturday and Sunday). */
function allowed(date, repeat) {
  const next = new Date(date);
  while (repeat === "weekdays" && weekend(next)) next.setDate(next.getDate() + 1);
  return next;
}

/** The run after `previous` (ms), strictly later than `after` (ms); null for a task that runs once. */
export function nextRun(task, previous, after = Date.now()) {
  if (task.repeat === "none") return null;
  const next = new Date(previous);
  do {
    next.setDate(next.getDate() + (task.repeat === "weekly" ? 7 : 1));
    const moved = allowed(next, task.repeat);
    next.setTime(moved.getTime());
  } while (next.getTime() <= after);
  return next.getTime();
}

/** "sábado, 26/12 às 16:21" plus the repetition. */
export function describeWhen(ms, repeat = "none") {
  const d = new Date(ms);
  const when = `${WEEKDAYS[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return repeat === "none" ? when : `${when} · ${REPEAT_LABEL[repeat]}`;
}

/**
 * Check the `schedule_task` arguments of the model. Returns {task} ready to approve, or {error} for the model (the
 * error says what to fix, so it can call again).
 */
export function checkTask(args, pageUrl, now = Date.now(), makeId = randomId) {
  const a = args || {};
  const text = String(a.task || "").trim();
  const summary = String(a.summary || "").trim().slice(0, 120);
  const repeat = String(a.repeat || "none");
  const url = String(a.url || pageUrl || "").trim();
  if (text.length < 5) return { error: "'task' precisa dizer o que fazer, com os textos exatos." };
  if (!summary) return { error: "'summary' é obrigatório: um resumo curto para a pessoa aprovar." };
  if (!REPEATS.includes(repeat)) return { error: `'repeat' precisa ser um destes: ${REPEATS.join(", ")}.` };
  if (!/^https?:\/\//i.test(url)) return { error: "a tarefa precisa começar numa página http ou https ('url')." };
  const at = parseLocal(a.at);
  if (!at) return { error: "'at' precisa ser data e hora locais no formato AAAA-MM-DDTHH:MM." };
  const first = allowed(at, repeat).getTime();
  if (first < now - 60 * 1000) {
    return { error: `'at' (${a.at}) já passou. Calcule de novo a partir de 'Agora' (${formatNow(new Date(now))}).` };
  }
  if (first - now > MAX_AHEAD_MS) {
    return { error: "'at' está a mais de 29 dias daqui: programe para até 29 dias (ou uma tarefa que repete)." };
  }
  return { task: { id: makeId(), task: text.slice(0, 2000), summary, repeat, url: url.slice(0, 2000),
    next: Math.max(first, now), created: now, runs: [], done: false } };
}

export function randomId() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Kinds of commitment. A sensitive action of a kind runs unattended only when the approved task asks for that kind.
const KINDS = [
  ["enviar", "envie", "envia", "mandar", "mande", "manda", "responder", "responda", "send", "submit", "post",
    "postar", "publicar", "publique", "mensagem", "formulario", "comentar", "comente"],
  ["comprar", "compre", "pagar", "pague", "pagamento", "pix", "buy", "purchase", "pay", "checkout", "order", "pedido",
    "doar"],
  ["excluir", "exclua", "apagar", "apague", "remover", "remova", "deletar", "delete", "remove"],
  ["cancelar", "cancele", "cancel"],
  ["confirmar", "confirme", "confirm", "aceitar", "aceite", "accept", "autorizar", "autorize", "concluir", "finalizar"],
  ["reservar", "reserve", "agendar", "agende", "book", "marcar", "marque"],
  ["cadastrar", "cadastre", "inscrever", "inscreva", "registrar", "register", "subscribe", "sign up", "assinar"],
  ["transferir", "transfira", "transfer"],
  ["solicitar", "solicite", "emitir", "emita", "contratar", "contrate", "apply"],
];

const words = (text) => ` ${plain(text).replace(/[^a-z0-9]+/g, " ")} `;
const kindsOf = (text) => {
  const w = words(text);
  return new Set(KINDS.map((kind, i) => (kind.some((k) => w.includes(` ${k} `)) ? i : -1)).filter((i) => i >= 0));
};

/**
 * May the unattended run do the sensitive action described by `reason` (from sensitive.reason)? Never for a password
 * or a card; for a commitment word, only when the approved task asks for the same kind; submitting a form or pressing
 * Enter counts as sending.
 */
export function scopeAllows(reason, approved) {
  const why = plain(reason);
  if (/senha|cartao/.test(why)) return false;
  const task = kindsOf(approved);
  const quoted = /'([^']*)'\)?$/.exec(String(reason));
  const asked = /formulario|enter/.test(why) && !quoted ? new Set([0]) : kindsOf(quoted ? quoted[1] : reason);
  if (!asked.size) asked.add(0); // a form button without a commitment word sends the form
  return [...asked].some((kind) => task.has(kind));
}

/** Keep the last `limit` runs of a task, newest first. */
export function addRun(task, run, limit = 5) {
  return { ...task, runs: [run, ...(task.runs || [])].slice(0, limit) };
}
