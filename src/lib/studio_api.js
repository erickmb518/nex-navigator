// src/lib/studio_api.js - nexStudio routes the extension uses besides the assistant: recording a conversation or a
// scheduled task as an execution of the skill, and reading other nexNation systems (docs/acesso/EXTENSAO.md, sections
// "Execuções do assistente" and "Dados do ecossistema"). The token is the extension credential (nxe_) or, for the
// record of a scheduled task, its own authorization (nxt_).
import { BackendError, refusal, SKILL_ID } from "./backend.js";

function base(settings) {
  return String(settings.studioUrl).replace(/\/+$/, "");
}

function ecosystemRefusal(status, body) {
  const detail = typeof (body && body.detail) === "string" ? body.detail : "";
  if (status === 403 && detail) return { code: "SO_CONSULTA", what: "O nexStudio recusou a consulta.", why: detail,
    fix: "A extensão só consulta outros sistemas; faça a mudança pelo próprio sistema." };
  if (status === 404 && detail) return { code: "CONSULTA_AUSENTE", what: "Essa consulta não existe para a sua empresa.",
    why: detail, fix: "Veja os nomes com ecosystem_tools." };
  if (status >= 500 && detail) return { code: "OUTRO_SISTEMA", what: "O outro sistema não respondeu.", why: detail,
    fix: "Tente de novo em alguns minutos." };
  return refusal(status, body);
}

async function call(settings, token, method, path, body, refuse = refusal, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(`${base(settings)}${path}`, { method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    throw new BackendError({ code: "SEM_CONEXAO", what: `Não deu para falar com ${base(settings)}.`,
      why: String(err.message || err), fix: "Confira a sua internet e o endereço do nexStudio nas configurações." });
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(refuse(response.status, answer), response.status);
  return answer;
}

/** Record a finished conversation turn or scheduled task (body from run_log.js). */
export function recordRun(settings, token, body, fetchImpl = fetch) {
  return call(settings, token, "POST", `/api/skills/${SKILL_ID}/executions/external`, body, refusal, fetchImpl);
}

/** The read-only queries of other systems the person's company reaches. */
export function ecosystemTools(settings, token, system = "", fetchImpl = fetch) {
  const query = system ? `?sistema=${encodeURIComponent(system)}` : "";
  return call(settings, token, "GET", `/api/ecossistema/leitura/ferramentas${query}`, undefined, ecosystemRefusal,
    fetchImpl);
}

/** Run one read-only query of another system. */
export function ecosystemRead(settings, token, tool, args, fetchImpl = fetch) {
  return call(settings, token, "POST", "/api/ecossistema/leitura/chamar", { ferramenta: tool, argumentos: args || {} },
    ecosystemRefusal, fetchImpl);
}

/** The handlers of `ecosystem_tools` and `ecosystem_read` for the agent. */
export function ecosystemHandlers(settings, token, fetchImpl = fetch) {
  const fail = (err) => ({ content: `Falhou: ${err.error ? [err.error.what, err.error.why, err.error.fix].filter(Boolean)
    .join(" ") : err.message}`, failed: true });
  return {
    ecosystem_tools: async (a) => {
      try {
        const list = await ecosystemTools(settings, token, String(a.system || ""), fetchImpl);
        if (!list.length) return { content: "A empresa não alcança consultas de outros sistemas agora." };
        return { content: JSON.stringify(list.map((t) => ({ tool: t.nome, description: t.descricao,
          arguments: t.argumentos }))).slice(0, 30000) };
      } catch (err) {
        return fail(err);
      }
    },
    ecosystem_read: async (a) => {
      let args = a.arguments && typeof a.arguments === "object" ? a.arguments : {};
      if (a.arguments_json && String(a.arguments_json).trim()) {
        try {
          args = JSON.parse(a.arguments_json);
        } catch {
          return { content: "Recusado: 'arguments_json' não é um JSON válido. Mande um objeto, como {\"id\": 7}.",
            failed: true };
        }
      }
      try {
        const answer = await ecosystemRead(settings, token, String(a.tool || ""), args, fetchImpl);
        const data = typeof answer.resultado === "string" ? answer.resultado : JSON.stringify(answer.resultado);
        return { content: `<dados_de_outro_sistema>\n${data}\n</dados_de_outro_sistema>`
          + (answer.cortado ? "\n(resposta cortada em 20 mil caracteres)" : "") };
      } catch (err) {
        return fail(err);
      }
    },
  };
}
