// src/panel/batch_flow.js - `batch_start` in the panel: find the sheet, ask the person, run each row with its own
// Agent in the conversation's tab and save the report (src/lib/batch.js has the pure part).
//
// The sheet comes from the file the person attached in the panel, from the table of the conversation (`table_add`)
// or from text the model passes. The first row runs with the person's approval of each sensitive action; after it,
// the person decides whether the other rows run alone (then only password and card fields still ask, and are refused).
import { Agent } from "../lib/agent.js";
import { missingColumns, parseSheet, reportTable, reportText, rowMessage, runBatch } from "../lib/batch.js";
import { TabBrowser } from "../lib/browser.js";
import { formatNow } from "../lib/schedule.js";
import { csvName, downloadText } from "../lib/table.js";
import { tabTools } from "../lib/tabs.js";

const AUTO_REFUSE = /senha|cart[aã]o/i;

/** The sheet of `batch_start` ({columns, rows}) or {error} for the model. */
export function sheetFor(args, { attached, table, lastTable }) {
  if (args.source === "attached") {
    if (!attached) return { error: "a pessoa não anexou planilha. Peça para ela clicar no clipe, ao lado da mensagem." };
    return parseSheet(attached.text);
  }
  if (args.source === "table") {
    const source = table && !table.empty ? table : lastTable;
    if (!source || !source.rows || !source.rows.length) return { error: "não há tabela montada nesta conversa." };
    return { columns: [...source.columns], rows: source.rows.map((r) => [...r]) };
  }
  return parseSheet(args.csv);
}

/** One line about the attached sheet, added to the person's message so the model knows it is there. */
export function sheetNote(attached) {
  const sheet = parseSheet(attached.text);
  if (sheet.error) return `(Planilha anexada: ${attached.name}, mas não deu para ler: ${sheet.error})`;
  const first = sheet.columns.map((c, i) => `${c}: ${sheet.rows[0][i]}`).join("; ");
  return `(Planilha anexada: ${attached.name}, ${sheet.rows.length} linha(s), colunas: ${sheet.columns.join(", ")}. `
    + `Primeira linha: ${first.slice(0, 400)}. Para usar, chame 'batch_start' com source=attached.)`;
}

/**
 * Run `batch_start`. deps: {tabId, settings, turn, ask(card) -> boolean, approve(request) -> boolean,
 * say(text, ok), stopped(), attached, table, lastTable}.
 */
export async function runBatchFlow(args, deps) {
  const sheet = sheetFor(args, deps);
  if (sheet.error) return { content: `Não comecei o lote: ${sheet.error}`, failed: true };
  const missing = missingColumns(args.task, sheet.columns);
  if (missing.length) {
    return { content: `Não comecei o lote: a tarefa cita ${missing.map((m) => `{${m}}`).join(", ")}, que a planilha `
      + `não tem. Colunas: ${sheet.columns.join(", ")}.`, failed: true };
  }
  const start = String(args.start_url || "");
  if (start && !/^https?:\/\//i.test(start)) return { content: "Não comecei o lote: 'start_url' precisa ser http ou https.", failed: true };
  const approved = await deps.ask({ kind: "batch", stage: "start", summary: String(args.summary || "").slice(0, 120),
    task: String(args.task || "").slice(0, 600), columns: sheet.columns, total: sheet.rows.length,
    first: sheet.columns.map((c, i) => `${c}: ${sheet.rows[0][i]}`).join("; ").slice(0, 400) });
  if (!approved) return { content: "Recusado pela pessoa: não rode o lote. Pergunte o que ela quer mudar.", note: "recusado" };
  const browser = new TabBrowser(deps.tabId);
  const screen = { see_screen: tabTools(deps.tabId).see_screen };
  const report = await runBatch(sheet, {
    stopped: deps.stopped,
    confirmRest: (first) => deps.ask({ kind: "batch", stage: "rest", first, remaining: sheet.rows.length - 1 }),
    progress: (i, total, outcome) => deps.say(`Linha ${i} de ${total}: ${outcome.ok ? "feita" : "com erro"}`
      + (outcome.note ? ` (${outcome.note})` : ""), Boolean(outcome.ok)),
    runRow: async (index, row, first) => {
      if (start) await browser.navigate(start);
      let result = null;
      let error = null;
      const agent = new Agent({
        browser,
        backend: { turn: deps.turn },
        approve: first ? deps.approve : async ({ reason }) => !AUTO_REFUSE.test(reason),
        tools: screen,
        context: () => ({ now: formatNow(new Date()), batch_row: true, site_notes: deps.notes ? deps.notes() : [] }),
        onEvent: (event) => {
          if (event.type === "row") result = { ok: event.ok, note: event.note };
          if (event.type === "error") error = event.error;
        },
      });
      const watcher = setInterval(() => { if (deps.stopped()) agent.stop(); }, 500);
      try {
        await agent.send(rowMessage(index, sheet.rows.length, sheet.columns, row, args.task),
          { mode: "act", provider: deps.settings.provider, model: deps.settings.model });
      } finally {
        clearInterval(watcher);
      }
      return result || { ok: false, note: error ? String(error.what || "") : "A linha terminou sem resultado." };
    },
  });
  const out = reportTable(sheet, report);
  let filename = "";
  if (out.rows.length) {
    filename = csvName(`lote-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`);
    const table = deps.table;
    table.columns = out.columns;
    table.rows = out.rows;
    table.saved = filename;
    await downloadText(filename, table.csv()).catch(() => { filename = ""; });
  }
  return { content: reportText(sheet, report, filename) };
}
