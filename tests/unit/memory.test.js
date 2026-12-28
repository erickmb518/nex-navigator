import assert from "node:assert/strict";
import { test } from "node:test";
import { applyNote, hostOf, MAX_NOTE, MAX_NOTES } from "../../src/lib/memory.js";
import { checkShortcut, fieldsOf, fillShortcut } from "../../src/lib/shortcuts.js";
import { kindOf } from "../../src/panel/attach.js";

test("atalho: campos entre chaves, preenchimento e o que corrigir", () => {
  assert.deepEqual(fieldsOf("Boletos de {Mês} da {Empresa} e de {mês}"), ["Mês", "Empresa", "mês"]);
  assert.equal(fillShortcut("Boletos de {Mês} da {empresa}", { mês: "março", Empresa: "ACME" }), "Boletos de março da ACME");
  assert.equal(fillShortcut("Boletos de {Mês}", {}), "Boletos de {Mês}");
  const { shortcut } = checkShortcut({ name: "Boletos Vencidos", text: "Confira os boletos de {Mês}", mode: "act" }, () => "s1");
  assert.deepEqual(shortcut, { id: "s1", name: "Boletos Vencidos", text: "Confira os boletos de {Mês}", mode: "act", fields: ["Mês"] });
  assert.match(checkShortcut({ text: "abc def" }).error, /name/);
  assert.equal(checkShortcut({ name: "x", text: "Leia a página", mode: "outro" }).shortcut.mode, "ask");
});

test("memória: dica nova, repetida, troca e limite por site", () => {
  assert.equal(hostOf("https://www.portal.test/a?b=1"), "portal.test");
  assert.equal(hostOf("chrome://extensions"), "");
  assert.deepEqual(applyNote([], "  Boletos  em Financeiro ").notes, ["Boletos em Financeiro"]);
  assert.deepEqual(applyNote(["Boletos em Financeiro"], "boletos em financeiro").notes, ["Boletos em Financeiro"]);
  assert.deepEqual(applyNote(["velha", "outra"], "Menu mudou para Contas", 1).notes, ["Menu mudou para Contas", "outra"]);
  assert.match(applyNote(["a"], "Dica nova aqui", 3).error, /não existe a dica 3/);
  assert.match(applyNote([], "ok").error, /curta/);
  assert.equal(applyNote([], "x".repeat(300)).notes[0].length, MAX_NOTE);
  const full = Array.from({ length: MAX_NOTES }, (_, i) => `Dica número ${i}`);
  const next = applyNote(full, "Dica mais nova").notes;
  assert.equal(next.length, MAX_NOTES);
  assert.equal(next[0], "Dica número 1");
});

test("anexo: planilha, documento ou recusado", () => {
  assert.equal(kindOf("leads.csv", ""), "sheet");
  assert.equal(kindOf("rg.jpg", "image/jpeg"), "doc");
  assert.equal(kindOf("contrato.pdf", ""), "doc");
  assert.equal(kindOf("planilha.xlsx", "application/vnd.ms-excel"), "");
});
