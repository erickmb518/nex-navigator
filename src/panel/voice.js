// src/panel/voice.js - Talk to the assistant: the microphone button dictates the message (speech recognition of the
// browser, in Portuguese, text appearing while the person speaks) and sends it after 5 s of silence; the
// answer to a spoken message is read aloud. Pressing the button again stops listening and the voice.
//
// The side panel cannot show the browser's microphone question, so the first time the extension opens mic.html in a
// tab to ask it; after the person allows, the panel uses the microphone directly.
//
// Conversa por voz (0.10.5, one button): after the answer is read aloud the microphone keeps listening for 5 s; if
// the person speaks, it is the next message, and so on, so a call can go on without touching the panel. Silence in
// those 5 s, a click on the microphone or saying "parar" ends it. It never listens while the answer is being spoken,
// so it does not hear itself.
const $ = (id) => document.getElementById(id);

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

/** How long without speech ends a dictated message (0.10.4: short pauses no longer cut it). */
export const SILENCE_MS = 5000;

/** After an answer is read aloud, how long the microphone waits for a follow-up before turning off (0.10.5). */
export const FOLLOW_UP_MS = 5000;

/** Two pieces of dictation joined with one space. Pure. */
export function joined(a, b) {
  return [String(a || "").trim(), String(b || "").trim()].filter(Boolean).join(" ");
}

/** Text without Markdown, for the voice. */
export function speakable(text) {
  return String(text || "").replace(/```[\s\S]*?```/g, " ").replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_#>|~]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 3000);
}

/** Whether what the person said ends the continuous conversation. Pure. */
export function isStop(text) {
  return /^(parar|pare|para|chega|encerrar|encerra|encerre|desligar|tchau)( (a|de) conversa| de ouvir| por hoje)?[.!]?$/i
    .test(String(text || "").trim());
}

export function createVoice({ onFinal, busy = () => false }) {
  const button = $("voice");
  let recognition = null;
  let spokeLast = false;
  let conversing = false; // a voice conversation is going on: after each answer the panel listens again
  if (!Recognition) {
    button.hidden = true;
    return { speak: () => {}, spoken: () => false };
  }

  const setListening = (on, followUp = false) => {
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.title = !on ? "Falar" : followUp ? "Ouvindo: fale de novo ou aguarde para encerrar" : "Parar de ouvir";
    button.setAttribute("aria-label", button.title);
  };

  /** After an answer is read aloud, listen for a follow-up (unless the assistant is working or speaking). */
  const followUp = () => {
    if (conversing && !session && !busy() && !speechSynthesis.speaking) listen(true);
  };

  let session = null; // the message being dictated: {before, committed, last, started, followUp, timer, done, cancel}

  /** Dictate a message: it is sent only after SILENCE_MS without speech (pauses to think do not cut it). */
  function listen(isFollowUp = false) {
    speechSynthesis.cancel();
    conversing = true;
    session = { before: $("input").value.trim(), committed: "", last: 0, started: Date.now(), followUp: isFollowUp,
      timer: null, done: false, cancel: false };
    setListening(true, isFollowUp);
    if (isFollowUp) { // nobody spoke after the answer: the conversation ends by itself
      const current = session;
      current.timer = setTimeout(() => {
        if (current.committed || current.last) return;
        current.done = true;
        if (recognition) recognition.stop();
      }, FOLLOW_UP_MS);
    }
    start(session);
  }

  function start(current) {
    recognition = new Recognition();
    recognition.lang = "pt-BR";
    recognition.interimResults = true;
    recognition.continuous = true;
    const input = $("input");
    let heard = "";
    recognition.onresult = (event) => {
      heard = [...event.results].map((r) => r[0].transcript).join("");
      input.value = [current.before, joined(current.committed, heard)].filter(Boolean).join(" ");
      current.last = Date.now();
      clearTimeout(current.timer);
      current.timer = setTimeout(() => { // 5 s of silence: the person finished
        current.done = true;
        if (recognition) recognition.stop();
      }, SILENCE_MS);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        current.done = true;
        current.cancel = true;
        chrome.tabs.create({ url: chrome.runtime.getURL("src/panel/mic.html") });
      }
    };
    recognition.onend = () => {
      recognition = null;
      current.committed = joined(current.committed, heard);
      heard = "";
      // The browser ends recognition by itself after a pause: keep listening while the silence is shorter than 5 s,
      // and, after an answer, during the whole follow-up window.
      const speaking = current.committed && Date.now() - current.last < SILENCE_MS;
      const waiting = !current.committed && current.followUp && Date.now() - current.started < FOLLOW_UP_MS;
      if (!current.done && (speaking || waiting)) {
        start(current);
        return;
      }
      finish(current);
    };
    recognition.start();
  }

  function finish(current) {
    clearTimeout(current.timer);
    session = null;
    setListening(false);
    const input = $("input");
    const heard = current.committed;
    if (current.cancel || isStop(heard)) {
      input.value = current.before;
      conversing = false;
      return;
    }
    if (heard.trim()) {
      spokeLast = true;
      onFinal();
      return;
    }
    conversing = false; // nothing said: the microphone turns off
  }

  /** End the dictation now: send what was heard (`cancel` false) or drop it. */
  function endNow(cancel) {
    if (!session) return;
    session.done = true;
    session.cancel = cancel;
    if (recognition) recognition.stop();
    else finish(session);
  }

  button.addEventListener("click", () => {
    if (session) { // sends now what was said; with nothing said, ends the conversation
      endNow(false);
      return;
    }
    if (speechSynthesis.speaking) { // stop the voice and the conversation
      conversing = false;
      speechSynthesis.cancel();
      return;
    }
    listen();
  });

  return {
    /** Whether the message being sent came by voice (resets after reading). */
    spoken() {
      const was = spokeLast;
      spokeLast = false;
      return was;
    },
    /** Read the answer aloud; then listen for a follow-up for FOLLOW_UP_MS. */
    speak(text) {
      const say = speakable(text);
      if (!say) {
        setTimeout(followUp, 300);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(say);
      utterance.lang = "pt-BR";
      const voice = speechSynthesis.getVoices().find((v) => v.lang === "pt-BR");
      if (voice) utterance.voice = voice;
      utterance.onend = () => setTimeout(followUp, 300);
      speechSynthesis.speak(utterance);
    },
  };
}
