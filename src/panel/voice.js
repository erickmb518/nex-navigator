// src/panel/voice.js - Talk to the assistant: the microphone button dictates the message (speech recognition of the
// browser, in Portuguese, text appearing while the person speaks) and sends it when the person stops talking; the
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
    if (loop && !recognition && !busy() && !speechSynthesis.speaking) listen();
  };

  const setListening = (on) => {
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.title = on ? "Parar de ouvir" : "Falar";
    button.setAttribute("aria-label", button.title);
  };

  function listen() {
    speechSynthesis.cancel();
    recognition = new Recognition();
    recognition.lang = "pt-BR";
    recognition.interimResults = true;
    recognition.continuous = false;
    const input = $("input");
    const before = input.value.trim();
    let heard = "";
    recognition.onresult = (event) => {
      heard = [...event.results].map((r) => r[0].transcript).join("");
      input.value = [before, heard].filter(Boolean).join(" ");
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setLoop(false);
        chrome.tabs.create({ url: chrome.runtime.getURL("src/panel/mic.html") });
      }
    };
    recognition.onend = () => {
      recognition = null;
      setListening(false);
      if (loop && isStop(heard)) {
        input.value = before;
        setLoop(false);
        return;
      }
      if (heard.trim()) {
        spokeLast = true;
        onFinal();
        return;
      }
      if (loop) setTimeout(again, 300); // silence: keep listening
    };
    setListening(true);
    recognition.start();
  }

  loopButton.addEventListener("click", () => {
    if (loop) {
      setLoop(false);
      if (recognition) recognition.abort();
      speechSynthesis.cancel();
      return;
    }
    setLoop(true);
    again();
  });

  button.addEventListener("click", () => {
    if (recognition) {
      recognition.stop();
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
