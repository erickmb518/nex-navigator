// src/lib/watch_runner.js - One check of a watch (service worker), called by scheduler.js at each alarm.
//
// The page is read with the assistant in read-only mode (the plugin gets `watch` and gives only reading tools and
// `watch_result`). A watch with `reload` opens its address in a hidden tab and closes it after; one without reads the
// tab of the site the person already has open (pages that update by themselves, like WhatsApp Web), without
// reloading it, and opens one only when there is none.
import { hostOf, notesFor } from "./memory.js";
import { Agent } from "./agent.js";
import { formatNow } from "./schedule.js";
import { TabBrowser } from "./browser.js";
import { samePage } from "./scheduler.js";

const SETTLE_MS = 6000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function tabOf(task) {
  if (!task.reload) {
    const tabs = await chrome.tabs.query({});
    const origin = new URL(task.url).origin;
    // the same page first; a page that updates by itself (WhatsApp Web) may have moved to another path of the site
    const open = [...samePage(tabs, task.url), ...tabs.filter((t) => t.url && t.url.startsWith(origin))];
    if (open.length) return { id: open[0].id, close: false, fresh: false };
  }
  const tab = await chrome.tabs.create({ url: task.url, active: false });
  return { id: tab.id, close: task.reload, fresh: true };
}

/**
 * Check the page once. `backend.turn(args)` calls the model with the task's authorization.
 * Returns {met, observation, message} or {error}.
 */
export async function checkWatch(task, backend, settings) {
  let tab = null;
  let outcome = null;
  let error = null;
  try {
    tab = await tabOf(task);
    const browser = new TabBrowser(tab.id);
    if (tab.fresh) await browser.waitLoad().catch(() => {});
    await sleep(SETTLE_MS);
    const notes = await notesFor(hostOf(task.url));
    const agent = new Agent({
      browser,
      backend,
      approve: async () => false, // nothing to approve: a check only reads
      context: () => ({ now: formatNow(new Date()), scheduled: true, watch: task.condition, last_seen: task.last || "",
        watch_keep: Boolean(task.keep), site_notes: notes }),
      onEvent: (event) => {
        if (event.type === "watch") outcome = event;
        if (event.type === "error") error = event.error;
      },
    });
    await agent.send(`Conferência da vigia: ${task.condition}`, { mode: "ask", provider: settings.provider,
      model: settings.model, tail: true });
  } catch (err) {
    error = { what: "A conferência parou.", why: String(err.message || err) };
  } finally {
    if (tab && tab.close) await chrome.tabs.remove(tab.id).catch(() => {});
  }
  if (outcome) return { met: outcome.met, observation: outcome.observation, message: outcome.message };
  return { error: error || { what: "A conferência terminou sem resposta da IA.", fix: "Ela tenta de novo na próxima vez." } };
}
