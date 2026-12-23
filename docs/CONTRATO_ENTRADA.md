# Contrato de entrada da extensão pelo nexStudio (versão 1)

A extensão **não fala com o nexID**. Ela entra pelo nexStudio, que já é cliente confidencial do nexID
(`estudio-ia-web`, `private_key_jwt`), e recebe uma credencial **do nexStudio**, curta e restrita: só vale para chamar o
assistente (`browse_assist_turn`) e pode ser revogada no nexStudio. O desenho segue o fluxo de código com PKCE do OAuth
(RFC 6749 e RFC 7636), servido pelo próprio nexStudio, no mesmo padrão do ticket do Coach (`coach-ticket`) e do token de
painel das habilidades: nenhum token do nexID chega ao navegador.

```
extensão                       navegador (janela de entrada)            nexStudio
   | GET /api/extensao/info  ------------------------------------------>  {"contract": 1}
   | launchWebAuthFlow(/api/extensao/entrar?...)  ---> página do nexStudio
   |                                                   (login de sempre pelo nexID, se preciso)
   |                                                   "Permitir" (POST com CSRF) --> código de uso único (60 s)
   | <--- https://<id>.chromiumapp.org/?code=...&state=...  (302)
   | POST /api/extensao/token {code, code_verifier, redirect_uri}  ------>  {access_token: nxe_..., refresh_token}
   | POST /api/skills/assisted-browsing/tools/browse_assist_turn  (Bearer nxe_...)
   | POST /api/extensao/sair  (Bearer nxe_...)  -------------------------->  revoga
```

## Rotas

### `GET /api/extensao/info` (pública)

`200 {"contract": 1}`. A extensão consulta antes de abrir a janela; `404` faz o painel dizer que este nexStudio ainda não
aceita a extensão.

### `GET /api/extensao/entrar` (sessão do navegador)

Parâmetros: `client=nex-navigator`, `redirect_uri`, `state` (até 128 caracteres), `code_challenge` (base64url, 43
caracteres) e `code_challenge_method=S256`.

1. Sem sessão do navegador: leva ao login normal do nexStudio (nexID) e volta para este mesmo endereço.
2. `redirect_uri` precisa estar **exatamente** na lista `EXTENSAO_RETORNOS` (padrão:
   `https://mldohlkdonelmdglikchbdabodcoinod.chromiumapp.org/`). Fora da lista: página de erro, **sem redirecionar**
   (não vira redirecionamento aberto). `client`, `code_challenge_method` ou `code_challenge` inválidos: o mesmo.
3. Sem a permissão `habilidades.executar`, sem a funcionalidade `estudio-ia:plugin_assisted-browsing` ou sem a
   habilidade ativa na empresa: página explicando o que falta e o botão Voltar, que redireciona com
   `error=access_denied&error_description=...&state=...`.
4. Página de confirmação na identidade nexNation: "A extensão **Navegação Auxiliada** quer usar o assistente em seu
   nome na empresa *X*. Ela poderá conversar sobre as páginas que você abrir e agir nelas, usando a sua chave de IA desta
   habilidade. Ela não poderá abrir outras telas nem outros dados do nexStudio." Botões **Permitir** e **Cancelar**,
   enviados por `POST` com `X-CSRF-Token` (ou campo de formulário equivalente) da sessão.
5. **Cancelar**: `302` para `redirect_uri?error=access_denied&state=...`.
6. **Permitir**: gera um código aleatório (32 bytes), guardado por **60 s** e de **uso único** com pessoa (`sub`,
   conta local), empresa, `perms` e `feats` da sessão, `code_challenge`, `redirect_uri` e `client`; `302` para
   `redirect_uri?code=...&state=...`.

### `POST /api/extensao/token` (pública, sem cookie)

Corpo JSON.

- `{"grant_type": "authorization_code", "code", "code_verifier", "redirect_uri"}`: o código é apagado na primeira
  leitura, mesmo se o resto falhar; `BASE64URL(SHA256(code_verifier)) == code_challenge` e `redirect_uri` igual ao do
  pedido. Cria uma **família** de credenciais.
- `{"grant_type": "refresh_token", "refresh_token"}`: troca o código de renovação por um novo par (rotação). Um código
  de renovação já usado revoga a família inteira (detecção de reuso).

Resposta `200`:

```json
{"access_token": "nxe_<aleatório>", "token_type": "Bearer", "expires_in": 900,
 "refresh_token": "nxr_<aleatório>", "person": {"name": "Ana", "email": "ana@empresa.com", "tenant": "cbr"}}
```

- Credencial de acesso: **15 minutos**. Família: ociosa **1 h** e máxima **12 h** (os mesmos `SESSAO_OCIOSA_S` e
  `SESSAO_MAXIMA_S` da sessão do navegador); depois disso, a pessoa entra de novo.
- Recusas no formato C11 (`erro.codigo`), status 400: `CODIGO_INVALIDO`, `VERIFICADOR_INVALIDO`,
  `RENOVACAO_INVALIDA`.

### Uso da credencial

`Authorization: Bearer nxe_...` vale **só** em:

- `POST /api/skills/assisted-browsing/tools/browse_assist_turn`;
- `POST /api/extensao/sair`.

Em qualquer outra rota, a credencial é recusada (`403 CREDENCIAL_RESTRITA`), antes de chegar à rota. A cada uso, o
nexStudio confere: família viva, conta local ativa, `habilidades.executar` e a funcionalidade do plugin nas `perms` e
`feats` guardadas, e a habilidade ativa. Credencial vencida ou revogada: `401 TOKEN_INVALIDO` (a extensão pede para
entrar de novo).

### `POST /api/extensao/sair`

Com a credencial da extensão: revoga a família. `200`.

## Guarda e revogação

- Guardar só o hash (SHA-256) das credenciais e dos códigos de renovação, como a sessão do navegador
  (`libs/acesso/sessao.py`), por exemplo `extensao:cred:<hash>` e `extensao:familia:<id>` no Redis.
- Revogar todas as famílias da pessoa quando a sessão dela for encerrada pelo nexID (logout por canal de retorno),
  quando chegar `nex:acesso.alterado` ou `nex:equipe.alterada`, e quando a conta for desativada.
- Até 5 famílias vivas por pessoa (a mais antiga sai).
- Auditoria e custo em nome da pessoa, com o agente `extensao:nex-navigator` (como o `act` do C18).
- Opcional na v1: em Minha Conta, a lista **Extensões Conectadas** com **Desconectar**.

## Declarações no nexStudio

- `libs/acesso/rotas.py`: `/api/extensao/info` e `/api/extensao/token` públicas; `/api/extensao/entrar` com sessão
  (`autenticada`); `/api/extensao/sair` de serviço (credencial própria).
- Testes: redirecionamento fora da lista, código repetido, PKCE errado, credencial em outra rota, reuso de renovação,
  revogação por evento do nexID.
