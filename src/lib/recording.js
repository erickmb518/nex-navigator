// src/lib/recording.js - Turn what the recorder saw into a Web Pilot routine (docs/formato-rotina.md of the plugin).
//
// Pure functions, tested without a browser. The routine is saved as a draft in nexStudio; the person reviews and
// publishes it there. Typed values become parameters by default (the person can keep one fixed); a password is
// always a parameter and its value is never kept. The routine runs in the person's browser
// (options.run_on = "browser_extension", motor Navegador).
export const MAX_STEPS = 100;
export const MAX_PARAMS = 20;
const NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

/** Add a recorded action to the list, merging what the recorder repeats (same field typed again, double click). */
export function addEvent(steps, event) {
  const last = steps[steps.length - 1];
  if (event.action === "goto") {
    if (last && last.action === "goto") steps.pop();
    steps.push({ action: "goto", url: event.url, label: event.label || event.url });
  } else if (event.action === "fill") {
    const recent = steps.slice(-3).reverse().find((s) => s.action === "fill" && s.selector === event.selector);
    if (last && last.action === "fill" && last.selector === event.selector) {
      Object.assign(last, { value: event.value, password: event.password });
    } else if (!(recent && recent.value === event.value && !event.password)) {
      steps.push({ action: "fill", selector: event.selector, value: event.value, password: Boolean(event.password),
        label: event.label });
    }
  } else if (event.action === "click") {
    if (!(last && last.action === "click" && last.selector === event.selector && event.at - (last.at || 0) < 400)) {
      steps.push({ action: "click", selector: event.selector, label: event.label, at: event.at });
    }
  } else if (event.action === "select") {
    if (last && last.action === "select" && last.selector === event.selector) last.value = event.value;
    else steps.push({ action: "select", selector: event.selector, value: event.value, label: event.label });
  } else if (event.action === "press") {
    steps.push({ action: "press", key: event.key || "Enter", label: event.key || "Enter" });
  }
  return steps.slice(0, MAX_STEPS);
}

/** A parameter name from a field label: "Nome do Cliente" -> "nome_do_cliente". */
export function slug(text, fallback = "campo") {
  const base = String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[0-9_]+/, "").slice(0, 32).replace(/_+$/, "");
  return NAME_RE.test(base) ? base : fallback;
}

/** One suggested parameter per typed field: {index, name, label, example, use, password}. */
export function suggestParams(steps) {
  const taken = new Set();
  const out = [];
  steps.forEach((step, index) => {
    if (step.action !== "fill" || out.length >= MAX_PARAMS) return;
    let name = step.password ? "senha" : slug(step.label);
    for (let n = 2; taken.has(name); n += 1) name = `${(step.password ? "senha" : slug(step.label)).slice(0, 29)}_${n}`;
    taken.add(name);
    out.push({ index, name, label: String(step.label || name).slice(0, 60), example: step.password ? "" : step.value,
      use: true, password: Boolean(step.password) });
  });
  return out;
}

const TITLES = { goto: "Abrir página", click: "Clicar em", fill: "Preencher", select: "Escolher em", press: "Apertar" };

function title(step) {
  const what = step.action === "goto" ? "" : ` ${step.label || step.key || ""}`;
  return `${TITLES[step.action]}${what}`.trim().slice(0, 120);
}

/**
 * The routine content (artifact type `routine`). `params` come from suggestParams with the person's choices; a
 * parameter not used keeps the typed value fixed in the step (a password is always used).
 * Returns {routine} or {error} (what is missing to save).
 */
export function toRoutine({ name, startUrl, steps, params, now = new Date() }) {
  if (!steps.length) return { error: "Nada foi gravado: faça o caminho na página depois de clicar em Gravar." };
  if (!/^https?:\/\//.test(String(startUrl || ""))) return { error: "A gravação precisa começar numa página da web." };
  const byIndex = new Map(params.filter((p) => p.use || p.password).map((p) => [p.index, p]));
  for (const p of byIndex.values()) {
    if (!NAME_RE.test(p.name)) return { error: `"${p.name}" não é um nome de campo válido: use letras minúsculas, números e _.` };
  }
  if (new Set([...byIndex.values()].map((p) => p.name)).size !== byIndex.size) {
    return { error: "Dois campos estão com o mesmo nome: troque um deles." };
  }
  const out = [];
  steps.forEach((step, index) => {
    const base = { action: step.action, title: title(step) };
    if (step.action === "goto") out.push({ ...base, url: step.url });
    else if (step.action === "press") out.push({ ...base, key: step.key });
    else if (step.action === "fill") {
      const param = byIndex.get(index);
      out.push({ ...base, selector: step.selector, value: param ? `{{params.${param.name}}}` : step.value });
    } else out.push({ ...base, selector: step.selector, value: step.value });
  });
  const day = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
  const routine = {
    name: String(name || "").trim().slice(0, 120),
    description: `Gravada no navegador pela Navegação Auxiliada em ${day}.`,
    engine: "browser",
    start_url: startUrl,
    params: [...byIndex.values()].map((p) => {
      const item = { name: p.name, label: String(p.label || p.name).slice(0, 60), required: true };
      if (!p.password && p.example) item.example = String(p.example).slice(0, 200);
      return item;
    }),
    steps: out,
    options: { run_on: "browser_extension", recorded_with: "nex-navigator" },
  };
  if (!routine.name) return { error: "Dê um nome para a rotina." };
  return { routine };
}
