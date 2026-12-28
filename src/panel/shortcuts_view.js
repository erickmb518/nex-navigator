// src/panel/shortcuts_view.js - The Atalhos sheet: the saved requests (run with one click, asking the {Campo}
// fields) and the tips the assistant keeps about the site of the current tab (the person can delete each one).
// Everything is set as text.
import { notesFor, removeNote } from "../lib/memory.js";
import { fillShortcut, listShortcuts, removeShortcut } from "../lib/shortcuts.js";

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, variant, onClick) {
  const node = el("button", `nx-btn nx-btn--${variant} nx-btn--sm`, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** deps: {host() -> Promise of the current tab host, run(text, mode)}. */
export function createShortcuts(deps) {
  async function shortcutItem(shortcut) {
    const item = el("article", "task");
    const head = el("div", "task__head");
    head.appendChild(el("span", "task__title", shortcut.name));
    head.appendChild(el("span", "task__run", shortcut.mode === "act" ? "Agir" : "Perguntar"));
    item.appendChild(head);
    item.appendChild(el("p", "task__text", shortcut.text));
    const fields = el("div", "nx-stack");
    const inputs = {};
    for (const name of shortcut.fields || []) {
      const field = el("div", "nx-field");
      const id = `sc-${shortcut.id}-${Object.keys(inputs).length}`;
      const label = el("label", "nx-field__label", name);
      label.htmlFor = id;
      const input = el("input", "nx-input");
      input.id = id;
      inputs[name] = input;
      field.append(label, input);
      fields.appendChild(field);
    }
    fields.hidden = true;
    item.appendChild(fields);
    const actions = el("div", "card__actions");
    actions.appendChild(button("Excluir", "ghost", async () => { await removeShortcut(shortcut.id); open(); }));
    actions.appendChild(button("Rodar", "primary", () => {
      const names = Object.keys(inputs);
      if (names.length && fields.hidden) {
        fields.hidden = false;
        inputs[names[0]].focus();
        return;
      }
      const empty = names.find((n) => !inputs[n].value.trim());
      if (empty) {
        inputs[empty].setAttribute("aria-invalid", "true");
        inputs[empty].focus();
        return;
      }
      const values = Object.fromEntries(names.map((n) => [n, inputs[n].value.trim()]));
      close();
      deps.run(fillShortcut(shortcut.text, values), shortcut.mode);
    }));
    item.appendChild(actions);
    return item;
  }

  async function open() {
    const body = $("shortcutsBody");
    body.replaceChildren();
    const shortcuts = await listShortcuts();
    if (!shortcuts.length) {
      body.appendChild(el("p", "hint", "Nenhum atalho. Depois de um pedido que você repete, diga \"salve isso como "
        + "atalho\"; o que muda a cada vez vira um campo."));
    }
    for (const shortcut of shortcuts) body.appendChild(await shortcutItem(shortcut));
    const host = await deps.host();
    body.appendChild(el("p", "task__title", host ? `Memória de ${host}` : "Memória do Site"));
    const notes = await notesFor(host);
    if (!notes.length) {
      body.appendChild(el("p", "hint", "O assistente guarda aqui o que aprende neste site (onde fica cada coisa, o "
        + "caminho que funcionou) e usa nas próximas vezes."));
    }
    notes.forEach((note, index) => {
      const item = el("article", "task");
      const head = el("div", "task__head");
      head.appendChild(el("span", "task__text", note));
      head.appendChild(button("Excluir", "ghost", async () => { await removeNote(host, index); open(); }));
      item.appendChild(head);
      body.appendChild(item);
    });
    $("shortcuts").hidden = false;
    $("closeShortcutsX").focus();
  }

  function close() {
    $("shortcuts").hidden = true;
  }

  $("openShortcuts").addEventListener("click", open);
  $("closeShortcutsX").addEventListener("click", close);
  return { open, close, isOpen: () => !$("shortcuts").hidden };
}
