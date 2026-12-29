// src/lib/agent.js - The assistant loop of one person message: model -> tool -> result, until the model replies.
//
// The same loop runs the scheduled tasks in the service worker (src/lib/scheduler.js), with `approve` answering by the
// approved task instead of the person. No step limit. The loop stops when the model calls `reply`, when the person presses Stop, or when ten actions in a
// row fail. Sensitive actions (src/lib/sensitive.js) wait for the person's approval in the panel; a refusal goes back
// to the model as the tool result. The model call goes to the plugin (`browse_assist_turn`) through nexStudio, so the
// AI key never reaches the browser. This module has no `chrome` dependency: the panel passes `browser` and `backend`.
import { reason } from "./sensitive.js";

export const STUCK_AFTER = 10;
export const PART_SIZE = 12000;
export const MAX_POINTED = 8;
const POINT_MS = 4000;
const READS_PAGE = new Set(["read_page", "navigate", "go_back", "click", "type_text", "select_option", "press_key",
  "scroll", "wait"]);

/** Join lines into parts of at most `size` characters, cutting only between lines (same as the plugin). */
export function splitParts(lines, size = PART_SIZE) {
  const parts = [];
  let current = [];
  let length = 0;
  for (const line of lines) {
    if (current.length && length + line.length + 1 > size) {
      parts.push(current.join("\n"));
      current = [];
      length = 0;
    }
    current.push(line.slice(0, size));
    length += line.length + 1;
  }
  parts.push(current.join("\n"));
  return parts.length ? parts : [""];
}

/**
 * The page as sent to the plugin: {url, title, text, part, parts}. With `tail` (every turn since 0.10.3) a
 * long page goes as its first and last parts together: in a chat the newest messages are at the end, and a check
 * that only saw the beginning reported "nothing new" with the answer already on screen.
 */
export function pageView(snap, part = 1, tail = false) {
  const parts = splitParts(snap.lines || []);
  if (tail && parts.length > 1) {
    return { url: snap.url, title: snap.title, part: 1, parts: parts.length, tail: true,
      text: `${parts[0]}\n\n[... partes 2 a ${parts.length - 1} omitidas ...]\n\n${parts[parts.length - 1]}` };
  }
  const index = Math.min(Math.max(1, part), parts.length);
  return { url: snap.url, title: snap.title, text: parts[index - 1], part: index, parts: parts.length };
}

/** Keep the screenshot only in the latest tool result that has one (they are large; the model saw the old ones). */
export function dropOldImages(messages) {
  let kept = false;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role !== "tool") continue;
    for (const r of m.results || []) {
      if (!r.image) continue;
      if (kept) {
        delete r.image;
        delete r.mime;
        r.content = `${r.content || ""} [foto antiga omitida]`;
      }
      kept = true;
    }
  }
  return messages;
}

/** Short Portuguese description of a call, for the panel's step list (typed text is left out). */
export function describeCall(call) {
  const a = call.args || {};
  const texts = {
    read_page: "Ler a página", find_text: `Procurar "${a.query || ""}"`, scroll: "Rolar a página",
    navigate: `Abrir ${a.url || ""}`, go_back: "Voltar", click: `Clicar em [${a.ref}]`,
    type_text: `Escrever em [${a.ref}]`, select_option: `Escolher "${a.option || ""}" em [${a.ref}]`,
    press_key: `Apertar ${a.key || ""}`, wait: "Esperar a página", point_at: `Mostrar "${a.label || a.ref}"`,
    schedule_task: `Programar "${a.summary || "tarefa"}"`, watch_page: `Vigiar "${a.summary || "página"}"`,
    watch_result: a.met ? "Condição aconteceu" : "Conferir a condição",
    table_add: `Juntar ${(a.rows || []).length} linha(s) à tabela`, table_save: `Baixar ${a.filename || "tabela"}.csv`,
    ecosystem_tools: "Ver consultas do ecossistema", ecosystem_read: `Consultar ${a.tool || "outro sistema"}`,
    ecosystem_write_tools: "Ver gravações do ecossistema", ecosystem_write: `Gravar: ${a.summary || a.tool || ""}`,
    shortcut_save: `Salvar atalho "${a.name || ""}"`, schedule_digest: `Programar resumo "${a.summary || ""}"`, site_note_save: "Guardar dica do site",
    attachment_view: "Ver documento anexado", tabs_list: "Ver abas abertas", tab_read: `Ler a aba [${a.tab}]`, see_screen: "Olhar a tela",
    batch_start: `Lote "${a.summary || "planilha"}"`, repeat_task: `Repetir "${a.summary || "tarefa"}"`, row_result: a.ok ? "Linha feita" : "Linha com erro",
  };
  return texts[call.name] || call.name;
}

export class Agent {
  /**
   * @param {object} deps
   *   browser: {snapshot(), act(action, args), describe(ref), navigate(url), back(), wait(seconds), overlay(on)}
   *   backend: {turn(args)} -> plugin answer {ok, text, tool_calls, raw, usage} or {ok:false, error}
   *   approve: async ({action, reason, label}) -> boolean
   *   schedule: async (args, pageUrl) -> {content, failed?}   (optional: `schedule_task`, approved by the person)
   *   watch: async (args, pageUrl) -> {content, failed?}      (optional: `watch_page`, approved by the person)
   *   tools: {name: async (args) -> {content, failed?}}       (optional: table_*, ecosystem_*)
   *   context: () -> object   (optional: extra arguments of every turn, like {now, scheduled})
   *   onEvent: ({type, ...}) -> void   (step, step_done, answer, error, stopped)
   */
  constructor(deps) {
    this.deps = deps;
    this.messages = [];
    this.lastSnap = null;
    this.stopRequested = false;
    this.running = false;
    this.pins = 0;
    this.trace = null;
  }

  /** What the last `send` did, for the execution in nexStudio (run_log.js). */
  newTrace() {
    this.trace = { started: Date.now(), steps: 0, pages: new Map(), refused: [], prompt: 0, completion: 0,
      provider: "", model: "" };
  }

  seen(snap) {
    if (snap && snap.url && this.trace && this.trace.pages.size < 50) this.trace.pages.set(snap.url, snap.title || "");
  }

  newPin() {
    this.pins += 1;
    return `p${Date.now().toString(36)}${this.pins}`;
  }

  /** Pin the elements the model cited in `reply`, so the answer's chips find them later. */
  async pinRefs(refs) {
    const out = [];
    for (const item of (Array.isArray(refs) ? refs : []).slice(0, MAX_POINTED)) {
      if (!item || !Number.isInteger(item.ref)) continue;
      const pin = this.newPin();
      const ok = await this.deps.browser.pin(item.ref, pin).catch(() => false);
      out.push({ pin: ok ? pin : "", label: String(item.label || `[${item.ref}]`).slice(0, 40) });
    }
    return out;
  }

  stop() {
    this.stopRequested = true;
  }

  /** Handle one message of the person. Returns when the model replied, failed, or the person stopped. */
  async send(text, { mode, provider, model, tail = true }, pointed = []) {
    if (this.running) throw new Error("o assistente já está trabalhando");
    this.running = true;
    this.stopRequested = false;
    const before = this.messages.length;
    const { browser, backend, onEvent } = this.deps;
    this.newTrace();
    let failures = 0;
    try {
      const user = { role: "user", text };
      try {
        this.lastSnap = await browser.snapshot();
        this.seen(this.lastSnap);
        user.page = pageView(this.lastSnap, 1, tail);
      } catch (err) {
        this.lastSnap = null;
        user.text = `${text}\n\n(A página atual não pode ser lida: ${err.message}. Para ver o que aparece nela, `
          + "use 'see_screen'.)";
      }
      if (pointed.length) {
        user.refs = [];
        for (const item of pointed.slice(0, MAX_POINTED)) {
          const ref = this.lastSnap ? await browser.refOfPick(item.pickId).catch(() => null) : null;
          user.refs.push({ ref, role: item.role, label: item.label, text: item.text || "" });
        }
      }
      this.messages.push(user);
      const pageUrl = this.lastSnap ? this.lastSnap.url : "";
      if (mode === "act") await browser.overlay(true).catch(() => {});
      for (;;) {
        const extra = this.deps.context ? this.deps.context() : {};
        dropOldImages(this.messages);
        const answer = await backend.turn({ messages: this.messages, provider, model, mode, page_url: pageUrl,
          ...extra });
        if (answer && answer.usage) {
          this.trace.prompt += answer.usage.prompt_tokens || 0;
          this.trace.completion += answer.usage.completion_tokens || 0;
          this.trace.provider = answer.usage.provider || provider || "";
          this.trace.model = answer.usage.model || model || "";
        }
        if (!answer || !answer.ok) {
          this.messages.length = before; // the turn is undone, so the conversation stays valid for the next one
          onEvent({ type: "error", error: (answer && answer.error) || { what: "O assistente não respondeu." } });
          return;
        }
        const calls = answer.tool_calls || [];
        this.messages.push({ role: "assistant", text: answer.text || "", tool_calls: calls, raw: answer.raw });
        if (!calls.length) {
          onEvent({ type: "answer", text: answer.text || "(sem resposta)" });
          return;
        }
        const results = [];
        let replied = null;
        let replyRefs = [];
        let watched = false;
        for (const call of calls) {
          if (call.name === "watch_result") { // the end of a check of a watch (scheduler.js)
            const w = call.args || {};
            onEvent({ type: "watch", met: w.met === true, observation: String(w.observation || "").slice(0, 300),
              message: String(w.message || "").slice(0, 200) });
            watched = true;
            results.push({ id: call.id, name: call.name, content: "Conferência registrada." });
            continue;
          }
          if (call.name === "row_result") { // the end of one row of a batch (batch.js)
            const r = call.args || {};
            onEvent({ type: "row", ok: r.ok === true, note: String(r.note || "").slice(0, 200) });
            watched = true;
            results.push({ id: call.id, name: call.name, content: "Linha registrada." });
            continue;
          }
          if (call.name === "reply") {
            replied = String((call.args || {}).answer || answer.text || "");
            replyRefs = await this.pinRefs((call.args || {}).refs);
            results.push({ id: call.id, name: call.name, content: "Resposta entregue à pessoa." });
            continue;
          }
          if (this.stopRequested) {
            results.push({ id: call.id, name: call.name, content: "Não executado: a pessoa parou o assistente." });
            continue;
          }
          onEvent({ type: "step", text: describeCall(call) });
          const result = await this.run(call, mode);
          this.trace.steps += 1;
          if (result.note === "recusado") this.trace.refused.push({ action: call.name, target: describeCall(call),
            reason: "Recusado pela pessoa" });
          failures = result.failed ? failures + 1 : 0;
          onEvent({ type: "step_done", text: describeCall(call), ok: !result.failed, note: result.note || "" });
          results.push({ id: call.id, name: call.name, ...(result.page ? { page: result.page } : {}),
            ...(result.page ? {} : { content: result.content }),
            ...(result.image ? { image: result.image, mime: result.mime || "image/jpeg" } : {}) });
        }
        this.messages.push({ role: "tool", results });
        if (replied !== null) {
          onEvent({ type: "answer", text: replied, refs: replyRefs });
          return;
        }
        if (watched) return;
        if (this.stopRequested) {
          onEvent({ type: "stopped" });
          return;
        }
        if (failures >= STUCK_AFTER) {
          onEvent({ type: "error", error: { what: "O assistente parou depois de dez ações seguidas sem sucesso.",
            fix: "Diga com outras palavras o que você quer, ou faça o passo difícil você mesmo e peça para continuar." } });
          return;
        }
      }
    } finally {
      this.running = false;
      await browser.overlay(false).catch(() => {});
    }
  }

  /** Run one tool call; returns {content} or {page}, with `failed` and an optional `note` for the panel. */
  async run(call, mode) {
    const { browser, approve } = this.deps;
    const a = call.args || {};
    const ACT = ["click", "type_text", "select_option", "press_key", "wait"];
    if (ACT.includes(call.name) && mode !== "act") {
      return { content: "Recusado: o modo Perguntar só lê. Peça à pessoa para trocar para Agir.", failed: true };
    }
    const own = this.deps.tools && this.deps.tools[call.name];
    if (own) {
      try {
        return await own(a);
      } catch (err) {
        return { content: `Falhou: ${err.message}`, failed: true };
      }
    }
    try {
      if (call.name === "read_page") {
        if (a.part && this.lastSnap) return { page: pageView(this.lastSnap, a.part) };
      } else if (call.name === "find_text") {
        const query = String(a.query || "").toLowerCase();
        const hits = (this.lastSnap ? this.lastSnap.lines : []).filter((l) => l.toLowerCase().includes(query));
        return { content: hits.length ? hits.slice(0, 40).join("\n") : `Nada com "${a.query}" na última leitura.`,
          failed: !hits.length };
      } else if (call.name === "navigate") {
        const url = String(a.url || "");
        if (!/^https?:\/\//i.test(url)) return { content: "Recusado: só endereços http ou https.", failed: true };
        await browser.navigate(url);
      } else if (call.name === "point_at") {
        const pin = this.newPin();
        if (!(await browser.pin(a.ref, pin))) {
          return { content: `O elemento [${a.ref}] não existe na última leitura; leia a página de novo.`, failed: true };
        }
        await browser.spotlight(pin, String(a.label || ""), POINT_MS);
        return { content: `Mostrei [${a.ref}] à pessoa, destacado na página.` };
      } else if (call.name === "schedule_task") {
        if (mode !== "act" || !this.deps.schedule) {
          return { content: "Recusado: programar tarefas só no modo Agir, com a pessoa no painel.", failed: true };
        }
        return await this.deps.schedule(a, this.lastSnap ? this.lastSnap.url : "");
      } else if (call.name === "watch_page") {
        if (!this.deps.watch) return { content: "Recusado: vigiar só com a pessoa no painel.", failed: true };
        return await this.deps.watch(a, this.lastSnap ? this.lastSnap.url : "");
      } else if (call.name === "go_back") {
        await browser.back();
      } else if (call.name === "wait") {
        await browser.wait(Math.min(Math.max(Number(a.seconds) || 1, 1), 10));
      } else if (["click", "type_text", "select_option", "press_key", "scroll"].includes(call.name)) {
        const refused = await this.check(call);
        if (refused) return refused;
        const done = await browser.act(call.name, a);
        if (!done.ok) return { content: `Falhou: ${done.message}`, failed: true };
      } else {
        return { content: `Ferramenta desconhecida: ${call.name}`, failed: true };
      }
      if (READS_PAGE.has(call.name)) {
        this.lastSnap = await browser.snapshot();
        this.seen(this.lastSnap);
        return { page: pageView(this.lastSnap) };
      }
      return { content: "Feito." };
    } catch (err) {
      return { content: `Falhou: ${err.message}`, failed: true };
    }
  }

  /** Ask the person before a sensitive action; returns the refusal result, or null when it may run. */
  async check(call) {
    const a = call.args || {};
    if (call.name === "scroll" || call.name === "select_option") return null;
    if (call.name === "press_key" && a.key !== "Enter") return null;
    const element = await this.deps.browser.describe(call.name === "press_key" ? 0 : a.ref);
    if (!element) return null;
    const why = reason(call.name, element, Boolean(a.submit));
    if (!why) return null;
    const approved = await this.deps.approve({ action: call.name, reason: why, label: describeCall(call),
      text: call.name === "type_text" && !element.password && !element.payment ? String(a.text || "") : "" });
    if (approved) return null;
    return { content: `Recusado pela pessoa: ${why}. Não tente de novo nem contorne; pergunte o que ela quer fazer.`,
      note: "recusado" };
  }
}
