// src/panel/view.js - Drawing of the side panel: transcript items, approval cards and the account line.
//
// Everything from the model or a page is set as text or through renderMarkdown (escaped), never as raw HTML.
import { renderMarkdown } from "../lib/markdown.js";
import { scheduleCard } from "./scheduled_view.js";
import { batchCard, repeatCard } from "./batch_view.js";

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Draw the transcript of one tab; `pending` is the approval waiting for the person (or null). */
export function drawChat(items, pending, working = false, handlers = {}) {
  const chat = $("chat");
  chat.replaceChildren();
  if (!items.length && !pending) {
    chat.appendChild(emptyState());
    return;
  }
  for (const item of items) chat.appendChild(drawItem(item, handlers));
  if (pending) {
    const card = { schedule: scheduleCard, batch: batchCard, repeat: repeatCard }[pending.kind] || approvalCard;
    chat.appendChild(card(pending));
  }
  const last = items[items.length - 1];
  const busyStep = last && last.kind === "steps" && last.steps.some((s) => s.busy);
  if (working && !pending && !busyStep) chat.appendChild(el("div", "steps step--busy", "Pensando"));
  chat.scrollTop = chat.scrollHeight;
}

function emptyState() {
  const box = el("div", "empty");
  box.appendChild(el("p", "empty__title", "Como posso ajudar com esta página?"));
  const p = el("p");
  p.append("No modo ", el("strong", "", "Perguntar"), " eu só leio a página. No modo ", el("strong", "", "Agir"),
    " eu clico, escrevo e navego na sua aba; compras, envios e exclusões esperam a sua aprovação. Também posso "
    + "programar uma tarefa para depois.");
  box.appendChild(p);
  return box;
}

function drawItem(item, handlers) {
  if (item.kind === "user") {
    const node = el("div", "msg msg--user", item.text);
    if (item.refs && item.refs.length) {
      const row = el("div", "chips");
      for (const ref of item.refs) row.appendChild(chip(ref.label, ref.role));
      node.appendChild(row);
    }
    return node;
  }
  if (item.kind === "bot") {
    const node = el("div", "msg msg--bot");
    node.innerHTML = renderMarkdown(item.text); // escaped by renderMarkdown
    if (item.refs && item.refs.length) node.appendChild(answerChips(item.refs, handlers));
    return node;
  }
  if (item.kind === "steps") {
    const box = el("div", "steps");
    for (const step of item.steps) {
      const line = el("div", step.busy ? "step--busy" : step.ok === false ? "step--fail" : "",
        `${step.ok === false ? "✕" : step.busy ? "•" : "✓"} ${step.text}${step.note ? ` (${step.note})` : ""}`);
      box.appendChild(line);
    }
    return box;
  }
  const card = el("div", `card ${item.kind === "error" ? "card--error" : "card--warn"}`);
  card.setAttribute("role", item.kind === "error" ? "alert" : "status");
  const err = item.error || {};
  card.appendChild(el("div", "card__title", err.what || item.text || ""));
  const detail = [err.why, err.fix ? `Como corrigir: ${err.fix}` : ""].filter(Boolean).join("\n");
  if (detail) card.appendChild(el("div", "card__text", detail));
  return card;
}

function chip(label, sublabel) {
  const node = el("span", "chip");
  node.appendChild(el("span", "chip__label", label));
  if (sublabel) node.appendChild(el("span", "chip__sub", sublabel));
  return node;
}

/** Chips of the elements an answer talks about: hover frames the element on the page, click scrolls and pulses. */
function answerChips(refs, handlers) {
  const row = el("div", "chips");
  for (const ref of refs) {
    const button = el("button", "chip chip--link");
    button.type = "button";
    button.appendChild(el("span", "chip__label", ref.label));
    if (!ref.pin) {
      button.disabled = true;
      button.title = "Este elemento não está mais na página";
    } else {
      button.title = "Mostrar na página";
      button.dataset.pin = ref.pin;
      button.addEventListener("mouseenter", () => handlers.hover && handlers.hover(ref, true));
      button.addEventListener("mouseleave", () => handlers.hover && handlers.hover(ref, false));
      button.addEventListener("focus", () => handlers.hover && handlers.hover(ref, true));
      button.addEventListener("blur", () => handlers.hover && handlers.hover(ref, false));
      button.addEventListener("click", () => handlers.show && handlers.show(ref, button));
    }
    row.appendChild(button);
  }
  return row;
}

/** The elements pointed for the next message, above the message box, each with a remove button. */
export function drawPointed(list, onRemove) {
  const box = $("pointed");
  box.replaceChildren();
  box.hidden = !list.length;
  list.forEach((item, index) => {
    const node = chip(item.label, item.role);
    const remove = el("button", "chip__remove", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remover ${item.label}`);
    remove.addEventListener("click", () => onRemove(index));
    node.appendChild(remove);
    box.appendChild(node);
  });
}

export function setAiming(on) {
  $("aim").setAttribute("aria-pressed", String(on));
  $("aimHint").hidden = !on;
}

function approvalCard(pending) {
  const card = el("div", "card card--warn");
  card.setAttribute("role", "alertdialog");
  const title = pending.title || "Aprovar Ação?";
  card.setAttribute("aria-label", title.replace("?", ""));
  card.appendChild(el("div", "card__title", title));
  const lines = pending.lines ? [...pending.lines] : [`O assistente quer ${pending.reason}.`];
  if (!pending.lines && pending.text) lines.push(`Texto: "${pending.text.slice(0, 300)}"`);
  card.appendChild(el("div", "card__text", lines.join("\n")));
  const actions = el("div", "card__actions");
  const refuse = el("button", "nx-btn nx-btn--secondary nx-btn--sm", "Recusar");
  const accept = el("button", "nx-btn nx-btn--primary nx-btn--sm", "Aprovar");
  refuse.dataset.approval = "no";
  accept.dataset.approval = "yes";
  refuse.addEventListener("click", () => pending.resolve(false));
  accept.addEventListener("click", () => pending.resolve(true));
  actions.append(refuse, accept);
  card.appendChild(actions);
  queueMicrotask(() => accept.focus());
  return card;
}

/** Up to two initials of a name or e-mail, for the avatar. */
export function initials(text) {
  const words = String(text).split("@")[0].split(/[\s._-]+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
}

/** The account line: who is signed in (nexStudio mode) or the console address (local mode). */
export function drawAccount(settings, session, handlers) {
  const box = $("account");
  box.replaceChildren();
  if (settings.server === "local") {
    box.appendChild(el("span", "account__who", `Console local: ${settings.consoleUrl}`));
    return;
  }
  if (session) {
    const who = [session.name || session.email, session.tenant].filter(Boolean).join(" · ");
    const avatar = el("span", "nx-avatar account__avatar", initials(session.name || session.email || ""));
    avatar.setAttribute("aria-hidden", "true");
    box.appendChild(avatar);
    box.appendChild(el("span", "account__who", who || "Conectado"));
    const out = el("button", "nx-btn nx-btn--ghost nx-btn--sm", "Sair");
    out.addEventListener("click", handlers.logout);
    box.appendChild(out);
    return;
  }
  box.appendChild(el("span", "account__who", "Entre pelo nexStudio para usar o assistente."));
  const login = el("button", "nx-btn nx-btn--primary nx-btn--sm", "Entrar");
  login.id = "login";
  login.addEventListener("click", handlers.login);
  box.appendChild(login);
}

export function setMode(mode) {
  for (const button of document.querySelectorAll("#modeGroup [role=radio]")) {
    const on = button.dataset.mode === mode;
    button.setAttribute("aria-checked", String(on));
    button.tabIndex = on ? 0 : -1;
  }
}

export function setRunning(running, elsewhere) {
  $("send").hidden = running && !elsewhere;
  $("send").disabled = elsewhere;
  $("stop").hidden = !running || elsewhere;
  $("tabInfo").textContent = elsewhere ? "Trabalhando em outra aba" : "";
}
