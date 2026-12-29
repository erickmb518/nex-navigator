# Histórico de versões

## 0.11.0 (2026-12-29)

- **Novo: gravar nos outros sistemas da nexNation.** No modo Agir, "salve este contato como lead no nexSpot" ou "crie
  o contato no nexChat". Cada gravação mostra o cartão **Gravar Dados?** com o sistema, o resumo e os campos, e só
  acontece depois do Aprovar. Ela é feita em seu nome, com as suas permissões no sistema. Excluir, cancelar e
  configurar continuam só no próprio sistema. Precisa do nexStudio com a gravação liberada.
- **Novo: Ouvir Ligação.** O botão de fone, ao lado do microfone, transcreve a ligação em viva-voz (você e o cliente).
  Pergunte por escrito ou diga "assistente, o que ele pediu?": a resposta usa a transcrição e termina com o próximo
  passo. A transcrição fica só no painel, vai para a IA só quando você pergunta e é apagada ao encerrar. Nada é lido
  em voz alta enquanto a ligação é ouvida. Antes de começar, o painel lembra de avisar o cliente quando a lei ou a
  empresa pedir.

## 0.10.6 (2026-12-29)

- Voz: depois de ler a resposta, o microfone espera 5 segundos (antes, 8) pelo próximo pedido antes de desligar.

## 0.10.5 (2026-12-29)

- Voz num botão só: o botão de ondas saiu. O microfone envia depois de 5 segundos de silêncio, lê a resposta e volta a
  ouvir por 8 segundos. Se você falar, é o próximo pedido; em silêncio, ele desliga sozinho. Um clique no microfone
  ou dizer "parar" encerram a qualquer momento.

## 0.10.4 (2026-12-29)

- Voz: o microfone e a conversa contínua só enviam depois de 5 segundos de silêncio. Pausas curtas para pensar não
  cortam mais a frase. Apertar o microfone envia na hora; desligar a conversa contínua descarta o que estava sendo
  ditado.

## 0.10.3 (2026-12-29)

- Corrigido: numa conversa longa (WhatsApp), o assistente dizia que a última mensagem era uma antiga, porque lia só
  o começo da página. Agora todo pedido manda o início e o fim da página juntos, como a vigia já fazia desde a 0.10.2.

## 0.10.2 (2026-12-29)

- Corrigido: a vigia não via a resposta numa conversa longa (WhatsApp), porque cada conferência lia só o começo da
  página, onde fica o aviso de mensagens mais antigas. Agora a conferência da vigia e cada site do resumo mandam o
  início e o fim da página juntos, e as mensagens novas ficam no fim.

## 0.10.1 (2026-12-29)

- Corrigido: depois de **Olhar a Tela**, a IA do nexStudio recusava o pedido ("Requests ending with a model turn are
  not supported"). A correção é no plugin, que agora manda a foto no formato do Gemini 3; a extensão só acompanha o
  número da versão.

## 0.10.0 (2026-12-28)

- **Novo: vigia que age.** Agora dá para pedir "quando abrir vaga, reserve" ou "quando o cliente responder, mande a
  proposta", no modo Agir. O cartão **Vigiar Página?** mostra a ação. Com o sim, quando a condição acontece, a ação
  roda na hora, sem perguntar de novo (senha e cartão continuam recusados), e a notificação "Aconteceu e Agi" diz o
  que foi feito.
- **Novo: resumo do dia.** "Todo dia às 8h me diga quem respondeu no WhatsApp e que boletos vencem no portal" vira o
  cartão **Programar Resumo?**. O resumo passa por até 6 sites, em cada um só lê, e chega numa notificação única. O
  texto completo fica em Programadas. As abas que ele abre são fechadas no fim.
- **Novo: conversa por voz contínua.** O botão de ondas, ao lado do microfone, liga a conversa: o painel ouve, envia,
  lê a resposta em voz alta e volta a ouvir sozinho. Dizer "parar" ou apertar o botão de novo encerra. Ele nunca
  ouve enquanto fala, então não escuta a própria voz.

## 0.9.9 (2026-12-28)

- **Novo: atalhos.** Depois de um pedido que você repete, diga "salve isso como atalho". O que muda a cada vez vira
  um campo ({Mês}, {Cliente}). O ícone de raio, no alto do painel, abre **Atalhos**: **Rodar** pede os campos e envia
  o pedido no modo certo, e **Excluir** apaga. Até 30 atalhos, guardados só neste navegador.
- **Novo: memória por site.** O assistente guarda dicas do que aprendeu num site, como onde fica cada coisa, que campo
  é obrigatório e que caminho funcionou. Ele usa essas dicas nas próximas vezes naquele site, inclusive em lotes,
  repetições, tarefas programadas e vigias. Guarda até 20 dicas por site, sem dado de pessoa, cliente, valor ou senha.
  Você vê e apaga cada dica em **Atalhos → Memória**.
- **Novo: preencher a partir de um documento.** O clipe aceita foto (JPG, PNG) e PDF, além da planilha. Peça
  "preencha este formulário com este RG": o assistente lê o documento e preenche só com o que está escrito, dizendo o
  que não achou. Fotos são reduzidas antes de enviar, e o PDF vai até 2,5 MB. Nada fica guardado quando o painel fecha.

## 0.9.8 (2026-12-28)

- **Novo: repetir até acontecer.** "Ligue para a Patricia e ligue de novo a cada minuto e meio até ela atender" (ou
  "até eu pedir para parar") vira o cartão **Repetir Tarefa?**. Com o sim, a extensão faz a tentativa, espera, confere a
  condição só lendo a página e repete. Para quando a condição acontece, no limite de vezes (até 30), em 2 horas ou em
  **Parar**. O intervalo vai de 30 s a 1 h. O painel precisa ficar aberto, e cada tentativa e conferência aparece na
  conversa.

## 0.9.7 (2026-12-28)

- **Novo: lote a partir de planilha.** "Cadastre estes leads" repete a tarefa para cada linha de uma planilha (CSV
  anexado pelo clipe ao lado da mensagem, texto colado ou a tabela montada na conversa), até 500 linhas. A pessoa
  aprova o lote; a primeira linha roda com ela olhando e, se ela mandar seguir, as outras rodam sozinhas (campo de
  senha e de cartão continuam recusados). Linha com erro não para o lote; no fim o relatório (Feita / Com Erro e o
  motivo) é baixado como planilha e resumido na conversa. Parar interrompe entre linhas.
- **Novo: outras abas.** O assistente lista e lê as abas abertas da janela sem sair da aba da conversa: compara
  preços de várias abas numa tabela e passa o cadastro de uma aba para o formulário desta.
- **Novo: enxergar a tela.** Para gráfico, imagem ou PDF aberto no navegador, o assistente fotografa a aba da
  conversa (precisa estar na frente) e manda a imagem à IA. Só a foto mais recente fica na conversa, e fotos não são
  guardadas quando o painel fecha.
- **Novo: vigia contínua.** "Me avise quando qualquer cliente desta fila responder" continua vigiando depois do
  primeiro aviso e avisa cada novidade até o fim do prazo.

## 0.9.6 (2026-12-28)

- Acompanha o plugin 0.9.6 (vigia conta resposta no mesmo minuto pela ordem da conversa). Sem mudança na extensão.

## 0.9.5 (2026-12-28)

- **Melhoria:** a vigia de página que se atualiza sozinha (WhatsApp Web, sem recarregar) faz a primeira conferência
  20 s depois da aprovação, e não mais 1 minuto. As vigias que recarregam a página continuam com 1 minuto.

## 0.9.4 (2026-12-27)

- **Correção:** a leitura da página diz quem mandou cada mensagem em apps de conversa (WhatsApp Web), como
  "Mensagem de [21:33, 26/12/2026] Truco:". Sem isso a vigia "me avise quando ele responder" confundia a resposta com
  a mensagem da própria pessoa quando as duas tinham o mesmo texto e a mesma hora. Teste de ponta a ponta novo.

## 0.9.3 (2026-12-26)

- **Correção:** a planilha aceita cada linha como texto JSON (`["Ana", "Recife"]`), o formato do plugin 0.9.3 (o
  Gemini recusa lista de listas nas ferramentas). Linha como lista continua aceita; texto que não é JSON vira uma
  linha separada por tabulação.

## 0.9.2 (2026-12-26)

- **Correção:** a consulta ao ecossistema manda os argumentos em `arguments_json` (texto JSON), o formato que o
  plugin 0.9.2 declara para a IA do nexStudio; `arguments` como objeto continua aceito. JSON inválido é recusado com
  o que mandar.

## 0.9.1 (2026-12-26)

- **Correção:** a tarefa programada rodava em qualquer aba do mesmo site, mesmo numa página diferente da programada
  (num portal, isso podia ser a tela errada). Agora ela só reaproveita uma aba já na mesma página; senão abre a página
  numa aba nova (`samePage` em `src/lib/scheduler.js`). A vigia que lê a aba aberta (WhatsApp Web) prefere a mesma
  página e só depois outra do site.
- **Teste de ponta a ponta** em `tests/e2e/`: a extensão num Chromium de verdade contra um nexStudio falso, com 21
  conferências (painel, execuções, planilha, ecossistema, vigia, tarefa programada e rotinas).

## 0.9.0 (2026-12-26)

- **Execuções no nexStudio:** cada conversa e cada tarefa programada vira uma execução da habilidade em Habilidades →
  Execuções ("No Navegador"), com o pedido, a resposta, as páginas, os passos, as ações recusadas, os tokens e a
  tabela extraída (`src/lib/run_log.js`, `src/lib/studio_api.js`). As conferências das vigias não entram.
- **Extrair para planilha:** "pegue todos os clientes desta lista, passando pelas 12 páginas". O assistente junta as
  linhas página a página (`table_add`) e baixa um CSV que abre direto no Excel (`table_save`, separador `;`), que
  também fica guardado na execução do nexStudio (até 500 linhas) (`src/lib/table.js`). Nova permissão: Downloads.
- **Dados do ecossistema:** "cadastre este lead do nexSpot neste portal", "responda com os dados do cliente do
  nexChat". O assistente consulta os outros sistemas da nexNation que a sua empresa usa, pelo nexStudio e só em
  leitura (`ecosystem_tools`, `ecosystem_read`). Preencher o portal continua no modo Agir, com a sua aprovação.
- **Voz:** botão de microfone ao lado de Enviar. Você fala, o texto aparece enquanto você fala e vai sozinho quando
  você para; a resposta a uma mensagem falada é lida em voz alta. Clicar de novo para de ouvir ou de falar. Na
  primeira vez, uma aba pede a permissão do microfone (`src/panel/voice.js`, `mic.html`).
- Precisa da Navegação Auxiliada 0.9.0 e do nexStudio com as rotas novas. Versão igual à do plugin.

## 0.8.0 (2026-12-26)

- **Vigias ("me avise quando..."):** em qualquer modo, peça "me avise quando o preço desta passagem cair", "quando o
  Truco responder" ou "quando sair o boleto". O assistente lê a página, propõe a vigia e você aprova no cartão
  **Vigiar Página?** (o que, onde, de quanto em quanto tempo, até quando).
  - A extensão confere a página sozinha (a cada 5, 15, 30, 60 ou 180 minutos, por até 7 dias), só lendo, com a IA
    (`src/lib/watch.js`, `src/lib/watch_runner.js`). A notificação sai só quando a condição acontece, e aí a vigia
    termina; também avisa quando o prazo acaba e na primeira falha seguida.
  - Página que só muda ao recarregar (preço, portal): cada conferência abre o endereço numa aba escondida e fecha.
    Página que se atualiza sozinha (WhatsApp Web): lê a aba que você já tem aberta, sem recarregar.
  - A vigia usa a autorização própria do nexStudio, como as tarefas programadas, e aparece em **Programadas** com
    Cancelar, a situação (Vigiando, Aconteceu, Encerrada) e as últimas conferências.
- Precisa da Navegação Auxiliada 0.8.0 (clique em Atualizar na habilidade). Versão igual à do plugin.

## 0.7.0 (2026-12-26)

- **Rotinas do Web Pilot (mostrar uma vez e repetir):** botão **Rotinas** no cabeçalho do painel.
  - **Gravar:** você faz o caminho na página e a extensão anota cada clique, campo, escolha e Enter
    (`src/lib/recorder_page.js`), inclusive depois de trocar de página. Ao concluir, cada valor digitado vira um campo
    da rotina (você desmarca o que deve ficar fixo); senha é sempre campo e nunca é guardada. Seletores só em CSS.
  - **Salvar:** a gravação vira uma Rotina do Web Pilot em rascunho no nexStudio (`src/lib/recording.js`), com Onde
    Roda = Navegador da Pessoa. Você revisa e publica no nexStudio.
  - **Rodar:** as rotinas publicadas para o navegador aparecem na lista. A extensão pede os campos, roda os passos na
    aba aberta, com os seus logins (`src/lib/routine_runner.js`, formato em `docs/formato-rotina.md` do Web Pilot),
    e registra a execução no nexStudio (Web Pilot > Execuções, origem Extensão). Captcha, captura de tela e download
    só rodam no servidor.
- Precisa do nexStudio com as rotas de rotinas da extensão e do Web Pilot 0.9.6. Depois de atualizar, clique em Sair
  e Entrar para a extensão receber as permissões novas.
- Versão igual à do plugin (Navegação Auxiliada 0.7.0).

## 0.6.1 (2026-12-26)

- **Tarefas programadas rodam sem a entrada da extensão:** ao programar, a extensão troca a credencial dela pela
  autorização da tarefa no nexStudio (`nxt_...`, `src/lib/task_auth.js`), guardada com a tarefa. A execução usa só
  essa autorização, então a tarefa roda depois de a entrada (1 h sem uso, 12 h no máximo) vencer e depois de o
  navegador reiniciar. A que repete renova a autorização a cada execução; a que termina ou é cancelada a devolve.
  Depois de Entrar, as tarefas pendentes pedem nova autorização (Sair e mudança de acesso derrubam as antigas).
  Programadas mostra a tarefa sem autorização. Precisa do nexStudio com a rota `/api/extensao/tarefas`.
- **Aba para a frente quando a escrita falha:** a tarefa trabalha em segundo plano; se uma escrita ou clique falhar
  (o WhatsApp Web pode recusar escrita em aba escondida), a aba vem para a frente, a ação é tentada de novo e, no fim,
  a aba da pessoa volta (`src/lib/foreground.js`). A notificação diz quando isso aconteceu.
- Programar só até 29 dias à frente (a autorização dura 30).

## 0.6.0 (2026-12-26)

- **Tarefas programadas:** no modo Agir, o assistente programa uma tarefa para depois (uma vez, todo dia, de segunda a
  sexta ou toda semana) com a ferramenta `schedule_task` do plugin. A pessoa aprova no painel o que, quando e onde; na
  hora, o service worker roda a tarefa sozinho (`src/lib/scheduler.js`, alarmes do navegador), numa aba do site, e
  avisa o resultado numa notificação. Sem ninguém olhando, ação sensível só roda quando é do tipo que a tarefa pede, e
  senha e cartão nunca (`src/lib/schedule.js`). Lista **Programadas** no cabeçalho do painel, com Cancelar.
- O assistente recebe a data e a hora locais em cada passo (`now`), para calcular "daqui a 5 minutos".
- Permissões novas: `alarms` e `notifications`.
- Versão igual à do plugin a partir desta (precisa da Navegação Auxiliada 0.6.0).

## 0.5.1 (2026-12-26)

- Correção: escrever em editores ricos (WhatsApp Web, Slack, Gmail e outros que guardam o texto num modelo próprio).
  Antes a extensão só trocava o texto do elemento, o editor desfazia a troca e a ação dizia que tinha escrito. Agora
  ela seleciona o conteúdo do editor e insere o texto como o teclado faz (`insertText`), tenta colar se o editor
  recusar e confere se o texto apareceu; quando não aparece, a ação falha e diz isso ao assistente.

## 0.5.0 (2026-12-26)

- **Identidade do nexStudio:** o painel usa o pacote `@nexnation/ui` (cópia em `src/vendor/nexnation-ui/`): tokens,
  fontes Google Sans Flex e JetBrains Mono servidas pela extensão, botões, campos, seletor de modo e janela de
  configurações `nx-*`, logotipo do nexStudio no cabeçalho e cor do produto (`data-product="nexstudio"`, amarelo).
- **Tema comum da nexNation:** o painel segue o cookie `nexnation-theme` de nexnation.ai (escuro ou claro, o mesmo de
  todos os produtos) e acompanha a troca na hora. Sem escolha, fica no escuro. Permissão nova: `cookies`, só para ler
  esse valor.
- Conta com avatar de iniciais; marcações na página (apontar e destacar) na cor do nexStudio, com contorno escuro para
  aparecer em páginas claras.

## 0.4.2 (2026-12-24)

- A janela de **Entrar** sempre abre pequena (480 x 720) e centralizada sobre o navegador. Antes o Chrome escolhia o
  tamanho e às vezes abria maximizada. A extensão abre a própria janela e a fecha sozinha ao receber o código de volta
  (`src/lib/login_window.js`); o state e o PKCE continuam conferidos do mesmo jeito.

## 0.4.1 (2026-12-24)

- Correção: depois de **Entrar**, o painel ficava preso à aba da janela de login do nexStudio, que fecha sozinha, e o
  assistente respondia que a aba estava fechada. Agora o painel só segue as abas da própria janela, volta para a aba
  ativa quando a janela recebe o foco de novo e, se a aba seguida sumir, usa a aba ativa antes de mandar a mensagem.

## 0.4.0 (2026-12-23)

- Fornecedor novo e padrão: **IA do nexStudio**. O assistente usa a IA que o nexStudio já tem, sem chave por pessoa;
  o custo fica na empresa (precisa da Navegação Auxiliada 0.4.0 num nexStudio com o contrato 1.5). Gemini, OpenAI e
  Claude com a chave em Minha Chave continuam valendo.
- Configurações salvas com o antigo padrão Gemini passam sozinhas para a IA do nexStudio; quem escolheu OpenAI ou
  Claude continua como estava.
- O endereço padrão do nexStudio agora é `https://studio.nexnation.ai`.

## 0.3.2 (2026-12-23)

- Correção: o nexStudio sem a entrada da extensão responde 403 (rota não declarada), e o painel dizia "não conversa
  com a versão do nexStudio". Agora diz que este nexStudio ainda não aceita a entrada da extensão.

## 0.3.1 (2026-12-23)

- Ícone novo no padrão dos ícones de produto da nexNation: a bússola do Lucide pintada a pincel, na cor do nexStudio,
  com fundo transparente (`icons/icon.svg`, gerado por `scripts/icons.py`). Em 16 e 32 px o traço é liso e mais
  grosso, para continuar legível na barra do navegador.

## 0.3.0 (2026-12-23)

- A entrada passa a ser **pelo nexStudio**, não pelo nexID: **Entrar** abre a página de entrada do nexStudio (login de
  sempre e **Permitir**), que devolve uma credencial própria, curta e restrita ao assistente (contrato em
  `docs/CONTRATO_ENTRADA.md`). Saiu a configuração do nexID; **Sair** revoga a credencial no nexStudio.
- Enquanto o nexStudio não publicar a entrada, o painel diz isso em vez do aviso genérico do navegador.

## 0.2.0 (2026-12-23)

As ferramentas de visualização da página do Coach (contrato do widget do nexStudio), no painel:

- **Apontar Elemento** (modo mira): o botão de mira ao lado da caixa de mensagem destaca o elemento sob o mouse; o
  clique só aponta (o site não recebe o clique) e o elemento entra como selo na próxima mensagem. Até 8 por mensagem,
  cada um com ×; Esc cancela. O assistente recebe os elementos apontados com o número de cada um na leitura atual.
- **Mostrar na página**: o assistente rola até um elemento e o destaca com um rótulo (`point_at`), também no modo
  Perguntar.
- **Referências na resposta**: os elementos citados viram selos na resposta; passar o mouse destaca o elemento na
  página e o clique rola até ele com destaque de 2,5 s. Elemento que saiu da página fica desabilitado.
- Exige o plugin Navegação Auxiliada 0.3.0.

## 0.1.0 (2026-12-23)

Primeira versão.

- Painel lateral (Chrome e Edge, Manifest V3) com uma conversa por aba, modos Perguntar e Agir, e Parar.
- Leitura da página com números de elemento, ações (clicar, escrever, escolher, teclas, rolar, abrir, voltar) e
  moldura na página enquanto o assistente age.
- Ações sensíveis com aprovação ao vivo (Aprovar / Recusar), mesma regra do plugin.
- IA pela ferramenta `browse_assist_turn` do plugin Navegação Auxiliada 0.2.0, pelo nexStudio (chave da pessoa) ou
  pelo console local.
- Entrada pelo nexID com PKCE S256 e renovação do token (depende do cliente `nex-navigator` no nexID).
