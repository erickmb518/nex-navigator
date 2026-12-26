import assert from "node:assert/strict";
import { test } from "node:test";
import { csvName, MAX_KEPT, Table, tableTools } from "../../src/lib/table.js";
import { executionBody } from "../../src/lib/run_log.js";
import { ecosystemHandlers, recordRun } from "../../src/lib/studio_api.js";
import { Agent } from "../../src/lib/agent.js";

const SETTINGS = { server: "studio", studioUrl: "https://estudio.test/" };
const token = async () => "nxe_x";

test("a tabela junta páginas com as mesmas colunas e vira CSV para o Excel", async () => {
  const table = new Table();
  assert.equal(table.add({ rows: [["a"]] }).failed, true); // sem colunas na primeira
  assert.match(table.add({ columns: ["Nome", "Cidade"], rows: [["Ana", "Recife"]], source: "página 1 de 2" }).content,
    /tem 1/);
  assert.equal(table.add({ columns: ["Nome"], rows: [] }).failed, true);
  assert.equal(table.add({ rows: [["só um"]] }).failed, true);
  table.add({ rows: [JSON.stringify(["Bia; Lima", "São \"Paulo\""])] }); // linha como texto JSON (plugin 0.9.3)
  assert.equal(table.csv(), "﻿Nome;Cidade\r\nAna;Recife\r\n\"Bia; Lima\";\"São \"\"Paulo\"\"\"\r\n");
  const saved = [];
  const tools = tableTools(table, async (name, text) => saved.push([name, text.length]));
  assert.match((await tools.table_save({ filename: "Clientes Ativos — Dezembro" })).content, /clientes-ativos-dezembro\.csv/);
  assert.equal(saved[0][0], "clientes-ativos-dezembro.csv");
  assert.deepEqual(table.summary().sources, ["página 1 de 2"]);
  assert.equal(csvName(""), "tabela.csv");
  const big = new Table();
  big.add({ columns: ["n"], rows: Array.from({ length: 200 }, (_, i) => [String(i)]) });
  for (let i = 0; i < 4; i += 1) big.add({ rows: Array.from({ length: 200 }, () => ["x"]) });
  assert.equal(big.summary().rows.length, MAX_KEPT);
  assert.equal(big.summary().total_rows, 1000);
});

test("a execução segue o result_schema do tipo task", () => {
  const trace = { started: 1000, steps: 3, pages: new Map([["https://a.test/", "A"]]), refused: [], prompt: 900,
    completion: 40, provider: "nexstudio", model: "gemini" };
  const table = new Table();
  table.add({ columns: ["c"], rows: [["1"]] });
  const ok = executionBody({ trace, request: "pegue a lista", answer: "Pronto", table, now: 4500 });
  assert.equal(ok.artifact_type, "task");
  assert.equal(ok.status, "succeeded");
  assert.deepEqual(ok.usage, { prompt_tokens: 900, completion_tokens: 40 });
  assert.equal(ok.result.duration_seconds, 3.5);
  assert.deepEqual(ok.result.pages, [{ url: "https://a.test/", title: "A" }]);
  assert.equal(ok.result.data.table.total_rows, 1);
  const stopped = executionBody({ trace, request: "x", stopped: true, now: 2000 });
  assert.equal(stopped.result.outcome, "incomplete");
  const failed = executionBody({ trace, request: "x", error: { code: "sem-conexao", what: "Caiu" }, now: 2000 });
  assert.equal(failed.status, "failed");
  assert.equal(failed.result, null);
  assert.equal(failed.error.code, "SEM_CONEXAO");
});

test("recordRun e as consultas do ecossistema vão ao nexStudio com a credencial", async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push([init.method, url, init.headers.Authorization, init.body && JSON.parse(init.body)]);
    if (url.endsWith("/chamar")) {
      const body = JSON.parse(init.body);
      if (body.ferramenta === "chat_message_send") {
        return { ok: false, status: 403, json: async () => ({ detail: "muda o outro sistema" }) };
      }
      return { ok: true, json: async () => ({ resultado: { nome: "Truco" }, cortado: false }) };
    }
    if (url.includes("ferramentas")) return { ok: true, json: async () => [{ nome: "chat_contacts_get", descricao: "d", argumentos: {} }] };
    return { ok: true, json: async () => ({ id: "e1" }) };
  };
  await recordRun(SETTINGS, token, { artifact_type: "task" }, fake);
  assert.deepEqual(calls[0].slice(0, 3), ["POST", "https://estudio.test/api/skills/assisted-browsing/executions/external",
    "Bearer nxe_x"]);
  const h = ecosystemHandlers(SETTINGS, token, fake);
  assert.match((await h.ecosystem_tools({ system: "chat" })).content, /chat_contacts_get/);
  assert.equal(calls[1][1], "https://estudio.test/api/ecossistema/leitura/ferramentas?sistema=chat");
  assert.match((await h.ecosystem_read({ tool: "chat_contacts_get", arguments_json: "{\"id\": 7}" })).content,
    /<dados_de_outro_sistema>\n\{"nome":"Truco"\}/);
  assert.deepEqual(calls[2][3], { ferramenta: "chat_contacts_get", argumentos: { id: 7 } });
  assert.equal((await h.ecosystem_read({ tool: "chat_contacts_get", arguments_json: "{id" })).failed, true);
  const refused = await h.ecosystem_read({ tool: "chat_message_send" });
  assert.equal(refused.failed, true);
  assert.match(refused.content, /só consulta/);
});

test("o agente usa as ferramentas extras e guarda o rastro com os tokens", async () => {
  const turns = [
    { ok: true, usage: { prompt_tokens: 100, completion_tokens: 10, provider: "nexstudio", model: "m" },
      tool_calls: [{ id: "a", name: "table_add", args: { columns: ["n"], rows: [["1"]] } }] },
    { ok: true, usage: { prompt_tokens: 120, completion_tokens: 5, provider: "nexstudio", model: "m" },
      tool_calls: [{ id: "b", name: "reply", args: { answer: "1 linha" } }] },
  ];
  const seen = [];
  const table = new Table();
  const agent = new Agent({
    browser: { snapshot: async () => ({ url: "https://l.test/p1", title: "Lista", lines: [] }), overlay: async () => {},
      pin: async () => false },
    backend: { turn: async (args) => { seen.push(args); return turns.shift(); } },
    approve: async () => false,
    tools: tableTools(table, async () => {}),
    context: () => ({ ecosystem: true }),
    onEvent: () => {},
  });
  await agent.send("pegue a lista", { mode: "ask" });
  assert.equal(seen[0].ecosystem, true);
  assert.equal(table.rows.length, 1);
  assert.equal(agent.trace.steps, 1);
  assert.equal(agent.trace.prompt, 220);
  assert.deepEqual([...agent.trace.pages.keys()], ["https://l.test/p1"]);
});

test("a voz lê a resposta sem Markdown", async () => {
  const { speakable } = await import("../../src/panel/voice.js");
  assert.equal(speakable("**Pronto**: veja [o boleto](https://x.test) e `R$ 10`.\n\n```js\ncode\n```"),
    "Pronto : veja o boleto e R$ 10.");
});
