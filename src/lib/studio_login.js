// src/lib/studio_login.js - Sign in through nexStudio (contract in docs/CONTRATO_ENTRADA.md).
//
// The extension never talks to nexID. The Entrar button opens {nexStudio}/api/extensao/entrar in a small sign-in
// window of the extension (login_window.js, same contract as chrome.identity.launchWebAuthFlow); the person signs in
// there with the nexStudio login she already has (nexID), confirms, and nexStudio sends back a one-time code. The code
// is exchanged, with the PKCE verifier, for a credential of nexStudio that only works for the assistant (`nxe_...`, short-lived, revocable). It stays in
// chrome.storage.session (memory) and is renewed with its renewal code before it expires.
import { popupIdentity } from "./login_window.js";

export const CONTRACT = 1;
const KEY = "studioLogin";
const RENEW_BEFORE_S = 60;

export class LoginError extends Error {
  constructor(what, why, fix, code = "LOGIN") {
    super(what);
    this.error = { code, what, why, fix };
  }
}

export function base64url(bytes) {
  let text = "";
  for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomText(size = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

export async function challengeOf(verifier) {
  return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

export function signInUrl(studio, { redirectUri, state, challenge }) {
  const url = new URL(`${studio}/api/extensao/entrar`);
  const params = { redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: "S256",
    client: "nex-navigator" };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

/** The session kept in memory: credential, renewal code, expiry and who signed in. */
export function sessionFrom(answer, previous = {}, now = Date.now()) {
  const who = answer.person || {};
  return {
    access_token: answer.access_token,
    refresh_token: answer.refresh_token || previous.refresh_token || "",
    expires_at: now + 1000 * Number(answer.expires_in || 300),
    name: who.name || previous.name || "",
    email: who.email || previous.email || "",
    tenant: who.tenant || previous.tenant || "",
  };
}

export class StudioLogin {
  /** `settings.studioUrl` is the nexStudio address; `deps` lets tests replace fetch, identity, storage and clock. */
  constructor(settings, deps = {}) {
    this.studio = String(settings.studioUrl || "").replace(/\/+$/, "");
    this.fetch = deps.fetch || ((...a) => fetch(...a));
    this.identity = deps.identity || (globalThis.chrome && popupIdentity(chrome));
    this.storage = deps.storage || (globalThis.chrome && chrome.storage.session);
    this.now = deps.now || (() => Date.now());
    this.renewing = null;
  }

  async session() {
    const stored = await this.storage.get(KEY);
    return stored[KEY] || null;
  }

  /** Is the nexStudio ready for the extension? Fails with an actionable error when it is not. */
  async checkStudio() {
    let response;
    try {
      response = await this.fetch(`${this.studio}/api/extensao/info`);
    } catch (err) {
      throw new LoginError(`Não deu para falar com o nexStudio em ${this.studio}.`, String(err.message || err),
        "Confira a internet e o endereço do nexStudio nas configurações.", "SEM_CONEXAO");
    }
    const info = await response.json().catch(() => ({}));
    // A nexStudio without these routes refuses them (403 for an undeclared route, or 404): no `contract` in the answer.
    if (!response.ok || info.contract === undefined) {
      throw new LoginError("Este nexStudio ainda não aceita a entrada da extensão.",
        `${this.studio}/api/extensao/info respondeu ${response.status}: a entrada da extensão ainda não foi publicada.`,
        "Peça a quem cuida do nexStudio a entrada da extensão (docs/PEDIDO_PLATAFORMA.md). Enquanto isso, teste "
        + "com o Console Local nas configurações.", "ENTRADA_INDISPONIVEL");
    }
    if (Number(info.contract) !== CONTRACT) {
      throw new LoginError("Esta extensão não conversa com a versão do nexStudio.",
        `O nexStudio usa o contrato de entrada ${info.contract}; a extensão usa ${CONTRACT}.`,
        "Atualize a extensão ou fale com quem cuida do nexStudio.", "CONTRATO_DIFERENTE");
    }
  }

  /** Open the nexStudio sign-in window and keep the credential. Returns the session. */
  async login() {
    await this.checkStudio();
    const redirectUri = this.identity.getRedirectURL();
    const state = randomText();
    const verifier = randomText(48);
    const url = signInUrl(this.studio, { redirectUri, state, challenge: await challengeOf(verifier) });
    let back;
    try {
      back = new URL(await this.identity.launchWebAuthFlow({ url, interactive: true }));
    } catch (err) {
      throw new LoginError("A entrada não foi concluída.", String(err.message || err),
        "Tente de novo. Se a janela fechou sozinha, confira se este navegador está liberado no nexStudio "
        + `(endereço de retorno ${redirectUri}).`);
    }
    const params = back.searchParams;
    if (params.get("error")) {
      throw new LoginError("O nexStudio não liberou a extensão.",
        `${params.get("error")}: ${params.get("error_description") || ""}`.trim(),
        params.get("error") === "access_denied" ? "Clique em Entrar de novo e escolha Permitir."
          : "Fale com quem cuida do nexStudio.");
    }
    if (params.get("state") !== state || !params.get("code")) {
      throw new LoginError("A resposta do nexStudio não é desta entrada.", "O state não confere ou falta o código.",
        "Feche a janela e clique em Entrar de novo.");
    }
    const answer = await this.token({ grant_type: "authorization_code", code: params.get("code"),
      code_verifier: verifier, redirect_uri: redirectUri });
    const session = sessionFrom(answer, {}, this.now());
    await this.storage.set({ [KEY]: session });
    return session;
  }

  async token(fields) {
    let response;
    try {
      response = await this.fetch(`${this.studio}/api/extensao/token`, { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) });
    } catch (err) {
      throw new LoginError("Não deu para falar com o nexStudio.", String(err.message || err),
        "Confira a internet e tente de novo.", "SEM_CONEXAO");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      const erro = data.erro || {};
      throw new LoginError("O nexStudio não entregou o acesso.", `${erro.codigo || response.status}: ${
        erro.mensagem || data.detail || ""}`.trim(), "Clique em Entrar de novo.", erro.codigo || "LOGIN");
    }
    return data;
  }

  /** A valid credential, renewed when it is about to expire; throws LoginError when a new sign-in is needed. */
  async accessToken() {
    const session = await this.session();
    if (!session) throw new LoginError("Você não entrou.", "Não há sessão do nexStudio.", "Clique em Entrar.");
    if (session.expires_at - this.now() > RENEW_BEFORE_S * 1000) return session.access_token;
    if (!session.refresh_token) {
      await this.forget();
      throw new LoginError("A sua entrada venceu.", "Sem código de renovação.", "Clique em Entrar de novo.");
    }
    this.renewing = this.renewing || this.renew(session).finally(() => { this.renewing = null; });
    return (await this.renewing).access_token;
  }

  async renew(session) {
    try {
      const answer = await this.token({ grant_type: "refresh_token", refresh_token: session.refresh_token });
      const next = sessionFrom(answer, session, this.now());
      await this.storage.set({ [KEY]: next });
      return next;
    } catch (err) {
      await this.forget();
      throw err instanceof LoginError ? err : new LoginError("A sua entrada venceu.", String(err), "Clique em Entrar.");
    }
  }

  async forget() {
    await this.storage.remove(KEY);
  }

  /** Sign out: nexStudio revokes the credential (best effort), then it is forgotten here. */
  async logout() {
    const session = await this.session();
    if (session) {
      await this.fetch(`${this.studio}/api/extensao/sair`, { method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` } }).catch(() => {});
    }
    await this.forget();
  }
}
