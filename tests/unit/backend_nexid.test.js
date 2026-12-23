import assert from "node:assert/strict";
import { test } from "node:test";
import { BackendError, callTurn } from "../../src/lib/backend.js";
import { NexId, RESOURCE, authorizeUrl, challengeOf, claimsOf } from "../../src/lib/nexid.js";

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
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

test("PKCE S256 matches RFC 7636 and the authorize URL asks for nexStudio", async () => {
  assert.equal(await challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  const url = new URL(authorizeUrl("https://id.test/authorize", { clientId: "nex-navigator",
    redirectUri: "https://abc.chromiumapp.org/", state: "s", nonce: "n", challenge: "c" }));
  assert.equal(url.searchParams.get("resource"), RESOURCE);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(claimsOf(jwt({ name: "Ana Júlia" })).name, "Ana Júlia");
});

function memoryStorage() {
  const data = {};
  return { data, get: async (k) => ({ [k]: data[k] }), set: async (o) => Object.assign(data, o),
    remove: async (k) => { delete data[k]; } };
}

test("login checks state and nonce, keeps the session, renews before expiry", async () => {
  const storage = memoryStorage();
  let now = 1_000_000;
  const posts = [];
  const fetchImpl = async (url, init) => {
    if (url.endsWith("/.well-known/openid-configuration")) {
      return json(200, { authorization_endpoint: "https://id.test/authorize", token_endpoint: "https://id.test/token" });
    }
    const body = Object.fromEntries(init.body);
    posts.push(body);
    const nonce = body.grant_type === "authorization_code" ? lastNonce : undefined;
    return json(200, { access_token: jwt({ tenant: "cbr", n: posts.length }), expires_in: 300,
      refresh_token: `r${posts.length}`, id_token: jwt({ nonce, name: "Ana", email: "ana@x.test" }) });
  };
  let lastNonce = "";
  const identity = {
    getRedirectURL: () => "https://abc.chromiumapp.org/",
    launchWebAuthFlow: async ({ url }) => {
      const params = new URL(url).searchParams;
      lastNonce = params.get("nonce");
      return `https://abc.chromiumapp.org/?code=c1&state=${params.get("state")}`;
    },
  };
  const id = new NexId({ issuer: "https://id.test", clientId: "nex-navigator" }, { fetch: fetchImpl, identity,
    storage, now: () => now });
  const session = await id.login();
  assert.equal(session.name, "Ana");
  assert.equal(session.tenant, "cbr");
  assert.equal(posts[0].code_verifier.length > 40, true);
  assert.equal(posts[0].resource, RESOURCE);
  const first = await id.accessToken();
  now += 250_000; // within 60 s of expiry: renews with the refresh token
  const second = await id.accessToken();
  assert.notEqual(first, second);
  assert.equal(posts[1].grant_type, "refresh_token");
  assert.equal(posts[1].refresh_token, "r1");

  const forged = new NexId({ issuer: "https://id.test", clientId: "x" }, { fetch: fetchImpl, storage: memoryStorage(),
    identity: { ...identity, launchWebAuthFlow: async () => "https://abc.chromiumapp.org/?code=c&state=outro" } });
  await assert.rejects(forged.login(), /não é desta entrada/);
});
