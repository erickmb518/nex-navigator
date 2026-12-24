import assert from "node:assert/strict";
import { test } from "node:test";
import { HEIGHT, WIDTH, centred, openLoginWindow } from "../../src/lib/login_window.js";

function fakeChrome() {
  const listeners = { updated: [], removed: [] };
  const api = {
    created: null, closed: [],
    windows: {
      getCurrent: async () => ({ left: 100, top: 50, width: 1400, height: 900 }),
      create: async (options) => { api.created = options; return { id: 9, tabs: [{ id: 77 }] }; },
      remove: async (id) => { api.closed.push(id); },
      onRemoved: { addListener: (f) => listeners.removed.push(f), removeListener: () => {} },
    },
    tabs: { onUpdated: { addListener: (f) => listeners.updated.push(f), removeListener: () => {} } },
  };
  return { api, listeners };
}

test("the sign-in window is a small popup centred on the browser", async () => {
  const { api, listeners } = fakeChrome();
  const back = openLoginWindow(api, "https://studio.test/api/extensao/entrar?x=1", "https://abc.chromiumapp.org/");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(api.created, { url: "https://studio.test/api/extensao/entrar?x=1", type: "popup", width: WIDTH,
    height: HEIGHT, focused: true, left: 560, top: 110 });
  listeners.updated.forEach((f) => f(77, { url: "https://studio.test/extensao/permitir?pedido=p" }));
  listeners.updated.forEach((f) => f(12, { url: "https://abc.chromiumapp.org/?code=outra-aba" }));
  listeners.updated.forEach((f) => f(77, { url: "https://abc.chromiumapp.org/?code=c&state=s" }));
  assert.equal(await back, "https://abc.chromiumapp.org/?code=c&state=s");
  assert.deepEqual(api.closed, [9]);
});

test("closing the window ends the sign-in with an error", async () => {
  const { api, listeners } = fakeChrome();
  const back = openLoginWindow(api, "https://studio.test/x", "https://abc.chromiumapp.org/");
  await new Promise((r) => setTimeout(r, 0));
  listeners.removed.forEach((f) => f(9));
  await assert.rejects(back, /fechada/);
  assert.deepEqual(centred(null), {});
});
