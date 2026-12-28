// src/panel/attach.js - The spreadsheet attached in the panel (clip button), one per tab, kept only while the panel
// is open (it is not stored). The first message after attaching tells the model the sheet is there (sheetNote);
// `batch_start` with source=attached reads it.
import { MAX_SHEET_CHARS } from "../lib/batch.js";
import { sheetNote } from "./batch_flow.js";

const $ = (id) => document.getElementById(id);

export function createAttach({ currentTab, onError }) {
  const sheets = new Map(); // tabId -> {name, text, announced}

  function draw() {
    const box = $("attached");
    box.replaceChildren();
    const sheet = sheets.get(currentTab());
    box.hidden = !sheet;
    if (!sheet) return;
    const chip = document.createElement("span");
    chip.className = "chip";
    const label = document.createElement("span");
    label.className = "chip__label";
    label.textContent = sheet.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "chip__remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remover ${sheet.name}`);
    remove.addEventListener("click", () => { sheets.delete(currentTab()); draw(); });
    chip.append(label, remove);
    box.appendChild(chip);
  }

  $("attach").addEventListener("click", () => $("sheetFile").click());
  $("sheetFile").addEventListener("change", async () => {
    const file = $("sheetFile").files[0];
    $("sheetFile").value = "";
    if (!file || currentTab() === null) return;
    if (file.size > MAX_SHEET_CHARS) {
      onError({ what: "A planilha passa de 2 MB.", fix: "Divida em partes menores." });
      return;
    }
    if (/\.xlsx?$/i.test(file.name)) {
      onError({ what: "Planilha do Excel não é lida direto.", fix: "Salve como CSV (Arquivo > Salvar Como) e anexe." });
      return;
    }
    sheets.set(currentTab(), { name: file.name.slice(0, 120), text: await file.text(), announced: false });
    draw();
  });

  return {
    draw,
    get: (tabId) => sheets.get(tabId) || null,
    forget: (tabId) => sheets.delete(tabId),
    /** The note for the model the first time a message goes with the sheet ("" afterwards). */
    note(tabId) {
      const sheet = sheets.get(tabId);
      if (!sheet || sheet.announced) return "";
      sheet.announced = true;
      return sheetNote(sheet);
    },
  };
}
