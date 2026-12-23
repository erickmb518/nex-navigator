import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMarkdown } from "../../src/lib/markdown.js";

test("markdown escapes HTML and only links http(s)", () => {
  const html = renderMarkdown("<img src=x onerror=alert(1)> **ok** [a](javascript:alert(1)) [b](https://x.test/p)");
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img"));
  assert.ok(html.includes("<strong>ok</strong>"));
  assert.ok(!html.includes('href="javascript'));
  assert.ok(html.includes('<a href="https://x.test/p" target="_blank" rel="noopener noreferrer">b</a>'));
});

test("markdown lists and paragraphs", () => {
  assert.equal(renderMarkdown("Itens:\n- um\n- dois\n\n1. primeiro"),
    "<p>Itens:</p><ul><li>um</li><li>dois</li></ul><ol><li>primeiro</li></ol>");
});
