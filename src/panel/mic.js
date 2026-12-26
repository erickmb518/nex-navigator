// src/panel/mic.js - Asks the browser for the microphone on behalf of the extension (the side panel cannot), then
// closes the tab. After this, the microphone button of the panel works.
const text = document.getElementById("micText");
const button = document.getElementById("micAsk");

async function ask() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    text.textContent = "Pronto: o microfone está liberado. Volte ao painel e clique no microfone de novo.";
    button.hidden = true;
    setTimeout(() => window.close(), 2500);
  } catch (err) {
    text.textContent = "O microfone foi bloqueado. Libere em Configurações do site (cadeado na barra de endereço) "
      + `e clique de novo. Detalhe: ${err.message}`;
  }
}

button.addEventListener("click", ask);
ask();
