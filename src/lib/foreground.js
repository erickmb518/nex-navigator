// src/lib/foreground.js - The tab of a scheduled task, brought to the front only when a write needs it.
//
// Sites with rich editors (WhatsApp Web, Slack...) may refuse to take text while their tab is in the background. The
// scheduled run works in the background first; when an action that writes or clicks fails, the tab comes to the
// front (and its window gets focus), the same action is tried once more, and the tab stays in front until the run
// ends. Then the tab the person was using is active again. A failed action did not happen, so trying it again does
// not repeat anything.
import { TabBrowser } from "./browser.js";

const WRITES = new Set(["type_text", "click", "press_key", "select_option"]);
const FOCUS_MS = 800;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class ForegroundBrowser extends TabBrowser {
  constructor(tabId, api = globalThis.chrome) {
    super(tabId);
    this.api = api;
    this.restore = null; // {tabId, windowId} to give back, once the tab came to the front
  }

  get broughtForward() {
    return this.restore !== null;
  }

  async act(action, args) {
    const result = await super.act(action, args);
    if ((result && result.ok) || !WRITES.has(action) || this.restore) return result;
    await this.bringForward();
    return super.act(action, args);
  }

  async bringForward() {
    const tab = await this.api.tabs.get(this.tabId);
    const [active] = await this.api.tabs.query({ active: true, windowId: tab.windowId });
    const focused = await this.api.windows.getLastFocused().catch(() => null);
    this.restore = { tabId: active && active.id !== this.tabId ? active.id : null,
      windowId: focused && focused.id !== tab.windowId ? focused.id : null };
    await this.api.tabs.update(this.tabId, { active: true });
    await this.api.windows.update(tab.windowId, { focused: true }).catch(() => {});
    await sleep(FOCUS_MS);
  }

  /** Give the person's tab (and window) back. */
  async giveBack() {
    if (!this.restore) return;
    if (this.restore.tabId) await this.api.tabs.update(this.restore.tabId, { active: true }).catch(() => {});
    if (this.restore.windowId) await this.api.windows.update(this.restore.windowId, { focused: true }).catch(() => {});
  }
}
