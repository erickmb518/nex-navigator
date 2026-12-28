// src/lib/watch.js - Vigias ("me avise quando..."): checking what the model asked and computing the checks. Pure
// functions (no `chrome`), tested under node --test.
//
// A watch is a scheduled task of kind "watch" (src/lib/scheduler.js runs it): every `every` minutes, until `until`,
// the extension reads the page with the assistant in read-only mode and asks whether the condition happened. Only
// then a notification goes out and the watch ends (a watch with `keep` goes on and notifies each new event: several
// conversations, a queue). Each check uses the AI, so the shortest interval is 5 minutes and
// a watch lasts at most 7 days.
import { formatNow, parseLocal, randomId } from "./schedule.js";

export const WATCH_EVERY = [5, 15, 30, 60, 180];
export const WATCH_MAX_MS = 7 * 24 * 3600 * 1000;
export const WATCH_DEFAULT_MS = 24 * 3600 * 1000;
export const FIRST_CHECK_MS = 60 * 1000; // the first check runs a minute after the approval (page reloaded each time)
// a page that updates by itself (WhatsApp Web, reload: false) is only read: the first check comes sooner
export const FIRST_CHECK_LIVE_MS = 20 * 1000;
const pad = (n) => String(n).padStart(2, "0");

/**
 * Check the `watch_page` arguments of the model. Returns {task} ready to approve, or {error} for the model (it says
 * what to fix, so the model can call again).
 */
export function checkWatch(args, pageUrl, now = Date.now(), makeId = randomId) {
  const a = args || {};
  const condition = String(a.condition || "").trim();
  const summary = String(a.summary || "").trim().slice(0, 120);
  const every = Number(a.every_minutes);
  const url = String(a.url || pageUrl || "").trim();
  if (condition.length < 5) return { error: "'condition' precisa dizer o que tem de acontecer na página." };
  if (!summary) return { error: "'summary' é obrigatório: um resumo curto para a pessoa aprovar." };
  if (!WATCH_EVERY.includes(every)) return { error: `'every_minutes' precisa ser um destes: ${WATCH_EVERY.join(", ")}.` };
  if (!/^https?:\/\//i.test(url)) return { error: "a vigia precisa de uma página http ou https ('url')." };
  let until = now + WATCH_DEFAULT_MS;
  if (a.until) {
    const date = parseLocal(a.until);
    if (!date) return { error: "'until' precisa ser data e hora locais no formato AAAA-MM-DDTHH:MM." };
    until = date.getTime();
    if (until <= now + every * 60 * 1000) {
      return { error: `'until' (${a.until}) precisa ficar depois da primeira conferência. Agora: ${formatNow(new Date(now))}.` };
    }
    if (until - now > WATCH_MAX_MS) return { error: "'until' está a mais de 7 dias daqui: uma vigia dura até 7 dias." };
  }
  return { task: { id: makeId(), kind: "watch", condition: condition.slice(0, 1000), summary, every,
    reload: a.reload !== false, keep: a.keep === true, thenDo: String(a.then_do || "").trim().slice(0, 1000),
    url: url.slice(0, 2000), until,
    next: now + (a.reload === false ? FIRST_CHECK_LIVE_MS : FIRST_CHECK_MS), created: now, runs: [],
    done: false, last: "", checks: 0 } };
}

/** The check after `previous` (ms), later than `after`; null when it would pass `until`. */
export function nextCheck(task, previous, after = Date.now()) {
  const step = task.every * 60 * 1000;
  let next = previous + step;
  if (next <= after) next = after + step;
  return next <= task.until ? next : null;
}

function short(ms) {
  const d = new Date(ms);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "a cada 15 min, até 27/12 às 16:16". */
export function describeWatch(task) {
  const every = task.every >= 60 ? `${task.every / 60} h` : `${task.every} min`;
  return `a cada ${every}, até ${short(task.until)}`;
}

/** The text the person reads in the approval card. */
export function watchCardLines(task) {
  return [
    task.summary,
    `Avisar quando: ${task.condition}`,
    `Onde: ${new URL(task.url).host}`,
    `Conferir: ${describeWatch(task)}`,
    ...(task.keep ? ["Depois de avisar, continua vigiando e avisa cada novidade até o fim do prazo."] : []),
    ...(task.thenDo ? [`Quando acontecer, fazer: ${task.thenDo}`, "Essa ação roda sozinha, sem perguntar de novo: "
      + "pode fazer o que está descrito (como enviar ou reservar), nunca escrever senha ou cartão."] : []),
    task.reload
      ? "Cada conferência abre a página numa aba escondida, só lê e fecha. Nada é clicado nem escrito."
      : "Cada conferência lê a aba do site que você já tem aberta, sem recarregar. Nada é clicado nem escrito.",
    "Cada conferência usa a IA. O navegador precisa estar aberto e conectado ao nexStudio.",
  ];
}
