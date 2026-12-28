// src/lib/repeat.js - Repeat an action every few minutes until something happens or the person stops (`repeat_task`,
// 0.9.8). Pure (no `chrome`), tested under node --test; src/panel/repeat_flow.js asks the person and runs each attempt
// and each check with its own Agent in the conversation's tab, while the panel stays open.
//
// The loop: attempt, wait `every` seconds, check `stop_when` by only reading the page; stop when it happened, at
// `max` attempts, after two hours, or when the person presses Stop. Without `stop_when` it stops only at the limit or
// by the person.
export const MIN_EVERY_S = 30;
export const MAX_EVERY_S = 3600;
export const MAX_TIMES = 30;
export const DEFAULT_TIMES = 10;
export const MAX_TOTAL_MS = 2 * 3600 * 1000;

/** {plan} ready to approve, or {error} for the model (what to fix). */
export function checkRepeat(args) {
  const a = args || {};
  const task = String(a.task || "").trim();
  const summary = String(a.summary || "").trim().slice(0, 120);
  const every = Math.round(Number(a.every_seconds));
  const max = a.max_times === undefined || a.max_times === null || a.max_times === "" ? DEFAULT_TIMES
    : Math.round(Number(a.max_times));
  if (task.length < 5) return { error: "'task' precisa dizer o que fazer em cada tentativa." };
  if (!summary) return { error: "'summary' é obrigatório: um resumo curto para a pessoa aprovar." };
  if (!(every >= MIN_EVERY_S && every <= MAX_EVERY_S)) {
    return { error: `'every_seconds' precisa ficar entre ${MIN_EVERY_S} e ${MAX_EVERY_S}. Para horários ou dias, use 'schedule_task'.` };
  }
  if (!(max >= 1 && max <= MAX_TIMES)) return { error: `'max_times' precisa ficar entre 1 e ${MAX_TIMES}.` };
  return { plan: { task: task.slice(0, 1000), stopWhen: String(a.stop_when || "").trim().slice(0, 1000), summary,
    every, max } };
}

/** "a cada 1 min 30 s". */
export function describeEvery(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `a cada ${[m ? `${m} min` : "", s ? `${s} s` : ""].filter(Boolean).join(" ")}`;
}

export function repeatCardLines(plan) {
  return [
    plan.summary,
    `Cada vez: ${plan.task}`,
    plan.stopWhen ? `Parar quando: ${plan.stopWhen}` : "Para só quando você clicar em Parar ou no limite.",
    `Repetir: ${describeEvery(plan.every)}, até ${plan.max} vez(es) e no máximo 2 horas.`,
    "As tentativas rodam sem pedir aprovação (campos de senha e cartão continuam recusados). Deixe o painel aberto; "
      + "Parar encerra a qualquer momento.",
  ];
}

/**
 * Run the loop. deps: attempt(i) -> {ok, note}; check(lastSeen) -> {met, observation} | {error}; wait(ms) -> boolean
 * (false when the person stopped during the wait); stopped(); progress(text, ok); now().
 * Returns {times, met, reason, notes: [{i, ok, note}], observation}.
 */
export async function runRepeat(plan, deps) {
  const start = deps.now();
  const out = { times: 0, met: false, reason: "limit", notes: [], observation: "" };
  for (let i = 1; i <= plan.max; i += 1) {
    if (deps.stopped()) { out.reason = "stopped"; break; }
    let result;
    try {
      result = await deps.attempt(i);
    } catch (err) {
      result = { ok: false, note: `A tentativa parou: ${String(err.message || err).slice(0, 160)}` };
    }
    out.times = i;
    out.notes.push({ i, ok: Boolean(result.ok), note: String(result.note || "").slice(0, 200) });
    deps.progress(`Tentativa ${i} de ${plan.max}: ${result.ok ? "feita" : "com erro"}${result.note ? ` (${result.note})` : ""}`,
      Boolean(result.ok));
    if (i === plan.max) break;
    if (deps.now() - start + plan.every * 1000 > MAX_TOTAL_MS) { out.reason = "time"; break; }
    if (!(await deps.wait(plan.every * 1000))) { out.reason = "stopped"; break; }
    if (!plan.stopWhen) continue;
    const check = await deps.check(out.observation);
    if (check.error) {
      deps.progress(`Conferência falhou: ${check.error.what || check.error}`, false);
      continue;
    }
    out.observation = String(check.observation || "").slice(0, 300);
    deps.progress(`Conferência: ${check.met ? "aconteceu" : "ainda não"}${out.observation ? ` (${out.observation})` : ""}`,
      true); // "not yet" is a normal outcome, not a failure
    if (check.met) { out.met = true; out.reason = "met"; break; }
  }
  return out;
}

/** What goes back to the model at the end. */
export function repeatText(plan, out) {
  const why = { met: "a condição aconteceu", stopped: "a pessoa parou", time: "chegou ao limite de 2 horas",
    limit: `chegou ao limite de ${plan.max} tentativa(s)` }[out.reason];
  const failed = out.notes.filter((n) => !n.ok).map((n) => `- tentativa ${n.i}: ${n.note}`);
  return [`Repetição terminada depois de ${out.times} tentativa(s): ${why}.`,
    ...(out.observation ? [`Última conferência: ${out.observation}`] : []),
    ...(failed.length ? ["Com erro:", ...failed.slice(0, 10)] : []),
    "Conte isso à pessoa no 'reply'."].join("\n");
}
