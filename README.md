# Navegação Auxiliada (extensão nex-navigator)

Assistente de navegação da nexNation para **Chrome e Edge**: um painel ao lado da página que conversa sobre a aba
aberta e age nela, com os seus logins. No modo **Perguntar** ele só lê; no modo **Agir** ele clica, escreve e navega,
e compras, envios, exclusões, senhas e cartões esperam a sua aprovação num cartão **Aprovar / Recusar**. Não há limite
de passos: ele trabalha até responder, até você apertar **Parar** ou até dez ações seguidas falharem.

Como o Coach do nexStudio, ele vê e aponta elementos: o botão de **mira** ao lado da caixa de mensagem deixa você
apontar elementos da página para perguntar sobre eles (o clique só aponta, o site não recebe), o assistente pode
**mostrar** um elemento rolando até ele e destacando com um rótulo, e os elementos citados na resposta viram selos que
destacam o elemento ao passar o mouse.

A IA não roda na extensão. A cada passo o painel chama a habilidade **Navegação Auxiliada** do nexStudio
(`browse_assist_turn`, plugin `erickmb518/skill-navigator`) com uma credencial que o nexStudio dá à extensão quando você
entra. Por padrão o assistente usa a **IA do nexStudio**: ninguém cadastra chave e o custo fica na empresa. Se preferir
Gemini, OpenAI ou Claude com a sua chave, cadastre-a no nexStudio; a chave nunca chega ao navegador.

## Instalar (sem loja)

1. Baixe este repositório (Code > Download ZIP, ou `git clone`) e descompacte.
2. Abra `chrome://extensions` (no Edge, `edge://extensions`) e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta do repositório (a que tem o `manifest.json`).
4. Fixe o ícone da bússola na barra e clique nele: o painel abre ao lado.

Para atualizar, baixe de novo e clique em **Recarregar** no cartão da extensão.

## Usar com o nexStudio

1. No painel, clique em **Entrar**: abre a página do nexStudio, onde você entra com o login de sempre e clica em
   **Permitir**. A extensão recebe uma credencial do nexStudio que só vale para o assistente (nunca o seu token do
   nexID); **Sair** a revoga.
2. Pronto: o fornecedor padrão é a **IA do nexStudio** (precisa da Navegação Auxiliada 0.4.0). Só se você escolher
   Gemini, OpenAI ou Claude nas configurações do painel, abra no nexStudio Habilidades > Navegação Auxiliada >
   **Minha Chave** e cadastre a chave desse fornecedor.

Isso depende de três coisas do nexStudio, descritas em `docs/PEDIDO_PLATAFORMA.md`: a entrada da extensão
(`docs/CONTRATO_ENTRADA.md`), a habilidade na versão 0.4.0 e (para o custo aparecer) o registro de uso na rota de
ferramentas. O nexID não muda.

## Tarefas programadas

No modo **Agir**, peça algo para depois ("mande um oi para o Truco daqui a 5 minutos", "todo dia às 8h, abra o
relatório e me resuma"). O assistente mostra o que vai fazer, quando e onde, e você clica em **Programar**. Na hora, a
extensão roda a tarefa sozinha, mesmo com o painel fechado, numa aba do site (a que estiver aberta ou uma nova em
segundo plano), e mostra uma notificação com o resultado.

- Sem ninguém olhando, uma ação sensível só roda se a tarefa aprovada pede aquele tipo de ação (enviar, comprar,
  excluir...). Escrever senha ou cartão é sempre recusado.
- O navegador precisa estar aberto e a extensão conectada ao nexStudio. Se a hora passar com o navegador fechado (mais
  de 15 minutos), aquela vez é pulada e a notificação avisa.
- Cada tarefa recebe do nexStudio uma autorização própria quando você clica em **Programar**: ela roda mesmo depois de
  a sua entrada na extensão vencer ou de o navegador fechar e abrir. Essa autorização só chama o assistente para
  aquela tarefa, vale até a hora dela (até 30 dias; a que repete renova a cada execução) e cai quando você cancela a
  tarefa, clica em **Sair** ou o seu acesso muda. Depois disso, clique em **Entrar**: as tarefas pedem nova
  autorização sozinhas.
- A tarefa trabalha com a aba em segundo plano. Se o site recusar a escrita assim (o WhatsApp Web pode recusar), a aba
  vem para a frente só durante a tarefa e depois a aba em que você estava volta.
- Programa para até 29 dias à frente (ou uma tarefa que repete).
- O ícone de relógio no alto do painel abre **Programadas**: próxima execução, últimos resultados e **Cancelar**.
- Precisa da Navegação Auxiliada 0.6.1 no nexStudio.

## Planilhas, ecossistema e voz

- "Pegue todos os clientes desta lista, passando pelas 12 páginas": o assistente junta as linhas e baixa um CSV
  (abre no Excel). A tabela também fica na execução do nexStudio.
- "Cadastre este lead do nexSpot neste portal": o assistente consulta os outros sistemas da nexNation da sua empresa
  (só leitura) e preenche no modo Agir, com a sua aprovação.
- Microfone: fale em vez de escrever. Ele envia depois de 5 segundos de silêncio, e a resposta é lida em voz alta.
  Depois de ler, ele ouve por mais 5 segundos: se você falar, é o próximo pedido, e a conversa segue sem tocar no
  painel. Silêncio, um clique no microfone ou "parar" encerram.
- Ouvir Ligação (botão de fone): transcreve a ligação em viva-voz enquanto você atende. Pergunte por escrito ou diga
  "assistente, o que ele pediu?". A transcrição fica só no painel e some ao encerrar.
- "Salve este contato como lead no nexSpot": no modo Agir, o assistente grava nos outros sistemas da nexNation em seu
  nome, sempre com o cartão de aprovação.
- Tudo o que o assistente faz aparece em Habilidades → Execuções, no nexStudio, com o custo em tokens.

## Lote, outras abas e tela

- **Lote:** anexe um CSV pelo clipe ao lado da mensagem (ou cole as linhas, ou use a tabela montada na conversa) e
  peça "cadastre estes leads neste portal", no modo Agir. Você aprova o lote e acompanha a primeira linha. Se ela der
  certo, clique em **Seguir** para as outras rodarem sozinhas. Até 500 linhas, e campos de senha e de cartão são
  sempre recusados. No fim, o relatório (Feita / Com Erro) é baixado como planilha. Planilha do Excel: salve como CSV.
- **Outras abas:** "compare os preços destas 4 abas" vira uma tabela; "copie o cadastro da outra aba para este
  formulário" lê a outra aba e preenche esta. O assistente só lê as outras abas.
- **Repetir até acontecer:** "ligue de novo a cada minuto e meio até ela atender" ou "até eu pedir para parar". Você
  aprova uma vez, e o assistente tenta, espera, confere e repete (de 30 s a 1 h, até 30 vezes, no máximo 2 horas).
  Deixe o painel aberto; **Parar** encerra.
- **Documento:** anexe uma foto ou um PDF pelo clipe (RG, contrato, nota fiscal) e peça "preencha este formulário
  com este documento". O assistente usa só o que está escrito e diz o que não achou.
- **Tela:** para gráfico, imagem ou PDF aberto no navegador, o assistente fotografa a aba (ela precisa estar na frente).

## Atalhos e memória

- **Atalhos:** depois de um pedido que você repete, diga "salve isso como atalho". O que muda vira campo. O ícone de
  raio, no alto do painel, abre os atalhos: **Rodar** pede os campos e envia o pedido.
- **Memória por site:** o assistente guarda o que aprende em cada site (onde fica cada coisa, o caminho que deu certo)
  e usa nas próximas vezes. As dicas aparecem em Atalhos, na seção Memória, onde você apaga a que estiver errada. Fica
  só neste navegador.

## Vigias

Peça "me avise quando...", em qualquer modo: "quando o preço desta passagem cair", "quando o Truco responder", "quando
sair o boleto no portal". Você aprova o cartão **Vigiar Página?** e a extensão confere a página de tempos em tempos (de
5 em 5 minutos a de 3 em 3 horas, por até 7 dias), só lendo. A notificação sai quando a condição acontece; a vigia
termina aí. Para uma fila ("me avise quando qualquer cliente desta fila responder"), a vigia continua depois de
avisar e avisa cada novidade até o fim do prazo. No modo Agir, a vigia também pode agir quando acontecer ("quando abrir vaga, reserve"): a ação é aprovada junto com
a vigia e roda sozinha. Para um resumo de vários sites, peça "todo dia às 8h me diga o que há de novo nestes sites":
chega uma notificação única, e o texto completo fica em Programadas. Cada conferência usa a IA, então prefira intervalos de 15 minutos ou mais. O navegador precisa estar
aberto. A vigia fica em **Programadas**, onde você cancela.

## Rotinas do Web Pilot

Mostre uma vez, repita quando quiser. No cabeçalho do painel, **Rotinas**:

1. **Gravar:** abra a página onde o caminho começa, clique em Gravar e faça o caminho normalmente. A barra vermelha
   conta os passos; clique em **Concluir** no fim.
2. **Revisar:** dê um nome, tire passos que sobraram e marque quais valores mudam a cada vez (viram campos). Senha é
   sempre campo e nunca é guardada.
3. **Salvar:** a rotina vai para o Web Pilot do nexStudio como rascunho. Abra, revise e publique por lá.
4. **Rodar:** as publicadas aparecem em Rotinas; escolha, preencha os campos e rode na aba aberta. O resultado aparece
   na conversa e a execução fica registrada no nexStudio.

Precisa do Web Pilot 0.9.6 instalado na empresa e das permissões Ler e Editar Habilidades. Captcha, captura de tela e
download só rodam no servidor do Web Pilot.

## Testar sem o nexStudio (console local)

1. No repositório do plugin (`skill-navigator`), rode `bash dev/rodar_local.sh` (console em `http://127.0.0.1:8792`).
2. No painel, abra **Configurações**, escolha **Console Local** e cole uma **Chave de Teste** do fornecedor. Ela fica
   só na memória do navegador e some quando ele fecha.

## Desenvolvimento

```bash
npm test                                   # testes unitários (Node 20, sem dependências)
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest -q tests/e2e    # o painel num Chromium de verdade, com loja e modelo simulados
bash scripts/empacotar.sh                  # zip só com o que a extensão usa (dist/)
```

O teste de ponta a ponta usa o Chromium completo do Playwright (`playwright install chromium`). Em máquinas sem as
bibliotecas do sistema, aponte pastas extras em `BROWSER_EXTRA_LIBS` (separadas por `:`). Com `NAV_CONSOLE_URL` ele
também confere a cadeia extensão → console → plugin.

| Pasta | O que é |
|---|---|
| `manifest.json` | Manifest V3; `key` fixa o identificador da extensão (endereço de retorno do login). |
| `src/panel/` | O painel lateral (conversa, cartões de aprovação, conta, configurações). |
| `src/lib/agent.js` | O laço do agente (sem dependência do Chrome, testado no Node). |
| `src/lib/page.js` | Funções injetadas na aba: leitura com números de elemento, descrição e ações. |
| `src/lib/pointer.js` | Modo mira, marcação e destaque de elementos na página (como o widget do Coach). |
| `src/lib/sensitive.js` | Regra das ações que pedem aprovação (a mesma do plugin). |
| `src/lib/backend.js` | Chamada da ferramenta no nexStudio ou no console local. |
| `src/lib/studio_login.js` | Entrada pelo nexStudio (código de uso único, PKCE S256, renovação, saída). |

## Limites conhecidos

- Os cliques e teclas são eventos de página, não do teclado real: alguns sites ignoram esses eventos.
- Páginas internas do navegador (`chrome://`), a loja de extensões e o leitor de PDF não podem ser lidos.
- Um trabalho por vez: enquanto o assistente age numa aba, as outras esperam.
- A conversa de cada aba fica na memória do navegador e some quando ele fecha.

Avisos de terceiros em `NOTICE.md`.
