"""End-to-end run of the nex-navigator extension in Chromium against a fake nexStudio (tests/e2e/README.md).

The model is scripted (fake_studio.py): this checks the extension's code (panel, approvals, scheduler, watches, table,
ecosystem, executions, routines), not the AI. Pass "rotinas" to run only the routines scenario."""
import json, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
import fake_studio as fs

EXT = str(Path(__file__).resolve().parents[2])
PORT = 8799
BASE = f"http://127.0.0.1:{PORT}"
RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (f" :: {detail}" if detail else ""), flush=True)


def novas(open_pair, settle, say, sw):
    """0.9.7: other tabs, the screen and the batch from a spreadsheet."""
    page_p, panel_p, _ = open_pair("/preco")
    page_f, panel_f, tab_f = open_pair("/form")
    out = say(panel_f, "compare os preços das abas")
    check("abas: leu a outra aba", "Comparação" in out and "Voo GRU-REC" in out and "R$" in out, out[-300:])
    sw.evaluate("async (id) => { const t = await chrome.tabs.update(id, { active: true }); "
                "await chrome.windows.update(t.windowId, { focused: true }); }", tab_f)
    out = say(panel_f, "olhe a tela")
    check("tela: foto chegou ao modelo", "Foto: image/jpeg com" in out and "com 0 caracteres" not in out, out[-300:])
    panel_f.fill("#input", "cadastre estas pessoas")
    panel_f.click("#send")
    panel_f.wait_for_selector("text=Aprovar Lote?", state="attached", timeout=20000)
    card = panel_f.text_content("#chat")
    check("lote: cartão com 3 linhas e a primeira", "3 linha(s)" in card and "Nome: Ana" in card, card[-300:])
    panel_f.click("button[data-approval=yes]")
    panel_f.wait_for_selector("text=Seguir Sozinho?", state="attached", timeout=30000)
    check("lote: linha 1 feita antes de seguir", "Salvo: Ana" in page_f.text_content("#r"), page_f.text_content("#r"))
    panel_f.click("button[data-approval=yes]")
    out = settle(panel_f, 90)
    check("lote: relatório com 2 feitas e 1 com erro", "2 de 3" in out and "Falha simulada no Bruno" in out, out[-400:])
    check("lote: as 3 linhas no painel", all(f"Linha {i} de 3" in out for i in (1, 2, 3)), out[-400:])
    check("lote: última linha cadastrada", "Salvo: Caio" in page_f.text_content("#r"), page_f.text_content("#r"))
    downloads = sw.evaluate("async () => (await chrome.downloads.search({})).map(d => ({f: d.filename, s: d.state}))")
    report = [t for t in (open(d["f"], encoding="utf-8-sig").read() for d in downloads if d["s"] == "complete")
              if t.startswith("Linha;")]
    check("lote: relatório CSV baixado", report and "Com Erro" in report[-1] and report[-1].count("Feita") == 2,
          repr(report[-1][:300]) if report else json.dumps(downloads))
    for p in (page_p, panel_p, page_f, panel_f):
        p.close()
    page_l, panel_l, _ = open_pair("/ligacao")
    panel_l.fill("#input", "ligue para ela e ligue de novo a cada 30 segundos até ela atender")
    panel_l.click("#send")
    panel_l.wait_for_selector("text=Repetir Tarefa?", state="attached", timeout=20000)
    panel_l.click("button[data-approval=yes]")
    out = settle(panel_l, 150)
    check("repetição: ligou 3 vezes e parou quando atendeu", fs.CALLS["n"] == 3 and "a condição aconteceu" in out
          and "Tentativa 3 de 5" in out, f"ligações {fs.CALLS['n']} :: {out[-400:]}")
    page_l.close(); panel_l.close()


def memoria(open_pair, settle, say, sw, tmp):
    """0.9.9: shortcuts, site memory and an attached document."""
    page, panel, _ = open_pair("/form")
    out = say(panel, "salve como atalho o cadastro")
    saved = sw.evaluate("async () => (await chrome.storage.local.get('shortcuts')).shortcuts || []")
    check("atalho: salvo com o campo", saved and saved[0]["fields"] == ["Nome"] and "salvo com os campos Nome" in out,
          json.dumps(saved)[:300])
    panel.click("#openShortcuts")
    panel.click("#shortcutsBody button:has-text('Rodar')")
    panel.fill("#shortcutsBody input", "Zeca")
    panel.click("#shortcutsBody button:has-text('Rodar')")
    out = settle(panel)
    check("atalho: rodou com o campo preenchido", "Registre Zeca no portal" in out and "Entendi: Registre Zeca" in out, out[-200:])
    out = say(panel, "aprenda onde fica o botão")
    notes = sw.evaluate("async () => (await chrome.storage.local.get('siteNotes')).siteNotes || {}")
    check("memória: dica guardada por site", notes.get("127.0.0.1") == ["O botão Salvar fica abaixo do Telefone"],
          json.dumps(notes))
    out = say(panel, "quais dicas você tem?")
    check("memória: dica volta à IA no próximo pedido", 'Dicas recebidas: ["O botão Salvar fica abaixo do Telefone"]' in out,
          out[-200:])
    panel.click("#openShortcuts")
    sheet = panel.text_content("#shortcutsBody")
    check("memória: aparece em Atalhos", "Memória de 127.0.0.1" in sheet and "abaixo do Telefone" in sheet, sheet[-200:])
    panel.click("#closeShortcutsX")
    photo = str(Path(tmp) / "rg.png")
    page.screenshot(path=photo)
    panel.set_input_files("#sheetFile", photo)
    panel.wait_for_selector("#attached:not([hidden])", timeout=10000)
    out = say(panel, "preencha com o documento")
    check("documento: foto chegou à IA como JPEG, com aviso", "Documento: image/jpeg com" in out and "aviso no pedido" in out
          and "com 0 caracteres" not in out, out[-200:])
    pdf = Path(tmp) / "contrato.pdf"
    pdf.write_bytes(b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")
    panel.set_input_files("#sheetFile", str(pdf))
    time.sleep(1)
    out = say(panel, "leia o documento de novo")
    check("documento: PDF chegou à IA", "Documento: application/pdf com" in out, out[-200:])
    page.close(); panel.close()


def automatico(open_pair, settle, say, sw):
    """0.10.0: a watch that acts and a scheduled digest (waits up to ~3 minutes)."""
    page, panel, _ = open_pair("/vaga")
    panel.fill("#input", "quando abrir vaga, reserve")
    panel.click("#send")
    panel.wait_for_selector("text=Vigiar Página?", state="attached", timeout=20000)
    card = panel.text_content("#chat")
    check("vigia que age: cartão mostra a ação", "Quando acontecer, fazer: Clique em Reservar" in card, card[-300:])
    panel.click("button[data-approval=yes]")
    settle(panel)
    out = say(panel, "me mande um resumo destes sites")
    panel.wait_for_selector("text=Programar Resumo?", state="attached", timeout=20000)
    card = panel.text_content("#chat")
    check("resumo: cartão com os sites", "Sites: 127.0.0.1" in card, card[-300:])
    panel.click("button[data-approval=yes]")
    settle(panel)
    fs.VAGA["open"] = True
    print("esperando a vigia agir e o resumo (até 200 s)...", flush=True)
    watch = digest = None
    for _ in range(100):
        time.sleep(2)
        tasks = sw.evaluate("async () => (await chrome.storage.local.get('scheduled')).scheduled || []")
        watch = next((t for t in tasks if t.get("thenDo") and t.get("runs")), watch)
        digest = next((t for t in tasks if t.get("kind") == "digest" and t.get("runs")), digest)
        if watch and digest:
            break
    check("vigia que age: reservou quando abriu", fs.VAGA["reserved"] == 1 and watch and "Feito" in watch["runs"][0]["text"],
          f"reservas {fs.VAGA['reserved']} :: {json.dumps(watch)[:400] if watch else 'sem conferência'}")
    text = digest["runs"][0]["text"] if digest else ""
    check("resumo: uma linha por site", "Preço R$" in text and "Clientes na lista" in text and text.count("127.0.0.1") == 2,
          json.dumps(digest)[:400] if digest else "não rodou")
    page.close(); panel.close()


def gravacao(open_pair, settle, say, sw):
    """0.11.0: writing in another system only after the card."""
    page, panel, _ = open_pair("/lista?p=1")
    panel.fill("#input", "salve a Ana como lead no nexSpot")
    panel.click("#send")
    panel.wait_for_selector("text=Gravar Dados?", state="attached", timeout=20000)
    card = panel.text_content("#chat")
    check("gravação: cartão com sistema e campos", "Gravar no nexSpot: Criar o lead Ana" in card and "• telefone: 5581999990000" in card,
          card[-300:])
    check("gravação: nada antes do Sim", fs.WRITES == [], str(fs.WRITES))
    panel.click("button[data-approval=yes]")
    out = settle(panel)
    check("gravação: gravou com confirmado", len(fs.WRITES) == 1 and fs.WRITES[0]["confirmado"] is True
          and fs.WRITES[0]["argumentos"]["nome"] == "Ana" and "Gravado" in out, f"{fs.WRITES} :: {out[-200:]}")
    panel.fill("#input", "salve a Bia como lead no nexSpot")
    panel.click("#send")
    panel.wait_for_selector("text=Gravar Dados?", state="attached", timeout=20000)
    panel.click("button[data-approval=no]")
    out = settle(panel)
    check("gravação: recusada não grava", len(fs.WRITES) == 1 and "recusou" in out, out[-200:])
    page.close(); panel.close()


def main(only):
    fs.start(PORT)
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix="nexnav-e2e-"),
                                                   headless=True, channel="chromium", args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
        ext_id = sw.url.split("/")[2]
        check("extensão carregou", ext_id == "mldohlkdonelmdglikchbdabodcoinod", ext_id)
        sw.evaluate("""async (base) => {
          await chrome.storage.local.set({ settings: { server: 'studio', studioUrl: base, consoleUrl: base,
            provider: 'nexstudio', model: '', mode: 'act', version: 2 } });
          await chrome.storage.session.set({ studioLogin: { access_token: 'nxe_falso', refresh_token: 'nxr_falso',
            expires_at: Date.now() + 3600e3, name: 'Pessoa Teste', email: 'teste@x.test', tenant: 'cbr' } });
        }""", BASE)
        errors = []

        def open_pair(path):
            page = ctx.new_page()
            page.goto(BASE + path)
            tab_id = sw.evaluate("async (u) => (await chrome.tabs.query({})).find(t => t.url === u).id", BASE + path)
            panel = ctx.new_page()
            panel.on("pageerror", lambda e: errors.append(str(e)))
            panel.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            panel.goto(f"chrome-extension://{ext_id}/src/panel/panel.html?tab={tab_id}")
            panel.wait_for_selector("#input")
            return page, panel, tab_id

        def settle(panel, timeout=60):
            """Wait until the panel is idle and the chat stopped changing for 2 s."""
            last, still, end = None, 0, time.time() + timeout
            while time.time() < end:
                time.sleep(0.5)
                now = panel.text_content("#chat")
                idle = panel.evaluate("() => document.querySelector('#stop').hidden")
                still = still + 1 if (now == last and idle) else 0
                last = now
                if still >= 4:
                    break
            return last

        def say(panel, text, wait_for="", timeout=60):
            panel.fill("#input", text)
            panel.click("#send")
            return settle(panel, timeout)

        if not only:
            # 1. Painel abre e responde
            page, panel, tab = open_pair("/lista?p=1")
            out = say(panel, "oi")
            check("painel responde", "Entendi: oi" in out, out[-200:])
            check("execução da conversa registrada", any(e["body"]["data" if False else "result"] and
                  e["body"]["result"]["data"]["request"] == "oi" for e in fs.EXECUTIONS if e["body"].get("result")),
                  json.dumps(fs.EXECUTIONS[-1]["body"])[:400] if fs.EXECUTIONS else "nenhuma")
            if fs.EXECUTIONS:
                b = fs.EXECUTIONS[-1]
                check("execução com credencial nxe e tokens", b["auth"] == "Bearer nxe_falso" and b["body"]["usage"]["prompt_tokens"] == 100,
                      json.dumps(b["body"]["usage"]))
            check("botão de microfone existe", panel.query_selector("#voice") is not None)

            # 2. Planilha em 3 páginas
            before = len(fs.EXECUTIONS)
            out = say(panel, "extraia a lista de clientes das 3 páginas", timeout=60000)
            check("planilha: resposta final", "tabela salva" in out.lower() or "Pronto" in out, out[-300:])
            downloads = sw.evaluate("async () => (await chrome.downloads.search({})).map(d => ({f: d.filename, s: d.state, b: d.fileSize}))")
            csv = [open(d["f"], encoding="utf-8-sig").read() for d in downloads if d["s"] == "complete"]
            check("planilha: CSV baixado com 9 linhas e ';'", csv and csv[-1].startswith("Nome;Cidade") and csv[-1].count("Cliente") == 9,
                  repr(csv[-1][:120]) if csv else json.dumps(downloads))
            ex = fs.EXECUTIONS[before:] if len(fs.EXECUTIONS) > before else []
            tbl = ex and ex[-1]["body"].get("result", {}).get("data", {}).get("table")
            check("planilha: 9 linhas na execução", tbl and tbl["total_rows"] == 9, json.dumps(tbl)[:300] if tbl else "sem tabela")
            check("planilha: 3 páginas visitadas", ex and len(ex[-1]["body"]["result"]["pages"]) >= 3,
                  json.dumps(ex[-1]["body"]["result"]["pages"]) if ex else "")

            # 2b. Conversa: o leitor diz quem mandou cada mensagem (WhatsApp Web)
            page_c, panel_c, _ = open_pair("/conversa")
            out = say(panel_c, "quem mandou a última mensagem?")
            check("conversa: remetente de cada mensagem", "Mensagem de [21:33, 26/12/2026] Truco" in out
                  and "Mensagem de [21:33, 26/12/2026] Erick" in out, out[-300:])
            page_c.close(); panel_c.close()

            # 3. Ecossistema
            out = say(panel, "pegue os dados do Truco no nexChat")
            check("ecossistema: consulta trouxe dados", "5581999" in out, out[-300:])
            check("ecossistema: envio recusado", "só consulta" in out or "recus" in out.lower(), out[-300:])
            calls = [l for l in fs.LOG if l[1].startswith("/api/ecossistema")]
            check("ecossistema: com credencial nxe", calls and all(c[2] == "Bearer nxe_falso" for c in calls), str([c[:3] for c in calls]))

            # 4. Vigia
            fs.PRICE["value"] = "R$ 845"
            page2, panel2, tab2 = open_pair("/preco")
            panel2.fill("#input", "me avise quando o preço cair")
            panel2.click("#send")
            try:
                panel2.wait_for_selector("text=Vigiar Página?", state="attached", timeout=20000)
            except Exception:
                print("PAINEL2:", panel2.text_content("body")[-800:], flush=True)
                raise
            panel2.click("button:has-text('Vigiar')")
            out = settle(panel2)
            check("vigia: aprovada", "Vigia aprovada" in out or "vigia" in out.lower(), out[-300:])
            tasks = sw.evaluate("async () => (await chrome.storage.local.get('scheduled')).scheduled || []")
            watch = [t for t in tasks if t.get("kind") == "watch"]
            check("vigia: guardada com autorização nxt", watch and watch[0].get("grant", {}).get("token", "").startswith("nxt_"),
                  json.dumps(watch)[:300])
            fs.PRICE["value"] = "R$ 790"
            print("esperando a primeira conferência da vigia (até 100 s)...", flush=True)
            met = None
            for _ in range(50):
                time.sleep(2)
                tasks = sw.evaluate("async () => (await chrome.storage.local.get('scheduled')).scheduled || []")
                w = [t for t in tasks if t.get("kind") == "watch"]
                if w and w[0].get("checks"):
                    met = w[0]
                    break
            check("vigia: conferiu e viu a condição", met and met.get("met") and met.get("done"), json.dumps(met)[:400] if met else "sem conferência")

            # 5. Tarefa programada
            panel2.fill("#input", "programe ler o título daqui a pouco")
            panel2.click("#send")
            panel2.wait_for_selector("text=Programar Tarefa?", state="attached", timeout=20000)
            panel2.click("button:has-text('Programar')")
            settle(panel2)
            before = len(fs.EXECUTIONS)
            print("esperando a tarefa programada (até 200 s)...", flush=True)
            ran = None
            for _ in range(100):
                time.sleep(2)
                tasks = sw.evaluate("async () => (await chrome.storage.local.get('scheduled')).scheduled || []")
                t = [t for t in tasks if t.get("kind") != "watch"]
                if t and t[0].get("runs"):
                    ran = t[0]
                    break
            check("tarefa: rodou", ran and ran["runs"][0]["ok"], json.dumps(ran)[:400] if ran else "não rodou")
            time.sleep(2)
            ex = [e for e in fs.EXECUTIONS[before:] if e["body"].get("result", {}) and e["body"]["result"]["data"]["origin"] == "tarefa programada"]
            check("tarefa: execução registrada com nxt", ex and ex[0]["auth"].startswith("Bearer nxt_"), json.dumps(ex)[:300])


        if not only or "novas" in only:
            novas(open_pair, settle, say, sw)

        if not only or "gravacao" in only:
            gravacao(open_pair, settle, say, sw)

        if not only or "automatico" in only:
            automatico(open_pair, settle, say, sw)

        if not only or "memoria" in only:
            memoria(open_pair, settle, say, sw, tempfile.mkdtemp(prefix="nexnav-docs-"))

        if not only or "rotinas" in only:
            # 6. Rotina: gravar, salvar como rascunho e rodar a publicada
            page3, panel3, tab3 = open_pair("/form")
            panel3.click("#openRoutines")
            panel3.click("#routinesBody button:has-text('Gravar')")
            panel3.wait_for_selector("#recordingBar:not([hidden])", timeout=10000)
            page3.fill("#nome", "Maria Souza")
            page3.fill("#tel", "81999990000")
            page3.click("#ok")
            time.sleep(1.5)
            bar = panel3.text_content("#recordingBar")
            check("rotina: passos gravados", "3 passo" in bar, bar)
            panel3.click("#recordingBar button:has-text('Concluir')")
            panel3.wait_for_selector("#routinesBody input", timeout=10000)
            panel3.fill("#routinesBody input >> nth=0", "Cadastro Teste")
            panel3.click("#routinesBody button:has-text('Salvar')")
            time.sleep(2)
            saved = list(fs.ROUTINES.values())
            check("rotina: rascunho criado no Web Pilot", saved and saved[0]["content"].get("options", {}).get("run_on") == "browser_extension",
                  json.dumps(saved)[:700])
            page3.reload()
            panel3.reload()
            panel3.wait_for_selector("#input")
            panel3.click("#openRoutines")
            panel3.wait_for_selector("#routinesBody button:has-text('Rodar')", timeout=10000)
            panel3.click("#routinesBody button:has-text('Rodar')")
            time.sleep(1)
            for i, inp in enumerate(panel3.query_selector_all("#routinesBody input")):
                inp.fill(["João Lima", "81911112222"][i] if i < 2 else "x")
            if panel3.query_selector("#routinesBody button.nx-btn--primary:has-text('Rodar')"):
                panel3.click("#routinesBody button.nx-btn--primary:has-text('Rodar')")
            for _ in range(30):
                time.sleep(1)
                if fs.ROUTINE_RUNS:
                    break
            result_text = page3.text_content("#r")
            run = fs.ROUTINE_RUNS[-1]["body"] if fs.ROUTINE_RUNS else None
            check("rotina: rodou na página e registrou", run and run["status"] == "succeeded" and "Salvo: João Lima" in result_text,
                  f"página: {result_text!r} execução: {json.dumps(run)[:500]}")

        bad = [e for e in errors if "favicon" not in e and "403" not in e]
        check("painel sem erros no console (fora a recusa 403 esperada)", not bad, json.dumps(bad)[:800])
        swerr = sw.evaluate("() => 0")
        ctx.close()
    fails = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(fails)}/{len(RESULTS)} passaram")


if __name__ == "__main__":
    main(sys.argv[1:] or None)
