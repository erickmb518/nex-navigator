// src/panel/voice.js - Talk to the assistant: the microphone button dictates the message (speech recognition of the
// browser, in Portuguese, text appearing while the person speaks) and sends it after 5 s of silence; the
// answer to a spoken message is read aloud. Pressing the button again stops listening and the voice.
//
// The side panel cannot show the browser's microphone question, so the first time the extension opens mic.html in a
// tab to ask it; after the person allows, the panel uses the microphone directly.
//
// Conversa contínua (0.10.0, button next to the microphone): after the answer is read aloud, the panel listens again
// by itself, so the person talks without touching the panel (during a call, for example). Saying "parar" or pressing
// the button again ends it. It never listens while the answer is being spoken, so it does not hear itself.
const $ = (id) => document.getElementById(id);

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

/** How long without speech ends a dictated message (0.10.4: short pauses no longer cut it). */
export const SILENCE_MS = 5000;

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
  const loopButton = $("voiceLoop");
  let recognition = null;
  let spokeLast = false;
  let loop = false;
  if (!Recognition) {
    button.hidden = true;
    loopButton.hidden = true;
    return { speak: () => {}, spoken: () => false, looping: () => false };
  }

  const setLoop = (on) => {
    loop = on;
    loopButton.setAttribute("aria-pressed", on ? "true" : "false");
    loopButton.title = on ? "Encerrar conversa contínua" : "Conversa contínua";
    loopButton.setAttribute("aria-label", loopButton.title);
  };

  /** Listen again in a continuous conversation, unless the assistant is working or speaking. */
  const again = () => {
    if (loop && !session && !busy() && !speechSynthesis.speaking) listen();
  };

  const setListening = (on) => {
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.title = on ? "Parar de ouvir" : "Falar";
    button.setAttribute("aria-label", button.title);
  };

  let session = null; // the message being dictated: {before, committed, last, timer, done, cancel}

  /** Dictate a message: it is sent only after SILENCE_MS without speech (pauses to think do not cut it). */
  function listen() {
    speechSynthesis.cancel();
    session = { before: $("input").value.trim(), committed: "", last: 0, timer: null, done: false, cancel: false };
    setListening(true);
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
        setLoop(false);
        chrome.tabs.create({ url: chrome.runtime.getURL("src/panel/mic.html") });
      }
    };
    recognition.onend = () => {
      recognition = null;
      current.committed = joined(current.committed, heard);
      // The browser ends recognition by itself after a pause: keep listening while the silence is shorter than 5 s.
      if (!current.done && current.committed && Date.now() - current.last < SILENCE_MS) {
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
    if (current.cancel || (loop && isStop(heard))) {
      input.value = current.before;
      if (!current.cancel) setLoop(false);
      return;
    }
    if (heard.trim()) {
      spokeLast = true;
      onFinal();
      return;
    }
    if (loop) setTimeout(again, 300); // nothing said: keep listening
  }

  /** End the dictation now: send what was heard (`cancel` false) or drop it. */
  function endNow(cancel) {
    if (!session) return;
    session.done = true;
    session.cancel = cancel;
    if (recognition) recognition.stop();
    else finish(session);
  }

  loopButton.addEventListener("click", () => {
    if (loop) {
      setLoop(false);
      endNow(true);
      speechSynthesis.cancel();
      return;
    }
    setLoop(true);
    again();
  });

  button.addEventListener("click", () => {
    if (session) {
      endNow(false);
      return;
    }
    if (speechSynthesis.speaking) {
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
    looping: () => loop,
    /** The panel finished a message without a spoken answer: listen again in a continuous conversation. */
    resume: () => setTimeout(again, 300),
    speak(text) {
      const say = speakable(text);
      if (!say) {
        setTimeout(again, 300);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(say);
      utterance.lang = "pt-BR";
      const voice = speechSynthesis.getVoices().find((v) => v.lang === "pt-BR");
      if (voice) utterance.voice = voice;
      utterance.onend = () => setTimeout(again, 300);
      speechSynthesis.speak(utterance);
    },
  };
}
