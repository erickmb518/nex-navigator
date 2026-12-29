// src/lib/scheduler.js - Scheduled tasks kept by the extension and run by the service worker at their time.
//
// The tasks live in chrome.storage.local ("scheduled"); each pending one has a chrome.alarms alarm "task:<id>".
// Alarms are armed again when the browser starts. At the time, the task runs in a tab of its site (an open one, or
// a new tab in the background, brought to the front only when a write needs it: foreground.js), with the same
// assistant loop of the panel and no one watching: sensitive actions follow schedule.scopeAllows. The model is called
// with the task's own nexStudio authorization (task_auth.js), so it runs even after the sign-in of the extension
// ended or the browser restarted. A run more than LATE_LIMIT_MS late is skipped. The result goes to the task's
// history and to a notification.
import { Agent } from "./agent.js";
import { BackendError, callTurn } from "./backend.js";
import { ForegroundBrowser } from "./foreground.js";
import { addRun, describeWhen, formatNow, LATE_LIMIT_MS, nextRun, scopeAllows } from "./schedule.js";
import { loadKeys, loadSettings, KEY_NAMES } from "./settings.js";
import { authorize, cancel, MAX_MS, renew } from "./task_auth.js";
import { nextCheck } from "./watch.js";
import { runDigest } from "./digest.js";
import { hostOf, notesFor } from "./memory.js";
import { checkWatch } from "./watch_runner.js";
import { downloadText, Table, tableTools } from "./table.js";
import { recordExecution } from "./run_log.js";

const KEY = "scheduled";
const PREFIX = "task:";
const PAGE_SETTLE_MS = 6000; // sites like WhatsApp Web keep loading after the tab says "complete"
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function listTasks() {
  return (await chrome.storage.local.get(KEY))[KEY] || [];
}

async function saveTasks(tasks) {
  await chrome.storage.local.set({ [KEY]: tasks });
}

async function updateTask(id, change) {
  const tasks = await listTasks();
  const next = tasks.map((t) => (t.id === id ? change(t) : t));
  await saveTasks(next);
  return next.find((t) => t.id === id) || null;
}

export async function addTask(task) {
  const tasks = (await listTasks()).filter((t) => t.id !== task.id);
  await saveTasks([task, ...tasks]);
  arm(task);
}

export async function removeTask(id) {
  await chrome.alarms.clear(PREFIX + id);
  const tasks = await listTasks();
  const gone = tasks.find((t) => t.id === id);
  await saveTasks(tasks.filter((t) => t.id !== id));
  if (gone && gone.grant) await cancel(await loadSettings(), gone.grant).catch(() => {});
}

/**
 * Ask nexStudio again for the authorization of every pending task (after Entrar: Sair and a change of access revoke
 * them). `credential` is the extension credential of the new sign-in. Returns how many could not be authorized.
 */
export async function authorizePending(settings, credential) {
  if (settings.server !== "studio") return 0;
  let failed = 0;
  for (const task of (await listTasks()).filter((t) => !t.done)) {
    const answer = await authorize(settings, credential, task);
    if (!answer.ok) failed += 1;
    await updateTask(task.id, (t) => ({ ...t, grant: answer.ok ? answer.grant : null }));
  }
  return failed;
}

function arm(task) {
  if (!task.done) chrome.alarms.create(PREFIX + task.id, { when: Math.max(task.next, Date.now() + 1000) });
}

/** Arm every pending task again (browser start, extension update). */
export async function armAll() {
  for (const task of await listTasks()) arm(task);
}

export const taskOfAlarm = (name) => (name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null);

/** A tab of the task's site (the active one first), or a new background tab with its address. */
/** The tabs already on the same page as `url` (same address, or same site and path), best first. */
export function samePage(tabs, url) {
  const want = new URL(url);
  const page = (t) => {
    try {
      const u = new URL(t.url);
      return u.origin === want.origin && u.pathname === want.pathname;
    } catch {
      return false;
    }
  };
  const rank = (t) => (t.url === url ? 0 : 1) + (t.active ? 0 : 0.5);
  return tabs.filter(page).sort((a, b) => rank(a) - rank(b));
}

/** The tab of the task: one already on its page (keeps the person's session and state), else a new one there. A tab of
 * the same site on another page is not reused: the task would act on the wrong screen. */
async function tabFor(url) {
  const [found] = samePage(await chrome.tabs.query({}), url);
  if (found) return { id: found.id, opened: false };
  const tab = await chrome.tabs.create({ url, active: false });
  return { id: tab.id, opened: true };
}

async function notify(task, title, text) {
  await chrome.notifications.create(`run:${task.id}:${Date.now()}`, {
    type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title,
    message: `${task.summary}\n${text}`.slice(0, 300), priority: 1,
  }).catch(() => {});
}

/** One turn of the model for the unattended run (same route as the panel), with the task's own authorization. */
function backendFor(settings, task, lost) {
  return {
    async turn(args) {
      try {
        const keys = await loadKeys();
        const name = KEY_NAMES[settings.provider];
        return await callTurn(settings, args, { token: async () => task.grant.token,
          keys: name ? { [name]: keys[settings.provider] || "" } : {} });
      } catch (err) {
        if (err instanceof BackendError && err.status === 401) {
          lost.value = true;
          return { ok: false, error: { what: "A autorização desta tarefa no nexStudio não vale mais.",
            why: "Ela cai quando você clica em Sair, quando o seu acesso muda ou quando venceu.",
            fix: "Abra o painel da extensão e clique em Entrar: as tarefas programadas pedem nova autorização." } };
        }
        if (err instanceof BackendError) return { ok: false, error: err.error };
        return { ok: false, error: { what: "Falha inesperada na tarefa programada.", why: String(err.message || err) } };
      }
    },
  };
}

/** Run the task of this alarm (service worker). */
export async function runTask(id, now = Date.now()) {
  const task = (await listTasks()).find((t) => t.id === id);
  if (!task || task.done) return;
  const busy = (await chrome.storage.session.get("panelBusy")).panelBusy;
  if (busy) { // the panel is working: try again in a minute
    chrome.alarms.create(PREFIX + id, { when: now + 60 * 1000 });
    return;
  }
  if (task.kind === "watch") {
    await runWatch(task);
    return;
  }
  let outcome;
  if (now - task.next > LATE_LIMIT_MS) {
    outcome = { ok: false, text: `Não rodou: o navegador estava fechado às ${describeWhen(task.next)}.` };
  } else {
    outcome = task.kind === "digest" ? await runDigest(task, { readSite: (url) => readSite(task, url) }) : await execute(task);
  }
  const following = nextRun(task, task.next, Date.now());
  const grant = await keepGrant(task, following, outcome.lost);
  const saved = await updateTask(id, (t) => ({ ...addRun(t, { at: Date.now(), ok: outcome.ok, text: outcome.text }),
    next: following ?? t.next, done: following === null, grant }));
  if (saved) arm(saved);
  const title = task.kind === "digest" ? (outcome.ok ? "Resumo do Dia" : "Resumo Não Feito")
    : outcome.ok ? "Tarefa Executada" : "Tarefa Não Executada";
  await notify(task, title, outcome.text);
}

/**
 * One check of a watch: notify only when the condition happened (the watch ends, unless it has `keep`) or when it
 * gives up at `until`.
 * A failed check is kept in the history; the person is notified of the first failure in a row only.
 */
async function runWatch(task) {
  const settings = await loadSettings();
  const lost = { value: false };
  let check;
  if (settings.server === "studio" && !task.grant) {
    lost.value = true;
    check = { error: { what: "A vigia está sem autorização do nexStudio.",
      fix: "Abra o painel da extensão e clique em Entrar: as vigias pedem nova autorização." } };
  } else {
    const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
    try {
      check = await checkWatch(task, backendFor(settings, task, lost), settings);
    } finally {
      clearInterval(keepAlive);
    }
  }
  const failed = Boolean(check.error);
  let text = failed ? [check.error.what, check.error.why, check.error.fix].filter(Boolean).join(" ")
    : check.met ? (check.message || check.observation || "Aconteceu.") : check.observation || "Ainda não.";
  if (check.met && task.thenDo) { // the action approved with the watch runs now, in the watched page
    const done = await execute({ ...task, task: `${task.thenDo}\n\nO que a vigia viu: ${text}`,
      summary: `${task.summary} ${task.thenDo}` });
    text = `${text}\n${done.ok ? "Feito" : "Não fiz"}: ${done.text}`;
  }
  const following = check.met && !task.keep ? null : nextCheck(task, task.next, Date.now());
  const grant = await keepGrant(task, following, lost.value);
  const firstFailure = failed && (task.runs[0] ? task.runs[0].ok : true);
  const saved = await updateTask(task.id, (t) => ({ ...addRun(t, { at: Date.now(), ok: !failed, met: Boolean(check.met), text }),
    last: failed ? t.last : (check.observation || t.last), checks: (t.checks || 0) + 1,
    next: following ?? t.next, done: following === null, met: Boolean(check.met), grant }));
  if (saved) arm(saved);
  if (check.met) await notify(task, task.thenDo ? "Aconteceu e Agi" : "Aconteceu", text);
  if (check.met && !task.keep) return;
  if (following === null) {
    await notify(task, "Vigia Encerrada", task.keep ? `Fim do prazo. Última conferência: ${task.last || text}`
      : `Não aconteceu até o fim do prazo. Última conferência: ${task.last || text}`);
  }
  else if (firstFailure) await notify(task, "Vigia com Problema", `${text} Ela tenta de novo na próxima conferência.`);
}

/** After a run: renew the authorization of a repeating task, give back the one of a finished task. */
async function keepGrant(task, following, lost) {
  if (!task.grant || lost) return null;
  const settings = await loadSettings();
  if (following === null) {
    await cancel(settings, task.grant).catch(() => {});
    return null;
  }
  if (task.kind === "watch") return task.grant; // authorized until the watch gives up: nothing to renew
  const expires = await renew(settings, task.grant, Date.now() + MAX_MS).catch(() => null);
  return expires ? { ...task.grant, expires } : null;
}

/** One site of a digest: open (or find) its tab, run a read-only digest turn, record the execution. */
async function readSite(task, url) {
  const settings = await loadSettings();
  if (settings.server === "studio" && !task.grant) {
    return { ok: false, lost: true, text: "sem autorização do nexStudio; abra o painel e clique em Entrar" };
  }
  const lost = { value: false };
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  let tab = null;
  let agent = null;
  let answer = "";
  let error = null;
  try {
    tab = await tabFor(url);
    const browser = new ForegroundBrowser(tab.id);
    if (tab.opened) await browser.waitLoad().catch(() => {});
    await sleep(PAGE_SETTLE_MS);
    const notes = await notesFor(hostOf(url));
    agent = new Agent({
      browser,
      backend: backendFor(settings, task, lost),
      approve: async () => false, // a digest only reads
      context: () => ({ now: formatNow(new Date()), scheduled: true, digest: true, site_notes: notes }),
      onEvent: (event) => {
        if (event.type === "answer") answer = event.text;
        if (event.type === "error") error = event.error;
      },
    });
    await agent.send(`Resumo programado aprovado pela pessoa. O que procurar: ${task.focus}`,
      { mode: "ask", provider: settings.provider, model: settings.model, tail: true });
  } catch (err) {
    error = { what: String(err.message || err) };
  } finally {
    clearInterval(keepAlive);
    if (tab && tab.opened) await chrome.tabs.remove(tab.id).catch(() => {});
  }
  if (agent && task.grant && !lost.value) {
    await recordExecution(settings, async () => task.grant.token, { trace: agent.trace, request: `Resumo: ${task.focus}`,
      table: new Table(), answer, error, scheduled: true, mode: "ask" });
  }
  if (error) return { ok: false, lost: lost.value, text: [error.what, error.fix].filter(Boolean).join(" ") };
  return { ok: true, text: answer || "sem resposta" };
}

async function execute(task) {
  const settings = await loadSettings();
  if (settings.server === "studio" && !task.grant) {
    return { ok: false, lost: true, text: "Não rodou: a tarefa está sem autorização do nexStudio. Abra o painel da "
      + "extensão e clique em Entrar: as tarefas programadas pedem nova autorização." };
  }
  const lost = { value: false };
  let browser = null;
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  const steps = [];
  let answer = "";
  let error = null;
  let tab = null;
  let agent = null;
  const table = new Table();
  try {
    tab = await tabFor(task.url);
    browser = new ForegroundBrowser(tab.id);
    if (tab.opened) await browser.waitLoad().catch(() => {});
    await sleep(PAGE_SETTLE_MS);
    const notes = await notesFor(hostOf(task.url));
    agent = new Agent({
      browser,
      backend: backendFor(settings, task, lost),
      approve: async ({ reason }) => scopeAllows(reason, `${task.task} ${task.summary}`),
      tools: tableTools(table, downloadText),
      context: () => ({ now: formatNow(new Date()), scheduled: true, site_notes: notes }),
      onEvent: (event) => {
        if (event.type === "step_done") steps.push(`${event.ok ? "✓" : "✕"} ${event.text}`);
        if (event.type === "answer") answer = event.text;
        if (event.type === "error") error = event.error;
      },
    });
    await agent.send(`Tarefa programada aprovada pela pessoa: ${task.task}`,
      { mode: "act", provider: settings.provider, model: settings.model });
  } catch (err) {
    error = { what: "A tarefa parou.", why: String(err.message || err) };
  } finally {
    clearInterval(keepAlive);
    if (browser) await browser.giveBack();
  }
  if (agent && task.grant && !lost.value) {
    await recordExecution(settings, async () => task.grant.token, { trace: agent.trace, request: task.task, table,
      answer, error, scheduled: true, mode: "act" });
  }
  const forward = browser && browser.broughtForward ? " (a aba veio para a frente para escrever)" : "";
  if (error) {
    return { ok: false, lost: lost.value, text: [error.what, error.why, error.fix].filter(Boolean).join(" ") + forward };
  }
  return { ok: true, text: (answer || "Feito.") + forward };
}
