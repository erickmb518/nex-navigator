# Pedido ao Web Pilot: rotinas gravadas na extensão

Pedido da extensão **Navegação Auxiliada** (`erickmb518/nex-navigator`) ao plugin **Web Pilot**
(`erickmb518/skill-webpilot`, 0.9.5, contrato 1.7). Lido sem alterar o plugin em 2026-12-26.

## A ideia

A pessoa faz um caminho uma vez no **próprio navegador**, com os logins dela, e a extensão grava. A gravação vira uma
**Rotina do Web Pilot em rascunho**, que a pessoa revisa, publica e usa nas telas que o Web Pilot já tem. A rotina roda
por um de dois caminhos:

- **No servidor (Web Pilot, como hoje):** sites que abrem sem a sessão da pessoa. Pode ser programada, chamada pelo
  Coach ou por outros sistemas.
- **Na extensão:** sites que só funcionam com a sessão da pessoa (WhatsApp Web, banco com código no celular, portal
  com login que o servidor não tem). A extensão lê a rotina publicada e executa os mesmos passos na aba da pessoa.

O Web Pilot continua dono da rotina: formato, validação, versões, publicação e execução no servidor. A extensão só
grava e, quando precisa da sessão da pessoa, executa.

## O que já serve, sem mudar nada

- **Formato da rotina** (`artifact_types[routine]`): `engine`, `start_url`, `params`, `steps` com `goto`, `click`,
  `fill`, `select`, `press`, `wait_for`, `wait`, `scroll`, `extract_*` e `assert`, além de `{{params.*}}` e
  `{{vars.*}}`. A extensão grava nesse formato, com motor `browser` e seletores CSS.
- **Validação dupla:** o rascunho entra pelo salvamento de artefatos do nexStudio, que confere o esquema e chama o
  `validate_routine` do Web Pilot. A extensão não precisa de ferramenta nova para salvar.
- **Regras do Estúdio ao vivo**, que a gravação da extensão vai seguir igual:
  - valor igual ao exemplo de um parâmetro vira `{{params.<nome>}}`;
  - senha só entra por parâmetro (`PASSWORD_NEEDS_PARAM`);
  - parâmetro com nome de senha aparece mascarado no histórico.

## O que pedimos ao Web Pilot

1. **Onde a rotina roda: `options.run_on`.**
   - **Campo:** `"server"` (padrão, como hoje) ou `"browser_extension"`. É a rotina gravada na extensão que precisa da
     sessão da pessoa.
   - **No servidor:** uma execução de rotina `browser_extension` falha logo, com um erro acionável (sugestão de código:
     `RUNS_IN_EXTENSION`, "Esta rotina usa a sessão da pessoa e roda pela extensão Navegação Auxiliada"), sem abrir o
     navegador.
   - **Na tela:** o editor mostra o campo, com rótulo curto (sugestão: "Onde Roda": Servidor ou Navegador da Pessoa).
   - **Esquema:** hoje `options` tem `additionalProperties: false`, então sem esse campo o rascunho da extensão é
     recusado.
2. **Formato da rotina como contrato.**
   - **Documento:** um `docs/formato-rotina.md` com o que cada ação faz, em especial:
     - os seletores aceitos (CSS e `text=...`, com a regra exata do `text=`);
     - quando `{{vars.*}}` é resolvido;
     - o que `optional`, `timeout_ms` e `state` mudam.
   - **Combinado:** mudança que quebre rotinas existentes (ação removida, campo renomeado, significado novo) vira
     versão nova do plugin com aviso no CHANGELOG. A extensão vai ter um executor próprio desse formato e precisa saber
     quando ele mudar.
3. **(Opcional) Origem da rotina.**
   - **Campo:** `options.recorded_with` (sugestão: `"nex-navigator"`), só informativo, para a tela mostrar "Gravada no
     navegador".
   - **Se preferirem não criar:** a extensão escreve isso na `description`.

## O que fica com a gente (nexStudio e extensão)

- **nexStudio:**
  - a credencial da extensão passa a alcançar, na habilidade `web-pilot`, criar rascunho de rotina, ler as rotinas
    publicadas e registrar a execução feita na extensão;
  - a página Permitir passa a mostrar isso;
  - as permissões da extensão incluem as do Web Pilot.
- **Execução feita na extensão aparece em Execuções:** precisa de uma forma de o nexStudio registrar uma execução que
  rodou fora do plugin. Isso é contrato do nexStudio, não do Web Pilot. Quando estiver desenhado, mandamos para
  conferirem se o resultado segue o `result_schema` da rotina.
- **Extensão:** botão **Gravar**, sugestão de parâmetros pela IA, executor do formato da rotina e conserto de seletor
  quando a página mudar. A correção volta como **novo rascunho** da rotina, nunca na versão publicada.

## Perguntas

1. `run_on` em `options` está bom, ou preferem outro lugar ou nome?
2. O `text=` segue exatamente o Playwright (texto visível, sem diferenciar maiúsculas, correspondência parcial)?
3. Há passos que o Web Pilot quer proibir em rotina que roda na extensão? Por exemplo, `solve_captcha` por serviço
   pago, ou `download` acima de algum tamanho.
4. Algum plano de mudar o formato de `steps` nas próximas versões?
