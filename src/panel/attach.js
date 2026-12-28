// src/panel/attach.js - Files attached in the panel (clip button), per tab, kept only while the panel is open (not
// stored): a spreadsheet (CSV, for `batch_start`) and a document (photo or PDF, for `attachment_view`: "preencha
// este formulário com este RG"). The first message after attaching tells the model what is there.
import { MAX_SHEET_CHARS } from "../lib/batch.js";
import { sheetNote } from "./batch_flow.js";

const $ = (id) => document.getElementById(id);
export const MAX_DOC_BYTES = 2_500_000; // ~3.4 M base64 characters, under the 3.5 M of a tool result
const MAX_SIDE = 2000; // photos are shrunk to this many pixels on the longest side

/** "sheet", "doc" or "" for a file name / type. Pure. */
export function kindOf(name, type) {
  if (/\.(csv|tsv|txt)$/i.test(name) || /^text\/(csv|plain|tab-separated-values)$/.test(type)) return "sheet";
  if (/\.pdf$/i.test(name) || type === "application/pdf" || /^image\/(jpeg|png|webp)$/.test(type)) return "doc";
  return "";
}

function base64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** A photo as JPEG of at most MAX_SIDE pixels (phone photos are large); a PDF as it is. */
async function docOf(file) {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_DOC_BYTES) return { error: "O PDF passa de 2,5 MB." };
    return { mime: "application/pdf", data: base64(new Uint8Array(await file.arrayBuffer())) };
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  if (blob.size > MAX_DOC_BYTES) return { error: "A foto continua grande demais depois de reduzida." };
  return { mime: "image/jpeg", data: base64(new Uint8Array(await blob.arrayBuffer())) };
}

export function createAttach({ currentTab, onError }) {
  const files = new Map(); // tabId -> {sheet?: {name, text, announced}, doc?: {name, mime, data, announced}}
  const of = (tabId) => files.get(tabId) || {};

  function chip(label, onRemove) {
    const node = document.createElement("span");
    node.className = "chip";
    const text = document.createElement("span");
    text.className = "chip__label";
    text.textContent = label;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "chip__remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remover ${label}`);
    remove.addEventListener("click", onRemove);
    node.append(text, remove);
    return node;
  }

  function draw() {
    const box = $("attached");
    box.replaceChildren();
    const tab = currentTab();
    const entry = of(tab);
    for (const kind of ["sheet", "doc"]) {
      if (!entry[kind]) continue;
      box.appendChild(chip(entry[kind].name, () => { delete entry[kind]; draw(); }));
    }
    box.hidden = !box.children.length;
  }

  $("attach").addEventListener("click", () => $("sheetFile").click());
  $("sheetFile").addEventListener("change", async () => {
    const file = $("sheetFile").files[0];
    $("sheetFile").value = "";
    const tab = currentTab();
    if (!file || tab === null) return;
    const kind = kindOf(file.name, file.type);
    if (/\.xlsx?$/i.test(file.name)) {
      onError({ what: "Planilha do Excel não é lida direto.", fix: "Salve como CSV (Arquivo > Salvar Como) e anexe." });
      return;
    }
    if (!kind) {
      onError({ what: "Esse tipo de arquivo não é aceito.", fix: "Anexe uma planilha CSV, uma foto (JPG, PNG) ou um PDF." });
      return;
    }
    const entry = files.get(tab) || {};
    const name = file.name.slice(0, 120);
    if (kind === "sheet") {
      if (file.size > MAX_SHEET_CHARS) {
        onError({ what: "A planilha passa de 2 MB.", fix: "Divida em partes menores." });
        return;
      }
      entry.sheet = { name, text: await file.text(), announced: false };
    } else {
      const doc = await docOf(file).catch((err) => ({ error: `Não consegui abrir o arquivo (${err.message}).` }));
      if (doc.error) {
        onError({ what: doc.error, fix: "Anexe um arquivo menor ou uma foto mais leve." });
        return;
      }
      entry.doc = { name, ...doc, announced: false };
    }
    files.set(tab, entry);
    draw();
  });

  return {
    draw,
    get: (tabId) => of(tabId).sheet || null,
    doc: (tabId) => of(tabId).doc || null,
    forget: (tabId) => files.delete(tabId),
    /** The notes for the model the first time a message goes with each file ("" when nothing new). */
    note(tabId) {
      const entry = of(tabId);
      const notes = [];
      if (entry.sheet && !entry.sheet.announced) {
        entry.sheet.announced = true;
        notes.push(sheetNote(entry.sheet));
      }
      if (entry.doc && !entry.doc.announced) {
        entry.doc.announced = true;
        notes.push(`(Documento anexado: ${entry.doc.name}, ${entry.doc.mime === "application/pdf" ? "PDF" : "foto"}. `
          + "Para ver, chame 'attachment_view'.)");
      }
      return notes.join("\n");
    },
  };
}
