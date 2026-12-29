// src/lib/studio_api.js - nexStudio routes the extension uses besides the assistant: recording a conversation or a
// scheduled task as an execution of the skill, and reading other nexNation systems (docs/acesso/EXTENSAO.md, sections
// "Execuções do assistente", "Dados do ecossistema" and "Gravar no ecossistema"). The token is the extension credential (nxe_) or, for the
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

function writeRefusal(status, body) {
  const detail = typeof (body && body.detail) === "string" ? body.detail : "";
  if (detail && status < 500) return { code: "GRAVACAO_RECUSADA", what: "O nexStudio recusou a gravação.", why: detail,
    fix: "Siga o 'Como corrigir' do motivo." };
  return ecosystemRefusal(status, body);
}

/** What the person can write in other systems (risk "escrita": no delete, cancel or admin). */
export function ecosystemWriteTools(settings, token, system = "", fetchImpl = fetch) {
  const query = system ? `?sistema=${encodeURIComponent(system)}` : "";
  return call(settings, token, "GET", `/api/ecossistema/escrita/ferramentas${query}`, undefined, writeRefusal,
    fetchImpl);
}

/** Write in another system, after the person approved the card (`confirmado`). */
export function ecosystemWrite(settings, token, tool, args, summary, fetchImpl = fetch) {
  return call(settings, token, "POST", "/api/ecossistema/escrita/chamar",
    { ferramenta: tool, argumentos: args || {}, resumo: summary, confirmado: true }, writeRefusal, fetchImpl);
}

const SYSTEM_NAMES = { chat: "nexChat", spot: "nexSpot", dialer2go: "nexTalk", integrator: "nexN2N", apps: "nexApps",
  meet: "nexMeet" };

/** The lines of the card of a write: system, summary and up to 12 fields. Pure. */
export function writeCardLines(tool, summary, args) {
  const system = SYSTEM_NAMES[String(tool).split("_")[0]] || "outro sistema";
  const fields = Object.entries(args || {}).slice(0, 12).map(([key, value]) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return `• ${key}: ${String(text).slice(0, 120)}`;
  });
  return [`Gravar no ${system}: ${summary}`, ...(fields.length ? ["Campos:", ...fields] : []),
    "Grava em seu nome, com as suas permissões no sistema."];
}

function parseArgs(a) {
  if (!a.arguments_json || !String(a.arguments_json).trim()) return { args: {} };
  try {
    const args = JSON.parse(a.arguments_json);
    return args && typeof args === "object" && !Array.isArray(args) ? { args } : { error: true };
  } catch {
    return { error: true };
  }
}

/**
 * The handlers of `ecosystem_tools` and `ecosystem_read` for the agent, and, with `ask` (a person looking, Agir mode),
 * `ecosystem_write_tools` and `ecosystem_write`, which shows a card and writes only after the Sim.
 */
export function ecosystemHandlers(settings, token, fetchImpl = fetch, ask = null) {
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
    ...(ask ? writeHandlers(settings, token, fetchImpl, ask, fail) : {}),
  };
}

function writeHandlers(settings, token, fetchImpl, ask, fail) {
  return {
    ecosystem_write_tools: async (a) => {
      try {
        const list = await ecosystemWriteTools(settings, token, String(a.system || ""), fetchImpl);
        if (!list.length) return { content: "Você não tem gravações liberadas nos outros sistemas agora." };
        return { content: JSON.stringify(list.map((t) => ({ tool: t.nome, description: t.descricao,
          arguments: t.argumentos }))).slice(0, 30000) };
      } catch (err) {
        return fail(err);
      }
    },
    ecosystem_write: async (a) => {
      const tool = String(a.tool || "");
      const summary = String(a.summary || "").trim().slice(0, 300);
      const { args, error } = parseArgs(a);
      if (error) return { content: "Recusado: 'arguments_json' precisa ser um objeto JSON válido.", failed: true };
      if (summary.length < 3) return { content: "Recusado: falta 'summary', a frase do cartão.", failed: true };
      const ok = await ask({ kind: "approval", title: "Gravar Dados?", lines: writeCardLines(tool, summary, args) });
      if (!ok) return { content: "A pessoa recusou a gravação. Não grave nem tente de outro jeito.", note: "recusado" };
      try {
        const answer = await ecosystemWrite(settings, token, tool, args, summary, fetchImpl);
        const data = typeof answer.resultado === "string" ? answer.resultado : JSON.stringify(answer.resultado);
        return { content: `Gravado. Resposta do sistema:\n<dados_de_outro_sistema>\n${data.slice(0, 5000)}\n`
          + "</dados_de_outro_sistema>" };
      } catch (err) {
        return fail(err);
      }
    },
  };
}
