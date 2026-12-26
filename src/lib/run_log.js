// src/lib/run_log.js - A conversation turn or a scheduled task, as an execution of the skill in nexStudio
// (Habilidades → Execuções, "No Navegador"). Built from the agent's trace (agent.js) and sent by studio_api.recordRun.
// The result follows the `task` result_schema of the plugin manifest; the person's request and the table, when there
// is one, go in `data`.
import { recordRun } from "./studio_api.js";

const clip = (text, size) => String(text || "").slice(0, size);

/** The body of `POST /api/skills/assisted-browsing/executions/external`. */
export function executionBody({ trace, request, answer, error, table, stopped = false, scheduled = false, mode = "ask",
  now = Date.now() }) {
  const t = trace || { started: now, steps: 0, pages: new Map(), refused: [], prompt: 0, completion: 0 };
  const duration = Math.max(0, Math.min(now - t.started, 3600000));
  const data = { request: clip(request, 2000), origin: scheduled ? "tarefa programada" : "conversa", mode };
  const kept = table && table.summary ? table.summary() : null;
  if (kept) data.table = kept;
  const failed = Boolean(error);
  return {
    artifact_type: "task",
    status: failed ? "failed" : "succeeded",
    input: {},
    result: failed ? null : {
      mode: "run", outcome: stopped ? "incomplete" : "done", answer: clip(answer, 20000), data,
      reason: stopped ? "A pessoa parou o assistente." : "", steps: t.steps,
      pages: [...t.pages].slice(0, 20).map(([url, title]) => ({ url: clip(url, 2000), title: clip(title, 300) })),
      blocked_actions: t.refused.slice(0, 20), provider: clip(t.provider, 40), model: clip(t.model, 80),
      duration_seconds: Math.round(duration / 100) / 10,
    },
    error: failed ? { code: clip(error.code || "ASSISTENTE_PAROU", 60).toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
      what: clip(error.what || "O assistente parou.", 500), why: clip(error.why || request || "Sem detalhe.", 1000),
      fix: clip(error.fix || "Tente de novo.", 1000) } : null,
    duration_ms: duration,
    usage: { prompt_tokens: t.prompt, completion_tokens: t.completion },
  };
}

/** Send the execution; a failure only goes to the console (the conversation itself already finished). */
export async function recordExecution(settings, token, details) {
  if (settings.server !== "studio" || !details.trace) return null;
  try {
    return await recordRun(settings, token, executionBody(details));
  } catch (err) {
    console.warn("Execução não registrada no nexStudio:", err.error || err.message || err);
    return null;
  }
}
