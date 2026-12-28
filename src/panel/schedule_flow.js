// src/panel/schedule_flow.js - `schedule_task` (or `watch_page`, with `check` = checkWatch) of the model in the panel:
// check it, ask the person, get the task's own authorization from nexStudio, keep it and arm its alarm.
import { checkTask, describeWhen, MAX_TASKS } from "../lib/schedule.js";
import { addTask, listTasks } from "../lib/scheduler.js";
import { authorize } from "../lib/task_auth.js";
import { checkWatch, describeWatch } from "../lib/watch.js";

/** deps: {tabId, ask(card) -> boolean, settings() -> settings, token() -> Promise of the access token}. */
export async function scheduleFlow(args, pageUrl, check = checkTask, deps) {
  const watching = check === checkWatch;
  const checked = check(args, pageUrl);
  if (checked.error) return { content: `Não programei: ${checked.error}`, failed: true };
  if ((await listTasks()).filter((t) => !t.done).length >= MAX_TASKS) {
    return { content: `Não programei: a pessoa já tem ${MAX_TASKS} tarefas programadas; peça para cancelar alguma.`,
      failed: true };
  }
  const task = checked.task;
  const approved = await deps.ask({ kind: "schedule", task, tabId: deps.tabId });
  if (!approved) {
    return { content: "Recusado pela pessoa: não programe. Pergunte o que ela quer mudar.", note: "recusado" };
  }
  const settings = deps.settings();
  if (settings.server === "studio") { // the task gets its own authorization: it runs after the sign-in ends
    let answer;
    try {
      answer = await authorize(settings, await deps.token(), task);
    } catch (err) {
      answer = { ok: false, error: err.error || { what: String(err.message || err) } };
    }
    if (!answer.ok) {
      return { content: `Não programei: o nexStudio não autorizou a tarefa (${answer.error.what} `
        + `${answer.error.fix || ""}). Diga isso à pessoa.`, failed: true };
    }
    task.grant = answer.grant;
  }
  await addTask(task);
  if (watching) {
    return { content: `Vigia aprovada: confere ${describeWatch(task)} e avisa numa notificação quando acontecer. A `
      + "pessoa vê e cancela em Programadas (ícone de relógio no alto do painel)." };
  }
  return { content: `Tarefa programada e aprovada: ${describeWhen(task.next, task.repeat)}. Ela roda sozinha nessa `
    + "hora, com o navegador aberto; a pessoa vê e cancela em Programadas (ícone de relógio no alto do painel)." };
}
