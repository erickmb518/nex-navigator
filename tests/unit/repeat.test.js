import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRepeat, describeEvery, MAX_TOTAL_MS, repeatCardLines, repeatText, runRepeat } from "../../src/lib/repeat.js";

const ARGS = { task: "Clique em Ligação de voz", summary: "Ligar para Patricia", every_seconds: 90,
  stop_when: "A ligação foi atendida" };

test("checkRepeat aceita 30 s a 1 h, até 30 vezes, e diz o que corrigir", () => {
  const { plan } = checkRepeat(ARGS);
  assert.deepEqual(plan, { task: "Clique em Ligação de voz", stopWhen: "A ligação foi atendida", summary: "Ligar para Patricia",
    every: 90, max: 10 });
  assert.match(checkRepeat({ ...ARGS, every_seconds: 10 }).error, /entre 30 e 3600/);
  assert.match(checkRepeat({ ...ARGS, max_times: 31 }).error, /entre 1 e 30/);
  assert.match(checkRepeat({ ...ARGS, summary: "" }).error, /summary/);
  assert.equal(describeEvery(90), "a cada 1 min 30 s");
  assert.ok(repeatCardLines(plan).some((l) => /a cada 1 min 30 s, até 10 vez/.test(l)));
});

function deps(over = {}) {
  const log = [];
  let t = 0;
  return { log, now: () => t, stopped: () => false, progress: (text) => log.push(text),
    wait: async (ms) => { t += ms; return true; }, attempt: async () => ({ ok: true, note: "Chamando" }),
    check: async () => ({ met: false, observation: "Não atendida" }), ...over };
}

test("runRepeat: tenta, espera, confere e para quando acontece", async () => {
  let checks = 0;
  const d = deps({ check: async () => ({ met: ++checks === 2, observation: checks === 2 ? "Em chamada 00:05" : "Não atendida" }) });
  const out = await runRepeat(checkRepeat(ARGS).plan, d);
  assert.equal(out.times, 2);
  assert.equal(out.reason, "met");
  assert.match(repeatText(checkRepeat(ARGS).plan, out), /2 tentativa\(s\): a condição aconteceu[\s\S]*Em chamada/);
  assert.deepEqual(d.log.slice(0, 2), ["Tentativa 1 de 10: feita (Chamando)", "Conferência: ainda não (Não atendida)"]);
});

test("runRepeat para no limite, no Parar e em 2 horas; sem condição não confere", async () => {
  const plan = checkRepeat({ ...ARGS, max_times: 3, stop_when: "" }).plan;
  let checked = false;
  const limit = await runRepeat(plan, deps({ check: async () => { checked = true; return {}; } }));
  assert.equal(limit.times, 3);
  assert.equal(limit.reason, "limit");
  assert.equal(checked, false);
  const stopped = await runRepeat(plan, deps({ wait: async () => false }));
  assert.equal(stopped.times, 1);
  assert.equal(stopped.reason, "stopped");
  const long = checkRepeat({ ...ARGS, every_seconds: 3600, max_times: 30 }).plan;
  const timed = await runRepeat(long, deps());
  assert.equal(timed.reason, "time");
  assert.equal((timed.times - 1) * 3600 * 1000, MAX_TOTAL_MS); // the last attempt starts at the 2-hour mark
});
