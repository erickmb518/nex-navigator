// src/panel/batch_view.js - The two approval cards of a batch: start it, and go on alone after the first row.
//
// Everything comes from the model or the sheet, so it is set as text only.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The card of `repeat_task` (lines from repeat.repeatCardLines). */
export function repeatCard(pending) {
  const card = el("div", "card card--warn");
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", "Aprovar repetição");
  card.appendChild(el("div", "card__title", "Repetir Tarefa?"));
  card.appendChild(el("div", "card__text", pending.lines.filter(Boolean).join("\n")));
  const actions = el("div", "card__actions");
  const refuse = el("button", "nx-btn nx-btn--secondary nx-btn--sm", "Recusar");
  const accept = el("button", "nx-btn nx-btn--primary nx-btn--sm", "Repetir");
  refuse.dataset.approval = "no";
  accept.dataset.approval = "yes";
  refuse.addEventListener("click", () => pending.resolve(false));
  accept.addEventListener("click", () => pending.resolve(true));
  actions.append(refuse, accept);
  card.appendChild(actions);
  queueMicrotask(() => accept.focus());
  return card;
}

export function batchCard(pending) {
  const start = pending.stage === "start";
  const card = el("div", "card card--warn");
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", start ? "Aprovar lote" : "Seguir com o lote");
  card.appendChild(el("div", "card__title", start ? "Aprovar Lote?" : "Seguir Sozinho?"));
  const lines = start
    ? [pending.summary, `${pending.total} linha(s) · colunas: ${pending.columns.join(", ")}`,
      `Tarefa de cada linha: ${pending.task}`, `Primeira linha: ${pending.first}`,
      "A primeira linha roda com você olhando (ações sensíveis pedem aprovação). Depois eu pergunto se sigo sozinho."]
    : [`Linha 1: ${pending.first.ok ? "feita" : "com erro"}${pending.first.note ? ` (${pending.first.note})` : ""}.`,
      `Faltam ${pending.remaining} linha(s). Elas rodam sem pedir aprovação; campos de senha e cartão continuam `
      + "recusados. Você pode parar a qualquer momento."];
  card.appendChild(el("div", "card__text", lines.filter(Boolean).join("\n")));
  const actions = el("div", "card__actions");
  const refuse = el("button", "nx-btn nx-btn--secondary nx-btn--sm", start ? "Recusar" : "Parar");
  const accept = el("button", "nx-btn nx-btn--primary nx-btn--sm", start ? "Aprovar" : "Seguir");
  refuse.dataset.approval = "no";
  accept.dataset.approval = "yes";
  refuse.addEventListener("click", () => pending.resolve(false));
  accept.addEventListener("click", () => pending.resolve(true));
  actions.append(refuse, accept);
  card.appendChild(actions);
  queueMicrotask(() => accept.focus());
  return card;
}
