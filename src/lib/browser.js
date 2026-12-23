// src/lib/browser.js - The person's tab as the agent sees it, through chrome.scripting and chrome.tabs.
//
// Every page function runs in the tab's main frame. Pages the browser protects (chrome://, the extension store, PDF
// viewer) cannot be read; the error says so. After an action the page gets time to load before the next reading.
import { act, describe, overlay, snapshot } from "./page.js";
import { cancelPick, pick, pin, refOfPick, spotlight } from "./pointer.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const LOAD_TIMEOUT_MS = 10000;

export class TabBrowser {
  constructor(tabId) {
    this.tabId = tabId;
  }

  async exec(func, args = []) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const [first] = await chrome.scripting.executeScript({ target: { tabId: this.tabId }, func, args });
        return first ? first.result : undefined;
      } catch (err) {
        last = err;
        const text = String(err.message || err);
        if (/cannot (access|be scripted)|chrome:\/\/|extensions gallery|webstore|No tab with id/i.test(text)) break;
        await sleep(500); // the page was navigating: try again on the new one
      }
    }
    const text = String((last && last.message) || last);
    if (/No tab with id/i.test(text)) throw new Error("a aba foi fechada");
    if (/cannot (access|be scripted)|chrome:\/\/|gallery|webstore/i.test(text)) {
      throw new Error("esta página é protegida pelo navegador e não pode ser lida (páginas internas e a loja)");
    }
    throw new Error(text);
  }

  async waitLoad() {
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    await sleep(300);
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(this.tabId).catch(() => null);
      if (!tab) throw new Error("a aba foi fechada");
      if (tab.status === "complete") return;
      await sleep(200);
    }
  }

  async snapshot() {
    await this.waitLoad();
    return this.exec(snapshot);
  }

  describe(ref) {
    return this.exec(describe, [ref]);
  }

  async act(action, args) {
    const result = await this.exec(act, [action, args]);
    await sleep(action === "scroll" ? 300 : 600);
    return result || { ok: false, message: "a página não respondeu" };
  }

  async navigate(url) {
    await chrome.tabs.update(this.tabId, { url });
    await this.waitLoad();
  }

  async back() {
    await chrome.tabs.goBack(this.tabId);
    await this.waitLoad();
  }

  wait(seconds) {
    return sleep(seconds * 1000);
  }

  pick(pickId) {
    return this.exec(pick, [pickId]);
  }

  cancelPick() {
    return this.exec(cancelPick).catch(() => {});
  }

  async refOfPick(pickId) {
    return (await this.exec(refOfPick, [pickId])) ?? null;
  }

  async pin(ref, pinId) {
    return Boolean(await this.exec(pin, [ref, pinId]));
  }

  async spotlight(pinId, label = "", ms = 0) {
    return Boolean(await this.exec(spotlight, [pinId, label, ms]).catch(() => false));
  }

  overlay(on) {
    return this.exec(overlay, [on]).catch(() => {});
  }
}
