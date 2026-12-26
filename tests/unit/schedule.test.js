import assert from "node:assert/strict";
import { test } from "node:test";
import { addRun, checkTask, describeWhen, formatNow, nextRun, parseLocal, scopeAllows } from "../../src/lib/schedule.js";
import { reason } from "../../src/lib/sensitive.js";

const NOW = new Date(2026, 11, 26, 16, 16).getTime(); // Saturday
const ARGS = { task: "No WhatsApp Web, envie \"Oi\" para Truco.", summary: "Enviar \"Oi\" ao Truco", at: "2026-12-26T16:21",
  repeat: "none" };

test("formatNow and parseLocal speak local time", () => {
  assert.equal(formatNow(new Date(NOW), "America/Sao_Paulo"), "sábado, 26/12/2026 16:16, America/Sao_Paulo");
  assert.equal(parseLocal("2026-12-26T16:21").getTime(), new Date(2026, 11, 26, 16, 21).getTime());
  assert.equal(parseLocal("2026-02-30T10:00"), null);
  assert.equal(parseLocal("amanhã"), null);
});

test("checkTask accepts a good task and explains what to fix", () => {
  const { task } = checkTask(ARGS, "https://web.whatsapp.com/", NOW, () => "abc");
  assert.equal(task.id, "abc");
  assert.equal(task.next, new Date(2026, 11, 26, 16, 21).getTime());
  assert.equal(task.url, "https://web.whatsapp.com/");
  assert.equal(task.done, false);
  assert.match(checkTask({ ...ARGS, at: "2026-12-26T15:00" }, "https://x.test/", NOW).error, /já passou/);
  assert.match(checkTask({ ...ARGS, at: "16:21" }, "https://x.test/", NOW).error, /AAAA-MM-DDTHH:MM/);
  assert.match(checkTask({ ...ARGS, repeat: "hourly" }, "https://x.test/", NOW).error, /repeat/);
  assert.match(checkTask(ARGS, "chrome://extensions", NOW).error, /http/);
  assert.match(checkTask({ ...ARGS, summary: "" }, "https://x.test/", NOW).error, /summary/);
  assert.match(checkTask({ ...ARGS, at: "2027-02-01T10:00" }, "https://x.test/", NOW).error, /29 dias/);
});

test("weekdays skip the weekend and repeating tasks find the next run", () => {
  const { task } = checkTask({ ...ARGS, at: "2026-12-26T08:00", repeat: "weekdays" }, "https://x.test/",
    new Date(2026, 11, 26, 7, 0).getTime());
  assert.equal(new Date(task.next).getDay(), 1); // Saturday 08:00 moves to Monday
  const friday = new Date(2027, 0, 1, 8, 0).getTime();
  assert.equal(new Date(nextRun({ repeat: "weekdays" }, friday, friday)).getDay(), 1);
  assert.equal(nextRun({ repeat: "daily" }, NOW, NOW) - NOW, 24 * 3600 * 1000);
  assert.equal(nextRun({ repeat: "weekly" }, NOW, NOW) - NOW, 7 * 24 * 3600 * 1000);
  // browser closed for three days: the next daily run is after now, keeping the time
  const later = NOW + 3.5 * 24 * 3600 * 1000;
  const next = nextRun({ repeat: "daily" }, NOW, later);
  assert.ok(next > later && new Date(next).getHours() === 16);
  assert.equal(nextRun({ repeat: "none" }, NOW, NOW), null);
  assert.equal(describeWhen(new Date(2026, 11, 26, 16, 21).getTime(), "daily"), "sábado, 26/12 às 16:21 · todo dia");
});

test("unattended runs do only the kind of action the person approved", () => {
  const send = reason("click", { tag: "button", name: "Enviar" });
  const buy = reason("click", { tag: "button", name: "Comprar agora" });
  const form = reason("press_key", { in_form: true });
  const password = reason("type_text", { password: true });
  const task = "No WhatsApp Web, envie a mensagem \"Oi\" para Truco.";
  assert.equal(scopeAllows(send, task), true);
  assert.equal(scopeAllows(form, task), true);
  assert.equal(scopeAllows(buy, task), false);
  assert.equal(scopeAllows(password, "entre com a senha e envie"), false);
  assert.equal(scopeAllows(buy, "Compre o livro X na loja"), true);
  assert.equal(scopeAllows(reason("click", { tag: "button", name: "Excluir" }), "Leia os e-mails novos"), false);
});

test("addRun keeps the newest runs first", () => {
  let task = { runs: [] };
  for (let i = 0; i < 7; i += 1) task = addRun(task, { at: i, ok: true, text: String(i) });
  assert.deepEqual(task.runs.map((r) => r.at), [6, 5, 4, 3, 2]);
});
