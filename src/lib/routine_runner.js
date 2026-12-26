// src/lib/routine_runner.js - Run a Web Pilot routine (docs/formato-rotina.md of the plugin) in the person's tab.
//
// Only routines made to run here (options.run_on = "browser_extension") come to this runner. The steps that act on
// the page reuse the page actions of the assistant (page.js `act`: typing that rich editors such as WhatsApp accept);
// the steps that read the page use CSS only. solve_captcha, screenshot and download do not run in the extension
// (the captcha key lives only in the plugin, and files are not sent by the extension). The answer follows the
// routine's result_schema and is what the extension reports to nexStudio (Execuções, trigger "extension").
import { focusRef, markTarget, readStep, scrollBy } from "./routine_page.js";

export const MAX_ROWS = 200;
export const MAX_RESULT_BYTES = 200 * 1024;
const NOT_HERE = new Set(["solve_captcha", "screenshot", "download"]);
const READS = new Set(["extract_text", "extract_attribute", "extract_table", "extract_list", "assert"]);
const SECRET = /senha|password|passwd|token|chave|secret|pin/i;
const PLACEHOLDER = /\{\{\s*(params|vars)\.([a-z][a-z0-9_]*)\s*\}\}/g;

export class RoutineError extends Error {
  constructor(code, what, why, fix) {
    super(what);
    this.error = { code, what, why, fix };
  }
}

/** The person's values, checked against the routine's params (required ones cannot be empty). */
export function checkParams(routine, values) {
  for (const p of routine.params || []) {
    if (p.required && !String(values[p.name] ?? "").trim()) {
      return new RoutineError("PARAM_REQUIRED", `Falta o valor de "${p.label || p.name}".`,
        "A rotina precisa desse valor para rodar.", "Preencha o campo e rode de novo.").error;
    }
  }
  return null;
}

/** The input sent to nexStudio: every value, with the ones that look like secrets masked. */
export function inputOf(routine, values) {
  return { params: (routine.params || []).map((p) => ({ name: p.name,
    value: SECRET.test(p.name) ? "••••••" : String(values[p.name] ?? "").slice(0, 2000) })) };
}

/** Replace {{params.x}} and {{vars.x}} (a list becomes "a, b"). */
export function fill(text, params, vars) {
  return String(text ?? "").replace(PLACEHOLDER, (_, kind, name) => {
    const source = kind === "params" ? params : vars;
    if (!(name in source)) {
      throw new RoutineError("UNKNOWN_VARIABLE", `"{{${kind}.${name}}}" não tem valor.`,
        kind === "vars" ? "Nenhum passo anterior guardou essa variável." : "A rotina não declara esse parâmetro.",
        "Corrija a rotina no nexStudio (Web Pilot).");
    }
    const value = source[name];
    return Array.isArray(value) ? value.map((v) => (typeof v === "object" ? JSON.stringify(v) : v)).join(", ")
      : String(value ?? "");
  });
}

function resolved(step, params, vars) {
  const out = { ...step };
  for (const key of ["url", "selector", "value", "contains", "filename"]) {
    if (out[key] !== undefined) out[key] = fill(out[key], params, vars);
  }
  return out;
}

async function target(browser, step, timeout, state = "visible") {
  const ref = `rt${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const found = await browser.exec(markTarget, [step.selector, state, timeout, ref]);
  if (!found || !found.ok) throw new RoutineError((found && found.code) || "ELEMENT_NOT_FOUND",
    `O passo não achou o elemento: ${(found && found.message) || step.selector}.`,
    "A página mudou desde a gravação ou ainda não tinha carregado.",
    "Grave o caminho de novo ou ajuste o seletor da rotina no nexStudio.");
  return ref;
}

async function acted(browser, action, args) {
  const answer = await browser.act(action, args);
  if (!answer || !answer.ok) throw new RoutineError("STEP_FAILED", `A página recusou o passo: ${(answer && answer.message) || "sem resposta"}.`,
    "O elemento existe, mas a ação não aconteceu.", "Rode de novo com a aba à frente ou grave o caminho outra vez.");
  return answer;
}

/** Run one step; returns {detail, pages} and updates `vars`. */
async function runStep(browser, step, vars, timeout) {
  const a = step.action;
  if (NOT_HERE.has(a)) {
    throw new RoutineError("NOT_IN_EXTENSION", `O passo "${step.title || a}" não roda na extensão.`,
      "Captcha, captura de tela e download só rodam no servidor do Web Pilot.",
      "Tire o passo da rotina ou mude Onde Roda para Servidor.");
  }
  if (a === "goto") {
    await browser.navigate(step.url);
    return { detail: step.url, pages: 1 };
  }
  if (a === "wait") {
    await browser.wait(Math.min(Number(step.ms) || 0, 600000) / 1000);
    return { detail: `${step.ms} ms` };
  }
  if (a === "scroll") {
    await browser.exec(scrollBy, [Number(step.amount) || 800]);
    return { detail: "rolou" };
  }
  if (a === "wait_for") {
    await target(browser, step, timeout, step.state || "visible");
    return { detail: "pronto" };
  }
  if (a === "click" || a === "fill" || a === "select") {
    const ref = await target(browser, step, timeout);
    if (a === "click") await acted(browser, "click", { ref });
    if (a === "fill") await acted(browser, "type_text", { ref, text: step.value || "" });
    if (a === "select") await acted(browser, "select_option", { ref, option: step.value || "" });
    if (a === "click") await browser.waitLoad();
    return { detail: a === "fill" ? "escreveu" : "feito" };
  }
  if (a === "press") {
    if (step.selector) await browser.exec(focusRef, [await target(browser, step, timeout)]);
    await acted(browser, "press_key", { key: step.key || "Enter" });
    await browser.waitLoad();
    return { detail: step.key };
  }
  if (READS.has(a)) {
    if (step.selector && step.selector.startsWith("text=")) {
      throw new RoutineError("INVALID_SELECTOR", `O passo "${step.title || a}" usa text=, que não vale para ler a página.`,
        "Os passos que leem a página aceitam só seletor CSS.", "Troque o seletor por um CSS no nexStudio.");
    }
    let value = null;
    let pages = 0;
    for (let page = 1; page <= Math.min(Number(step.max_pages) || 1, 50); page += 1) {
      const read = await browser.exec(readStep, [step]);
      if (!read || !read.ok) {
        throw new RoutineError((read && read.code) || "STEP_FAILED", `O passo "${step.title || a}" falhou: `
          + `${(read && read.message) || "sem resposta"}.`, "A página não tem o que a rotina procura.",
          step.value && a === "assert" ? step.value : "Confira a página ou ajuste a rotina no nexStudio.");
      }
      pages += 1;
      value = Array.isArray(read.value) && Array.isArray(value) ? value.concat(read.value) : read.value;
      if (a !== "extract_list" || !step.next_selector || page >= (Number(step.max_pages) || 1)) break;
      const next = await browser.exec(markTarget, [step.next_selector, "visible", 2000, `rtnext${page}`]);
      if (!next || !next.ok) break;
      await acted(browser, "click", { ref: `rtnext${page}` });
      await browser.waitLoad();
    }
    if (step.save_as && a !== "assert") vars[step.save_as] = value;
    const count = Array.isArray(value) ? `${value.length} item(ns)` : "ok";
    return { detail: count, pages: pages > 1 ? pages - 1 : 0 };
  }
  throw new RoutineError("UNKNOWN_ACTION", `Ação desconhecida: ${a}.`, "A rotina usa uma ação desta versão do Web Pilot que a extensão não conhece.",
    "Atualize a extensão Navegação Auxiliada.");
}

function row(item) {
  return Object.fromEntries(Object.entries(item || {}).map(([k, v]) => [k, v === null || v === undefined ? null : String(v)]));
}

/** The result in the routine's result_schema, trimmed to fit 200 KB. */
export function buildResult(routine, vars, log, finalUrl, durationMs, pages) {
  const lists = Object.entries(vars).filter(([, v]) => Array.isArray(v) && v.some((x) => x && typeof x === "object"));
  const wanted = (routine.options || {}).rows_from;
  const [rowsName, rowsAll] = lists.find(([k]) => k === wanted) || lists[lists.length - 1] || ["", []];
  const data = Object.fromEntries(Object.entries(vars).filter(([k]) => k !== rowsName));
  const values = Object.entries(vars).filter(([, v]) => typeof v === "string").slice(0, 100)
    .map(([name, value]) => ({ name, value: value.slice(0, 2000) }));
  const result = { rows_name: rowsName, row_count: rowsAll.length, rows: rowsAll.slice(0, MAX_ROWS).map(row), data,
    values, pages_visited: pages, final_url: finalUrl, duration_ms: durationMs, steps: log };
  while (JSON.stringify(result).length > MAX_RESULT_BYTES && (result.rows.length || Object.keys(result.data).length)) {
    if (result.rows.length) result.rows = result.rows.slice(0, Math.floor(result.rows.length / 2));
    else result.data = {};
  }
  return result;
}

/**
 * Run `routine` with the person's `values` in `browser` (TabBrowser or ForegroundBrowser). `hooks.onStep(index,
 * status, title)` follows the progress; `hooks.stopped()` says the person pressed Parar.
 * Returns {status, result, error, events, duration_ms}; never throws for a failure of the routine.
 */
export async function runRoutine(routine, values, browser, hooks = {}) {
  const started = Date.now();
  const params = Object.fromEntries((routine.params || []).map((p) => [p.name, String(values[p.name] ?? "")]));
  const vars = {};
  const log = [];
  const events = [];
  const timeout = Number((routine.options || {}).timeout_ms) || 15000;
  let pages = 0;
  let error = checkParams(routine, values);
  const steps = [{ action: "goto", title: "Abrir página inicial", url: routine.start_url }, ...(routine.steps || [])];
  for (let i = 0; i < steps.length && !error; i += 1) {
    const step = steps[i];
    const title = step.title || step.action;
    if (hooks.stopped && hooks.stopped()) {
      error = { code: "STOPPED", what: "Você parou a rotina.", why: "O botão Parar foi apertado.", fix: "Rode de novo quando quiser." };
      break;
    }
    if (hooks.onStep) hooks.onStep(i, "running", title);
    const t0 = Date.now();
    let status = "ok";
    let detail = "";
    try {
      const done = await runStep(browser, resolved(step, params, vars), vars, Number(step.timeout_ms) || timeout);
      detail = done.detail || "";
      pages += done.pages || 0;
    } catch (err) {
      const failure = err instanceof RoutineError ? err.error
        : { code: "STEP_FAILED", what: `O passo "${title}" falhou.`, why: String(err.message || err), fix: "Rode de novo." };
      detail = failure.what;
      if (step.optional) status = "skipped";
      else {
        status = "failed";
        error = failure;
      }
    }
    log.push({ index: i, action: step.action, title: title.slice(0, 120), status, ms: Date.now() - t0, detail: detail.slice(0, 500) });
    events.push({ seq: events.length + 1, timestamp: new Date().toISOString(), level: status === "failed" ? "error" : "info",
      step: String(i).slice(0, 64), type: "step_finished", message: `${title}: ${detail}`.slice(0, 2000), data: {} });
    if (hooks.onStep) hooks.onStep(i, status, title);
  }
  const tab = browser.tabId !== undefined && globalThis.chrome ? await chrome.tabs.get(browser.tabId).catch(() => null) : null;
  const duration = Date.now() - started;
  const result = buildResult(routine, vars, log, (tab && tab.url) || "", duration, pages);
  return { status: error ? "failed" : "succeeded", result, error, events, duration_ms: duration };
}
