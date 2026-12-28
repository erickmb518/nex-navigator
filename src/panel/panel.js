// src/panel/panel.js - The side panel: one conversation per tab, the agent loop, sign-in and settings.
//
// The panel works on the active tab of its own window (or the tab in ?tab=<id>, used by the automated tests): tabs
// activated in other windows (like the sign-in window of nexStudio) are ignored, and when the followed tab is gone
// the panel goes back to the active tab of its window. The
// conversation of each tab is kept in chrome.storage.session, so closing and reopening the panel keeps it; it is
// gone when the browser closes. Only one tab is worked on at a time.
import { Agent } from "../lib/agent.js";
import { BackendError, callTurn } from "../lib/backend.js";
import { TabBrowser } from "../lib/browser.js";
import { LoginError, StudioLogin } from "../lib/studio_login.js";
import { KEY_NAMES, loadKeys, loadSettings, saveKeys, saveSettings } from "../lib/settings.js";
import { drawAccount, drawChat, drawPointed, setAiming, setMode, setRunning } from "./view.js";
import { checkTask, describeWhen, formatNow, MAX_TASKS } from "../lib/schedule.js";
import { addTask, authorizePending, listTasks, removeTask } from "../lib/scheduler.js";
import { authorize } from "../lib/task_auth.js";
import { drawScheduled } from "./scheduled_view.js";
import { MAX_POINTED } from "../lib/agent.js";
import { createRoutines } from "./routines.js";
import { downloadText, Table, tableTools } from "../lib/table.js";
import { ecosystemHandlers } from "../lib/studio_api.js";
import { recordExecution } from "../lib/run_log.js";
import { createVoice } from "./voice.js";
import { checkWatch, describeWatch } from "../lib/watch.js";
import { tabTools } from "../lib/tabs.js";
import { runBatchFlow } from "./batch_flow.js";
import { runRepeatFlow } from "./repeat_flow.js";
import { createAttach } from "./attach.js";

const $ = (id) => document.getElementById(id);
const pinnedTab = Number(new URLSearchParams(location.search).get("tab")) || null;
const chats = new Map(); // tabId -> {agent, items}
let settings = await loadSettings();
let login = new StudioLogin(settings);
let currentTab = null;
let runningTab = null;
let pending = null;
let pointed = []; // elements pointed for the next message of the current tab
let aiming = false;

const panelWindow = pinnedTab ? null : (await chrome.windows.getCurrent().catch(() => null))?.id ?? null;

async function activeTab() {
  if (pinnedTab) return pinnedTab;
  const query = panelWindow !== null ? { active: true, windowId: panelWindow } : { active: true, currentWindow: true };
  const [tab] = await chrome.tabs.query(query);
  return tab ? tab.id : null;
}

/** The tab to work on now: the followed one while it exists, otherwise the active tab of the panel's window. */
async function liveTab() {
  if (currentTab !== null && (await chrome.tabs.get(currentTab).catch(() => null))) return currentTab;
  await showTab(await activeTab());
  return currentTab;
}

async function chatOf(tabId) {
  if (chats.has(tabId)) return chats.get(tabId);
  const stored = (await chrome.storage.session.get(`chat:${tabId}`))[`chat:${tabId}`] || {};
  const chat = { items: stored.items || [], agent: null };
  chat.agent = makeAgent(tabId, chat);
  chat.agent.messages = stored.messages || [];
  chats.set(tabId, chat);
  return chat;
}

function persist(tabId, chat) {
  const messages = chat.agent.messages.map((m) => (m.role !== "tool" ? m : { ...m, results: (m.results || []).map(
    ({ image, mime, ...r }) => (image ? { ...r, content: `${r.content || ""} [foto não guardada]` } : r)) }));
  chrome.storage.session.set({ [`chat:${tabId}`]: { items: chat.items, messages } }) // photos are too large to keep
    .catch(() => {});
}

function redraw() {
  const chat = chats.get(currentTab);
  drawChat(chat ? chat.items : [], pending && pending.tabId === currentTab ? pending : null,
    runningTab !== null && runningTab === currentTab, refHandlers);
  drawPointed(pointed, (index) => { pointed.splice(index, 1); redraw(); });
  setRunning(runningTab !== null, runningTab !== null && runningTab !== currentTab);
}

const refHandlers = {
  hover: (ref, on) => {
    if (currentTab !== null) new TabBrowser(currentTab).spotlight(on ? ref.pin : null, ref.label, 0);
  },
  show: async (ref, button) => {
    if (currentTab === null) return;
    const found = await new TabBrowser(currentTab).spotlight(ref.pin, ref.label, 2500);
    if (!found) {
      button.disabled = true;
      button.title = "Este elemento não está mais na página";
    }
  },
};

async function aim() {
  if (currentTab === null) return;
  const browser = new TabBrowser(currentTab);
  if (aiming) {
    await browser.cancelPick();
    return;
  }
  if (pointed.length >= MAX_POINTED) {
    const chat = await chatOf(currentTab);
    chat.items.push({ kind: "note", text: `Dá para apontar até ${MAX_POINTED} elementos por mensagem.` });
    redraw();
    return;
  }
  aiming = true;
  setAiming(true);
  try {
    const picked = await browser.pick(`k${Date.now().toString(36)}${pointed.length}`);
    if (picked) pointed.push(picked);
  } catch (err) {
    const chat = await chatOf(currentTab);
    chat.items.push({ kind: "error", error: { what: "Não deu para apontar nesta página.", why: String(err.message) } });
  } finally {
    aiming = false;
    setAiming(false);
    redraw();
    $("input").focus();
  }
}

function makeAgent(tabId, chat) {
  const lastSteps = () => {
    const last = chat.items[chat.items.length - 1];
    if (last && last.kind === "steps" && !last.batch) return last; // the rows of a batch have their own box
    const fresh = { kind: "steps", steps: [] };
    chat.items.push(fresh);
    return fresh;
  };
  return new Agent({
    browser: new TabBrowser(tabId),
    backend: { turn: (args) => turn(args) },
    approve: (request) => ask({ ...request, tabId }),
    schedule: (args, pageUrl) => scheduleTask(args, pageUrl, tabId),
    watch: (args, pageUrl) => scheduleTask(args, pageUrl, tabId, checkWatch),
    context: () => ({ now: formatNow(new Date()), ecosystem: settings.server === "studio" }),
    onEvent: (event) => {
      if (event.type === "step") lastSteps().steps.push({ text: event.text, busy: true });
      if (event.type === "step_done") { // the busy step may sit above the rows of a batch
        const box = [...chat.items].reverse().find((i) => i.kind === "steps" && i.steps.some((s) => s.busy));
        const steps = (box || lastSteps()).steps;
        const at = steps.findLastIndex((s) => s.busy);
        steps[at >= 0 ? at : Math.max(steps.length - 1, 0)] = { text: event.text, ok: event.ok, note: event.note };
      }
      if (event.type === "answer") chat.items.push({ kind: "bot", text: event.text, refs: event.refs || [] });
      if (event.type === "error") chat.items.push({ kind: "error", error: event.error });
      if (event.type === "stopped") chat.items.push({ kind: "note", text: "Você parou o assistente." });
      persist(tabId, chat);
      if (tabId === currentTab) redraw();
    },
  });
}

/** Show an approval card (`request.kind`: approval, schedule, batch) and wait for the person's answer. */
function ask(request) {
  return new Promise((resolve) => {
    pending = { ...request, resolve: (ok) => { pending = null; resolve(ok); redraw(); } };
    redraw();
  });
}

/** `batch_start` or `repeat_task` of the model in the conversation of `tabId` (batch_flow.js, repeat_flow.js). */
function flowHandler(flow, tabId, chat, table) {
  return (args) => {
    const steps = { kind: "steps", batch: true, steps: [] };
    return flow(args, {
      tabId, settings, turn, table, lastTable: chat.lastTable, attached: attach.get(tabId),
      ask: (card) => ask({ ...card, tabId }),
      approve: (request) => ask({ ...request, tabId }),
      stopped: () => chat.agent.stopRequested,
      say: (text, ok) => {
        if (!chat.items.includes(steps)) chat.items.push(steps);
        steps.steps.push({ text, ok });
        persist(tabId, chat);
        if (tabId === currentTab) redraw();
      },
    });
  };
}

/**
 * `schedule_task` (or `watch_page`, with `check` = checkWatch) of the model: check it, ask the person in the panel,
 * keep it and arm its alarm.
 */
async function scheduleTask(args, pageUrl, tabId, check = checkTask) {
  const watching = check === checkWatch;
  const checked = check(args, pageUrl);
  if (checked.error) return { content: `Não programei: ${checked.error}`, failed: true };
  if ((await listTasks()).filter((t) => !t.done).length >= MAX_TASKS) {
    return { content: `Não programei: a pessoa já tem ${MAX_TASKS} tarefas programadas; peça para cancelar alguma.`,
      failed: true };
  }
  const task = checked.task;
  const approved = await ask({ kind: "schedule", task, tabId });
  if (!approved) {
    return { content: "Recusado pela pessoa: não programe. Pergunte o que ela quer mudar.", note: "recusado" };
  }
  if (settings.server === "studio") { // the task gets its own authorization: it runs after the sign-in ends
    let answer;
    try {
      answer = await authorize(settings, await login.accessToken(), task);
    } catch (err) {
      answer = { ok: false, error: err.error || { what: String(err.message || err) } };
    }
    if (!answer.ok) {
      return { content: `Não programei: o nexStudio não autorizou a tarefa (${answer.error.what} `
        + `${answer.error.fix || ""}). Diga isso à pessoa.`, failed: true };
    }
    task.grant = answer.grant;
  }
  await addTask(task);
  if (watching) {
    return { content: `Vigia aprovada: confere ${describeWatch(task)} e avisa numa notificação quando acontecer. A `
      + "pessoa vê e cancela em Programadas (ícone de relógio no alto do painel)." };
  }
  return { content: `Tarefa programada e aprovada: ${describeWhen(task.next, task.repeat)}. Ela roda sozinha nessa `
    + "hora, com o navegador aberto; a pessoa vê e cancela em Programadas (ícone de relógio no alto do painel)." };
}

async function openScheduled() {
  drawScheduled(await listTasks(), async (task) => {
    await removeTask(task.id);
    openScheduled();
  }, settings.server === "studio");
  $("scheduled").hidden = false;
  $("closeScheduledX").focus();
}

async function turn(args) {
  try {
    return await callTurn(settings, args, { token: () => login.accessToken(), keys: await testKeys() });
  } catch (err) {
    if (err instanceof BackendError || err instanceof LoginError) {
      if (err.status === 401) await login.forget(); // revoked or expired in nexStudio: sign in again
      if (err instanceof LoginError || err.status === 401) await refreshAccount();
      return { ok: false, error: err.error };
    }
    return { ok: false, error: { what: "Falha inesperada no painel.", why: String(err.message || err) } };
  }
}

async function testKeys() {
  const keys = await loadKeys();
  const name = KEY_NAMES[settings.provider];
  return name ? { [name]: keys[settings.provider] || "" } : {};
}

async function send() {
  const text = $("input").value.trim();
  if (!text || runningTab !== null) return;
  if ((await liveTab()) === null) return;
  if (settings.server === "studio" && !(await login.session())) {
    const chat = await chatOf(currentTab);
    chat.items.push({ kind: "error", error: { what: "Entre pelo nexStudio para usar o assistente.",
      fix: "Clique em Entrar, no alto do painel." } });
    redraw();
    return;
  }
  const tabId = currentTab;
  const chat = await chatOf(tabId);
  $("input").value = "";
  const sending = pointed;
  pointed = [];
  chat.items.push({ kind: "user", text, refs: sending.map((p) => ({ label: p.label, role: p.role })) });
  runningTab = tabId;
  chrome.storage.session.set({ panelBusy: tabId }).catch(() => {}); // a scheduled task waits for the panel
  redraw();
  const table = new Table();
  const token = () => login.accessToken();
  chat.agent.deps.tools = { ...tableTools(table, downloadText), ...tabTools(tabId),
    batch_start: flowHandler(runBatchFlow, tabId, chat, table),
    repeat_task: flowHandler(runRepeatFlow, tabId, chat, table),
    ...(settings.server === "studio" ? ecosystemHandlers(settings, token) : {}) };
  const note = attach.note(tabId);
  const from = chat.items.length;
  const byVoice = voice.spoken();
  try {
    await chat.agent.send(note ? `${text}\n\n${note}` : text,
      { mode: settings.mode, provider: settings.provider, model: settings.model }, sending);
  } catch (err) {
    chat.items.push({ kind: "error", error: { what: "O assistente parou.", why: String(err.message || err) } });
  } finally {
    const added = chat.items.slice(from);
    const failure = added.find((i) => i.kind === "error");
    const bot = added.filter((i) => i.kind === "bot").pop();
    if (byVoice) voice.speak(bot ? bot.text : failure ? failure.error.what : "");
    recordExecution(settings, token, { trace: chat.agent.trace, request: text, mode: settings.mode, table,
      answer: bot ? bot.text : "", error: failure ? failure.error : null, stopped: !bot && !failure });
    if (!table.empty) chat.lastTable = table; // a later batch may use it (source=table)
    runningTab = null;
    chrome.storage.session.remove("panelBusy").catch(() => {});
    persist(tabId, chat);
    redraw();
  }
}

/** After Entrar: the scheduled tasks get a new authorization (Sair and changes of access revoke the old ones). */
async function reauthorize() {
  const failed = await authorizePending(settings, await login.accessToken());
  if (failed) {
    const chat = await chatOf(currentTab);
    chat.items.push({ kind: "error", error: { what: `${failed} tarefa(s) programada(s) ficaram sem autorização.`,
      fix: "Confira em Programadas; cancele e programe de novo se precisar." } });
    redraw();
  }
}

async function refreshAccount() {
  const session = settings.server === "studio" ? await login.session() : null;
  drawAccount(settings, session, {
    login: async () => {
      try {
        await login.login();
        await reauthorize();
      } catch (err) {
        const chat = await chatOf(currentTab);
        chat.items.push({ kind: "error", error: err.error || { what: "A entrada falhou.", why: String(err) } });
        redraw();
      }
      refreshAccount();
    },
    logout: async () => {
      await login.logout();
      refreshAccount();
    },
  });
}

async function showTab(tabId) {
  if (tabId !== currentTab) {
    if (aiming && currentTab !== null) new TabBrowser(currentTab).cancelPick();
    pointed = [];
  }
  currentTab = tabId;
  if (tabId !== null) await chatOf(tabId);
  attach.draw();
  redraw();
}

function openSettings() {
  for (const k of ["server", "studioUrl", "consoleUrl", "provider", "model"]) $(k).value = settings[k];
  loadKeys().then((keys) => { $("testKey").value = keys[settings.provider] || ""; });
  toggleServer();
  $("redirectInfo").textContent = `Endereço de retorno desta extensão: ${chrome.identity.getRedirectURL()}`;
  $("settings").hidden = false;
  $("server").focus();
}

function toggleServer() {
  $("studioFields").hidden = $("server").value !== "studio";
  $("localFields").hidden = $("server").value !== "local";
}

async function saveSettingsForm() {
  const next = { ...settings };
  for (const k of ["server", "studioUrl", "consoleUrl", "provider", "model"]) next[k] = $(k).value.trim();
  if (next.studioUrl !== settings.studioUrl) await login.forget();
  settings = await saveSettings(next);
  login = new StudioLogin(settings);
  const keys = await loadKeys();
  keys[settings.provider] = $("testKey").value.trim();
  await saveKeys(keys);
  $("settings").hidden = true;
  refreshAccount();
}

$("send").addEventListener("click", send);
const voice = createVoice({ onFinal: () => send() });
$("aim").addEventListener("click", aim);
$("input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    send();
  }
});
$("stop").addEventListener("click", () => {
  routines.stop();
  const chat = chats.get(runningTab);
  if (chat) chat.agent.stop();
  if (pending) pending.resolve(false);
});
$("newChat").addEventListener("click", async () => {
  if (currentTab === null || runningTab === currentTab) return;
  chats.delete(currentTab);
  await chrome.storage.session.remove(`chat:${currentTab}`);
  await showTab(currentTab);
});
for (const button of document.querySelectorAll("#modeGroup [role=radio]")) {
  button.addEventListener("click", async () => {
    settings = await saveSettings({ ...settings, mode: button.dataset.mode });
    setMode(settings.mode);
  });
}
$("modeGroup").addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  const next = settings.mode === "ask" ? "act" : "ask";
  document.querySelector(`#modeGroup [data-mode=${next}]`).click();
  document.querySelector(`#modeGroup [data-mode=${next}]`).focus();
});
$("openSettings").addEventListener("click", openSettings);
$("openScheduled").addEventListener("click", openScheduled);
$("closeScheduledX").addEventListener("click", () => { $("scheduled").hidden = true; });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.scheduled && !$("scheduled").hidden) openScheduled();
});
$("closeSettings").addEventListener("click", () => { $("settings").hidden = true; });
$("closeSettingsX").addEventListener("click", () => { $("settings").hidden = true; });
$("saveSettings").addEventListener("click", saveSettingsForm);
$("server").addEventListener("change", toggleServer);
$("provider").addEventListener("change", async () => {
  $("testKey").value = (await loadKeys())[$("provider").value] || "";
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("settings").hidden) $("settings").hidden = true;
  if (event.key === "Escape" && !$("scheduled").hidden) $("scheduled").hidden = true;
  if (event.key === "Escape" && routines.isOpen()) routines.close();
});

if (!pinnedTab) {
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (panelWindow === null || windowId === panelWindow) showTab(tabId);
  });
  chrome.windows.onFocusChanged.addListener(async (windowId) => {
    if (windowId === panelWindow) showTab(await activeTab()); // back from the sign-in window
  });
}
chrome.tabs.onRemoved.addListener(async (tabId) => {
  chats.delete(tabId);
  attach.forget(tabId);
  chrome.storage.session.remove(`chat:${tabId}`).catch(() => {});
  if (tabId === currentTab && !pinnedTab) showTab(await activeTab());
});

const attach = createAttach({
  currentTab: () => currentTab,
  onError: async (error) => {
    if (currentTab === null) return;
    (await chatOf(currentTab)).items.push({ kind: "error", error });
    redraw();
  },
});

const routines = createRoutines({
  settings: () => settings,
  signedIn: async () => settings.server === "studio" && Boolean(await login.session()),
  token: () => login.accessToken(),
  liveTab,
  say: async (tabId, item) => { // item null: only redraw (a step changed)
    if (tabId === null) return;
    const chat = await chatOf(tabId);
    if (item) chat.items.push(item);
    persist(tabId, chat);
    if (tabId === currentTab) redraw();
  },
  busy: (tabId) => {
    runningTab = tabId;
    if (tabId === null) chrome.storage.session.remove("panelBusy").catch(() => {});
    else chrome.storage.session.set({ panelBusy: tabId }).catch(() => {});
    redraw();
  },
});

setMode(settings.mode);
refreshAccount();
showTab(await activeTab());
