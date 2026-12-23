# O que a extensão precisa da plataforma

A extensão funciona inteira contra o console local do plugin. Para funcionar com o nexStudio de verdade, faltam três
coisas, todas no nexStudio. **O nexID não muda.**

## 1. Entrada da extensão pelo nexStudio (mudança no `estudio-ia`)

Implementar o contrato `docs/CONTRATO_ENTRADA.md`: quatro rotas em `/api/extensao/` (informação, página de entrada com
**Permitir**, troca do código com PKCE e saída) e uma credencial própria do nexStudio que **só vale para o assistente**.

Por que por aqui e não com um cliente da extensão direto no nexID:

- O nexID hoje só aceita sistemas que se identificam com chave privada (`private_key_jwt`), e uma extensão não guarda
  segredo. Entrar pelo nexStudio mantém o nexID como está.
- O token do nexID vale para toda a API do nexStudio, com todas as permissões da pessoa (o nexStudio aceita token de
  qualquer cliente do nexID). A credencial da extensão vale para uma rota só: se for roubada ou se alguém instalar uma
  cópia modificada da extensão, o estrago fica limitado ao assistente.
- A pessoa vê e confirma o que a extensão vai poder fazer, e o nexStudio pode revogar a qualquer momento.

O endereço de retorno da extensão é fixo (`https://mldohlkdonelmdglikchbdabodcoinod.chromiumapp.org/`): vem da chave
pública em `manifest.json`, então é o mesmo em toda máquina, no Chrome e no Edge, enquanto a extensão for carregada
pela pasta. Se um dia ela for para a Chrome Web Store, a loja dá outro identificador e esse endereço entra na lista
`EXTENSAO_RETORNOS`.

## 2. Registro do custo de IA no nexStudio (mudança no `estudio-ia`)

Hoje o custo de IA de um plugin só é gravado em `llm_usage_logs` no fim de uma execução
(`agents/Skills/host_service.py`). A rota de ferramentas (`agents/Skills/tool_service.call_tool`) não grava nada, então
as conversas da extensão não aparecem no custo.

Proposta:

- Em `tool_service.call_tool`, quando a resposta da ferramenta trouxer `usage` com `model`, `prompt_tokens` e
  `completion_tokens` (formato da `browse_assist_turn`), chamar `libs.llm_tracker.record_llm_call(
  agent_type=f"skill:{skill_id}", model=..., prompt_tokens=..., completion_tokens=..., subagent_name=tool,
  metadata={"provider": ...})` com a empresa e a pessoa. Uso inválido não derruba a resposta, só não é gravado (com
  log).
- Opcional: documentar `usage` como campo reconhecido na resposta de ferramentas em `docs/skills/`.

Achado no mesmo lugar: `skill_executions` não está em `VALID_PARENT_TABLES` (`libs/llm_tracker.py`), então os totais de
custo por execução de habilidade provavelmente não estão sendo somados.

## 3. Atualizar a habilidade no nexStudio

A extensão precisa do plugin Navegação Auxiliada na versão **0.3.0** (ferramenta `browse_assist_turn`, com apontar e
destacar). Quem administra o nexStudio usa **Atualizar** na habilidade (o contrato fixa as ferramentas na ativação; sem
atualizar, a rota responde 404 e o painel diz que a habilidade não está pronta). Cada pessoa cadastra a própria chave
em **Minha Chave**.
