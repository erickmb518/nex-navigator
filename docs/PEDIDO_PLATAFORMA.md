# O que a extensão precisa da plataforma

A extensão funciona inteira contra o console local do plugin. Para funcionar com o nexStudio de verdade, faltam três
coisas, todas fora deste repositório.

## 1. Cliente da extensão no nexID (operador / SRE)

Cadastrar um cliente OAuth **público** (sem segredo) no nexID:

| Campo | Valor |
|---|---|
| Identificador do cliente | `nex-navigator` |
| Tipo | público, sem segredo (`token_endpoint_auth_method: none`) |
| PKCE | obrigatório, `S256` |
| Concessões | `authorization_code` e `refresh_token` |
| Endereço de retorno | `https://mldohlkdonelmdglikchbdabodcoinod.chromiumapp.org/` |
| Escopos | `openid profile email` |
| Recurso (audiência do token) | `urn:nexnation:estudio-ia` (`aud` = `estudio-ia`) |

O identificador da extensão (`mldohlkdonelmdglikchbdabodcoinod`) é fixo: vem da chave pública em `manifest.json`, então
o endereço de retorno é o mesmo em toda máquina, no Chrome e no Edge, enquanto a extensão for carregada pela pasta.
Se um dia ela for para a Chrome Web Store, a loja dá outro identificador e o endereço de retorno muda.

O nexStudio já aceita o token do nexID como `Bearer` de qualquer cliente cuja audiência seja `estudio-ia`
(`libs/acesso/nexid/portador.py`); não precisa de mudança para isso. A pessoa precisa ter, no token, a permissão
`estudio-ia:habilidades.executar` (exigida pela rota `POST /api/skills/*/tools/*`) e a funcionalidade da habilidade
ligada na empresa dela (`estudio-ia:plugin_assisted-browsing`), e uma conta no nexStudio (a conta é criada na primeira
entrada pela tela do nexStudio).

## 2. Registro do custo de IA no nexStudio (mudança no `estudio-ia`)

Hoje o custo de IA de um plugin só é gravado em `llm_usage_logs` no fim de uma execução
(`agents/Skills/host_service.py`). A rota de ferramentas (`agents/Skills/tool_service.call_tool`) não grava nada, então
as conversas da extensão não aparecem no custo.

Proposta (pequena, no `estudio-ia`):

- Em `tool_service.call_tool`, quando a resposta da ferramenta trouxer `usage` com `model`, `prompt_tokens` e
  `completion_tokens` (formato da `browse_assist_turn`), chamar `libs.llm_tracker.record_llm_call(
  agent_type=f"skill:{skill_id}", model=..., prompt_tokens=..., completion_tokens=..., subagent_name=tool,
  metadata={"provider": ...})` com a empresa e a pessoa da sessão. Uso inválido não derruba a resposta, só não é
  gravado (com log).
- Opcional: documentar `usage` como campo reconhecido na resposta de ferramentas em `docs/skills/`.

Achado no mesmo lugar: `skill_executions` não está em `VALID_PARENT_TABLES` (`libs/llm_tracker.py`), então os totais de
custo por execução de habilidade provavelmente não estão sendo somados.

## 3. Atualizar a habilidade no nexStudio

A extensão 0.2.0 precisa do plugin Navegação Auxiliada na versão **0.3.0** (ferramenta `browse_assist_turn`, com
apontar e destacar). Quem administra o nexStudio
usa **Atualizar** na habilidade (o contrato fixa as ferramentas na ativação; sem atualizar, a rota responde 404 e o
painel diz que a habilidade não está pronta). Cada pessoa cadastra a própria chave em **Minha Chave**.
