// src/panel/view.js - Drawing of the side panel: transcript items, approval cards and the account line.
//
// Everything from the model or a page is set as text or through renderMarkdown (escaped), never as raw HTML.
import { renderMarkdown } from "../lib/markdown.js";

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Draw the transcript of one tab; `pending` is the approval waiting for the person (or null). */
export function drawChat(items, pending, working = false) {
  const chat = $("chat");
  chat.replaceChildren();
  if (!items.length && !pending) {
    chat.appendChild(emptyState());
    return;
  }
  for (const item of items) chat.appendChild(drawItem(item));
  if (pending) chat.appendChild(approvalCard(pending));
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
    " eu clico, escrevo e navego na sua aba; compras, envios e exclusões esperam a sua aprovação.");
  box.appendChild(p);
  return box;
}

function drawItem(item) {
  if (item.kind === "user") return el("div", "msg msg--user", item.text);
  if (item.kind === "bot") {
    const node = el("div", "msg msg--bot");
    node.innerHTML = renderMarkdown(item.text); // escaped by renderMarkdown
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

function approvalCard(pending) {
  const card = el("div", "card card--warn");
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", "Aprovar ação");
  card.appendChild(el("div", "card__title", "Aprovar Ação?"));
  const lines = [`O assistente quer ${pending.reason}.`];
  if (pending.text) lines.push(`Texto: "${pending.text.slice(0, 300)}"`);
  card.appendChild(el("div", "card__text", lines.join("\n")));
  const actions = el("div", "card__actions");
  const refuse = el("button", "btn btn--sm", "Recusar");
  const accept = el("button", "btn btn--primary btn--sm", "Aprovar");
  refuse.dataset.approval = "no";
  accept.dataset.approval = "yes";
  refuse.addEventListener("click", () => pending.resolve(false));
  accept.addEventListener("click", () => pending.resolve(true));
  actions.append(refuse, accept);
  card.appendChild(actions);
  queueMicrotask(() => accept.focus());
  return card;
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
    box.appendChild(el("span", "account__who", who || "Conectado"));
    const out = el("button", "btn btn--sm", "Sair");
    out.addEventListener("click", handlers.logout);
    box.appendChild(out);
    return;
  }
  box.appendChild(el("span", "account__who", "Entre com a sua conta nexNation."));
  const login = el("button", "btn btn--primary btn--sm", "Entrar");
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
