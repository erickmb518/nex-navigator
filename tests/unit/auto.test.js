import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDigest, digestCardLines, digestText, runDigest } from "../../src/lib/digest.js";
import { describeWhen, formatNow } from "../../src/lib/schedule.js";
import { checkWatch, watchCardLines } from "../../src/lib/watch.js";
import { isStop } from "../../src/panel/voice.js";

const NOW = new Date(2026, 11, 28, 10, 0).getTime();
const ARGS = { summary: "Resumo da manhã", focus: "quem respondeu e boletos que vencem", repeat: "weekdays",
  at: "2026-12-29T08:00", sites: ["https://web.whatsapp.com/", "https://portal.test/boletos", "https://web.whatsapp.com/"] };

test("vigia que age guarda a ação e o cartão diz que ela roda sozinha", () => {
  const { task } = checkWatch({ condition: "Abrir vaga no dia 30", summary: "Vaga", every_minutes: 5,
    then_do: "Clique em Reservar no primeiro horário e confirme" }, "https://agenda.test/", NOW);
  assert.equal(task.thenDo, "Clique em Reservar no primeiro horário e confirme");
  const lines = watchCardLines(task).join("\n");
  assert.match(lines, /Quando acontecer, fazer: Clique em Reservar/);
  assert.match(lines, /roda sozinha/);
  assert.equal(checkWatch({ condition: "Abrir vaga", summary: "Vaga", every_minutes: 5 }, "https://a.test/", NOW).task.thenDo, "");
});

test("resumo: sites sem repetição, até 6, http(s), e o horário da tarefa", () => {
  const { task } = checkDigest(ARGS, "", NOW, () => "d1");
  assert.equal(task.kind, "digest");
  assert.deepEqual(task.sites, ["https://web.whatsapp.com/", "https://portal.test/boletos"]);
  assert.equal(task.focus, "quem respondeu e boletos que vencem");
  assert.match(digestCardLines(task, describeWhen).join("\n"), /Sites: web.whatsapp.com, portal.test/);
  assert.match(checkDigest({ ...ARGS, sites: [] }, "", NOW).error, /pelo menos um/);
  assert.match(checkDigest({ ...ARGS, sites: Array(7).fill("https://a.test/") }, "", NOW).error, /até 6/);
  assert.match(checkDigest({ ...ARGS, sites: ["ftp://x"] }, "", NOW).error, /http/);
  assert.match(checkDigest({ ...ARGS, focus: "" }, "", NOW).error, /'focus'/);
  assert.match(checkDigest({ ...ARGS, at: "2026-12-27T08:00" }, "", NOW).error, /já passou/);
  assert.ok(formatNow(new Date(NOW)));
});

test("resumo: uma linha por site e falha de um não derruba os outros", async () => {
  const task = checkDigest(ARGS, "", NOW).task;
  const out = await runDigest(task, { readSite: async (url) => (url.includes("portal")
    ? { ok: false, text: "pediu login" } : { ok: true, text: "Truco e Ana responderam" }) });
  assert.equal(out.ok, true);
  assert.equal(out.text, "web.whatsapp.com: Truco e Ana responderam\nportal.test: não li (pediu login)");
  assert.equal(digestText([{ host: "a.test", text: "  x \n y " }]), "a.test: x y");
});

test("conversa por voz termina com 'parar' e frases parecidas", () => {
  for (const said of ["parar", "Pare.", "encerrar a conversa", "chega por hoje", "tchau"]) assert.ok(isStop(said), said);
  for (const said of ["parar a ligação do cliente", "qual o preço?", ""]) assert.ok(!isStop(said), said);
});

test("conferência de vigia vê o início e o fim de uma conversa longa", async () => {
  const { pageView } = await import("../../src/lib/agent.js");
  const lines = Array.from({ length: 4000 }, (_, i) => `Mensagem de [17:${String(i % 60).padStart(2, "0")}] Truco: linha ${i}`);
  const view = pageView({ url: "https://web.whatsapp.com/", title: "WhatsApp", lines }, 1, true);
  assert.ok(view.tail && view.parts > 2);
  assert.match(view.text, /linha 0\n/);
  assert.match(view.text, /linha 3999$/);
  assert.equal(pageView({ url: "u", title: "t", lines: ["curta"] }, 1, true).tail, undefined);
});

test("ditado junta os trechos e só termina com 5 s de silêncio", async () => {
  const { joined, SILENCE_MS } = await import("../../src/panel/voice.js");
  assert.equal(SILENCE_MS, 5000);
  assert.equal(joined("qual foi a última mensagem", " e a que horas "), "qual foi a última mensagem e a que horas");
  assert.equal(joined("", "oi"), "oi");
});

test("depois da resposta o microfone espera 5 s pelo próximo pedido", async () => {
  const { FOLLOW_UP_MS } = await import("../../src/panel/voice.js");
  assert.equal(FOLLOW_UP_MS, 5000);
});

test("ligação: relógio, palavra de chamada e transcrição com limite", async () => {
  const { formatClock, wakeQuestion, appendLine, MAX_CHARS } = await import("../../src/panel/call.js");
  assert.equal(formatClock(65_000), "01:05");
  assert.equal(formatClock(3_725_000), "1:02:05");
  assert.equal(wakeQuestion("Assistente, o que ele pediu mesmo?"), "o que ele pediu mesmo?");
  assert.equal(wakeQuestion("e aí o assistente do banco ligou"), null);
  assert.equal(wakeQuestion("o boleto vence dia 10"), null);
  let lines = appendLine([], 5000, "  quero  o boleto ");
  assert.deepEqual(lines, ["[00:05] quero o boleto"]);
  for (let i = 0; i < 2000; i += 1) lines = appendLine(lines, i * 1000, "x".repeat(50));
  assert.ok(lines.join("\n").length <= MAX_CHARS);
  assert.ok(!lines.includes("[00:05] quero o boleto"));
});

test("cartão de gravação no ecossistema mostra sistema, resumo e campos", async () => {
  const { writeCardLines } = await import("../../src/lib/studio_api.js");
  const lines = writeCardLines("spot_lead_criar", "Criar o lead Ana", { nome: "Ana", telefone: "5581999990000" });
  assert.equal(lines[0], "Gravar no nexSpot: Criar o lead Ana");
  assert.ok(lines.includes("• nome: Ana") && lines.includes("• telefone: 5581999990000"));
});
