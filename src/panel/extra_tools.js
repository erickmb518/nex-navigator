// src/panel/extra_tools.js - Handlers of `shortcut_save`, `site_note_save` and `attachment_view` (0.9.9) for the
// conversation of one tab. Saving is local to this browser; the person sees and deletes both in Atalhos.
import { hostOf, saveNote } from "../lib/memory.js";
import { checkShortcut, MAX_SHORTCUTS, saveShortcut } from "../lib/shortcuts.js";

/** deps: {pageUrl() -> url of the conversation's page, doc() -> attached document or null, notesChanged(host)}. */
export function extraTools(deps) {
  return {
    async shortcut_save(args) {
      const checked = checkShortcut(args);
      if (checked.error) return { content: `Não salvei: ${checked.error}`, failed: true };
      if (!(await saveShortcut(checked.shortcut))) {
        return { content: `Não salvei: a pessoa já tem ${MAX_SHORTCUTS} atalhos; peça para excluir algum em Atalhos.`,
          failed: true };
      }
      const fields = checked.shortcut.fields;
      return { content: `Atalho "${checked.shortcut.name}" salvo${fields.length ? ` com os campos ${fields.join(", ")}` : ""}. `
        + "A pessoa roda pelo ícone de raio, no alto do painel." };
    },
    async site_note_save(args) {
      const host = hostOf(deps.pageUrl());
      const out = await saveNote(host, args.note, args.replace);
      if (out.error) return { content: `Não guardei: ${out.error}`, failed: true };
      deps.notesChanged(host, out.notes);
      return { content: `Dica guardada para ${host} (${out.notes.length} no total).` };
    },
    async attachment_view() {
      const doc = deps.doc();
      if (!doc) {
        return { content: "A pessoa não anexou documento. Peça para ela clicar no clipe, ao lado da mensagem, e "
          + "escolher a foto ou o PDF.", failed: true };
      }
      return { content: `Documento anexado: ${doc.name}.`, image: doc.data, mime: doc.mime };
    },
  };
}
