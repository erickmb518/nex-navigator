// src/lib/backend.js - The model call of each step: the plugin tool `browse_assist_turn` through nexStudio.
//
// nexStudio route: POST {base}/api/skills/assisted-browsing/tools/browse_assist_turn with the extension credential
// (`nxe_...`, docs/CONTRATO_ENTRADA.md) as Bearer; nexStudio adds the person's AI key (Minha Chave of the skill) and calls the plugin. The key never
// reaches the browser. In local mode the same route is answered by the plugin's test console (dev/console.py), with
// test keys sent in X-Console-Keys (kept only in session memory).
export const SKILL_ID = "assisted-browsing";
export const TOOL = "browse_assist_turn";

export class BackendError extends Error {
  constructor(error, status = 0) {
    super(error.what);
    this.error = error;
    this.status = status;
  }
}

/** Turn a refusal of nexStudio (C11 body, or a skills `detail`) into {code, what, why, fix}. */
export function refusal(status, body) {
  const erro = body && body.erro;
  const detail = body && body.detail;
  const code = (erro && erro.codigo) || (detail && typeof detail === "object" && detail.code) || "";
  const message = (erro && erro.mensagem) || (typeof detail === "string" ? detail : detail && detail.message) || "";
  if (status === 401) {
    return { code: code || "NAO_AUTENTICADO", what: "A sua entrada no nexStudio não vale mais.",
      why: message || "O nexStudio recusou o acesso.", fix: "Clique em Entrar de novo." };
  }
  if (status === 403) {
    return { code: code || "SEM_PERMISSAO", what: "Você não tem permissão para usar o assistente.",
      why: message || "Falta a permissão de executar habilidades no nexStudio.",
      fix: (erro && erro.correcao) || "Peça a quem administra a sua empresa a permissão Executar Habilidades e a "
        + "habilidade Navegação Auxiliada ligada." };
  }
  if (status === 404) {
    return { code: code || "NAO_INSTALADA", what: "A Navegação Auxiliada não está pronta no nexStudio da sua empresa.",
      why: message || "A habilidade não está instalada ou está numa versão sem o assistente.",
      fix: "Peça a quem administra o nexStudio para instalar ou atualizar a habilidade Navegação Auxiliada." };
  }
  if (status === 428 || code === "USER_SECRET_MISSING") {
    return { code: code || "CHAVE_AUSENTE", what: "Falta a sua chave de IA no nexStudio.", why: message,
      fix: "No nexStudio, abra Habilidades > Navegação Auxiliada > Minha Chave e cadastre a chave do fornecedor." };
  }
  return { code: code || `HTTP_${status}`, what: "O nexStudio não conseguiu falar com o assistente.",
    why: message || `Resposta ${status}.`, fix: "Tente de novo em alguns minutos." };
}

/**
 * Call the tool. `auth.token()` gives the extension credential (nexStudio mode); `auth.keys` the test keys (local).
 * Returns the plugin's answer ({ok, ...}); throws BackendError when nexStudio refuses or is unreachable.
 */
export async function callTurn(settings, args, auth, fetchImpl = fetch) {
  const local = settings.server === "local";
  const base = String(local ? settings.consoleUrl : settings.studioUrl).replace(/\/+$/, "");
  const headers = { "Content-Type": "application/json" };
  if (local) {
    const keys = Object.fromEntries(Object.entries(auth.keys || {}).filter(([, v]) => v));
    headers["X-Console-Keys"] = JSON.stringify(keys);
  } else {
    headers.Authorization = `Bearer ${await auth.token()}`;
  }
  let response;
  try {
    response = await fetchImpl(`${base}/api/skills/${SKILL_ID}/tools/${TOOL}`,
      { method: "POST", headers, body: JSON.stringify({ arguments: args }) });
  } catch (err) {
    throw new BackendError({ code: "SEM_CONEXAO", what: `Não deu para falar com ${base}.`,
      why: String(err.message || err),
      fix: local ? "Confira se o console local está rodando (bash dev/rodar_local.sh no plugin)."
        : "Confira a sua internet e o endereço do nexStudio nas configurações." });
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new BackendError(refusal(response.status, body), response.status);
  return (body && body.result) || { ok: false, error: { what: "Resposta vazia do assistente." } };
}
