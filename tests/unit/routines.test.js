import assert from "node:assert/strict";
import { test } from "node:test";
import { addEvent, slug, suggestParams, toRoutine } from "../../src/lib/recording.js";
import { buildResult, fill, inputOf, runRoutine } from "../../src/lib/routine_runner.js";
import { createDraft, listRunnable, reportRun } from "../../src/lib/routines_api.js";

const SETTINGS = { studioUrl: "https://studio.test/" };

test("a gravação junta o que o gravador repete e vira rotina do Web Pilot com campos", () => {
  let steps = [];
  for (const event of [
    { action: "click", selector: "#busca", label: "Busca", at: 1000 },
    { action: "click", selector: "#busca", label: "Busca", at: 1100 }, // clique duplo
    { action: "fill", selector: "#q", label: "Nome do Cliente", value: "Mar" },
    { action: "fill", selector: "#q", label: "Nome do Cliente", value: "Maria" },
    { action: "press", key: "Enter" },
    { action: "fill", selector: "#q", label: "Nome do Cliente", value: "Maria" }, // change depois do Enter
    { action: "fill", selector: "input[name=\"pass\"]", label: "Senha", value: "", password: true },
    { action: "select", selector: "#uf", label: "Estado", value: "SP" },
  ]) steps = addEvent(steps, event);
  assert.deepEqual(steps.map((s) => s.action), ["click", "fill", "press", "fill", "select"]);
  const params = suggestParams(steps);
  assert.deepEqual(params.map((p) => [p.name, p.example, p.password]), [["nome_do_cliente", "Maria", false], ["senha", "", true]]);
  params[1].use = false; // senha continua campo
  const { routine } = toRoutine({ name: "Buscar Cliente", startUrl: "https://crm.test/", steps, params,
    now: new Date(2026, 11, 26) });
  assert.equal(routine.engine, "browser");
  assert.deepEqual(routine.options, { run_on: "browser_extension", recorded_with: "nex-navigator" });
  assert.deepEqual(routine.params, [{ name: "nome_do_cliente", label: "Nome do Cliente", required: true, example: "Maria" },
    { name: "senha", label: "Senha", required: true }]);
  assert.equal(routine.steps[1].value, "{{params.nome_do_cliente}}");
  assert.equal(routine.steps[3].value, "{{params.senha}}");
  assert.equal(routine.steps[4].value, "SP");
  assert.match(routine.description, /26\/12\/2026/);
  assert.ok(!JSON.stringify(routine).includes("Mar\""));
});

test("valor desmarcado fica fixo e erros dizem o que falta", () => {
  const steps = [{ action: "fill", selector: "#q", label: "Busca", value: "pneus" }];
  const params = suggestParams(steps);
  params[0].use = false;
  assert.equal(toRoutine({ name: "R", startUrl: "https://a.test/", steps, params }).routine.steps[0].value, "pneus");
  assert.match(toRoutine({ name: "", startUrl: "https://a.test/", steps, params }).error, /nome/);
  assert.match(toRoutine({ name: "R", startUrl: "https://a.test/", steps: [], params: [] }).error, /Nada foi gravado/);
  params[0].use = true;
  params[0].name = "Busca!";
  assert.match(toRoutine({ name: "R", startUrl: "https://a.test/", steps, params }).error, /não é um nome/);
  assert.equal(slug("Número do CPF"), "numero_do_cpf");
  assert.equal(slug("123"), "campo");
});

function fakeBrowser(pages) {
  const log = [];
  return {
    log,
    tabId: undefined,
    async exec(func, args) {
      log.push([func.name, args[0]]);
      if (func.name === "markTarget") {
        const found = pages.has(args[0]);
        return found ? { ok: true } : { ok: false, code: "ELEMENT_NOT_FOUND", message: `o elemento "${args[0]}" não apareceu` };
      }
      if (func.name === "readStep") return { ok: true, value: pages.get(args[0].selector) };
      return true;
    },
    async act(action, args) { log.push([action, args.text || args.key || args.option || ""]); return { ok: true }; },
    async navigate(url) { log.push(["navigate", url]); },
    async waitLoad() {},
    async wait() {},
  };
}

const ROUTINE = {
  start_url: "https://crm.test/?q={{params.busca}}",
  params: [{ name: "busca", required: true }, { name: "senha", required: true }],
  steps: [
    { action: "fill", selector: "#pass", value: "{{params.senha}}", title: "Senha" },
    { action: "click", selector: "text=Entrar", title: "Entrar" },
    { action: "extract_list", selector: ".item", fields: ["nome = .n"], save_as: "clientes", title: "Lista" },
    { action: "extract_text", selector: "h1", save_as: "titulo" },
    { action: "click", selector: "#talvez", optional: true, title: "Talvez" },
    { action: "fill", selector: "#obs", value: "{{vars.titulo}}" },
  ],
  options: { run_on: "browser_extension" },
};

test("o executor roda os passos com os valores, pula o opcional e devolve o resultado do Web Pilot", async () => {
  const browser = fakeBrowser(new Map([["#pass", 1], ["text=Entrar", 1], ["#obs", 1],
    [".item", [{ nome: "Ana" }, { nome: "Bia" }]], ["h1", "Clientes"]]));
  const seen = [];
  const out = await runRoutine(ROUTINE, { busca: "ana", senha: "s3gredo" }, browser,
    { onStep: (i, status) => seen.push(status) });
  assert.equal(out.status, "succeeded", JSON.stringify(out.error));
  assert.deepEqual(browser.log[0], ["navigate", "https://crm.test/?q=ana"]);
  assert.ok(browser.log.some(([a, v]) => a === "type_text" && v === "s3gredo"));
  assert.ok(browser.log.some(([a, v]) => a === "type_text" && v === "Clientes"));
  const r = out.result;
  assert.equal(r.rows_name, "clientes");
  assert.equal(r.row_count, 2);
  assert.deepEqual(r.data, { titulo: "Clientes" });
  assert.deepEqual(r.values, [{ name: "titulo", value: "Clientes" }]);
  assert.deepEqual(r.steps.map((s) => s.status), ["ok", "ok", "ok", "ok", "ok", "skipped", "ok"]);
  assert.deepEqual(out.events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(!JSON.stringify(out).includes("s3gredo"));
  assert.deepEqual(inputOf(ROUTINE, { busca: "ana", senha: "s3gredo" }).params,
    [{ name: "busca", value: "ana" }, { name: "senha", value: "••••••" }]);
});

test("o executor para no erro, recusa o que só roda no servidor e confere os campos", async () => {
  const missing = await runRoutine(ROUTINE, { busca: "ana" }, fakeBrowser(new Map()));
  assert.equal(missing.status, "failed");
  assert.equal(missing.error.code, "PARAM_REQUIRED");
  const notFound = await runRoutine(ROUTINE, { busca: "a", senha: "b" }, fakeBrowser(new Map()));
  assert.equal(notFound.error.code, "ELEMENT_NOT_FOUND");
  assert.deepEqual(notFound.result.steps.map((s) => s.status), ["ok", "failed"]);
  const captcha = await runRoutine({ start_url: "https://a.test/", steps: [{ action: "solve_captcha", selector: "img" }] },
    {}, fakeBrowser(new Map()));
  assert.equal(captcha.error.code, "NOT_IN_EXTENSION");
  const textRead = await runRoutine({ start_url: "https://a.test/", steps: [{ action: "extract_text", selector: "text=Oi", save_as: "x" }] },
    {}, fakeBrowser(new Map()));
  assert.equal(textRead.error.code, "INVALID_SELECTOR");
  let stop = false;
  const stopped = await runRoutine(ROUTINE, { busca: "a", senha: "b" }, fakeBrowser(new Map([["#pass", 1]])),
    { onStep: () => { stop = true; }, stopped: () => stop });
  assert.equal(stopped.error.code, "STOPPED");
  assert.throws(() => fill("{{vars.nada}}", {}, {}), /não tem valor/);
});

test("o resultado cabe no limite do Web Pilot", () => {
  const big = Array.from({ length: 5000 }, (_, i) => ({ texto: "x".repeat(100), i }));
  const out = buildResult({}, { linhas: big }, [], "https://a.test/", 10, 0);
  assert.equal(out.row_count, 5000);
  assert.ok(out.rows.length <= 200 && JSON.stringify(out).length <= 200 * 1024);
  assert.equal(out.rows[0].i, "0");
});

function fakeFetch(answers) {
  const seen = [];
  return { seen, fetch: async (url, init) => {
    seen.push({ url, method: init.method, auth: init.headers.Authorization, body: init.body && JSON.parse(init.body) });
    const [status, body] = answers.shift();
    return { ok: status < 300, status, json: async () => body };
  } };
}

test("a API lista só as publicadas que rodam no navegador, cria rascunho e registra a execução", async () => {
  const token = async () => "nxe_teste";
  const browserRoutine = { start_url: "https://a.test/", options: { run_on: "browser_extension" } };
  const api = fakeFetch([[200, [{ id: 1 }, { id: 2 }, { id: 3 }]],
    [200, { id: 1, name: "Na Extensão", published: browserRoutine, draft: browserRoutine, published_version: 4 }],
    [200, { id: 2, name: "No Servidor", published: { options: {} }, draft: {}, published_version: 1 }],
    [200, { id: 3, name: "Rascunho", published: null, draft: browserRoutine }]]);
  const list = await listRunnable(SETTINGS, token, api.fetch);
  assert.deepEqual(list.map((r) => [r.id, r.version, r.changed]), [[1, 4, false]]);
  assert.equal(api.seen[0].url, "https://studio.test/api/skills/web-pilot/artifacts?artifact_type=routine");
  assert.equal(api.seen[0].auth, "Bearer nxe_teste");
  const create = fakeFetch([[201, { id: 9, name: "R" }]]);
  await createDraft(SETTINGS, token, "R", browserRoutine, create.fetch);
  assert.deepEqual(create.seen[0].body, { artifact_type: "routine", name: "R", content: browserRoutine });
  const report = fakeFetch([[201, { id: "e1" }]]);
  await reportRun(SETTINGS, token, 9, { status: "succeeded", duration_ms: 5 }, report.fetch);
  assert.equal(report.seen[0].url, "https://studio.test/api/skills/web-pilot/artifacts/9/executions/external");
  assert.equal(report.seen[0].body.run_version, "published");
  const refused = fakeFetch([[422, { detail: { message: "x", issues: [{ path: "steps.0.selector", message: "vazio", fix: "Grave de novo." }] } }]]);
  await assert.rejects(createDraft(SETTINGS, token, "R", {}, refused.fetch),
    (err) => err.error.code === "ROTINA_INVALIDA" && err.error.why.includes("steps.0.selector"));
  const missing = fakeFetch([[404, { detail: "não instalada" }]]);
  await assert.rejects(listRunnable(SETTINGS, token, missing.fetch), (err) => err.error.code === "WEB_PILOT_AUSENTE");
});
