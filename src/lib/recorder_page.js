// src/lib/recorder_page.js - Functions injected into the person's tab to record what she does (Gravar).
//
// Each function is self-contained (Chrome serializes it alone). The recorder listens in the capture phase and sends
// each action to the panel right away (chrome.runtime.sendMessage), so a page that navigates loses nothing; the panel
// injects it again on the new page. Password fields never send their value. Selectors are CSS only (the Web Pilot
// reads extraction selectors with soupsieve, docs/formato-rotina.md of the plugin): id, a stable attribute
// (data-testid, name, aria-label, placeholder, title) or a short nth-of-type path from the closest unique ancestor.

/** Start recording in this page for the recording `token` (calling it again on the same page does nothing). */
export function startRecorder(token) {
  return (() => {
    if (window.__navRecorder && window.__navRecorder.token === token) return true;
    if (window.__navRecorder) window.__navRecorder.stop();
    const ATTRS = ["data-testid", "data-test", "data-qa", "name", "aria-label", "placeholder", "title"];
    const CLICKABLE = "a,button,input,select,textarea,label,summary,[onclick],[role=button],[role=link],[role=tab],"
      + "[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[contenteditable=true]";
    const unique = (sel) => {
      try {
        return document.querySelectorAll(sel).length === 1;
      } catch (err) {
        return false;
      }
    };
    const stableId = (id) => id && id.length <= 40 && !/\d{4,}|^\d|[:.]/.test(id);
    const own = (el) => {
      const tag = el.tagName.toLowerCase();
      if (stableId(el.id) && unique(`#${CSS.escape(el.id)}`)) return `#${CSS.escape(el.id)}`;
      for (const attr of ATTRS) {
        const value = el.getAttribute(attr);
        if (!value || value.length > 80) continue;
        const sel = `${tag}[${attr}="${value.replace(/["\\]/g, "\\$&")}"]`;
        if (unique(sel)) return sel;
      }
      return "";
    };
    const selectorOf = (el) => {
      const direct = own(el);
      if (direct) return direct;
      const parts = [];
      let node = el;
      for (let depth = 0; node && node !== document.body && depth < 8; depth += 1) {
        const anchor = depth > 0 ? own(node) : "";
        if (anchor) {
          parts.unshift(anchor);
          break;
        }
        const tag = node.tagName.toLowerCase();
        const same = node.parentElement
          ? Array.from(node.parentElement.children).filter((c) => c.tagName === node.tagName) : [node];
        parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
        const sel = parts.join(" > ");
        if (unique(sel)) return sel;
        node = node.parentElement;
      }
      return parts.join(" > ");
    };
    const clean = (text, max = 60) => {
      const value = String(text || "").replace(/\s+/g, " ").trim();
      return value.length > max ? `${value.slice(0, max)}…` : value;
    };
    const labelOf = (el) => {
      const id = el.getAttribute("id");
      const forLabel = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      return clean(el.getAttribute("aria-label") || (forLabel && forLabel.innerText)
        || (el.closest("label") && el.closest("label").innerText) || el.getAttribute("placeholder")
        || el.getAttribute("title") || el.getAttribute("name")
        || (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ? "" : el.innerText) || el.getAttribute("value")
        || el.tagName.toLowerCase());
    };
    const isText = (el) => el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT"
      && !["button", "submit", "reset", "image", "checkbox", "radio", "file", "range", "color"]
        .includes((el.getAttribute("type") || "text").toLowerCase()));
    const editableOf = (el) => (el && el.closest ? el.closest("[contenteditable=true],[contenteditable='']") : null);
    const send = (event) => {
      try {
        chrome.runtime.sendMessage({ navRecord: token, event: { ...event, url: location.href, at: Date.now() } });
      } catch (err) {
        stop(); // the extension was reloaded: this page stops recording
      }
    };
    const lastText = new WeakMap();
    const sendFill = (el) => {
      const password = el.tagName === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "password";
      const value = el.isContentEditable ? el.innerText.replace(/\n+$/, "") : String(el.value || "");
      if (!password && lastText.get(el) === value) return;
      lastText.set(el, value);
      send({ action: "fill", selector: selectorOf(el), label: labelOf(el), value: password ? "" : value, password });
    };
    const onClick = (event) => {
      if (!event.isTrusted) return;
      const target = event.target.closest ? (event.target.closest(CLICKABLE) || event.target) : null;
      if (!target || target === document.body || isText(target) || editableOf(target) || target.tagName === "SELECT") {
        return;
      }
      send({ action: "click", selector: selectorOf(target), label: labelOf(target) });
    };
    const onChange = (event) => {
      if (!event.isTrusted) return;
      const el = event.target;
      if (el.tagName === "SELECT") {
        const option = el.options[el.selectedIndex];
        send({ action: "select", selector: selectorOf(el), label: labelOf(el),
          value: option ? option.innerText.trim() : String(el.value) });
      } else if (isText(el)) {
        sendFill(el);
      }
    };
    const onKey = (event) => {
      if (!event.isTrusted || event.key !== "Enter" || event.shiftKey) return;
      const el = editableOf(event.target) || event.target;
      if (isText(el)) sendFill(el);
      send({ action: "press", key: "Enter", selector: "", label: "Enter" });
    };
    const onBlur = (event) => {
      const el = editableOf(event.target);
      if (event.isTrusted && el) sendFill(el);
    };
    const stop = () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusout", onBlur, true);
      delete window.__navRecorder;
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusout", onBlur, true);
    window.__navRecorder = { token, stop };
    return true;
  })();
}

/** Stop recording in this page. */
export function stopRecorder() {
  if (window.__navRecorder) window.__navRecorder.stop();
  return true;
}
