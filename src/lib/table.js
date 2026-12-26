// src/lib/table.js - The table the assistant fills across pages (`table_add`) and saves as a spreadsheet (`table_save`).
//
// One table per conversation turn. The file is CSV with ";" between columns and a UTF-8 BOM, the format Excel opens
// directly in Portuguese. The rows also go to the execution in nexStudio (see run_log.js), up to MAX_KEPT rows.
export const MAX_ROWS = 20000;
export const MAX_KEPT = 500;

// A row comes as a JSON list of texts (the plugin's format since 0.9.3, because Gemini refuses a list of lists) or,
// from older plugins, as the list itself. Text that is not a JSON list is one row split by tabs.
function asRow(row) {
  if (Array.isArray(row)) return row;
  if (typeof row !== "string") return null;
  try {
    const parsed = JSON.parse(row);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // not JSON: falls through to tabs
  }
  return row.split("\t");
}

export class Table {
  constructor() {
    this.columns = [];
    this.rows = [];
    this.sources = [];
    this.saved = "";
  }

  get empty() {
    return !this.rows.length;
  }

  /** `table_add`: returns the text for the model. */
  add(args) {
    const columns = Array.isArray(args.columns) ? args.columns.map((c) => String(c).slice(0, 80)) : [];
    if (!this.columns.length) {
      if (!columns.length) return { content: "Recusado: mande 'columns' na primeira chamada.", failed: true };
      this.columns = columns;
    } else if (columns.length && columns.join("\u0001") !== this.columns.join("\u0001")) {
      return { content: `Recusado: as colunas mudaram. Use as mesmas: ${this.columns.join(", ")}.`, failed: true };
    }
    const rows = (Array.isArray(args.rows) ? args.rows : []).map(asRow).filter(Array.isArray);
    const wrong = rows.find((r) => r.length !== this.columns.length);
    if (wrong) {
      return { content: `Recusado: cada linha precisa de ${this.columns.length} valores (uma linha veio com `
        + `${wrong.length}). Nada foi juntado; mande de novo.`, failed: true };
    }
    const room = MAX_ROWS - this.rows.length;
    this.rows.push(...rows.slice(0, room).map((r) => r.map((v) => String(v ?? "").slice(0, 2000))));
    if (args.source) this.sources.push(String(args.source).slice(0, 300));
    const full = rows.length > room ? ` A tabela chegou ao limite de ${MAX_ROWS} linhas: salve agora.` : "";
    return { content: `${Math.min(rows.length, room)} linha(s) juntada(s); a tabela tem ${this.rows.length}.${full}` };
  }

  csv() {
    const cell = (v) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return `﻿${[this.columns, ...this.rows].map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
  }

  /** The table as kept in the execution: at most MAX_KEPT rows, and under ~150 KB. */
  summary() {
    if (this.empty) return null;
    let rows = this.rows.slice(0, MAX_KEPT);
    while (rows.length > 1 && JSON.stringify(rows).length > 150000) rows = rows.slice(0, Math.floor(rows.length / 2));
    return { filename: this.saved, columns: this.columns, rows, total_rows: this.rows.length,
      sources: this.sources.slice(0, 50) };
  }
}

/** File name for `table_save`: letters, digits, hyphens; ".csv" at the end. */
export function csvName(name) {
  const base = String(name || "tabela").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "tabela"}.csv`;
}

/** The handlers of `table_add` and `table_save`; `download(filename, text)` saves the file. */
export function tableTools(table, download) {
  return {
    table_add: async (args) => table.add(args),
    table_save: async (args) => {
      if (table.empty) return { content: "Recusado: a tabela está vazia; junte linhas com 'table_add' antes.", failed: true };
      const filename = csvName(args.filename);
      await download(filename, table.csv());
      table.saved = filename;
      return { content: `Planilha ${filename} baixada com ${table.rows.length} linha(s) e guardada na execução do nexStudio.` };
    },
  };
}

/** Save a text file in the person's Downloads (panel and service worker). */
export function downloadText(filename, text) {
  const url = `data:text/csv;charset=utf-8,${encodeURIComponent(text)}`;
  return chrome.downloads.download({ url, filename, conflictAction: "uniquify", saveAs: false });
}
