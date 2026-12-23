// src/lib/nexid.js - Sign in with the nexNation account (nexID, OpenID Connect) as a public client with PKCE.
//
// Authorization code + PKCE S256, `state` and `nonce`, `resource=urn:nexnation:estudio-ia` (the token is for
// nexStudio). The redirect is the extension's own address (https://<extension id>.chromiumapp.org/), caught by
// chrome.identity.launchWebAuthFlow. Tokens stay in chrome.storage.session (memory, gone when the browser closes) and
// are renewed with the refresh token 60 s before they expire. The access token is checked by nexStudio on every call;
// the ID token is read here only for the name and e-mail shown in the panel, after its `nonce` is compared.
export const RESOURCE = "urn:nexnation:estudio-ia";
export const SCOPE = "openid profile email";
const KEY = "nexid";
const RENEW_BEFORE_S = 60;

export class LoginError extends Error {
  constructor(what, why, fix) {
    super(what);
    this.error = { code: "LOGIN", what, why, fix };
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

/** Payload of a JWT, without checking the signature (display only; nexStudio checks the access token). */
export function claimsOf(jwt) {
  try {
    const part = String(jwt).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(Array.from(atob(part), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)
      .join(""));
    return JSON.parse(json);
  } catch {
    return {};
  }
}

export function authorizeUrl(endpoint, { clientId, redirectUri, state, nonce, challenge }) {
  const url = new URL(endpoint);
  const params = { response_type: "code", client_id: clientId, redirect_uri: redirectUri, scope: SCOPE, state, nonce,
    code_challenge: challenge, code_challenge_method: "S256", resource: RESOURCE };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

/** The session kept in memory: tokens, expiry and who signed in. */
export function sessionFrom(tokens, previous = {}, now = Date.now()) {
  const access = claimsOf(tokens.access_token);
  const id = tokens.id_token ? claimsOf(tokens.id_token) : {};
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || previous.refresh_token || "",
    id_token: tokens.id_token || previous.id_token || "",
    expires_at: now + 1000 * Number(tokens.expires_in || (access.exp ? access.exp - now / 1000 : 300)),
    name: id.name || previous.name || access.name || "",
    email: id.email || previous.email || access.email || "",
    tenant: access.tenant || previous.tenant || "",
  };
}

export class NexId {
  /** `settings` gives issuer and client id; `deps` lets tests replace fetch, identity and storage. */
  constructor(settings, deps = {}) {
    this.settings = settings;
    this.fetch = deps.fetch || ((...a) => fetch(...a));
    this.identity = deps.identity || (globalThis.chrome && chrome.identity);
    this.storage = deps.storage || (globalThis.chrome && chrome.storage.session);
    this.now = deps.now || (() => Date.now());
    this.renewing = null;
  }

  async discovery() {
    const issuer = String(this.settings.issuer).replace(/\/+$/, "");
    let response;
    try {
      response = await this.fetch(`${issuer}/.well-known/openid-configuration`);
    } catch (err) {
      throw new LoginError("Não deu para falar com o nexID.", String(err.message || err),
        "Confira a internet e o endereço do nexID nas configurações.");
    }
    if (!response.ok) {
      throw new LoginError("O nexID não respondeu à configuração.", `Resposta ${response.status} em ${issuer}.`,
        "Confira o endereço do nexID nas configurações.");
    }
    return response.json();
  }

  async session() {
    const stored = await this.storage.get(KEY);
    return stored[KEY] || null;
  }

  /** Open the nexID sign-in window and keep the tokens. Returns the session. */
  async login() {
    const config = await this.discovery();
    const redirectUri = this.identity.getRedirectURL();
    const state = randomText();
    const nonce = randomText();
    const verifier = randomText(48);
    const url = authorizeUrl(config.authorization_endpoint, { clientId: this.settings.clientId, redirectUri, state,
      nonce, challenge: await challengeOf(verifier) });
    let back;
    try {
      back = new URL(await this.identity.launchWebAuthFlow({ url, interactive: true }));
    } catch (err) {
      throw new LoginError("A entrada não foi concluída.", String(err.message || err),
        "Tente de novo. Se a janela do nexID mostrar um erro de cliente, o operador ainda precisa cadastrar a "
        + `extensão no nexID (cliente ${this.settings.clientId}, retorno ${redirectUri}).`);
    }
    const params = back.searchParams;
    if (params.get("error")) {
      throw new LoginError("O nexID recusou a entrada.", `${params.get("error")}: ${params.get("error_description")
        || ""}`.trim(), "Confira com o operador se a extensão está cadastrada no nexID.");
    }
    if (params.get("state") !== state || !params.get("code")) {
      throw new LoginError("A resposta do nexID não é desta entrada.", "O state não confere ou falta o código.",
        "Feche a janela e clique em Entrar de novo.");
    }
    const tokens = await this.token(config.token_endpoint, { grant_type: "authorization_code",
      code: params.get("code"), redirect_uri: redirectUri, code_verifier: verifier });
    if (!tokens.id_token || claimsOf(tokens.id_token).nonce !== nonce) {
      throw new LoginError("A resposta do nexID não é desta entrada.", "O nonce do ID token não confere.",
        "Clique em Entrar de novo.");
    }
    const session = sessionFrom(tokens, {}, this.now());
    await this.storage.set({ [KEY]: session });
    return session;
  }

  async token(endpoint, fields) {
    const body = new URLSearchParams({ ...fields, client_id: this.settings.clientId, resource: RESOURCE });
    const response = await this.fetch(endpoint, { method: "POST", body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      throw new LoginError("O nexID não entregou o acesso.", `${data.error || response.status}: ${
        data.error_description || ""}`.trim(), "Clique em Entrar de novo.");
    }
    return data;
  }

  /** A valid access token, renewed when it is about to expire; throws LoginError when a new sign-in is needed. */
  async accessToken() {
    const session = await this.session();
    if (!session) throw new LoginError("Você não entrou.", "Não há sessão da nexNation.", "Clique em Entrar.");
    if (session.expires_at - this.now() > RENEW_BEFORE_S * 1000) return session.access_token;
    if (!session.refresh_token) {
      await this.logout();
      throw new LoginError("A sua entrada venceu.", "Sem token de renovação.", "Clique em Entrar de novo.");
    }
    this.renewing = this.renewing || this.renew(session).finally(() => { this.renewing = null; });
    return (await this.renewing).access_token;
  }

  async renew(session) {
    try {
      const config = await this.discovery();
      const tokens = await this.token(config.token_endpoint, { grant_type: "refresh_token",
        refresh_token: session.refresh_token });
      const next = sessionFrom(tokens, session, this.now());
      await this.storage.set({ [KEY]: next });
      return next;
    } catch (err) {
      await this.logout();
      throw err instanceof LoginError ? err : new LoginError("A sua entrada venceu.", String(err), "Clique em Entrar.");
    }
  }

  async logout() {
    await this.storage.remove(KEY);
  }
}
