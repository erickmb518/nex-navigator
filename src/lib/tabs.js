// src/lib/tabs.js - The other open tabs and the screen, for the assistant in the panel (0.10).
//
// `tabs_list` and `tab_read` read the tabs of the panel's window without leaving the conversation's tab and without
// acting on them (the numbers in brackets of another tab are not for actions). `see_screen` photographs what the
// conversation's tab shows (charts, images, PDFs), which only works while that tab is the visible one of its window;
// the photo goes to the model once, and only the latest photo stays in the conversation (agent.js).
import { pageView } from "./agent.js";
import { TabBrowser } from "./browser.js";

export const MAX_TABS = 40;
export const MAX_IMAGE = 3_500_000; // base64 characters

const PROTECTED = /^(chrome|edge|about|chrome-extension|devtools|view-source):/i;

/** One line per tab: "[123] Título — endereço", the conversation's tab marked. Pure: tested under node --test. */
export function tabLines(tabs, currentId, filter = "") {
  const wanted = String(filter || "").toLowerCase();
  return tabs
    .filter((t) => !wanted || `${t.title || ""} ${t.url || ""}`.toLowerCase().includes(wanted))
    .slice(0, MAX_TABS)
    .map((t) => {
      const marks = [t.id === currentId ? "esta aba, da conversa" : "", PROTECTED.test(t.url || "") ? "protegida" : "",
        t.discarded ? "descarregada" : ""].filter(Boolean);
      return `[${t.id}] ${String(t.title || "sem título").slice(0, 120)} — ${String(t.url || "").slice(0, 300)}`
        + (marks.length ? ` (${marks.join(", ")})` : "");
    });
}

/** Strip the data URL prefix of a screenshot; null when it is not a JPEG/PNG data URL. */
export function imageOf(dataUrl) {
  const match = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(String(dataUrl || ""));
  return match ? { mime: match[1], image: match[2] } : null;
}

async function photo(windowId) {
  for (const quality of [60, 35]) {
    const shot = imageOf(await chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality }));
    if (shot && shot.image.length <= MAX_IMAGE) return shot;
  }
  return null;
}

/** The handlers of `tabs_list`, `tab_read` and `see_screen` for the conversation of `tabId`. */
export function tabTools(tabId) {
  return {
    async tabs_list(a) {
      const own = await chrome.tabs.get(tabId);
      const lines = tabLines(await chrome.tabs.query({ windowId: own.windowId }), tabId, a.filter);
      return { content: lines.length ? lines.join("\n") : "Nenhuma aba com esse texto.", failed: !lines.length };
    },
    async tab_read(a) {
      const id = Number(a.tab);
      if (id === tabId) return { content: "Esta é a aba da conversa: use 'read_page'.", failed: true };
      const tab = await chrome.tabs.get(id).catch(() => null);
      if (!tab) return { content: `A aba [${a.tab}] não existe mais; chame 'tabs_list' de novo.`, failed: true };
      if (tab.discarded) {
        return { content: "Essa aba foi descarregada pelo navegador para poupar memória: peça à pessoa para clicar "
          + "nela uma vez e voltar.", failed: true };
      }
      const snap = await new TabBrowser(id).snapshot();
      return { page: pageView(snap, Number(a.part) || 1) };
    },
    async see_screen() {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active) {
        return { content: "A aba da conversa não está na frente agora, e só dá para fotografar a aba visível. Peça "
          + "à pessoa para voltar a ela.", failed: true };
      }
      const shot = await photo(tab.windowId);
      if (!shot) return { content: "Não consegui fotografar a tela desta aba.", failed: true };
      return { content: `Foto do que aparece agora na aba (${String(tab.title || "").slice(0, 120)}).`, ...shot };
    },
  };
}
