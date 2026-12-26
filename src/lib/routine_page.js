// src/lib/routine_page.js - Functions injected into the tab to run the steps of a Web Pilot routine.
//
// Each function is self-contained (Chrome serializes it alone). Selectors follow docs/formato-rotina.md of the
// plugin: actions that act on the page accept CSS and text= (text=Entrar: visible text, any case, part of it;
// text="Entrar": exact); actions that read the page accept CSS only.

/**
 * Wait until the element of `selector` is in `state` (visible, hidden, attached) and, when it is there, mark it with
 * data-nav-ref=`ref` so the shared page actions (page.js `act`) find it. Returns {ok, message}.
 */
export async function markTarget(selector, state, timeoutMs, ref) {
  const flat = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const visible = (el) => {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  };
  const byText = (wanted) => {
    const exact = /^".*"$/.test(wanted);
    const target = exact ? wanted.slice(1, -1) : flat(wanted).toLowerCase();
    const matches = (el) => {
      const text = flat(el.innerText || el.value || "");
      return exact ? text === target : text.toLowerCase().includes(target);
    };
    let best = null;
    for (const el of document.body.querySelectorAll("*")) {
      if (["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName) || !matches(el)) continue;
      if (!Array.from(el.children).some(matches)) {
        best = el;
        if (visible(el)) break;
      }
    }
    return best;
  };
  const find = () => {
    if (selector.startsWith("text=")) return byText(selector.slice(5).trim());
    return document.querySelector(selector);
  };
  if (!selector.startsWith("text=")) {
    try {
      document.querySelector(selector);
    } catch (err) {
      return { ok: false, code: "INVALID_SELECTOR", message: `o seletor "${selector}" não é um CSS válido` };
    }
  }
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const el = find();
    const ready = state === "hidden" ? !el || !visible(el) : state === "attached" ? Boolean(el) : el && visible(el);
    if (ready) {
      if (el) el.setAttribute("data-nav-ref", ref);
      return { ok: true };
    }
    if (Date.now() > deadline) {
      return { ok: false, code: "ELEMENT_NOT_FOUND", message: state === "hidden"
        ? `o elemento "${selector}" não sumiu da página` : `o elemento "${selector}" não apareceu na página` };
    }
    await new Promise((done) => setTimeout(done, 200));
  }
}

/** Focus the marked element (for press with a selector). */
export function focusRef(ref) {
  const el = document.querySelector(`[data-nav-ref="${ref}"]`);
  if (el && el.focus) el.focus();
  return Boolean(el);
}

/** Scroll the page by `amount` pixels (negative goes up). */
export function scrollBy(amount) {
  window.scrollBy({ top: amount, behavior: "instant" });
  return true;
}

/**
 * Run a step that reads the page (extract_text, extract_attribute, extract_table, extract_list, assert), CSS only.
 * Returns {ok, value} (string, list of strings or list of rows) or {ok: false, code, message}.
 */
export function readStep(step) {
  const flat = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const all = (root, sel) => Array.from(root.querySelectorAll(sel));
  const attr = (el, name) => {
    if (!el) return null;
    if (["href", "src", "action"].includes(name) && el.getAttribute(name) !== null) {
      try {
        return new URL(el.getAttribute(name), location.href).href;
      } catch (err) {
        return el.getAttribute(name);
      }
    }
    return name === "value" && "value" in el ? String(el.value) : el.getAttribute(name);
  };
  try {
    if (step.action === "assert") {
      const scope = step.selector ? document.querySelector(step.selector) : document.body;
      const ok = Boolean(scope) && (!step.contains || flat(scope.innerText).includes(flat(step.contains)));
      return ok ? { ok: true } : { ok: false, code: "ASSERTION_FAILED",
        message: step.value || (scope ? `o texto "${step.contains}" não está na página` : `o elemento "${step.selector}" não está na página`) };
    }
    if (step.action === "extract_text" || step.action === "extract_attribute") {
      const read = (el) => (step.action === "extract_text" ? flat(el.innerText || el.textContent) : attr(el, step.attribute));
      if (step.multiple) return { ok: true, value: all(document, step.selector).map(read) };
      const el = document.querySelector(step.selector);
      if (!el) return { ok: false, code: "ELEMENT_NOT_FOUND", message: `o elemento "${step.selector}" não está na página` };
      return { ok: true, value: read(el) ?? "" };
    }
    if (step.action === "extract_table") {
      const table = document.querySelector(step.selector || "table");
      if (!table) return { ok: false, code: "ELEMENT_NOT_FOUND", message: `a tabela "${step.selector || "table"}" não está na página` };
      const rows = Array.from(table.rows);
      const headRow = table.tHead && table.tHead.rows[0] ? table.tHead.rows[0] : rows[0];
      const names = headRow ? Array.from(headRow.cells).map((c, i) => flat(c.innerText) || `coluna_${i + 1}`) : [];
      return { ok: true, value: rows.filter((r) => r !== headRow).map((r) => Object.fromEntries(
        Array.from(r.cells).map((c, i) => [names[i] || `coluna_${i + 1}`, flat(c.innerText)]))) };
    }
    if (step.action === "extract_list") {
      const fields = (step.fields || []).map((line) => {
        const [name, rest = ""] = String(line).split("=").map((s) => s.trim());
        const at = rest.lastIndexOf("@");
        return at >= 0 ? { name, sel: rest.slice(0, at).trim(), attr: rest.slice(at + 1).trim() }
          : { name, sel: rest, attr: "" };
      });
      return { ok: true, value: all(document, step.selector).map((block) => Object.fromEntries(fields.map((f) => {
        const el = f.sel ? block.querySelector(f.sel) : block;
        return [f.name, el ? (f.attr ? attr(el, f.attr) : flat(el.innerText || el.textContent)) : null];
      }))) };
    }
    return { ok: false, code: "UNKNOWN_ACTION", message: `ação de leitura desconhecida: ${step.action}` };
  } catch (err) {
    return { ok: false, code: "INVALID_SELECTOR", message: `seletor inválido nesta ação (só CSS): ${String(err.message || err)}` };
  }
}
