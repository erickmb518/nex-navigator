// src/panel/call.js - Ouvir Ligação (0.11.0): during a call on speakerphone the panel transcribes what the microphone
// hears (the person and the client), and the person asks about it ("o que ele pediu mesmo?", "qual o próximo
// passo?") by typing or by saying "assistente, ..." out loud. The transcript lives only in this panel's memory: it
// goes to the AI only with a question and is erased when the call listening ends (or the panel closes). Nothing is
// read aloud while listening, so the client does not hear the assistant.
const $ = (id) => document.getElementById(id);
const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export const MAX_CHARS = 60_000; // about an hour of conversation; older lines go first
export const MAX_MINUTES = 120; // the listening turns off by itself after two hours

/** "mm:ss" (or "h:mm:ss") of a duration. Pure. */
export function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${m}:${s}` : `${m}:${s}`;
}

/** The question after the wake word at the start of a phrase ("assistente, o que ele pediu?"), or null. Pure. */
export function wakeQuestion(text) {
  const match = /^(?:ei,? )?assistente[,:.!]?\s+(.{3,})$/i.exec(String(text || "").trim()); // only at the start
  return match ? match[1].trim() : null;
}

/** The transcript with one more line, keeping at most MAX_CHARS (the oldest lines leave first). Pure. */
export function appendLine(lines, elapsedMs, text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return lines;
  const out = [...lines, `[${formatClock(elapsedMs)}] ${clean}`];
  let size = out.reduce((n, l) => n + l.length + 1, 0);
  while (size > MAX_CHARS && out.length > 1) size -= out.shift().length + 1;
  return out;
}

/**
 * The call listener. deps: {onAsk(question), onChange(active), confirm() -> Promise<boolean> (the privacy card),
 * voiceButton (hidden while listening: one microphone at a time)}.
 */
export function createCall({ onAsk, onChange = () => {}, confirm, voiceButton }) {
  const button = $("callToggle");
  const bar = $("callBar");
  if (!Recognition) {
    button.hidden = true;
    return { active: () => false, transcript: () => "", stop: () => {} };
  }
  let lines = [];
  let started = 0;
  let recognition = null;
  let listening = false;
  let clock = null;

  const draw = () => {
    button.setAttribute("aria-pressed", listening ? "true" : "false");
    button.title = listening ? "Encerrar escuta da ligação" : "Ouvir ligação";
    button.setAttribute("aria-label", button.title);
    bar.hidden = !listening;
    if (voiceButton) voiceButton.hidden = listening;
    if (listening) {
      $("callClock").textContent = `Ouvindo a ligação · ${formatClock(Date.now() - started)} · ${lines.length} `
        + `trecho(s). Pergunte por escrito ou diga "assistente, ...".`;
    }
  };

  function listen() {
    recognition = new Recognition();
    recognition.lang = "pt-BR";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        if (!event.results[i].isFinal) continue;
        const text = event.results[i][0].transcript;
        const question = wakeQuestion(text);
        if (question) onAsk(question);
        else lines = appendLine(lines, Date.now() - started, text);
      }
      draw();
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        stop();
        chrome.tabs.create({ url: chrome.runtime.getURL("src/panel/mic.html") });
      }
    };
    recognition.onend = () => { // the browser ends it after a while: listen again while the call lasts
      recognition = null;
      if (listening) setTimeout(() => { if (listening && !recognition) listen(); }, 250);
    };
    recognition.start();
  }

  async function start() {
    if (!(await confirm())) return;
    lines = [];
    started = Date.now();
    listening = true;
    clock = setInterval(() => {
      if (Date.now() - started > MAX_MINUTES * 60_000) stop();
      else draw();
    }, 1000);
    listen();
    draw();
    onChange(true);
  }

  function stop() {
    if (!listening) return;
    listening = false;
    clearInterval(clock);
    if (recognition) recognition.abort();
    recognition = null;
    lines = []; // the transcript is erased with the end of the listening
    draw();
    onChange(false);
  }

  button.addEventListener("click", () => (listening ? stop() : start()));
  $("callEnd").addEventListener("click", stop);
  return {
    active: () => listening,
    /** The transcript so far, one "[mm:ss] text" line each (empty when not listening). */
    transcript: () => (listening ? lines.join("\n") : ""),
    stop,
  };
}
