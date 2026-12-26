// src/panel/voice.js - Talk to the assistant: the microphone button dictates the message (speech recognition of the
// browser, in Portuguese, text appearing while the person speaks) and sends it when the person stops talking; the
// answer to a spoken message is read aloud. Pressing the button again stops listening and the voice.
//
// The side panel cannot show the browser's microphone question, so the first time the extension opens mic.html in a
// tab to ask it; after the person allows, the panel uses the microphone directly.
const $ = (id) => document.getElementById(id);

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

/** Text without Markdown, for the voice. */
export function speakable(text) {
  return String(text || "").replace(/```[\s\S]*?```/g, " ").replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_#>|~]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 3000);
}

export function createVoice({ onFinal }) {
  const button = $("voice");
  let recognition = null;
  let spokeLast = false;
  if (!Recognition) {
    button.hidden = true;
    return { speak: () => {}, spoken: () => false };
  }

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
        chrome.tabs.create({ url: chrome.runtime.getURL("src/panel/mic.html") });
      }
    };
    recognition.onend = () => {
      recognition = null;
      setListening(false);
      if (heard.trim()) {
        spokeLast = true;
        onFinal();
      }
    };
    setListening(true);
    recognition.start();
  }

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
    speak(text) {
      const say = speakable(text);
      if (!say) return;
      const utterance = new SpeechSynthesisUtterance(say);
      utterance.lang = "pt-BR";
      const voice = speechSynthesis.getVoices().find((v) => v.lang === "pt-BR");
      if (voice) utterance.voice = voice;
      speechSynthesis.speak(utterance);
    },
  };
}
