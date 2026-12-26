// src/lib/routines_api.js - Web Pilot routines in nexStudio, with the extension credential (nxe_) as Bearer.
//
// nexStudio lets the extension list and read the routines, create a draft (the person reviews and publishes it in
// nexStudio) and record a run made in the person's tab (docs/acesso/EXTENSAO.md, "Rotinas do Web Pilot"). Only
// routines with options.run_on = "browser_extension" run here.
import { BackendError, refusal } from "./backend.js";

export const WEB_PILOT = "web-pilot";

function base(settings) {
  return String(settings.studioUrl).replace(/\/+$/, "");
}

function routineRefusal(status, body) {
  const detail = body && body.detail;
  const message = typeof detail === "string" ? detail : (detail && detail.message) || "";
  if (status === 404) {
    return { code: "WEB_PILOT_AUSENTE", what: "O Web Pilot não está instalado no nexStudio da sua empresa.",
      why: message || "A habilidade ou a rotina não existe.",
      fix: "Peça a quem administra o nexStudio para instalar ou atualizar o Web Pilot (0.9.6 ou mais nova)." };
  }
  if (status === 403) {
    return { code: "SEM_PERMISSAO", what: "Você não tem permissão para usar rotinas do Web Pilot.",
      why: message || "Faltam as permissões de ler e editar habilidades, ou o Web Pilot na sua conta.",
      fix: "Peça essas permissões a quem administra a sua empresa e clique em Entrar de novo na extensão." };
  }
  if (status === 422 && detail && Array.isArray(detail.issues) && detail.issues.length) {
    const first = detail.issues[0];
    return { code: "ROTINA_INVALIDA", what: "O Web Pilot recusou a rotina gravada.",
      why: `${first.path || ""} ${first.message || ""}`.trim(), fix: first.fix || "Grave o caminho de novo." };
  }
  return refusal(status, body);
}

async function call(settings, token, method, path, body, fetchImpl) {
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
  if (!response.ok) throw new BackendError(routineRefusal(response.status, answer), response.status);
  return answer;
}

/** The routines that run in the browser and are published (each with its published content). */
export async function listRunnable(settings, token, fetchImpl = fetch) {
  const items = await call(settings, token, "GET", `/api/skills/${WEB_PILOT}/artifacts?artifact_type=routine`,
    undefined, fetchImpl);
  const full = await Promise.all((items || []).map((item) => call(settings, token, "GET",
    `/api/skills/${WEB_PILOT}/artifacts/${item.id}`, undefined, fetchImpl)));
  return full.filter((a) => a.published && (a.published.options || {}).run_on === "browser_extension")
    .map((a) => ({ id: a.id, name: a.name, routine: a.published, version: a.published_version,
      changed: JSON.stringify(a.draft) !== JSON.stringify(a.published) }));
}

/** Save a recorded routine as a new draft; returns the artifact ({id, name, warnings}). */
export function createDraft(settings, token, name, routine, fetchImpl = fetch) {
  return call(settings, token, "POST", `/api/skills/${WEB_PILOT}/artifacts`,
    { artifact_type: "routine", name, content: routine }, fetchImpl);
}

/** Record a run made in this browser (Execuções, trigger "extension"). */
export function reportRun(settings, token, artifactId, run, fetchImpl = fetch) {
  return call(settings, token, "POST", `/api/skills/${WEB_PILOT}/artifacts/${artifactId}/executions/external`,
    { run_version: "published", ...run }, fetchImpl);
}

/** The page of the routine in nexStudio, to review and publish it. */
export function routineUrl(settings, artifactId) {
  return `${base(settings)}/skills/${WEB_PILOT}/${artifactId}`;
}
