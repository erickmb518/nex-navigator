// src/lib/sensitive.js - Which actions are sensitive and need the person's approval in the panel.
//
// Same rule as the plugin (navigator_core/agent/sensitive.py): clicking a commitment word (buy, pay, send, delete,
// confirm...), submitting a form that is not a search, typing into a password or card field. Plain links and cookie
// banners are never sensitive. Words match whole words, without accents, in Portuguese and English.
export const WORDS = [
  "comprar", "compre", "pagar", "pague", "pagamento", "finalizar", "concluir", "confirmar", "confirme",
  "contratar", "assinar", "assine", "excluir", "apagar", "remover", "deletar", "cancelar", "transferir",
  "enviar", "envie", "publicar", "postar", "doar", "reservar", "agendar", "cadastrar", "inscrever", "registrar",
  "solicitar", "aceitar", "autorizar", "emitir", "fechar pedido", "finalizar pedido", "pix",
  "buy", "purchase", "pay", "checkout", "order", "place order", "confirm", "submit", "send", "delete", "remove",
  "cancel", "transfer", "publish", "post", "donate", "book", "subscribe", "sign up", "register", "apply", "accept",
];
const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PATTERN = new RegExp(`\\b(${[...WORDS].sort((a, b) => b.length - a.length).map(escapeRe).join("|")})\\b`);
const COOKIES = /\bcookies?\b/;

export function plain(text) {
  return String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function commitmentWord(text) {
  const match = PATTERN.exec(plain(text));
  return match ? match[1] : "";
}

/** Why `action` on `element` (from page.describe) is sensitive; empty string when it may run without asking. */
export function reason(action, element, submit = false) {
  const el = element || {};
  const name = String(el.name || "");
  if (action === "type_text") {
    if (el.password) return "escrever em campo de senha";
    if (el.payment) return "escrever em campo de cartão de pagamento";
    if (submit && el.in_form && !el.search_form) return "enviar um formulário (Enter num campo)";
    return "";
  }
  if (action === "press_key") {
    return el.in_form && !el.search_form ? "enviar um formulário (Enter num campo)" : "";
  }
  if (action === "click") {
    const href = String(el.href || "");
    if (el.tag === "a" && href && !href.startsWith("#") && !href.startsWith("javascript:")) return "";
    if (COOKIES.test(plain(name))) return "";
    const word = commitmentWord(name);
    if (word) return `clicar em '${name.slice(0, 80)}' (ação que compromete: '${word}')`;
    if (el.submits && !el.search_form) return `enviar um formulário pelo botão '${name.slice(0, 80) || "enviar"}'`;
  }
  return "";
}
