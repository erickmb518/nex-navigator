import assert from "node:assert/strict";
import { test } from "node:test";
import { commitmentWord, reason } from "../../src/lib/sensitive.js";

test("commitment words match whole words without accents", () => {
  assert.equal(commitmentWord("Concluir Compra"), "concluir");
  assert.equal(commitmentWord("Place Order"), "place order");
  assert.equal(commitmentWord("Compartilhar"), "");
  assert.equal(commitmentWord("Exclusão"), "");
});

test("clicks: links and cookie banners are free, commitments and form submits are not", () => {
  assert.equal(reason("click", { tag: "a", href: "/produto", name: "Comprar agora" }), "");
  assert.equal(reason("click", { tag: "button", name: "Aceitar cookies" }), "");
  assert.match(reason("click", { tag: "button", name: "Comprar" }), /compromete: 'comprar'/);
  assert.match(reason("click", { tag: "button", name: "Ir", submits: true, in_form: true }), /formulário/);
  assert.equal(reason("click", { tag: "button", name: "Ir", submits: true, in_form: true, search_form: true }), "");
});

test("typing: password and card fields always ask; Enter only outside search forms", () => {
  assert.match(reason("type_text", { password: true }), /senha/);
  assert.match(reason("type_text", { payment: true }), /cartão/);
  assert.equal(reason("type_text", { in_form: true, search_form: true }, true), "");
  assert.match(reason("type_text", { in_form: true }, true), /formulário/);
  assert.equal(reason("type_text", { in_form: true }, false), "");
  assert.match(reason("press_key", { in_form: true }), /formulário/);
});
