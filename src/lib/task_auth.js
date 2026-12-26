// src/lib/task_auth.js - The nexStudio authorization of each scheduled task (`nxt_...`, nexStudio
// docs/acesso/EXTENSAO.md, "Tarefas programadas").
//
// The sign-in of the extension (`nxe_...`) lasts 1 hour idle and 12 hours at most, and lives only in the browser's
// memory. When the person approves a task, the extension trades its credential for an authorization of that task
// alone, valid until the task's last run (30 days at most, renewed after each run of a repeating task). It can only
// call the assistant in scheduled mode, renew and cancel itself. It is kept in chrome.storage.local with the task, so
// the task runs after the browser restarts. Sair, a change of access in nexID and cancelling the task revoke it.
import { LATE_LIMIT_MS } from "./schedule.js";

export const MAX_MS = 30 * 24 * 3600 * 1000;

/** Until when (ms) the task needs its authorization: its run plus the late margin, or 30 days when it repeats. */
export function neededUntil(task, now = Date.now()) {
  if (task.kind === "watch") return Math.min(task.until + LATE_LIMIT_MS, now + MAX_MS); // a watch: until it gives up
  return task.repeat === "none" ? task.next + LATE_LIMIT_MS : now + MAX_MS;
}

async function post(settings, path, token, body, fetchImpl) {
  const base = String(settings.studioUrl || "").replace(/\/+$/, "");
  let response;
  try {
    response = await fetchImpl(`${base}${path}`, { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body || {}) });
  } catch (err) {
    return { ok: false, status: 0, error: { what: "Não deu para falar com o nexStudio.", why: String(err.message || err),
      fix: "Confira a internet e tente de novo." } };
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return { ok: true, data };
  const erro = data.erro || {};
  return { ok: false, status: response.status, error: { what: erro.mensagem || `O nexStudio respondeu ${response.status}.`,
    fix: erro.correcao || "Abra o painel e clique em Entrar de novo." } };
}

/** Trade the extension credential for the task's authorization: {ok, grant: {token, expires}} or {ok:false, error}. */
export async function authorize(settings, credential, task, fetchImpl = fetch, now = Date.now()) {
  const answer = await post(settings, "/api/extensao/tarefas", credential,
    { task_id: task.id, until: neededUntil(task, now) / 1000 }, fetchImpl);
  if (!answer.ok) return answer;
  return { ok: true, grant: { token: answer.data.task_token, expires: answer.data.expires_at * 1000 } };
}

/** A repeating task ran: ask for more time. Returns the new expiry (ms) or null when the authorization is gone. */
export async function renew(settings, grant, until, fetchImpl = fetch) {
  const answer = await post(settings, "/api/extensao/tarefas/renovar", grant.token, { until: until / 1000 }, fetchImpl);
  return answer.ok ? answer.data.expires_at * 1000 : null;
}

/** The task ended or was cancelled: the authorization goes away (best effort). */
export async function cancel(settings, grant, fetchImpl = fetch) {
  if (grant && grant.token) await post(settings, "/api/extensao/tarefas/cancelar", grant.token, {}, fetchImpl);
}
