# -*- coding: utf-8 -*-
"""
tests/e2e/test_extension.py - The extension in a real Chromium: panel, page reading, actions and the approval card.

A small shop is served on 127.0.0.1 and a scripted backend answers the nexStudio route of ``browse_assist_turn`` (the
same route the plugin's local console serves), so no AI key and no network are needed. The panel is opened as a tab
with ``?tab=<id>`` pinning the shop's tab.

    .venv/bin/python -m pytest -q tests/e2e
"""
import base64
import hashlib
import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
EXTENSION_ID = "mldohlkdonelmdglikchbdabodcoinod"
# Extra system libraries for machines without them (folders joined into LD_LIBRARY_PATH, os.pathsep separated).
LIBS = [Path(p) for p in os.environ.get("BROWSER_EXTRA_LIBS", "").split(os.pathsep) if p]

PAGES = {
    "/": "<title>Loja Teste</title><h1>Loja Teste</h1><a href='/produto'>Ver Produto</a>"
         "<form role='search' action='/'><input name='q' aria-label='Buscar'></form>",
    "/produto": "<title>Caneca</title><h1>Caneca</h1><p>Preço: R$ 30</p>"
                "<button onclick=\"document.getElementById('s').textContent='Pedido feito'\">Comprar</button>"
                "<p id='s'></p>",
}


def ref_of(text: str, label: str) -> int:
    match = re.search(r"\[(\d+)\] " + re.escape(label), text)
    assert match, f"{label} não está na página: {text}"
    return int(match.group(1))


def last_page(messages):
    for message in reversed(messages):
        if message.get("page"):
            return message["page"]["text"]
        for result in message.get("results") or []:
            if result.get("page"):
                return result["page"]["text"]
    return ""


class Backend:
    """Scripted model: open the product, buy it, then reply with what the last tool result said."""

    def __init__(self) -> None:
        self.requests = []
        self.codes = {}  # one-time code -> code_challenge (simulated nexStudio sign-in, docs/CONTRATO_ENTRADA.md)
        self.tokens = set()
        self.revoked = set()

    def answer(self, args):
        messages = args["messages"]
        step = sum(1 for m in messages if m["role"] == "assistant")
        if messages[0]["text"].startswith("O que é"):
            return self.pointing(messages, step)
        page = last_page(messages)
        if step == 0:
            return {"ok": True, "text": "", "raw": [{"step": 0}],
                    "tool_calls": [{"id": "c0", "name": "click", "args": {"ref": ref_of(page, 'link "Ver Produto"')}}]}
        if step == 1:
            return {"ok": True, "text": "", "raw": [{"step": 1}],
                    "tool_calls": [{"id": "c1", "name": "click", "args": {"ref": ref_of(page, 'button "Comprar"')}}]}
        last = messages[-1]["results"][0]
        said = last.get("content") or last["page"]["text"]
        answer = "Recusado, não comprei." if "Recusado" in said else (
            "Comprei a caneca por **R$ 30**." if "Pedido feito" in said else "Não sei.")
        return {"ok": True, "text": "", "raw": [{"step": 2}],
                "tool_calls": [{"id": "c2", "name": "reply", "args": {"answer": answer}}]}


    @staticmethod
    def pointing(messages, step):
        """Script of the aim-mode test: show the element the person pointed at, then cite it in the answer."""
        ref = messages[0]["refs"][0]["ref"]
        if step == 0:
            return {"ok": True, "text": "", "raw": None,
                    "tool_calls": [{"id": "p0", "name": "point_at", "args": {"ref": ref, "label": "Este Botão"}}]}
        return {"ok": True, "text": "", "raw": None, "tool_calls": [{"id": "p1", "name": "reply", "args": {
            "answer": "É o botão de compra da caneca.", "refs": [{"ref": ref, "label": "Botão Comprar"}]}}]}


def serve(handler_factory):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler_factory)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


@pytest.fixture()
def env(tmp_path):
    backend = Backend()

    class Shop(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            body = PAGES.get(self.path.split("?")[0], "<h1>404</h1>").encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    class Api(BaseHTTPRequestHandler):
        def reply(self, status, body, kind="application/json", headers=None):
            raw = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", kind)
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):  # noqa: N802
            url = urlparse(self.path)
            q = {k: v[0] for k, v in parse_qs(url.query).items()}
            if url.path == "/api/extensao/info":
                return self.reply(200, {"contract": 1})
            if url.path == "/api/extensao/entrar":
                assert q["redirect_uri"].endswith(f"{EXTENSION_ID}.chromiumapp.org/")
                assert q["code_challenge_method"] == "S256"
                allow = "/api/extensao/permitir?" + urlencode(q)
                page = (f"<title>Permitir</title><h1>Navegação Auxiliada</h1><p>Ana (cbr)</p>"
                        f"<a id='permitir' href='{allow}'>Permitir</a>").encode()
                return self.reply(200, page, "text/html; charset=utf-8")
            if url.path == "/api/extensao/permitir":
                code = f"c{len(backend.codes)}"
                backend.codes[code] = q["code_challenge"]
                back = q["redirect_uri"] + "?" + urlencode({"code": code, "state": q["state"]})
                return self.reply(302, b"", headers={"Location": back})
            return self.reply(404, {})

        def do_POST(self):  # noqa: N802
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            auth = self.headers.get("Authorization", "")
            if self.path == "/api/extensao/token":
                challenge = backend.codes.pop(data.get("code"), None)
                digest = base64.urlsafe_b64encode(hashlib.sha256(data.get("code_verifier", "").encode()).digest())
                if not challenge or digest.decode().rstrip("=") != challenge:
                    return self.reply(400, {"erro": {"codigo": "CODIGO_INVALIDO", "mensagem": "código inválido"}})
                token = f"nxe_{len(backend.tokens) + 1}"
                backend.tokens.add(token)
                return self.reply(200, {"access_token": token, "token_type": "Bearer", "expires_in": 3600,
                                        "refresh_token": "r1", "person": {"name": "Ana", "email": "ana@x.test",
                                                                          "tenant": "cbr"}})
            if self.path == "/api/extensao/sair":
                backend.revoked.add(auth.removeprefix("Bearer "))
                return self.reply(200, {})
            if auth and auth.removeprefix("Bearer ") not in backend.tokens - backend.revoked:
                return self.reply(401, {"erro": {"codigo": "TOKEN_INVALIDO", "mensagem": "credencial revogada"}})
            backend.requests.append({"path": self.path, "headers": dict(self.headers), "body": data})
            result = backend.answer(data["arguments"])
            body = json.dumps({"tool": "browse_assist_turn", "scope": "read", "result": result}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    shop, shop_url = serve(Shop)
    api, api_url = serve(Api)
    if LIBS:
        os.environ["LD_LIBRARY_PATH"] = os.pathsep.join(str(p) for p in LIBS)
        fonts = next((p / "fonts.conf" for p in LIBS if (p / "fonts.conf").is_file()), None)
        if fonts:
            os.environ.setdefault("FONTCONFIG_FILE", str(fonts))
    with sync_playwright() as p:
        try:
            context = p.chromium.launch_persistent_context(
                str(tmp_path / "perfil"), channel="chromium", headless=True,
                args=[f"--disable-extensions-except={ROOT}", f"--load-extension={ROOT}"])
        except Exception as exc:  # noqa: BLE001 - no browser on this machine
            pytest.skip(f"o Chromium não abre aqui: {exc}")
        shop_page = context.new_page()
        shop_page.goto(shop_url + "/")
        panel = context.new_page()
        panel.goto(f"chrome-extension://{EXTENSION_ID}/src/panel/panel.html")
        tab_id = panel.evaluate("async (u) => (await chrome.tabs.query({url: u + '/*'}))[0].id", shop_url)
        panel.goto(f"chrome-extension://{EXTENSION_ID}/src/panel/panel.html?tab={tab_id}")
        panel.click("#openSettings")
        panel.select_option("#server", "local")
        panel.fill("#consoleUrl", api_url)
        panel.fill("#testKey", "k-teste")
        panel.click("#saveSettings")
        panel.click("#modeGroup [data-mode=act]")
        yield panel, shop_page, backend, context, api_url
        context.close()
    shop.shutdown()
    api.shutdown()


def ask(panel, text):
    panel.fill("#input", text)
    panel.click("#send")


def test_buy_waits_for_approval_and_runs_on_the_persons_tab(env) -> None:
    panel, shop, backend = env[:3]
    ask(panel, "Compre a caneca")
    card = panel.locator("[role=alertdialog]")
    card.wait_for(timeout=15000)
    assert "Comprar" in card.inner_text()
    if os.environ.get("NAV_SHOTS"):
        panel.set_viewport_size({"width": 400, "height": 700})
        panel.screenshot(path=str(Path(os.environ["NAV_SHOTS"]) / "painel_aprovar.png"))
    assert shop.locator("#s").inner_text() == ""  # nothing happened before the approval
    card.locator("[data-approval=yes]").click()
    panel.locator(".msg--bot", has_text="Comprei").wait_for(timeout=15000)
    assert panel.locator(".msg--bot strong").inner_text() == "R$ 30"
    assert shop.locator("#s").inner_text() == "Pedido feito"
    first = backend.requests[0]
    assert first["path"] == "/api/skills/assisted-browsing/tools/browse_assist_turn"
    assert json.loads(first["headers"]["X-Console-Keys"]) == {"GOOGLE_API_KEY": "k-teste"}
    assert "Authorization" not in first["headers"]
    args = first["body"]["arguments"]
    assert args["mode"] == "act" and args["page_url"].endswith("/")
    assert args["messages"][0]["page"]["title"] == "Loja Teste"
    assert backend.requests[1]["body"]["arguments"]["messages"][1]["raw"] == [{"step": 0}]
    steps = panel.locator(".steps").inner_text()
    assert "Clicar em" in steps and "✓" in steps
    assert panel.evaluate("() => document.querySelectorAll('#chat .msg').length") == 2
    if os.environ.get("NAV_SHOTS"):
        panel.set_viewport_size({"width": 400, "height": 700})
        panel.screenshot(path=str(Path(os.environ["NAV_SHOTS"]) / "painel_compra.png"))


def test_refused_action_does_not_run(env) -> None:
    panel, shop, backend = env[:3]
    ask(panel, "Compre a caneca")
    panel.locator("[role=alertdialog] [data-approval=no]").click(timeout=15000)
    panel.locator(".msg--bot", has_text="Recusado").wait_for(timeout=15000)
    assert shop.locator("#s").inner_text() == ""
    assert "Recusado pela pessoa" in backend.requests[-1]["body"]["arguments"]["messages"][-1]["results"][0]["content"]


def test_aim_mode_points_and_answer_chips_highlight(env) -> None:
    panel, shop, backend = env[:3]
    shop.goto(shop.url.rstrip("/") + "/produto")
    panel.click("#modeGroup [data-mode=ask]")
    panel.click("#aim")
    shop.locator("#nex-navigator-aim").wait_for(state="attached", timeout=10000)
    assert panel.locator("#aimHint").is_visible()
    shop.click("button")
    panel.locator("#pointed .chip", has_text="Comprar").wait_for(timeout=10000)
    assert shop.locator("#s").inner_text() == ""  # the click only pointed: the site never got it
    ask(panel, "O que é isto?")
    panel.locator(".msg--bot", has_text="botão de compra").wait_for(timeout=15000)
    sent = backend.requests[0]["body"]["arguments"]["messages"][0]
    assert sent["refs"][0]["role"] == "button" and sent["refs"][0]["label"] == "Comprar"
    assert isinstance(sent["refs"][0]["ref"], int)
    assert panel.locator(".msg--user .chip", has_text="Comprar").count() == 1
    assert shop.locator("#nex-navigator-spotlight").count() == 1  # point_at framed it on the page
    assert shop.locator("[data-nav-pin]").count() >= 1
    chip = panel.locator(".msg--bot .chip--link", has_text="Botão Comprar")
    panel.wait_for_timeout(4500)  # point_at's frame fades out after 4 s
    assert shop.locator("#nex-navigator-spotlight").count() == 0
    chip.hover()
    shop.locator("#nex-navigator-spotlight").wait_for(state="attached", timeout=5000)
    assert "Botão Comprar" in shop.locator("#nex-navigator-spotlight").inner_text()
    panel.mouse.move(0, 0)
    shop.wait_for_function("() => !document.getElementById('nex-navigator-spotlight')", timeout=5000)
    if os.environ.get("NAV_SHOTS"):
        panel.set_viewport_size({"width": 400, "height": 700})
        chip.hover()
        panel.screenshot(path=str(Path(os.environ["NAV_SHOTS"]) / "painel_apontar.png"))
        shop.screenshot(path=str(Path(os.environ["NAV_SHOTS"]) / "pagina_destaque.png"))


def test_aim_mode_escape_cancels(env) -> None:
    panel, shop, _ = env[:3]
    panel.click("#aim")
    shop.locator("#nex-navigator-aim").wait_for(state="attached", timeout=10000)
    shop.keyboard.press("Escape")
    panel.wait_for_function("() => document.getElementById('aim').getAttribute('aria-pressed') === 'false'",
                            timeout=5000)
    assert panel.locator("#pointed .chip").count() == 0


@pytest.mark.skipif(not os.environ.get("NAV_CONSOLE_URL"), reason="defina NAV_CONSOLE_URL com o console do plugin")
def test_real_plugin_console_reports_missing_key(env, tmp_path) -> None:
    """Extension -> plugin console -> plugin, with no AI key: the panel shows the plugin's actionable error."""
    panel, _, _ = env[:3]
    panel.click("#openSettings")
    panel.fill("#consoleUrl", os.environ["NAV_CONSOLE_URL"])
    panel.fill("#testKey", "")
    panel.select_option("#provider", "openai")
    panel.click("#saveSettings")
    ask(panel, "O que tem nesta página?")
    card = panel.locator(".card--error")
    card.wait_for(timeout=20000)
    assert "chave OpenAI" in card.inner_text()
    shots = os.environ.get("NAV_SHOTS")
    if shots:
        panel.set_viewport_size({"width": 400, "height": 700})
        panel.screenshot(path=str(Path(shots) / "painel_erro.png"))


def test_sign_in_through_nexstudio_and_use_the_credential(env) -> None:
    """Entrar opens the nexStudio page in Chrome's sign-in window; the credential then goes as Bearer, never a key."""
    panel, shop, backend, context, api_url = env
    panel.click("#openSettings")
    panel.select_option("#server", "studio")
    panel.fill("#studioUrl", api_url)
    panel.click("#saveSettings")
    panel.locator("#login").wait_for(timeout=5000)
    with context.expect_page(timeout=15000) as popup_info:
        panel.click("#login")
    popup = popup_info.value
    popup.locator("#permitir").click(timeout=10000)
    panel.locator(".account__who", has_text="Ana · cbr").wait_for(timeout=15000)
    ask(panel, "Compre a caneca")
    panel.locator("[role=alertdialog] [data-approval=no]").click(timeout=15000)
    panel.locator(".msg--bot", has_text="Recusado").wait_for(timeout=15000)
    headers = backend.requests[0]["headers"]
    assert headers["Authorization"] == "Bearer nxe_1"
    assert "X-Console-Keys" not in headers
    panel.click(".account button")  # Sair
    panel.locator("#login").wait_for(timeout=5000)
    assert backend.revoked == {"nxe_1"}
