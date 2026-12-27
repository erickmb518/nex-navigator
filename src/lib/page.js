// src/lib/page.js - Functions injected into the person's tab by chrome.scripting.executeScript({func, args}).
//
// Each function is self-contained (Chrome serializes it alone, without the module scope). The snapshot marks each
// interactive element with data-nav-ref (open shadow roots included); the other functions find it again by that ref.
// Password values are never read. Text typed by the agent is set with the native value setter plus input/change
// events, so frameworks see it.

/** Text snapshot: one line per interactive element ("[12] button \"Buscar\"") and per visible text. */
export function snapshot() {
  return (() => {
  const INTERACTIVE_TAGS = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY", "OPTION"]);
  const INTERACTIVE_ROLES = new Set([
    "button", "link", "checkbox", "radio", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option",
    "switch", "combobox", "textbox", "searchbox", "slider", "spinbutton", "treeitem",
  ]);
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "IFRAME", "HEAD", "META", "LINK"]);
  const MAX_TEXT = 300;
  const lines = [];
  let ref = 0;

  for (const old of document.querySelectorAll("[data-nav-ref]")) old.removeAttribute("data-nav-ref");

  const clean = (text, max) => {
    const value = (text || "").replace(/\s+/g, " ").trim();
    return value.length > max ? value.slice(0, max) + "…" : value;
  };

  const visible = (el) => {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || el.tagName === "OPTION";
  };

  const roleOf = (el) => {
    const explicit = (el.getAttribute("role") || "").toLowerCase();
    if (explicit) return explicit;
    const tag = el.tagName;
    if (tag === "A") return el.hasAttribute("href") ? "link" : "";
    if (tag === "BUTTON" || tag === "SUMMARY") return "button";
    if (tag === "SELECT") return "combobox";
    if (tag === "TEXTAREA") return "textbox";
    if (tag === "OPTION") return "option";
    if (tag === "INPUT") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (["button", "submit", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox" || type === "radio") return type;
      if (type === "range") return "slider";
      if (type === "hidden") return "";
      return type === "search" ? "searchbox" : "textbox";
    }
    if (el.isContentEditable) return "textbox";
    if (el.hasAttribute("onclick") || el.getAttribute("tabindex") === "0") return "button";
    return "";
  };

  const labelText = (el) => {
    const id = el.getAttribute("id");
    if (id) {
      const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (label) return label.innerText;
    }
    const parentLabel = el.closest("label");
    return parentLabel ? parentLabel.innerText : "";
  };

  const nameOf = (el) => {
    const labelledby = el.getAttribute("aria-labelledby");
    if (labelledby) {
      const text = labelledby.split(/\s+/).map((id) => document.getElementById(id)?.innerText || "").join(" ");
      if (text.trim()) return text;
    }
    return el.getAttribute("aria-label") || labelText(el) || el.getAttribute("alt") || el.getAttribute("title")
      || (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ? "" : el.innerText)
      || el.getAttribute("value") || el.getAttribute("placeholder") || el.getAttribute("name") || "";
  };

  const details = (el, role) => {
    const parts = [];
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (tag === "INPUT" && !["text", "button", "submit"].includes(type)) parts.push(`type=${type}`);
      if (el.placeholder) parts.push(`placeholder="${clean(el.placeholder, 80)}"`);
      if (type === "password") parts.push("value=<oculto>");
      else if (["checkbox", "radio"].includes(type)) parts.push(el.checked ? "marcado" : "desmarcado");
      else if (el.value && !["button", "submit"].includes(type)) parts.push(`value="${clean(el.value, 80)}"`);
      if (type === "submit") parts.push("envia_formulario");
    }
    if (tag === "BUTTON" && (el.getAttribute("type") || "submit").toLowerCase() === "submit" && el.form) {
      parts.push("envia_formulario");
    }
    if (tag === "SELECT") {
      const chosen = el.selectedOptions[0];
      if (chosen) parts.push(`escolhido="${clean(chosen.innerText, 60)}"`);
      const options = Array.from(el.options).slice(0, 15).map((o) => `"${clean(o.innerText, 40)}"`);
      parts.push(`opcoes=[${options.join(", ")}${el.options.length > 15 ? ", …" : ""}]`);
    }
    if (role === "link") {
      const href = el.getAttribute("href") || "";
      if (href && !href.startsWith("javascript:")) parts.push(`href="${clean(href, 120)}"`);
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") parts.push("desabilitado");
    if (el.getAttribute("aria-expanded")) parts.push(`expandido=${el.getAttribute("aria-expanded")}`);
    return parts.join(" ");
  };

  const interactive = (el) => {
    if (el.tagName === "OPTION" && el.parentElement?.tagName === "SELECT") return "";
    const role = roleOf(el);
    if (!role) return "";
    if (INTERACTIVE_TAGS.has(el.tagName) || INTERACTIVE_ROLES.has(role) || el.isContentEditable) return role;
    return "";
  };

  const walk = (root) => {
    for (const node of root.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = clean(node.textContent, MAX_TEXT);
        if (text && node.parentElement && visible(node.parentElement)) lines.push(text);
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node;
      if (SKIP_TAGS.has(el.tagName) || !visible(el)) continue;
      const role = interactive(el);
      if (role) {
        ref += 1;
        el.setAttribute("data-nav-ref", String(ref));
        const name = clean(nameOf(el), 120);
        const extra = details(el, role);
        lines.push(`[${ref}] ${role}${name ? ` "${name}"` : ""}${extra ? " " + extra : ""}`);
        if (el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.tagName === "INPUT") continue;
        if (role === "button" || role === "link") {
          if (el.shadowRoot) walk(el.shadowRoot);
          continue;
        }
      }
      // chat apps (WhatsApp Web) keep who sent each message and when only in this attribute: "[21:33, 26/12] Truco: "
      const sender = el.getAttribute("data-pre-plain-text");
      if (sender) lines.push(`Mensagem de ${clean(sender, 120).replace(/:\s*$/, "")}:`);
      const heading = /^H[1-6]$/.test(el.tagName) ? el.tagName[1] : "";
      if (heading) {
        lines.push(`${"#".repeat(Number(heading))} ${clean(el.innerText, MAX_TEXT)}`);
        continue;
      }
      if (el.shadowRoot) walk(el.shadowRoot);
      walk(el);
    }
  };

  walk(document.body || document.documentElement);
  const merged = [];
  for (const line of lines) {
    if (merged.length && merged[merged.length - 1] === line) continue;
    merged.push(line);
  }
  return { url: location.href, title: document.title || "", lines: merged };
  })();
}

/** What the element with `ref` is, for the approval rule (tag, name, submits, form kind, password, payment). */
export function describe(ref) {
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
  const el = ref === 0 ? document.activeElement : find(document);
  if (!el || el === document.body) return null;
  const form = el.form || el.closest("form");
  const type = (el.getAttribute("type") || "").toLowerCase();
  const fields = form ? Array.from(form.querySelectorAll("input, textarea, select"))
    .filter((f) => !["hidden", "submit", "button"].includes((f.getAttribute("type") || "").toLowerCase())) : [];
  const search = !!form && (form.getAttribute("role") === "search" || !!form.closest("[role=search]")
    || fields.every((f) => (f.getAttribute("type") || "").toLowerCase() === "search"
      || ["q", "s", "query", "search", "busca", "pesquisa"].includes((f.getAttribute("name") || "").toLowerCase())));
  const auto = (el.getAttribute("autocomplete") || "").toLowerCase();
  return {
    tag: el.tagName.toLowerCase(), type, href: el.getAttribute("href") || "",
    name: (el.getAttribute("aria-label") || el.innerText || (type === "password" ? "" : el.value)
      || el.getAttribute("title") || "").trim().slice(0, 160),
    submits: (el.tagName === "BUTTON" && (type || "submit") === "submit" && !!form)
      || (el.tagName === "INPUT" && type === "submit"),
    in_form: !!form, search_form: search,
    password: type === "password" || auto.includes("password"),
    payment: auto.startsWith("cc-") || /card|cart[aã]o|cvv|cvc/i.test(el.getAttribute("name") || ""),
  };
}

/** Run one action on the page. Returns {ok, message}. */
export async function act(action, args) {
  const find = (root, ref) => {
    const hit = root.querySelector(`[data-nav-ref="${ref}"]`);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        const inner = find(el.shadowRoot, ref);
        if (inner) return inner;
      }
    }
    return null;
  };
  const fire = (el, type, init = {}) => el.dispatchEvent(new (type.startsWith("key") ? KeyboardEvent : Event)(
    type, { bubbles: true, cancelable: true, composed: true, ...init }));
  const setValue = (el, value) => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype
      : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, value); else el.value = value;
    fire(el, "input");
    fire(el, "change");
  };
  const enter = (el) => {
    const init = { key: "Enter", code: "Enter", keyCode: 13, which: 13 };
    const go = fire(el, "keydown", init);
    fire(el, "keypress", init);
    fire(el, "keyup", init);
    const form = el.form || el.closest?.("form");
    if (go && form) {
      if (form.requestSubmit) form.requestSubmit(); else form.submit();
    }
  };
  // Rich editors (WhatsApp, Slack, Notion, Gmail...) keep the text in their own model and ignore a plain textContent
  // change. Select the editor's content and insert like the keyboard does (execCommand insertText fires the
  // beforeinput/input the editors listen to); if the text still is not there, try a paste. Then check the result.
  const flat = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const shows = (el, text) => !flat(text) || flat(el.innerText || el.textContent).includes(flat(text).slice(0, 60));
  const writeEditable = async (el, text) => {
    el.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand("insertText", false, text);
    await new Promise((done) => setTimeout(done, 80));
    if (shows(el, text)) return true;
    const data = new DataTransfer();
    data.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    await new Promise((done) => setTimeout(done, 80));
    return shows(el, text);
  };
  const needRef = () => {
    const el = find(document, args.ref);
    if (!el) throw new Error(`o elemento [${args.ref}] não existe mais; leia a página de novo`);
    el.scrollIntoView({ block: "center", inline: "center" });
    return el;
  };
  try {
    if (action === "click") {
      const el = needRef();
      if (el.disabled) return { ok: false, message: `o elemento [${args.ref}] está desabilitado` };
      el.focus?.();
      el.click();
      return { ok: true, message: `Clicou em [${args.ref}].` };
    }
    if (action === "type_text") {
      const el = needRef();
      el.focus?.();
      if (el.isContentEditable) {
        if (!(await writeEditable(el, String(args.text || "")))) {
          return { ok: false, message: `o texto não apareceu em [${args.ref}]: o editor desta página recusou a `
            + "escrita automática; peça à pessoa para escrever ou colar o texto" };
        }
      } else if ("value" in el) {
        setValue(el, args.text);
      } else {
        return { ok: false, message: `o elemento [${args.ref}] não é um campo de texto` };
      }
      if (args.submit) enter(el);
      return { ok: true, message: `Escreveu em [${args.ref}]${args.submit ? " e apertou Enter" : ""}.` };
    }
    if (action === "select_option") {
      const el = needRef();
      if (el.tagName !== "SELECT") {
        el.click();
        return { ok: true, message: `[${args.ref}] não é uma lista simples: clicou para abrir; leia a página.` };
      }
      const wanted = String(args.option || "").trim().toLowerCase();
      const option = Array.from(el.options).find((o) => o.innerText.trim().toLowerCase() === wanted)
        || Array.from(el.options).find((o) => o.innerText.trim().toLowerCase().includes(wanted));
      if (!option) return { ok: false, message: `a opção "${args.option}" não existe em [${args.ref}]` };
      setValue(el, option.value);
      return { ok: true, message: `Escolheu "${option.innerText.trim()}" em [${args.ref}].` };
    }
    if (action === "press_key") {
      const el = document.activeElement || document.body;
      if (args.key === "Enter") enter(el);
      else {
        const init = { key: args.key, code: args.key, bubbles: true };
        fire(el, "keydown", init);
        fire(el, "keyup", init);
      }
      return { ok: true, message: `Apertou ${args.key}.` };
    }
    if (action === "scroll") {
      window.scrollBy({ top: (args.direction === "up" ? -0.8 : 0.8) * window.innerHeight, behavior: "instant" });
      return { ok: true, message: `Rolou para ${args.direction === "up" ? "cima" : "baixo"}.` };
    }
    return { ok: false, message: `ação desconhecida: ${action}` };
  } catch (err) {
    return { ok: false, message: String(err && err.message || err) };
  }
}

/** Show or hide the frame that tells the person the assistant is acting on this tab. */
export function overlay(on) {
  const id = "nex-navigator-overlay";
  document.getElementById(id)?.remove();
  if (!on) return;
  const frame = document.createElement("div");
  frame.id = id;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;inset:0;border:3px solid #fdd556;outline:1px solid #1c1917;outline-offset:-4px;border-radius:4px;pointer-events:none;"
    + "z-index:2147483647;box-sizing:border-box";
  document.documentElement.appendChild(frame);
}
