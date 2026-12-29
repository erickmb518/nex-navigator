"""Fake nexStudio + scripted model + test pages, for the nex-navigator end-to-end run."""
import json, re, threading, time
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

LOG = []          # (method, path, auth, body)
EXECUTIONS = []
ROUTINES = {}       # id -> {name, content}
ROUTINE_RUNS = []
TASKS = {"n": 0}
PRICE = {"value": "R$ 845"}
CALLS = {"n": 0}
VAGA = {"open": False, "reserved": 0}
WRITES = []


def page_html(path, query):
    if path == "/lista":
        p = int(query.get("p", ["1"])[0])
        rows = "".join(f"<tr><td>Cliente {p}-{i}</td><td>Cidade {p}{i}</td></tr>" for i in range(1, 4))
        nxt = f'<a href="/lista?p={p+1}">Próxima</a>' if p < 3 else ""
        return f"<html><head><title>Lista p{p}</title></head><body><h1>Clientes - página {p} de 3</h1><table>{rows}</table>{nxt}</body></html>"
    if path == "/preco":
        return f"<html><head><title>Voo GRU-REC</title></head><body><h1>Voo GRU-REC</h1><p>Preço: {PRICE['value']}</p></body></html>"
    if path == "/form":
        return """<html><head><title>Portal</title></head><body><h1>Cadastro</h1><label>Nome <input id=nome></label>
        <label>Telefone <input id=tel></label><button id=ok type=button
        onclick="document.getElementById('r').textContent='Salvo: '+document.getElementById('nome').value">Salvar</button>
        <p id=r></p></body></html>"""
    if path == "/vaga":
        return """<html><head><title>Agenda</title></head><body><h1>Agenda</h1><p id=s>Sem vagas</p>
        <button type=button onclick="fetch('/reservar',{method:'POST'}).then(()=>{document.getElementById('s').textContent='Reservado'})">Reservar</button>
        <script>setInterval(()=>fetch('/vaga-estado').then(r=>r.text()).then(t=>{const s=document.getElementById('s');
        if(s.textContent!=='Reservado')s.textContent=t}),1000)</script></body></html>"""
    if path == "/vaga-estado":
        return "Vaga aberta" if VAGA["open"] else "Sem vagas"
    if path == "/ligacao":
        state = "Em chamada 00:05" if CALLS["n"] >= 3 else ("Não atendida" if CALLS["n"] else "Sem ligações")
        return f"""<html><head><title>Patricia</title></head><body><h1>Patricia</h1><p id=s>{state}</p>
        <button type=button onclick="fetch('/ligar',{{method:'POST'}}).then(()=>location.reload())">Ligação de voz</button>
        </body></html>"""
    if path == "/conversa":
        return """<html><head><title>Conversa</title></head><body><h1>Truco</h1>
        <div data-pre-plain-text="[21:33, 26/12/2026] Erick: "><span>Oi</span></div>
        <div data-pre-plain-text="[21:33, 26/12/2026] Truco: "><span>Oi</span></div></body></html>"""
    return None


def since_user(msgs):
    i = max(k for k, m in enumerate(msgs) if m["role"] == "user")
    return msgs[i], msgs[i + 1:]


def calls_of(rest):
    return [c for m in rest if m["role"] == "assistant" for c in m.get("tool_calls", [])]


def last_text(user, rest):
    for m in reversed(rest):
        if m["role"] == "tool":
            for r in m["results"]:
                if r.get("page"):
                    return r["page"]["text"], r["page"]["url"]
    return (user.get("page") or {}).get("text", ""), (user.get("page") or {}).get("url", "")


def tool_contents(rest):
    return [r.get("content", "") for m in rest if m["role"] == "tool" for r in m["results"]]


def call(_tool, **args):
    return {"id": f"c{time.time_ns()}", "name": _tool, "args": args}


def model(args):
    msgs = args["messages"]
    user, rest = since_user(msgs)
    text, url = last_text(user, rest)
    done = calls_of(rest)
    names = [c["name"] for c in done]
    ask = user["text"].lower()
    reply = lambda answer: [call("reply", answer=answer)]
    if args.get("digest"):
        price = re.search(r"R\$ \d+", text)
        return reply(f"Preço {price.group(0)}" if price else ("Clientes na lista" if "Cliente" in text else "Nada novo"))
    if args.get("watch") and "Vaga aberta" in args["watch"]:
        return [call("watch_result", met="Vaga aberta" in text, observation="Vaga aberta" if "Vaga aberta" in text else "Sem vagas",
                     message="Abriu vaga" if "Vaga aberta" in text else "")]
    if args.get("scheduled") and "Reservar" in user["text"]:
        if "click" not in names:
            return [call("click", ref=int(re.search(r"\[(\d+)\][^\n]*Reservar", text).group(1)))]
        return reply("Reservei: " + (re.search(r"Reservado|Sem vagas|Vaga aberta", text) or re.search("", "")).group(0))
    if args.get("watch") and "atendida" in args["watch"]:
        met = "Em chamada" in text
        return [call("watch_result", met=met, observation=re.search(r"(Em chamada \S+|Não atendida|Sem ligações)", text).group(0))]
    if args.get("batch_row") and "Tentativa" in user["text"]:
        if "click" not in names:
            return [call("click", ref=int(re.search(r"\[(\d+)\][^\n]*Ligação de voz", text).group(1)))]
        return [call("row_result", ok=True, note="Chamando")]
    if args.get("watch"):
        met = "R$ 790" in text
        seen = re.search(r"R\$ \d+", text)
        return [call("watch_result", met=met, observation="Preço visto: " + (seen.group(0) if seen else "?"),
                     message="A passagem caiu para R$ 790" if met else "")]
    if args.get("scheduled"):
        return reply(f"Tarefa feita na página '{url}'.")
    if args.get("batch_row"):
        return batch_row(user, rest, text, names)
    if "compare" in ask:
        if "tabs_list" not in names:
            return [call("tabs_list")]
        if "tab_read" not in names:
            listed = tool_contents(rest)[0]
            tab = re.search(r"\[(\d+)\] Voo GRU-REC", listed)
            return [call("tab_read", tab=int(tab.group(1)) if tab else 0)]
        return reply("Comparação: " + text.replace("\n", " / ")[:300])
    if "quando abrir vaga" in ask:
        if "watch_page" not in names:
            return [call("watch_page", condition="Aparecer Vaga aberta na agenda", summary="Reservar quando abrir vaga",
                         every_minutes=5, url=url, reload=False, then_do="Clique em Reservar para reservar a vaga")]
        return reply("Vigia: " + tool_contents(rest)[-1])
    if "resumo" in ask:
        if "schedule_digest" not in names:
            at = (datetime.now() + timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M")
            base = url.split("/vaga")[0]
            return [call("schedule_digest", summary="Resumo de teste", focus="preço e clientes",
                         sites=[base + "/preco", base + "/lista?p=1"], at=at, repeat="none")]
        return reply("Resumo: " + tool_contents(rest)[-1])
    if "salve como atalho" in ask:
        if "shortcut_save" not in names:
            return [call("shortcut_save", name="Cadastrar Pessoa", text="Registre {Nome} no portal", mode="act")]
        return reply("Atalho: " + tool_contents(rest)[-1])
    if "aprenda" in ask:
        if "site_note_save" not in names:
            return [call("site_note_save", note="O botão Salvar fica abaixo do Telefone")]
        return reply("Memória: " + tool_contents(rest)[-1])
    if "quais dicas" in ask:
        return reply("Dicas recebidas: " + json.dumps(args.get("site_notes"), ensure_ascii=False))
    if "documento" in ask:
        if "attachment_view" not in names:
            return [call("attachment_view", why="dados")]
        doc = [r for m in rest if m["role"] == "tool" for r in m["results"] if r.get("name") == "attachment_view"][-1]
        return reply(f"Documento: {doc.get('mime', 'nenhum')} com {len(doc.get('image', ''))} caracteres; "
                     + ("aviso no pedido" if "Documento anexado" in user["text"] else "sem aviso"))
    if "ligue" in ask:
        if "repeat_task" not in names:
            return [call("repeat_task", task="Clique em Ligação de voz", summary="Ligar para Patricia até atender",
                         stop_when="A ligação foi atendida (aparece Em chamada)", every_seconds=30, max_times=5)]
        return reply("Repetição: " + tool_contents(rest)[-1])
    if "olhe a tela" in ask:
        if "see_screen" not in names:
            return [call("see_screen", why="ver o título")]
        shot = [r for m in rest if m["role"] == "tool" for r in m["results"] if r.get("name") == "see_screen"][-1]
        return reply(f"Foto: {shot.get('mime', 'sem foto')} com {len(shot.get('image', ''))} caracteres. "
                     + shot.get("content", ""))
    if "cadastre" in ask:
        if "batch_start" not in names:
            return [call("batch_start", task="Preencha Nome com {Nome} e Telefone com {Telefone} e clique em Salvar",
                         summary="Cadastrar 3 pessoas", source="text", csv="Nome;Telefone\nAna;111\nBruno;222\nCaio;333",
                         start_url=url)]
        return reply("Relatório: " + tool_contents(rest)[-1])
    if "lista" in ask:
        adds = names.count("table_add")
        if names and names[-1] == "table_add" and adds < 3:
            base = url.split("?")[0]
            return [call("navigate", url=f"{base}?p={adds + 1}")]
        if adds < 3:
            rows = [[a, b] for a, b in re.findall(r"(Cliente \d-\d)\s*\|?\s*(Cidade \d+)", text)]
            if not rows:
                rows = [[l.strip(), ""] for l in text.splitlines() if "Cliente" in l][:3]
                rows = [[r[0], ""] for r in rows]
            return [call("table_add", **({"columns": ["Nome", "Cidade"]} if adds == 0 else {}), rows=[json.dumps(r) for r in rows],
                         source=f"página {adds + 1} de 3")]
        if "table_save" not in names:
            return [call("table_save", filename="Clientes Teste", summary="3 páginas")]
        return reply(f"Pronto: tabela salva. Resultados: {tool_contents(rest)[-1]}")
    if "como lead" in ask:
        if "ecosystem_write_tools" not in names:
            return [call("ecosystem_write_tools", system="spot")]
        if "ecosystem_write" not in names:
            nome = "Ana" if "ana" in ask else "Bia"
            return [call("ecosystem_write", tool="spot_lead_criar", summary=f"Criar o lead {nome} no nexSpot",
                         arguments_json=json.dumps({"nome": nome, "telefone": "5581999990000"}))]
        return reply("Gravação: " + tool_contents(rest)[-1])
    if "truco" in ask:
        if "ecosystem_tools" not in names:
            return [call("ecosystem_tools", system="chat")]
        if names.count("ecosystem_read") == 0:
            return [call("ecosystem_read", tool="chat_contacts_get", arguments_json='{"nome": "Truco"}')]
        if names.count("ecosystem_read") == 1:
            return [call("ecosystem_read", tool="chat_message_send", arguments={"texto": "oi"})]
        return reply("Dados: " + " || ".join(tool_contents(rest)[-2:]))
    if "avise" in ask:
        if "watch_page" not in names:
            return [call("watch_page", condition="O preço ficar abaixo de R$ 812 (hoje R$ 845)",
                         summary="Avisar quando a passagem baixar", every_minutes="5", url=url, reload=True)]
        return reply("Resultado da vigia: " + tool_contents(rest)[-1])
    if "programe" in ask:
        if "schedule_task" not in names:
            at = (datetime.now() + timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M")
            return [call("schedule_task", task="Ler o título da página", summary="Ler o título", at=at,
                         repeat="none", url=url)]
        return reply("Programação: " + tool_contents(rest)[-1])
    if "quem mandou" in ask:
        return reply("Página: " + " / ".join(l for l in text.splitlines() if "Mensagem de" in l))
    return reply("Olá! Entendi: " + user["text"])


def batch_row(user, rest, text, names):
    """One row of the batch scenario: Bruno fails on purpose; the others fill the form and check the result."""
    name = re.search(r"- Nome: (.+)", user["text"]).group(1).strip()
    phone = re.search(r"- Telefone: (.+)", user["text"]).group(1).strip()
    if name == "Bruno":
        return [call("row_result", ok=False, note="Falha simulada no Bruno")]
    ref = lambda word: int(re.search(r"\[(\d+)\][^\n]*" + word, text).group(1))  # noqa: E731
    if "type_text" not in names:
        return [call("type_text", ref=ref("Nome"), text=name)]
    if names.count("type_text") == 1:
        return [call("type_text", ref=ref("Telefone"), text=phone)]
    if "click" not in names:
        return [call("click", ref=ref("Salvar"))]
    if "read_page" not in names:
        return [call("read_page")]
    ok = f"Salvo: {name}" in text
    return [call("row_result", ok=ok, note=f"Salvo: {name}" if ok else "Não vi a confirmação")]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json"):
        data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(204, "")

    def do_GET(self):
        u = urlparse(self.path)
        LOG.append(("GET", self.path, self.headers.get("Authorization", ""), None))
        html = page_html(u.path, parse_qs(u.query))
        if html:
            return self._send(200, html, "text/html; charset=utf-8")
        if u.path == "/api/extensao/info":
            return self._send(200, {"contract": 1})
        if u.path == "/api/skills/web-pilot/artifacts":
            return self._send(200, [{"id": i, "name": r["name"], "artifact_type": "routine"} for i, r in ROUTINES.items()])
        m = re.match(r"^/api/skills/web-pilot/artifacts/(\d+)$", u.path)
        if m and int(m.group(1)) in ROUTINES:
            r = ROUTINES[int(m.group(1))]
            return self._send(200, {"id": int(m.group(1)), "name": r["name"], "draft": r["content"],
                                    "published": r["content"], "published_version": 1, "version": 1})
        if u.path == "/api/ecossistema/leitura/ferramentas":
            return self._send(200, [{"nome": "chat_contacts_get", "sistema": "chat", "descricao": "Contato",
                                     "argumentos": {"type": "object"}}])
        if u.path == "/api/ecossistema/escrita/ferramentas":
            return self._send(200, [{"nome": "spot_lead_criar", "sistema": "spot", "descricao": "Cria lead",
                                     "argumentos": {"type": "object"}}])
        self._send(404, {"detail": "não existe no falso"})

    def do_POST(self):
        u = urlparse(self.path)
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        auth = self.headers.get("Authorization", "")
        LOG.append(("POST", u.path, auth, body))
        if u.path.endswith("/tools/browse_assist_turn"):
            a = body["arguments"]
            return self._send(200, {"result": {"ok": True, "text": "", "tool_calls": model(a), "raw": None,
                                               "usage": {"provider": "nexstudio", "model": "falso",
                                                         "prompt_tokens": 100, "completion_tokens": 10}}})
        if u.path == "/api/skills/assisted-browsing/executions/external":
            EXECUTIONS.append({"auth": auth, "body": body})
            return self._send(201, {"id": f"e{len(EXECUTIONS)}"})
        if u.path == "/api/skills/web-pilot/artifacts":
            i = 7 + len(ROUTINES)
            ROUTINES[i] = {"name": body["name"], "content": body["content"]}
            return self._send(201, {"id": i, "name": body["name"], "warnings": []})
        if re.match(r"^/api/skills/web-pilot/artifacts/\d+/executions/external$", u.path):
            ROUTINE_RUNS.append({"auth": auth, "body": body})
            return self._send(201, {"id": "r1"})
        if u.path == "/api/ecossistema/leitura/chamar":
            if body["ferramenta"] == "chat_message_send":
                return self._send(403, {"detail": "muda o outro sistema; só consulta."})
            return self._send(200, {"ferramenta": body["ferramenta"], "resultado": {"nome": "Truco", "telefone": "5581999"},
                                    "cortado": False})
        if u.path == "/api/ecossistema/escrita/chamar":
            if body.get("confirmado") is not True:
                return self._send(428, {"detail": "sem aprovação"})
            WRITES.append(body)
            return self._send(200, {"ferramenta": body["ferramenta"], "resultado": {"id": 42}, "cortado": False})
        if u.path == "/reservar":
            VAGA["reserved"] += 1
            return self._send(200, {"ok": True})
        if u.path == "/ligar":
            CALLS["n"] += 1
            return self._send(200, {"ok": True})
        if u.path == "/api/extensao/tarefas":
            TASKS["n"] += 1
            return self._send(200, {"task_token": f"nxt_falso_{TASKS['n']}", "expires_at": time.time() + 86400})
        if u.path in ("/api/extensao/tarefas/renovar", "/api/extensao/tarefas/cancelar"):
            return self._send(200, {"expires_at": time.time() + 86400})
        self._send(404, {"detail": "não existe no falso"})


def start(port=8799):
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
