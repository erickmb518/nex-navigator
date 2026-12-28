// src/panel/scheduled_view.js - The Programadas sheet: the person's scheduled tasks, when each runs next, the last
// results and a button to cancel (or remove a finished one). Everything is set as text.
import { describeWhen, REPEAT_LABEL } from "../lib/schedule.js";
import { describeWatch, watchCardLines } from "../lib/watch.js";
import { digestCardLines } from "../lib/digest.js";

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function time(ms) {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} `
    + `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Draw the list; `onRemove(task)` cancels a pending task or removes a finished one. With `needsGrant` (nexStudio
 * mode), a pending task without its authorization says how to get it back.
 */
export function drawScheduled(tasks, onRemove, needsGrant = false) {
  const box = $("scheduledList");
  box.replaceChildren();
  if (!tasks.length) {
    box.appendChild(el("p", "hint", "Nenhuma tarefa programada. No modo Agir, peça algo para depois, como "
      + "\"mande um oi para o Truco daqui a 5 minutos\". Para ser avisado, peça \"me avise quando o preço "
      + "cair\"."));
    return;
  }
  for (const task of tasks) {
    const item = el("article", "task");
    const head = el("div", "task__head");
    head.appendChild(el("span", "task__title", task.summary));
    const watch = task.kind === "watch";
    const label = watch ? (task.done ? (task.met ? "Aconteceu" : "Encerrada") : "Vigiando")
      : task.done ? "Concluída" : task.kind === "digest" ? "Resumo" : "Programada";
    const tone = task.done ? (task.met ? "nx-badge--success" : "") : "nx-badge--info";
    head.appendChild(el("span", `nx-badge ${tone}`, label));
    item.appendChild(head);
    if (watch) {
      item.appendChild(el("p", "task__when", task.done ? `${task.checks || 0} conferência(s)`
        : `Confere ${describeWatch(task)}`));
    } else {
      item.appendChild(el("p", "task__when", task.done
        ? `Rodou ${REPEAT_LABEL[task.repeat]}`
        : `Próxima: ${describeWhen(task.next, task.repeat)}`));
    }
    if (needsGrant && !task.done && !task.grant) {
      item.appendChild(el("p", "task__run task__run--fail", "Sem autorização do nexStudio: clique em Entrar no painel."));
    }
    const what = watch ? `Avisar quando: ${task.condition}${task.thenDo ? `\nE fazer: ${task.thenDo}` : ""}`
      : task.kind === "digest" ? `${task.focus}\nSites: ${task.sites.map((s) => new URL(s).host).join(", ")}` : task.task;
    item.appendChild(el("p", "task__text", what));
    for (const run of (task.runs || []).slice(0, 3)) {
      item.appendChild(el("p", `task__run ${run.ok ? "" : "task__run--fail"}`, `${time(run.at)} · ${run.text}`));
    }
    const actions = el("div", "card__actions");
    const button = el("button", `nx-btn nx-btn--sm ${task.done ? "nx-btn--ghost" : "nx-btn--danger"}`,
      task.done ? "Remover" : "Cancelar");
    button.type = "button";
    button.addEventListener("click", () => onRemove(task));
    actions.appendChild(button);
    item.appendChild(actions);
    box.appendChild(item);
  }
}

/** The card that asks the person to approve a task before it is kept. */
export function scheduleCard(pending) {
  const card = el("div", "card card--warn");
  card.setAttribute("role", "alertdialog");
  const t = pending.task;
  const watch = t.kind === "watch";
  const digest = t.kind === "digest";
  card.setAttribute("aria-label", watch ? "Vigiar página" : digest ? "Programar resumo" : "Programar tarefa");
  card.appendChild(el("div", "card__title", watch ? "Vigiar Página?" : digest ? "Programar Resumo?" : "Programar Tarefa?"));
  card.appendChild(el("div", "card__text", watch ? watchCardLines(t).join("\n") : digest ? digestCardLines(t, describeWhen).join("\n") : [
    t.summary,
    `Quando: ${describeWhen(t.next, t.repeat)}`,
    `Onde: ${new URL(t.url).host}`,
    `O que vai fazer: ${t.task}`,
    "Na hora, a tarefa roda sozinha nesta extensão, sem perguntar de novo: ela pode fazer o que está descrito (como "
      + "enviar), nunca escrever senha ou cartão. O navegador precisa estar aberto e conectado ao nexStudio.",
  ].join("\n")));
  const actions = el("div", "card__actions");
  const refuse = el("button", "nx-btn nx-btn--secondary nx-btn--sm", "Recusar");
  const accept = el("button", "nx-btn nx-btn--primary nx-btn--sm", watch ? "Vigiar" : "Programar");
  refuse.dataset.approval = "no";
  accept.dataset.approval = "yes";
  refuse.addEventListener("click", () => pending.resolve(false));
  accept.addEventListener("click", () => pending.resolve(true));
  actions.append(refuse, accept);
  card.appendChild(actions);
  queueMicrotask(() => accept.focus());
  return card;
}
