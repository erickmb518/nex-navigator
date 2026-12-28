// src/lib/batch.js - Repeat a task for each row of a spreadsheet (`batch_start`, 0.10). Pure (no `chrome`), tested
// under node --test; the panel (src/panel/batch_flow.js) asks the person and runs each row with its own Agent.
//
// The first row runs with the person looking (sensitive actions ask, as always); only after the person confirms do
// the other rows run alone, each one ending with `row_result`. A row that fails does not stop the batch. The report
// (each row with Feita / Com Erro and the note) is saved as a spreadsheet and goes back to the model.
export const MAX_BATCH_ROWS = 500;
export const MAX_SHEET_CHARS = 2_000_000;

function splitLine(line, sep) {
  const out = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { out.push(cell.trim()); cell = ""; } else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

/** Records of a CSV text, joining the lines of a quoted cell that spans lines. */
function records(text) {
  const lines = String(text || "").replace(/^﻿/, "").split(/\r?\n/);
  const out = [];
  let open = "";
  for (const line of lines) {
    const joined = open ? `${open}\n${line}` : line;
    if ((joined.match(/"/g) || []).length % 2 === 1) { open = joined; continue; }
    open = "";
    if (joined.trim()) out.push(joined);
  }
  if (open.trim()) out.push(open);
  return out;
}

/** {columns, rows} of a spreadsheet as text (first line = titles; ";", "," or tab), or {error}. */
export function parseSheet(text) {
  if (String(text || "").length > MAX_SHEET_CHARS) return { error: "a planilha passa de 2 MB; divida em partes." };
  const lines = records(text);
  if (lines.length < 2) return { error: "a planilha precisa da linha de títulos e de pelo menos uma linha." };
  const sep = ["\t", ";", ","].map((s) => [s, splitLine(lines[0], s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const columns = splitLine(lines[0], sep).map((c, i) => c || `Coluna ${i + 1}`);
  const rows = lines.slice(1).map((l) => splitLine(l, sep)).map((r) => columns.map((_, i) => r[i] ?? ""));
  if (rows.length > MAX_BATCH_ROWS) {
    return { error: `a planilha tem ${rows.length} linhas; um lote vai até ${MAX_BATCH_ROWS}. Divida em partes.` };
  }
  return { columns, rows };
}

/** The task of one row: each {Coluna} replaced by the row's value (case and accents as in the titles). */
export function fillTask(task, columns, row) {
  return String(task || "").replace(/\{([^{}]{1,80})\}/g, (all, name) => {
    const i = columns.findIndex((c) => c.trim().toLowerCase() === name.trim().toLowerCase());
    return i >= 0 ? row[i] : all;
  });
}

/** The columns the task names that the sheet does not have (so the batch is refused before it starts). */
export function missingColumns(task, columns) {
  const known = new Set(columns.map((c) => c.trim().toLowerCase()));
  const named = [...String(task || "").matchAll(/\{([^{}]{1,80})\}/g)].map((m) => m[1].trim());
  return [...new Set(named.filter((n) => !known.has(n.toLowerCase())))];
}

/** The message of one row for its Agent. */
export function rowMessage(index, total, columns, row, task) {
  const values = columns.map((c, i) => `- ${c}: ${row[i]}`).join("\n");
  return `Linha ${index} de ${total} do lote:\n${values}\n\nTarefa desta linha: ${fillTask(task, columns, row)}`;
}

/**
 * Run the batch. `runRow(i, row, firstRow)` -> {ok, note} runs one row (the panel makes its Agent);
 * `confirmRest(first)` -> boolean asks the person after the first row; `stopped()` says the person pressed Stop;
 * `progress(i, total, outcome)` updates the panel. Returns the report {done, failed, rows: [{index, ok, note}], ...}.
 */
export async function runBatch(sheet, { runRow, confirmRest, stopped, progress }) {
  const report = { rows: [], done: 0, failed: 0, stoppedAt: 0, declined: false };
  const total = sheet.rows.length;
  for (let i = 0; i < total; i += 1) {
    if (stopped()) { report.stoppedAt = i + 1; break; }
    let outcome;
    try {
      outcome = await runRow(i + 1, sheet.rows[i], i === 0);
    } catch (err) {
      outcome = { ok: false, note: `A linha parou: ${String(err.message || err).slice(0, 160)}` };
    }
    report.rows.push({ index: i + 1, ok: Boolean(outcome.ok), note: String(outcome.note || "").slice(0, 200) });
    if (outcome.ok) report.done += 1; else report.failed += 1;
    progress(i + 1, total, outcome);
    if (i === 0 && total > 1 && !(await confirmRest(report.rows[0]))) { report.declined = true; break; }
  }
  return report;
}

/** The report as a table: the sheet's columns plus Situação and Observação, rows not run left out. */
export function reportTable(sheet, report) {
  return { columns: ["Linha", ...sheet.columns, "Situação", "Observação"],
    rows: report.rows.map((r) => [String(r.index), ...sheet.rows[r.index - 1], r.ok ? "Feita" : "Com Erro", r.note]) };
}

/** What goes back to the model at the end of the batch. */
export function reportText(sheet, report, filename) {
  const total = sheet.rows.length;
  const run = report.rows.length;
  const lines = [`Lote terminado: ${report.done} de ${total} linha(s) feita(s), ${report.failed} com erro.`];
  if (report.declined) lines.push(`A pessoa não quis seguir depois da primeira linha; ${total - run} não rodaram.`);
  if (report.stoppedAt) lines.push(`A pessoa parou o lote na linha ${report.stoppedAt}; ${total - run} não rodaram.`);
  const errors = report.rows.filter((r) => !r.ok).slice(0, 20).map((r) => `- linha ${r.index}: ${r.note}`);
  if (errors.length) lines.push("Com erro:", ...errors);
  if (filename) lines.push(`O relatório foi baixado como ${filename}.`);
  lines.push("Conte isso à pessoa no 'reply', com as linhas com erro.");
  return lines.join("\n");
}
