import assert from "node:assert/strict";
import { test } from "node:test";
import { checkWatch, describeWatch, FIRST_CHECK_LIVE_MS, FIRST_CHECK_MS, nextCheck, watchCardLines } from "../../src/lib/watch.js";
import { neededUntil } from "../../src/lib/task_auth.js";
import { LATE_LIMIT_MS } from "../../src/lib/schedule.js";
import { Agent } from "../../src/lib/agent.js";

const NOW = new Date(2026, 11, 26, 16, 16).getTime();
const ARGS = { condition: "O preço do voo GRU-REC ficar abaixo de R$ 812,00", summary: "Avisar quando a passagem baixar",
  every_minutes: 15 };

test("checkWatch aceita a vigia, usa 24 h por padrão e diz o que corrigir", () => {
  const { task } = checkWatch(ARGS, "https://voos.test/busca", NOW, () => "w1");
  assert.equal(task.kind, "watch");
  assert.equal(task.next, NOW + FIRST_CHECK_MS);
  assert.equal(checkWatch({ ...ARGS, reload: false }, "https://x.test/", NOW).task.next, NOW + FIRST_CHECK_LIVE_MS);
  assert.equal(task.until, NOW + 24 * 3600 * 1000);
  assert.equal(task.reload, true);
  assert.equal(describeWatch(task), "a cada 15 min, até 27/12 às 16:16");
  assert.equal(checkWatch({ ...ARGS, reload: false }, "https://web.whatsapp.com/", NOW).task.reload, false);
  assert.match(watchCardLines(task).join("\n"), /aba escondida/);
  assert.match(checkWatch({ ...ARGS, every_minutes: 1 }, "https://x.test/", NOW).error, /every_minutes/);
  assert.match(checkWatch({ ...ARGS, until: "2027-01-10T10:00" }, "https://x.test/", NOW).error, /7 dias/);
  assert.match(checkWatch({ ...ARGS, until: "2026-12-26T16:20" }, "https://x.test/", NOW).error, /depois da primeira/);
  assert.match(checkWatch({ ...ARGS, until: "amanhã" }, "https://x.test/", NOW).error, /AAAA-MM-DDTHH:MM/);
  assert.match(checkWatch(ARGS, "chrome://newtab", NOW).error, /http/);
  assert.match(checkWatch({ ...ARGS, condition: "" }, "https://x.test/", NOW).error, /condition/);
});

test("nextCheck anda de intervalo em intervalo e para no prazo; a autorização vai até o prazo", () => {
  const task = { every: 60, until: NOW + 3 * 3600 * 1000 };
  assert.equal(nextCheck(task, NOW, NOW), NOW + 3600 * 1000);
  assert.equal(nextCheck(task, NOW, NOW + 5 * 3600 * 1000), null); // computer slept past the end
  assert.equal(nextCheck(task, NOW + 2 * 3600 * 1000, NOW + 2 * 3600 * 1000), NOW + 3 * 3600 * 1000);
  assert.equal(nextCheck(task, NOW + 3 * 3600 * 1000, NOW + 3 * 3600 * 1000), null);
  assert.equal(neededUntil({ kind: "watch", until: task.until }, NOW), task.until + LATE_LIMIT_MS);
});

test("a conferência termina em watch_result, sem responder à pessoa", async () => {
  const events = [];
  const seen = [];
  const browser = { snapshot: async () => ({ url: "https://voos.test/", title: "Voos", lines: ["Preço R$ 790"], parts: 1 }),
    overlay: async () => {} };
  const agent = new Agent({
    browser,
    backend: { turn: async (args) => { seen.push(args); return { ok: true, tool_calls: [{ id: "c1", name: "watch_result",
      args: { met: true, observation: "Preço: R$ 790", message: "A passagem caiu para R$ 790" } }] }; } },
    approve: async () => false,
    context: () => ({ scheduled: true, watch: "preço abaixo de 812", last_seen: "Preço: R$ 845" }),
    onEvent: (e) => events.push(e),
  });
  await agent.send("Conferência da vigia", { mode: "ask", provider: "nexstudio", model: "" });
  assert.equal(seen[0].watch, "preço abaixo de 812");
  assert.equal(seen[0].last_seen, "Preço: R$ 845");
  assert.deepEqual(events.map((e) => e.type), ["watch"]);
  assert.deepEqual(events[0], { type: "watch", met: true, observation: "Preço: R$ 790", message: "A passagem caiu para R$ 790" });
});

test("watch_page passa pela aprovação do painel em qualquer modo", async () => {
  const asked = [];
  const agent = new Agent({
    browser: { snapshot: async () => ({ url: "https://voos.test/", title: "Voos", lines: [], parts: 1 }), overlay: async () => {} },
    backend: { turn: async () => (asked.length ? { ok: true, tool_calls: [{ id: "r", name: "reply", args: { answer: "Pronto" } }] }
      : { ok: true, tool_calls: [{ id: "w", name: "watch_page", args: ARGS }] }) },
    approve: async () => true,
    watch: async (args, url) => { asked.push([args.summary, url]); return { content: "Vigia aprovada" }; },
    onEvent: () => {},
  });
  await agent.send("me avise quando baixar", { mode: "ask" });
  assert.deepEqual(asked, [["Avisar quando a passagem baixar", "https://voos.test/"]]);
});

test("a tarefa só reaproveita aba na mesma página do site", async () => {
  const { samePage } = await import("../../src/lib/scheduler.js");
  const tabs = [{ id: 1, url: "https://portal.test/lista?p=3", active: true }, { id: 2, url: "https://portal.test/preco" },
    { id: 3, url: "https://portal.test/preco?x=1", active: true }, { id: 4, url: "https://outro.test/preco" }];
  assert.deepEqual(samePage(tabs, "https://portal.test/preco").map((t) => t.id), [2, 3]);
  assert.deepEqual(samePage(tabs, "https://portal.test/boleto"), []);
});
