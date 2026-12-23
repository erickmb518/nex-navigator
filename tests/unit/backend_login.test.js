import assert from "node:assert/strict";
import { test } from "node:test";
import { BackendError, callTurn } from "../../src/lib/backend.js";
import { StudioLogin, challengeOf, signInUrl } from "../../src/lib/studio_login.js";

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

test("nexStudio mode sends the Bearer and never a key", async () => {
  let sent;
  const fetchImpl = async (url, init) => { sent = { url, init }; return json(200, { tool: "x", result: { ok: true } }); };
  const settings = { server: "studio", studioUrl: "https://estudio.test/" };
  const result = await callTurn(settings, { messages: [] }, { token: async () => "tok", keys: { K: "segredo" } },
    fetchImpl);
  assert.deepEqual(result, { ok: true });
  assert.equal(sent.url, "https://estudio.test/api/skills/assisted-browsing/tools/browse_assist_turn");
  assert.equal(sent.init.headers.Authorization, "Bearer tok");
  assert.ok(!JSON.stringify(sent.init).includes("segredo"));
  assert.deepEqual(JSON.parse(sent.init.body), { arguments: { messages: [] } });
});

test("local mode sends test keys to the console and no Bearer", async () => {
  let sent;
  const fetchImpl = async (url, init) => { sent = { url, init }; return json(200, { result: { ok: true } }); };
  await callTurn({ server: "local", consoleUrl: "http://127.0.0.1:8792" }, {}, { keys: { GOOGLE_API_KEY: "k", X: "" } },
    fetchImpl);
  assert.equal(sent.init.headers["X-Console-Keys"], '{"GOOGLE_API_KEY":"k"}');
  assert.equal(sent.init.headers.Authorization, undefined);
});

test("refusals become what/why/fix", async () => {
  const cases = [
    [401, { erro: { codigo: "TOKEN_INVALIDO", mensagem: "expirado" } }, "TOKEN_INVALIDO", /Entrar/],
    [403, { erro: { codigo: "SEM_PERMISSAO", mensagem: "x", correcao: "Peça a permissão." } }, "SEM_PERMISSAO", /Peça/],
    [404, { detail: "Habilidade não instalada. Como corrigir: instale." }, "NAO_INSTALADA", /instalar ou atualizar/],
  ];
  for (const [status, body, code, fix] of cases) {
    const error = await callTurn({ server: "studio", studioUrl: "https://e" }, {}, { token: async () => "t" },
      async () => json(status, body)).catch((e) => e);
    assert.ok(error instanceof BackendError);
    assert.equal(error.error.code, code);
    assert.match(error.error.fix, fix);
  }
  const offline = await callTurn({ server: "local", consoleUrl: "http://x" }, {}, {},
    async () => { throw new Error("recusado"); }).catch((e) => e);
  assert.equal(offline.error.code, "SEM_CONEXAO");
});

test("PKCE S256 matches RFC 7636 and the sign-in URL points to nexStudio", async () => {
  assert.equal(await challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  const url = new URL(signInUrl("https://estudio.test", { redirectUri: "https://abc.chromiumapp.org/", state: "s",
    challenge: "c" }));
  assert.equal(url.origin + url.pathname, "https://estudio.test/api/extensao/entrar");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), "https://abc.chromiumapp.org/");
});

function memoryStorage() {
  const data = {};
  return { data, get: async (k) => ({ [k]: data[k] }), set: async (o) => Object.assign(data, o),
    remove: async (k) => { delete data[k]; } };
}

function fakeStudio({ info = { contract: 1 } } = {}) {
  const posts = [];
  let lastChallenge = "";
  const fetchImpl = async (url, init = {}) => {
    if (url.endsWith("/api/extensao/info")) return info ? json(200, info) : json(404, {});
    if (url.endsWith("/api/extensao/sair")) { posts.push({ sair: init.headers.Authorization }); return json(200, {}); }
    const body = JSON.parse(init.body);
    posts.push(body);
    if (body.grant_type === "authorization_code") {
      assert.equal(await challengeOf(body.code_verifier), lastChallenge);
    }
    if (body.refresh_token === "velho") return json(400, { erro: { codigo: "RENOVACAO_INVALIDA", mensagem: "x" } });
    return json(200, { access_token: `nxe_${posts.length}`, token_type: "Bearer", expires_in: 300,
      refresh_token: `r${posts.length}`, person: { name: "Ana", email: "ana@x.test", tenant: "cbr" } });
  };
  const identity = {
    getRedirectURL: () => "https://abc.chromiumapp.org/",
    launchWebAuthFlow: async ({ url }) => {
      const params = new URL(url).searchParams;
      lastChallenge = params.get("code_challenge");
      return `https://abc.chromiumapp.org/?code=c1&state=${params.get("state")}`;
    },
  };
  return { posts, fetchImpl, identity };
}

test("sign-in through nexStudio: PKCE, state, credential kept and renewed, sign-out revokes", async () => {
  const studio = fakeStudio();
  const storage = memoryStorage();
  let now = 1_000_000;
  const login = new StudioLogin({ studioUrl: "https://estudio.test/" }, { fetch: studio.fetchImpl,
    identity: studio.identity, storage, now: () => now });
  const session = await login.login();
  assert.deepEqual([session.name, session.tenant, session.access_token], ["Ana", "cbr", "nxe_1"]);
  assert.equal(studio.posts[0].redirect_uri, "https://abc.chromiumapp.org/");
  assert.equal(await login.accessToken(), "nxe_1");
  now += 250_000;
  assert.equal(await login.accessToken(), "nxe_2");
  assert.deepEqual(studio.posts[1], { grant_type: "refresh_token", refresh_token: "r1" });
  await login.logout();
  assert.deepEqual(studio.posts[2], { sair: "Bearer nxe_2" });
  assert.equal(await login.session(), null);
});

test("sign-in refusals are actionable", async () => {
  const missing = new StudioLogin({ studioUrl: "https://e" }, { ...fakeStudio({ info: null }), fetch:
    fakeStudio({ info: null }).fetchImpl, storage: memoryStorage() });
  await assert.rejects(missing.login(), (e) => e.error.code === "ENTRADA_INDISPONIVEL");
  const guarded = new StudioLogin({ studioUrl: "https://e" }, { storage: memoryStorage(), fetch: async () =>
    json(403, { erro: { codigo: "SEM_PERMISSAO" }, detail: "Esta rota não declara a permissão que exige." }) });
  await assert.rejects(guarded.login(), (e) => e.error.code === "ENTRADA_INDISPONIVEL" && /403/.test(e.error.why));
  const old = new StudioLogin({ studioUrl: "https://e" }, { fetch: fakeStudio({ info: { contract: 9 } }).fetchImpl,
    storage: memoryStorage() });
  await assert.rejects(old.login(), (e) => e.error.code === "CONTRATO_DIFERENTE");
  const studio = fakeStudio();
  const forged = new StudioLogin({ studioUrl: "https://e" }, { fetch: studio.fetchImpl, storage: memoryStorage(),
    identity: { ...studio.identity, launchWebAuthFlow: async () => "https://abc.chromiumapp.org/?code=c&state=outro" } });
  await assert.rejects(forged.login(), /não é desta entrada/);
  const denied = new StudioLogin({ studioUrl: "https://e" }, { fetch: studio.fetchImpl, storage: memoryStorage(),
    identity: { ...studio.identity, launchWebAuthFlow: async () => "https://abc.chromiumapp.org/?error=access_denied" } });
  await assert.rejects(denied.login(), (e) => /Permitir/.test(e.error.fix));
  const storage = memoryStorage();
  storage.data.studioLogin = { access_token: "a", refresh_token: "velho", expires_at: 0 };
  const expired = new StudioLogin({ studioUrl: "https://e" }, { fetch: studio.fetchImpl, storage });
  await assert.rejects(expired.accessToken(), (e) => e.error.code === "RENOVACAO_INVALIDA");
  assert.equal(storage.data.studioLogin, undefined);
});
