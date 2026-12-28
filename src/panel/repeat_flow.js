// src/panel/repeat_flow.js - `repeat_task` in the panel: ask the person once, then attempt / wait / check in the
// conversation's tab until the condition happens, the limit, or Stop (src/lib/repeat.js has the pure part).
//
// Each attempt is a batch-row turn of the plugin (acts, ends with `row_result`); each check is a watch turn (only
// reads, ends with `watch_result`). Nothing is stored: the repetition lives while the panel is open.
import { Agent } from "../lib/agent.js";
import { TabBrowser } from "../lib/browser.js";
import { checkRepeat, repeatCardLines, repeatText, runRepeat } from "../lib/repeat.js";
import { formatNow } from "../lib/schedule.js";
import { tabTools } from "../lib/tabs.js";

const AUTO_REFUSE = /senha|cart[aã]o/i;

/** deps: {tabId, settings, turn, ask(card) -> boolean, say(text, ok), stopped()}. */
export async function runRepeatFlow(args, deps) {
  const checked = checkRepeat(args);
  if (checked.error) return { content: `Não comecei a repetição: ${checked.error}`, failed: true };
  const plan = checked.plan;
  if (!(await deps.ask({ kind: "repeat", lines: repeatCardLines(plan) }))) {
    return { content: "Recusado pela pessoa: não repita. Pergunte o que ela quer mudar.", note: "recusado" };
  }
  const browser = new TabBrowser(deps.tabId);
  const options = { mode: "act", provider: deps.settings.provider, model: deps.settings.model };

  async function turnOf(message, context, tools = {}) {
    let row = null;
    let watch = null;
    let error = null;
    const agent = new Agent({
      browser,
      backend: { turn: deps.turn },
      approve: async ({ reason }) => !AUTO_REFUSE.test(reason),
      tools,
      context: () => ({ now: formatNow(new Date()), site_notes: deps.notes ? deps.notes() : [], ...context }),
      onEvent: (event) => {
        if (event.type === "row") row = event;
        if (event.type === "watch") watch = event;
        if (event.type === "error") error = event.error;
      },
    });
    const watcher = setInterval(() => { if (deps.stopped()) agent.stop(); }, 500);
    try {
      await agent.send(message, options);
    } finally {
      clearInterval(watcher);
    }
    return { row, watch, error };
  }

  const out = await runRepeat(plan, {
    now: () => Date.now(),
    stopped: deps.stopped,
    progress: deps.say,
    wait: async (ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (deps.stopped()) return false;
        await new Promise((r) => setTimeout(r, Math.min(500, end - Date.now())));
      }
      return !deps.stopped();
    },
    attempt: async (i) => {
      const { row, error } = await turnOf(`Tentativa ${i} de ${plan.max} de uma repetição aprovada pela pessoa.\n\n`
        + `Tarefa desta tentativa: ${plan.task}`, { batch_row: true }, { see_screen: tabTools(deps.tabId).see_screen });
      return row ? { ok: row.ok, note: row.note }
        : { ok: false, note: error ? String(error.what || "") : "A tentativa terminou sem resultado." };
    },
    check: async (lastSeen) => {
      const { watch, error } = await turnOf("Conferir agora.", { scheduled: true, watch: plan.stopWhen, last_seen: lastSeen });
      if (watch) return { met: watch.met, observation: watch.observation };
      return { error: error || { what: "A conferência terminou sem resultado." } };
    },
  });
  return { content: repeatText(plan, out) };
}
