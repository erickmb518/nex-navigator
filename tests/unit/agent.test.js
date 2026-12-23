import assert from "node:assert/strict";
import { test } from "node:test";
import { Agent, STUCK_AFTER, pageView, splitParts } from "../../src/lib/agent.js";

const PAGE = { url: "https://loja.test/", title: "Loja", lines: ["# Loja", '[1] button "Comprar"', '[2] link "Ajuda"'] };

function fakeBrowser(element = { tag: "button", name: "Comprar" }) {
  const log = [];
  return {
    log,
    snapshot: async () => PAGE,
    describe: async () => element,
    act: async (name, args) => { log.push([name, args]); return { ok: true, message: "ok" }; },
    navigate: async (url) => log.push(["navigate", url]),
    back: async () => log.push(["back"]),
    wait: async () => {},
    overlay: async () => {},
  };
}

function scripted(replies) {
  const seen = [];
  return {
    seen,
    turn: async (args) => {
      seen.push(JSON.parse(JSON.stringify(args)));
      const next = replies.shift();
      return typeof next === "function" ? next(args) : next;
    },
  };
}

const call = (name, args = {}, id = name) => ({ ok: true, text: "", tool_calls: [{ id, name, args }], raw: [{ id }] });

function agent(backend, browser, approvals = []) {
  const events = [];
  const asked = [];
  const a = new Agent({ browser, backend, onEvent: (e) => events.push(e),
    approve: async (req) => { asked.push(req); return approvals.shift() ?? false; } });
  return { a, events, asked };
}

test("splitParts cuts between lines and pageView picks the part", () => {
  const parts = splitParts(["a".repeat(8), "b".repeat(8), "c"], 10);
  assert.deepEqual(parts, ["aaaaaaaa", "bbbbbbbb", "c"]);
  assert.deepEqual(splitParts(["aaa", "bbb", "c"], 9), ["aaa\nbbb", "c"]);
  assert.equal(pageView({ url: "u", title: "t", lines: ["x"] }).parts, 1);
});

test("a sensitive click waits for approval, runs when approved, and the turn ends on reply", async () => {
  const browser = fakeBrowser();
  const backend = scripted([call("click", { ref: 1 }), call("reply", { answer: "Comprado." })]);
  const { a, events, asked } = agent(backend, browser, [true]);
  await a.send("compre", { mode: "act", provider: "gemini", model: "" });
  assert.deepEqual(browser.log, [["click", { ref: 1 }]]);
  assert.equal(asked.length, 1);
  assert.match(asked[0].reason, /comprar/);
  assert.deepEqual(events.at(-1), { type: "answer", text: "Comprado." });
  // the first request carries the page; the second carries the assistant raw turn and the fresh page
  assert.equal(backend.seen[0].messages[0].page.title, "Loja");
  assert.deepEqual(backend.seen[1].messages[1].raw, [{ id: "click" }]);
  assert.ok(backend.seen[1].messages[2].results[0].page);
  // the conversation ends valid: user, assistant, tool, assistant(reply), tool
  assert.deepEqual(a.messages.map((m) => m.role), ["user", "assistant", "tool", "assistant", "tool"]);
});

test("a refused action is not run and the refusal goes back to the model", async () => {
  const browser = fakeBrowser();
  const backend = scripted([call("click", { ref: 1 }), call("reply", { answer: "Ok, não comprei." })]);
  const { a } = agent(backend, browser, [false]);
  await a.send("compre", { mode: "act", provider: "gemini" });
  assert.deepEqual(browser.log, []);
  assert.match(backend.seen[1].messages[2].results[0].content, /Recusado pela pessoa/);
});

test("ask mode refuses actions; plain links are not asked", async () => {
  const browser = fakeBrowser({ tag: "a", href: "/ajuda", name: "Ajuda" });
  const backend = scripted([call("click", { ref: 2 }), call("reply", { answer: "x" })]);
  const { a, asked } = agent(backend, browser);
  await a.send("abra ajuda", { mode: "ask", provider: "gemini" });
  assert.deepEqual(browser.log, []);
  assert.match(backend.seen[1].messages[2].results[0].content, /modo Perguntar/);
  const act = agent(scripted([call("click", { ref: 2 }), call("reply", { answer: "x" })]), browser);
  await act.a.send("abra ajuda", { mode: "act", provider: "gemini" });
  assert.equal(act.asked.length, 0);
  assert.deepEqual(browser.log, [["click", { ref: 2 }]]);
});

test("a backend error undoes the turn so the next one starts clean", async () => {
  const backend = scripted([{ ok: false, error: { code: "MODEL_KEY_MISSING", what: "Falta a chave." } }]);
  const { a, events } = agent(backend, fakeBrowser());
  await a.send("oi", { mode: "ask", provider: "gemini" });
  assert.equal(a.messages.length, 0);
  assert.equal(events.at(-1).error.code, "MODEL_KEY_MISSING");
  assert.equal(a.running, false);
});

test("navigate only accepts http(s); find_text searches the last reading", async () => {
  const browser = fakeBrowser();
  const backend = scripted([call("navigate", { url: "file:///etc/passwd" }), call("find_text", { query: "ajuda" }),
    call("reply", { answer: "x" })]);
  const { a } = agent(backend, browser);
  await a.send("vá", { mode: "ask", provider: "gemini" });
  assert.match(backend.seen[1].messages[2].results[0].content, /só endereços http/);
  assert.match(backend.seen[2].messages[4].results[0].content, /link "Ajuda"/);
});

test("stop ends after the current step and ten failures in a row end the turn", async () => {
  const browser = fakeBrowser();
  const backend = scripted([(args) => { a.stop(); return call("scroll", { direction: "down" }); }]);
  const { a, events } = agent(backend, browser);
  await a.send("role", { mode: "act", provider: "gemini" });
  assert.equal(events.at(-1).type, "stopped");

  const failing = { ...fakeBrowser(), act: async () => ({ ok: false, message: "não deu" }) };
  const many = scripted(Array.from({ length: STUCK_AFTER }, () => call("scroll", { direction: "down" })));
  const stuck = agent(many, failing);
  await stuck.a.send("role", { mode: "act", provider: "gemini" });
  assert.match(stuck.events.at(-1).error.what, /dez ações/);
});
