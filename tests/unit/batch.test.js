import assert from "node:assert/strict";
import { test } from "node:test";
import { Agent, dropOldImages } from "../../src/lib/agent.js";
import { fillTask, missingColumns, parseSheet, reportTable, reportText, rowMessage, runBatch } from "../../src/lib/batch.js";
import { imageOf, tabLines } from "../../src/lib/tabs.js";
import { checkWatch, watchCardLines } from "../../src/lib/watch.js";

test("parseSheet lê ponto e vírgula, vírgula, tabulação e aspas com quebra de linha", () => {
  const semi = parseSheet("﻿Nome;Telefone\nAna;11 9999\nBruno;21 8888\n");
  assert.deepEqual(semi.columns, ["Nome", "Telefone"]);
  assert.deepEqual(semi.rows, [["Ana", "11 9999"], ["Bruno", "21 8888"]]);
  const comma = parseSheet('Nome,Obs\n"Silva, Ana","linha 1\nlinha 2"\n');
  assert.deepEqual(comma.rows, [["Silva, Ana", "linha 1\nlinha 2"]]);
  assert.deepEqual(parseSheet("A\tB\n1\t2").rows, [["1", "2"]]);
  assert.match(parseSheet("Só títulos").error, /pelo menos uma linha/);
  assert.match(parseSheet(`N\n${"x\n".repeat(501)}`).error, /500/);
});

test("a tarefa de cada linha troca {Coluna} e aponta coluna que falta", () => {
  assert.equal(fillTask("Cadastre {nome} com {Telefone} e {Email}", ["Nome", "Telefone"], ["Ana", "11"]),
    "Cadastre Ana com 11 e {Email}");
  assert.deepEqual(missingColumns("{Nome} {Email} {Email}", ["Nome"]), ["Email"]);
  assert.match(rowMessage(2, 5, ["Nome"], ["Bruno"], "Cadastre {Nome}"), /Linha 2 de 5[\s\S]*- Nome: Bruno[\s\S]*Cadastre Bruno/);
});

test("runBatch: a primeira linha pergunta, erro não para o lote e o relatório diz o que faltou", async () => {
  const sheet = { columns: ["Nome"], rows: [["Ana"], ["Bruno"], ["Caio"]] };
  const seen = [];
  const report = await runBatch(sheet, {
    runRow: async (i, row, first) => {
      seen.push([i, row[0], first]);
      if (i === 2) throw new Error("página caiu");
      return { ok: true, note: "Lead criado" };
    },
    confirmRest: async (first) => first.ok,
    stopped: () => false,
    progress: () => {},
  });
  assert.deepEqual(seen, [[1, "Ana", true], [2, "Bruno", false], [3, "Caio", false]]);
  assert.equal(report.done, 2);
  assert.equal(report.failed, 1);
  const table = reportTable(sheet, report);
  assert.deepEqual(table.columns, ["Linha", "Nome", "Situação", "Observação"]);
  assert.deepEqual(table.rows[1], ["2", "Bruno", "Com Erro", "A linha parou: página caiu"]);
  assert.match(reportText(sheet, report, "lote.csv"), /2 de 3[\s\S]*linha 2: A linha parou[\s\S]*lote.csv/);

  const declined = await runBatch(sheet, { runRow: async () => ({ ok: true }), confirmRest: async () => false,
    stopped: () => false, progress: () => {} });
  assert.equal(declined.rows.length, 1);
  assert.match(reportText(sheet, declined, ""), /não quis seguir[\s\S]*2 não rodaram/);
  let calls = 0;
  const stopped = await runBatch(sheet, { runRow: async () => ({ ok: true }), confirmRest: async () => true,
    stopped: () => calls++ >= 2, progress: () => {} });
  assert.equal(stopped.stoppedAt, 3);
});

test("row_result encerra a linha e só a última foto fica na conversa", async () => {
  const events = [];
  const replies = [
    { ok: true, text: "", tool_calls: [{ id: "s", name: "see_screen", args: { why: "gráfico" } }], raw: [] },
    { ok: true, text: "", tool_calls: [{ id: "r", name: "row_result", args: { ok: true, note: "Feito" } }], raw: [] },
  ];
  const sent = [];
  const agent = new Agent({
    browser: { snapshot: async () => ({ url: "https://x.test/", title: "X", lines: ["# X"] }), overlay: async () => {} },
    backend: { turn: async (args) => { sent.push(JSON.parse(JSON.stringify(args))); return replies.shift(); } },
    approve: async () => true,
    tools: { see_screen: async () => ({ content: "Foto.", image: "QUJD", mime: "image/jpeg" }) },
    onEvent: (e) => events.push(e),
  });
  await agent.send("Linha 1", { mode: "act", provider: "nexstudio", model: "" });
  assert.deepEqual(events.find((e) => e.type === "row"), { type: "row", ok: true, note: "Feito" });
  const shot = sent[1].messages.at(-1).results[0];
  assert.equal(shot.image, "QUJD");
  const messages = [{ role: "tool", results: [{ content: "a", image: "OLD" }] }, { role: "tool", results: [{ content: "b", image: "NEW" }] }];
  dropOldImages(messages);
  assert.equal(messages[0].results[0].image, undefined);
  assert.match(messages[0].results[0].content, /foto antiga/);
  assert.equal(messages[1].results[0].image, "NEW");
});

test("abas: linhas com a aba da conversa marcada e filtro; foto só JPEG ou PNG", () => {
  const tabs = [{ id: 1, title: "Loja A", url: "https://a.test/" }, { id: 2, title: "Loja B", url: "https://b.test/" },
    { id: 3, title: "Extensões", url: "chrome://extensions/" }];
  const lines = tabLines(tabs, 2);
  assert.equal(lines[1], "[2] Loja B — https://b.test/ (esta aba, da conversa)");
  assert.match(lines[2], /protegida/);
  assert.deepEqual(tabLines(tabs, 2, "loja a"), ["[1] Loja A — https://a.test/"]);
  assert.deepEqual(imageOf("data:image/jpeg;base64,QUJD"), { mime: "image/jpeg", image: "QUJD" });
  assert.equal(imageOf("data:text/html;base64,QUJD"), null);
});

test("vigia com keep continua depois de avisar e diz isso no cartão", () => {
  const args = { condition: "Qualquer cliente responder", summary: "Fila", every_minutes: 5, reload: false, keep: true };
  const { task } = checkWatch(args, "https://web.whatsapp.com/", Date.now());
  assert.equal(task.keep, true);
  assert.ok(watchCardLines(task).some((l) => /continua vigiando/.test(l)));
  assert.equal(checkWatch({ ...args, keep: undefined }, "https://x.test/").task.keep, false);
});

test("a planilha do lote vem do anexo, da tabela da conversa ou do texto", async () => {
  const { sheetFor, sheetNote } = await import("../../src/panel/batch_flow.js");
  const attached = { name: "leads.csv", text: "Nome;Email\nAna;a@x.test\n" };
  assert.deepEqual(sheetFor({ source: "attached" }, { attached }).rows, [["Ana", "a@x.test"]]);
  assert.match(sheetFor({ source: "attached" }, {}).error, /não anexou/);
  assert.deepEqual(sheetFor({ source: "table" }, { table: { empty: true }, lastTable: { columns: ["A"], rows: [["1"]] } }).rows, [["1"]]);
  assert.match(sheetFor({ source: "table" }, { table: { empty: true } }).error, /não há tabela/);
  assert.deepEqual(sheetFor({ source: "text", csv: "A,B\n1,2" }, {}).columns, ["A", "B"]);
  assert.match(sheetNote(attached), /leads\.csv, 1 linha\(s\), colunas: Nome, Email[\s\S]*source=attached/);
});
