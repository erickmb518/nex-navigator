# Teste de ponta a ponta

Carrega a extensão num Chromium de verdade (Playwright) e a faz conversar com um nexStudio falso
(`fake_studio.py`, porta 8799), que também responde como a IA, com respostas roteirizadas. Confere o código da
extensão, não a IA: painel, execuções registradas, planilha em 3 páginas, consulta ao ecossistema (e a recusa do que
muda), vigia aprovada e conferida, tarefa programada na aba certa e rotina gravada, salva e rodada.

```bash
python tests/e2e/run_e2e.py
```

Precisa do Playwright para Python com o Chromium (`playwright install chromium`). Leva uns 4 minutos, porque espera a
primeira conferência da vigia (1 minuto) e a tarefa programada (2 minutos). Só as rotinas: `python tests/e2e/run_e2e.py rotinas`.

Numa máquina sem as bibliotecas do Chromium, aponte `LD_LIBRARY_PATH` para uma pasta com elas e `FONTCONFIG_FILE`
para uma configuração de fontes; sem fontes o Chromium cai ao desenhar campos de formulário.
