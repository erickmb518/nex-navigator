// src/panel/routines.js - Gravar e rodar rotinas do Web Pilot pelo painel.
//
// Recording: the recorder (recorder_page.js) is injected in the tab and sends each action to the panel; when the tab
// loads a new page it is injected again, and a navigation that no click or key explains becomes an "Abrir" step.
// Saving creates a draft routine in nexStudio (the person reviews and publishes it there). Running: the published
// routines with Onde Roda = Navegador da Pessoa run in the current tab and the run is recorded in nexStudio.
import { startRecorder, stopRecorder } from "../lib/recorder_page.js";
import { addEvent, suggestParams, toRoutine } from "../lib/recording.js";
import { inputOf, runRoutine } from "../lib/routine_runner.js";
import { createDraft, listRunnable, reportRun, routineUrl } from "../lib/routines_api.js";
import { ForegroundBrowser } from "../lib/foreground.js";
import { drawList, drawRecordingBar, drawRunForm, drawSaved, drawSaveForm } from "./routines_view.js";

const $ = (id) => document.getElementById(id);
const QUIET_MS = 4000; // a navigation this long after the last click or key was typed by the person

/**
 * deps: settings() -> settings, signedIn() -> bool, token() -> nxe_ credential, liveTab() -> tabId,
 * say(tabId, item) adds an item to the tab's conversation, busy(tabId|null) marks the panel as working.
 */
export function createRoutines(deps) {
  let recording = null; // {token, tabId, startUrl, steps, lastAct}
  let draft = null;
  let state = { routines: [], loading: false, error: null };
  let running = null; // {stop: bool}

  const auth = () => deps.token();

  async function open() {
    $("routines").hidden = false;
    await refreshList();
  }

  function close() {
    $("routines").hidden = true;
  }

  function listActions() {
    return { record: startRecording, choose: (item) => drawRunForm(item, { back: refreshList, run: (v) => run(item, v) }) };
  }

  async function refreshList() {
    const signedIn = await deps.signedIn();
    state = { ...state, loading: signedIn, error: null };
    drawList({ ...state, signedIn, recording: Boolean(recording) }, listActions());
    if (!signedIn) return;
    try {
      state.routines = await listRunnable(deps.settings(), auth);
    } catch (err) {
      state.error = err.error || { what: String(err.message || err) };
    }
    state.loading = false;
    drawList({ ...state, signedIn, recording: Boolean(recording) }, listActions());
  }

  async function inject(tabId) {
    await chrome.scripting.executeScript({ target: { tabId }, func: startRecorder, args: [recording.token] })
      .catch(() => {}); // protected page: nothing to record there
  }

  async function startRecording() {
    const tabId = await deps.liveTab();
    const tab = tabId === null ? null : await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !/^https?:/.test(tab.url || "")) {
      deps.say(tabId, { kind: "error", error: { what: "Abra a página onde o caminho começa e clique em Gravar de novo.",
        why: "A gravação só funciona em páginas da web." } });
      close();
      return;
    }
    recording = { token: `rec${Date.now().toString(36)}`, tabId, startUrl: tab.url, steps: [], lastAct: Date.now() };
    await inject(tabId);
    close();
    drawRecordingBar(recording, finishRecording);
  }

  function onMessage(message, sender) {
    if (!recording || !message || message.navRecord !== recording.token) return;
    if (!sender.tab || sender.tab.id !== recording.tabId) return;
    recording.steps = addEvent(recording.steps, message.event);
    if (["click", "press"].includes(message.event.action)) recording.lastAct = Date.now();
    drawRecordingBar(recording, finishRecording);
  }

  function onUpdated(tabId, change) {
    if (!recording || tabId !== recording.tabId) return;
    if (change.url && /^https?:/.test(change.url) && Date.now() - recording.lastAct > QUIET_MS
      && change.url !== recording.startUrl) {
      recording.steps = addEvent(recording.steps, { action: "goto", url: change.url });
      drawRecordingBar(recording, finishRecording);
    }
    if (change.status === "complete") inject(tabId);
  }

  async function finishRecording() {
    const done = recording;
    recording = null;
    drawRecordingBar(null);
    await chrome.scripting.executeScript({ target: { tabId: done.tabId }, func: stopRecorder }).catch(() => {});
    const host = (() => { try { return new URL(done.startUrl).host; } catch (err) { return ""; } })();
    draft = { name: `Rotina ${host}`.slice(0, 120), startUrl: done.startUrl, steps: done.steps,
      params: suggestParams(done.steps), error: "", saving: false };
    $("routines").hidden = false;
    showDraft();
  }

  function showDraft() {
    drawSaveForm(draft, {
      removeStep: (index, name) => {
        draft.steps.splice(index, 1);
        draft.name = name;
        draft.params = suggestParams(draft.steps);
        showDraft();
      },
      discard: () => { draft = null; refreshList(); },
      save: saveDraft,
    });
  }

  async function saveDraft(name) {
    draft.name = name.trim();
    const built = toRoutine({ name: draft.name, startUrl: draft.startUrl, steps: draft.steps, params: draft.params });
    if (built.error) {
      draft.error = built.error;
      showDraft();
      return;
    }
    draft.saving = true;
    showDraft();
    try {
      const saved = await createDraft(deps.settings(), auth, draft.name, built.routine);
      draft = null;
      drawSaved(saved, { back: refreshList, open: () => chrome.tabs.create({ url: routineUrl(deps.settings(), saved.id) }) });
    } catch (err) {
      draft.saving = false;
      draft.error = `${(err.error && err.error.what) || err.message} ${(err.error && (err.error.why || "")) || ""} `
        + `${(err.error && err.error.fix) || ""}`.trim();
      showDraft();
    }
  }

  async function run(item, values) {
    const tabId = await deps.liveTab();
    if (tabId === null) return;
    close();
    running = { stop: false };
    deps.busy(tabId);
    const steps = { kind: "steps", steps: [] };
    deps.say(tabId, { kind: "user", text: `Rodar a rotina "${item.name}"` });
    deps.say(tabId, steps);
    const browser = new ForegroundBrowser(tabId);
    let outcome;
    try {
      outcome = await runRoutine(item.routine, values, browser, {
        stopped: () => running.stop,
        onStep: (index, status, title) => {
          if (status === "running") steps.steps.push({ text: title, busy: true });
          else steps.steps[steps.steps.length - 1] = { text: title, ok: status !== "failed", note: status === "skipped" ? "pulado" : "" };
          deps.say(tabId, null);
        },
      });
    } finally {
      await browser.giveBack();
      running = null;
      deps.busy(null);
    }
    const rows = outcome.result.row_count;
    deps.say(tabId, outcome.status === "succeeded"
      ? { kind: "bot", text: `Rotina concluída em ${Math.round(outcome.duration_ms / 1000)} s`
        + `${rows ? `: ${rows} linha(s) coletada(s) em ${outcome.result.rows_name}` : "."}` }
      : { kind: "error", error: outcome.error });
    try {
      await reportRun(deps.settings(), auth, item.id, { input: inputOf(item.routine, values), status: outcome.status,
        result: outcome.result, error: outcome.error || undefined, events: outcome.events, duration_ms: outcome.duration_ms });
      deps.say(tabId, { kind: "note", text: "A execução foi registrada no nexStudio (Web Pilot > Execuções)." });
    } catch (err) {
      deps.say(tabId, { kind: "note", text: `A execução não foi registrada no nexStudio: ${(err.error && err.error.what) || err.message}` });
    }
  }

  chrome.runtime.onMessage.addListener(onMessage);
  chrome.tabs.onUpdated.addListener(onUpdated);
  $("openRoutines").addEventListener("click", open);
  $("closeRoutinesX").addEventListener("click", close);

  return {
    open,
    close,
    stop: () => { if (running) running.stop = true; },
    isRunning: () => Boolean(running),
    isOpen: () => !$("routines").hidden,
  };
}
