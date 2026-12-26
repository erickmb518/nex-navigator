// src/lib/pointer.js - Pointing on the person's page, injected by chrome.scripting.executeScript({func, args}).
//
// The same visual tools as the Coach's widget (docs/coach/CONTRATO_WIDGET.md of nexStudio):
// - aim mode (`pick`): the person hovers and clicks an element; it becomes a chip of the message;
// - `pin`: marks an element of the last reading so answer chips find it again after later readings;
// - `spotlight`: scrolls to an element and draws a frame with a short label (hover on a chip, or `point_at`).
// Every function is self-contained (Chrome serializes it alone). Nothing here clicks or changes the page's data.

/** Aim mode: resolves with {pickId, role, label, text} for the clicked element, or null (Esc, cancel, 60 s). */
export function pick(pickId) {
  const BOX = "nex-navigator-aim";
  document.getElementById(BOX)?.remove();
  const box = document.createElement("div");
  box.id = BOX;
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #fdd556;outline:1px solid #1c1917;"
    + "background:rgba(253,213,86,.16);border-radius:4px;display:none;box-sizing:border-box";
  const tag = document.createElement("div");
  tag.style.cssText = "position:absolute;left:-2px;bottom:100%;margin-bottom:4px;background:#fdd556;color:#1c1917;"
    + "font:12px/1.4 system-ui,sans-serif;padding:2px 6px;border-radius:4px;white-space:nowrap;max-width:320px;"
    + "overflow:hidden;text-overflow:ellipsis";
  box.appendChild(tag);
  document.documentElement.appendChild(box);

  const roleOf = (el) => {
    const explicit = (el.getAttribute("role") || "").toLowerCase();
    if (explicit) return explicit;
    const map = { A: "link", BUTTON: "button", SELECT: "combobox", TEXTAREA: "textbox", IMG: "image", INPUT: "textbox",
      TABLE: "table", LI: "listitem", H1: "heading", H2: "heading", H3: "heading", H4: "heading", P: "text" };
    if (el.tagName === "INPUT" && ["button", "submit"].includes((el.type || "").toLowerCase())) return "button";
    if (el.tagName === "INPUT" && ["checkbox", "radio"].includes((el.type || "").toLowerCase())) return el.type;
    return map[el.tagName] || el.tagName.toLowerCase();
  };
  const clean = (t, n) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);
  const labelOf = (el) => clean(el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title")
    || el.innerText || el.getAttribute("placeholder")
    || ((el.type || "").toLowerCase() === "password" ? "" : el.value) || el.tagName.toLowerCase(), 80);
  const targetOf = (event) => {
    const el = event.composedPath ? event.composedPath()[0] : event.target;
    return el && el.nodeType === 1 && el !== box && !box.contains(el) ? el : null;
  };

  return new Promise((resolve) => {
    let current = null;
    const finish = (result) => {
      for (const [type, fn] of handlers) document.removeEventListener(type, fn, true);
      clearTimeout(timer);
      box.remove();
      resolve(result);
    };
    const block = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const handlers = [
      ["mousemove", (event) => {
        current = targetOf(event);
        if (!current) return;
        const r = current.getBoundingClientRect();
        Object.assign(box.style, { display: "block", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`,
          height: `${r.height}px` });
        tag.textContent = `${roleOf(current)} · ${labelOf(current)}`;
        tag.style.bottom = r.top < 26 ? "auto" : "100%";
        tag.style.top = r.top < 26 ? "100%" : "auto";
      }],
      ["click", (event) => {
        block(event);
        const el = targetOf(event) || current;
        if (!el) return;
        el.setAttribute("data-nav-pick", pickId);
        finish({ pickId, role: roleOf(el), label: labelOf(el),
          text: ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ? "" : clean(el.innerText, 300) });
      }],
      ["pointerdown", block], ["mousedown", block], ["mouseup", block], ["pointerup", block],
      ["keydown", (event) => {
        if (event.key === "Escape") {
          block(event);
          finish(null);
        }
      }],
      ["nex-navigator-cancel-pick", () => finish(null)],
    ];
    for (const [type, fn] of handlers) document.addEventListener(type, fn, true);
    const timer = setTimeout(() => finish(null), 60000);
  });
}

/** Leave aim mode (the panel's button pressed again, or the panel closed). */
export function cancelPick() {
  document.dispatchEvent(new Event("nex-navigator-cancel-pick"));
}

/** The number, in the last reading, of the element the person picked; null when it is not in the reading. */
export function refOfPick(pickId) {
  const find = (root) => {
    const hit = root.querySelector(`[data-nav-pick="${pickId}"]`);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        const inner = find(el.shadowRoot);
        if (inner) return inner;
      }
    }
    return null;
  };
  const el = find(document);
  if (!el) return null;
  const own = el.getAttribute("data-nav-ref") || el.closest("[data-nav-ref]")?.getAttribute("data-nav-ref")
    || el.querySelector("[data-nav-ref]")?.getAttribute("data-nav-ref");
  return own ? Number(own) : null;
}

/** Mark the element `ref` of the last reading with a lasting pin; false when it does not exist. */
export function pin(ref, pinId) {
  const find = (root) => {
    const hit = root.querySelector(`[data-nav-ref="${ref}"]`);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        const inner = find(el.shadowRoot);
        if (inner) return inner;
      }
    }
    return null;
  };
  const el = find(document);
  if (!el) return false;
  el.setAttribute("data-nav-pin", pinId);
  return true;
}

/**
 * Scroll to the pinned element and frame it with `label`. `ms` > 0 removes the frame after that time; 0 keeps it
 * until `spotlight(null)`. Returns false when the element is not on the page any more.
 */
export function spotlight(pinId, label, ms) {
  const ID = "nex-navigator-spotlight";
  const old = document.getElementById(ID);
  if (old) {
    old.remove();
    cancelAnimationFrame(Number(old.dataset.frame || 0));
  }
  if (!pinId) return true;
  const find = (root) => {
    const hit = root.querySelector(`[data-nav-pin="${pinId}"]`);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        const inner = find(el.shadowRoot);
        if (inner) return inner;
      }
    }
    return null;
  };
  const el = find(document);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  const box = document.createElement("div");
  box.id = ID;
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:3px solid #fdd556;outline:1px solid #1c1917;"
    + "border-radius:6px;box-shadow:0 0 0 4000px rgba(0,0,0,.18);box-sizing:border-box;transition:opacity .3s";
  if (label) {
    const tag = document.createElement("div");
    tag.textContent = String(label).slice(0, 40);
    tag.style.cssText = "position:absolute;left:-3px;bottom:100%;margin-bottom:6px;background:#fdd556;color:#1c1917;"
      + "font:600 12px/1.4 system-ui,sans-serif;padding:3px 8px;border-radius:4px;white-space:nowrap";
    box.appendChild(tag);
  }
  document.documentElement.appendChild(box);
  const follow = () => {
    if (!box.isConnected) return;
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`,
      height: `${r.height + 8}px` });
    const tag = box.firstElementChild;
    if (tag) {
      const below = r.top < 34;
      tag.style.bottom = below ? "auto" : "100%";
      tag.style.top = below ? "100%" : "auto";
      tag.style.margin = below ? "6px 0 0" : "0 0 6px";
    }
    box.dataset.frame = String(requestAnimationFrame(follow));
  };
  follow();
  if (ms > 0) {
    setTimeout(() => {
      box.style.opacity = "0";
      setTimeout(() => box.remove(), 300);
    }, ms);
  }
  return true;
}
