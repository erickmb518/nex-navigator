import assert from "node:assert/strict";
import { test } from "node:test";
import { authorize, cancel, MAX_MS, neededUntil, renew } from "../../src/lib/task_auth.js";
import { LATE_LIMIT_MS } from "../../src/lib/schedule.js";
import { ForegroundBrowser } from "../../src/lib/foreground.js";
import { TabBrowser } from "../../src/lib/browser.js";

const SETTINGS = { studioUrl: "https://studio.test/" };

function fakeFetch(answers) {
  const seen = [];
  return {
    seen,
    fetch: async (url, init) => {
      seen.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) });
      const [status, body] = answers.shift();
      return { ok: status < 300, status, json: async () => body };
    },
  };
}

test("a task needs its authorization until its run, or 30 days when it repeats", () => {
  assert.equal(neededUntil({ repeat: "none", next: 1000 }, 0), 1000 + LATE_LIMIT_MS);
  assert.equal(neededUntil({ repeat: "daily", next: 1000 }, 5), 5 + MAX_MS);
});

test("authorize trades the extension credential for the task's own", async () => {
  const f = fakeFetch([[200, { task_token: "nxt_abc", expires_at: 2000 }]]);
  const answer = await authorize(SETTINGS, "nxe_x", { id: "a1b2c3d4", repeat: "none", next: 1000 }, f.fetch);
  assert.deepEqual(answer, { ok: true, grant: { token: "nxt_abc", expires: 2000000 } });
  assert.equal(f.seen[0].url, "https://studio.test/api/extensao/tarefas");
  assert.equal(f.seen[0].auth, "Bearer nxe_x");
  assert.equal(f.seen[0].body.task_id, "a1b2c3d4");
  const refused = fakeFetch([[409, { erro: { mensagem: "Tarefas demais.", correcao: "Cancele alguma." } }]]);
  const no = await authorize(SETTINGS, "nxe_x", { id: "a1b2c3d4", repeat: "daily", next: 1 }, refused.fetch);
  assert.equal(no.ok, false);
  assert.deepEqual(no.error, { what: "Tarefas demais.", fix: "Cancele alguma." });
});

test("renew answers the new expiry or null, and cancel uses the task's own authorization", async () => {
  const f = fakeFetch([[200, { expires_at: 3000 }], [401, {}], [200, { ok: true }]]);
  assert.equal(await renew(SETTINGS, { token: "nxt_a" }, 9000, f.fetch), 3000000);
  assert.equal(await renew(SETTINGS, { token: "nxt_a" }, 9000, f.fetch), null);
  await cancel(SETTINGS, { token: "nxt_a" }, f.fetch);
  assert.equal(f.seen[2].url, "https://studio.test/api/extensao/tarefas/cancelar");
  assert.equal(f.seen[2].auth, "Bearer nxt_a");
  await cancel(SETTINGS, null, f.fetch); // nothing to give back
  assert.equal(f.seen.length, 3);
});

test("the task's tab comes to the front only when a write fails, and the person's tab comes back", async () => {
  const calls = [];
  const api = {
    tabs: {
      get: async (id) => ({ id, windowId: 1 }),
      query: async () => [{ id: 50 }],
      update: async (id, props) => calls.push(["tab", id, props.active]),
    },
    windows: {
      getLastFocused: async () => ({ id: 2 }),
      update: async (id) => calls.push(["window", id]),
    },
  };
  const results = [{ ok: true }, { ok: false, message: "o texto não apareceu" }, { ok: true }, { ok: false }];
  const original = TabBrowser.prototype.act;
  TabBrowser.prototype.act = async () => results.shift();
  try {
    const browser = new ForegroundBrowser(7, api);
    assert.deepEqual(await browser.act("scroll", {}), { ok: true });
    assert.equal(browser.broughtForward, false);
    assert.deepEqual(await browser.act("type_text", { ref: 3, text: "Oi" }), { ok: true });
    assert.equal(browser.broughtForward, true);
    assert.deepEqual(calls, [["tab", 7, true], ["window", 1]]);
    assert.deepEqual(await browser.act("click", { ref: 4 }), { ok: false }); // already in front: no second try
    await browser.giveBack();
    assert.deepEqual(calls.slice(2), [["tab", 50, true], ["window", 2]]);
  } finally {
    TabBrowser.prototype.act = original;
  }
});
