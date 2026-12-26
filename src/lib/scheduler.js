// src/lib/scheduler.js - Scheduled tasks kept by the extension and run by the service worker at their time.
//
// The tasks live in chrome.storage.local ("scheduled"); each pending one has a chrome.alarms alarm "task:<id>".
// Alarms are armed again when the browser starts. At the time, the task runs in a tab of its site (an open one, or
// a new tab in the background), with the same assistant loop of the panel, the person's sign-in to nexStudio and no
// one watching: sensitive actions follow schedule.scopeAllows. A run more than LATE_LIMIT_MS late is skipped. The
// result goes to the task's history and to a notification.
import { Agent } from "./agent.js";
import { BackendError, callTurn } from "./backend.js";
import { TabBrowser } from "./browser.js";
import { addRun, describeWhen, formatNow, LATE_LIMIT_MS, nextRun, scopeAllows } from "./schedule.js";
import { loadKeys, loadSettings, KEY_NAMES } from "./settings.js";
import { LoginError, StudioLogin } from "./studio_login.js";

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
  await saveTasks((await listTasks()).filter((t) => t.id !== id));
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
async function tabFor(url) {
  const origin = new URL(url).origin;
  const tabs = (await chrome.tabs.query({})).filter((t) => t.url && t.url.startsWith(origin));
  if (tabs.length) return { id: (tabs.find((t) => t.active) || tabs[0]).id, opened: false };
  const tab = await chrome.tabs.create({ url, active: false });
  return { id: tab.id, opened: true };
}

async function notify(task, title, text) {
  await chrome.notifications.create(`run:${task.id}:${Date.now()}`, {
    type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title,
    message: `${task.summary}\n${text}`.slice(0, 300), priority: 1,
  }).catch(() => {});
}

/** One turn of the model for the unattended run (same route as the panel). */
function backendFor(settings, login) {
  return {
    async turn(args) {
      try {
        const keys = await loadKeys();
        const name = KEY_NAMES[settings.provider];
        return await callTurn(settings, args, { token: () => login.accessToken(),
          keys: name ? { [name]: keys[settings.provider] || "" } : {} });
      } catch (err) {
        if (err instanceof BackendError || err instanceof LoginError) return { ok: false, error: err.error };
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
  let outcome;
  if (now - task.next > LATE_LIMIT_MS) {
    outcome = { ok: false, text: `Não rodou: o navegador estava fechado às ${describeWhen(task.next)}.` };
  } else {
    outcome = await execute(task);
  }
  const following = nextRun(task, task.next, Date.now());
  const saved = await updateTask(id, (t) => ({ ...addRun(t, { at: Date.now(), ...outcome }),
    next: following ?? t.next, done: following === null }));
  if (saved) arm(saved);
  await notify(task, outcome.ok ? "Tarefa Executada" : "Tarefa Não Executada", outcome.text);
}

async function execute(task) {
  const settings = await loadSettings();
  const login = new StudioLogin(settings);
  if (settings.server === "studio" && !(await login.session())) {
    return { ok: false, text: "Não rodou: a extensão não estava conectada ao nexStudio. Abra o painel e clique em Entrar." };
  }
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  const steps = [];
  let answer = "";
  let error = null;
  let tab = null;
  try {
    tab = await tabFor(task.url);
    const browser = new TabBrowser(tab.id);
    if (tab.opened) await browser.waitLoad().catch(() => {});
    await sleep(PAGE_SETTLE_MS);
    const agent = new Agent({
      browser,
      backend: backendFor(settings, login),
      approve: async ({ reason }) => scopeAllows(reason, `${task.task} ${task.summary}`),
      context: () => ({ now: formatNow(new Date()), scheduled: true }),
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
  }
  if (error) return { ok: false, text: [error.what, error.why, error.fix].filter(Boolean).join(" "), steps };
  return { ok: true, text: answer || "Feito.", steps };
}
