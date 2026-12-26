# Regras para agentes neste repositório

- Extensão de navegador (Manifest V3, Chrome e Edge), JavaScript puro em módulos, sem dependências de execução.
- A IA nunca roda aqui e nenhuma chave de IA real vai para o código ou para o armazenamento permanente: o modelo é
  chamado pelo plugin `skill-navigator` (`browse_assist_turn`) através do nexStudio. Chave de teste só em
  `chrome.storage.session`, e só para o console local.
- Texto vindo de páginas ou do modelo nunca vira HTML cru: use `textContent` ou `renderMarkdown` (escapa tudo).
- A regra de ações sensíveis (`src/lib/sensitive.js`) acompanha a do plugin (`navigator_core/agent/sensitive.py`).
- Nenhum arquivo passa de 500 linhas. Textos da tela em português, rótulos com maiúscula em cada palavra.
- Antes de entregar: `npm test` e `python -m pytest -q tests/e2e`.
- Nenhum código do WebBrain (GPL): só ideias, escritas do zero.
- **Versão igual à do plugin** (decisão de 2026-12-26, a partir da 0.6.0): a extensão e o plugin `skill-navigator` saem
  sempre juntos e com o mesmo número (`manifest.json` e `package.json`), mesmo quando só um dos dois mudou. Crie aqui a
  tag `X.Y.Z` primeiro; o plugin aponta para ela (`companions` no manifesto dele, que tem o teste que confere).
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
