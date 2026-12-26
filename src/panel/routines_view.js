// src/panel/routines_view.js - The Rotinas sheet: record a path, save it as a Web Pilot routine, run the published
// ones in this tab. Everything is set as text.
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, variant, onClick) {
  const node = el("button", `nx-btn nx-btn--sm nx-btn--${variant}`, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function field(labelText, input, hint) {
  const box = el("div", "nx-field");
  const label = el("label", "nx-field__label", labelText);
  input.id = input.id || `f${Math.random().toString(36).slice(2, 8)}`;
  label.htmlFor = input.id;
  box.append(label, input);
  if (hint) box.appendChild(el("p", "nx-field__hint", hint));
  return box;
}

function input(value, type = "text") {
  const node = el("input", "nx-input");
  node.type = type;
  node.value = value || "";
  return node;
}

const STEP_TEXT = { goto: "Abrir", click: "Clicar", fill: "Preencher", select: "Escolher", press: "Apertar" };

function stepLine(step) {
  if (step.action === "goto") return `Abrir ${step.url}`;
  if (step.action === "press") return `Apertar ${step.key}`;
  const value = step.action === "fill" ? (step.password ? " (senha)" : `: ${step.value}`) : step.value ? `: ${step.value}` : "";
  return `${STEP_TEXT[step.action]} ${step.label || step.selector}${value}`;
}

/** The list: Gravar, the routines that run here (Rodar) and how to get more. */
export function drawList(state, actions) {
  const box = $("routinesBody");
  box.replaceChildren();
  const intro = el("p", "hint", "Grave um caminho uma vez e repita quando quiser. A rotina fica no Web Pilot do "
    + "nexStudio, onde você revisa e publica; as publicadas aparecem aqui para rodar nesta aba, com os seus logins.");
  const record = button("Gravar", "primary", actions.record);
  record.disabled = state.recording || !state.signedIn;
  box.append(intro, el("div", "card__actions"));
  box.lastChild.appendChild(record);
  if (!state.signedIn) {
    box.appendChild(el("p", "task__run task__run--fail", "Entre pelo nexStudio para gravar e rodar rotinas."));
    return;
  }
  if (state.loading) {
    box.appendChild(el("p", "hint", "Carregando rotinas…"));
    return;
  }
  if (state.error) {
    box.appendChild(el("p", "task__run task__run--fail", `${state.error.what} ${state.error.fix || ""}`));
    return;
  }
  if (!state.routines.length) {
    box.appendChild(el("p", "hint", "Nenhuma rotina publicada para rodar no navegador ainda."));
    return;
  }
  for (const item of state.routines) {
    const card = el("article", "task");
    const head = el("div", "task__head");
    head.appendChild(el("span", "task__title", item.name));
    head.appendChild(el("span", "nx-badge", `Versão ${item.version}`));
    card.appendChild(head);
    card.appendChild(el("p", "task__when", item.routine.start_url));
    if (item.changed) card.appendChild(el("p", "task__run", "Há mudanças não publicadas; roda a versão publicada."));
    const row = el("div", "card__actions");
    row.appendChild(button("Rodar", "secondary", () => actions.choose(item)));
    card.appendChild(row);
    box.appendChild(card);
  }
}

/** The values of a routine before it runs. */
export function drawRunForm(item, actions) {
  const box = $("routinesBody");
  box.replaceChildren(el("p", "task__title", item.name));
  const inputs = {};
  for (const p of item.routine.params || []) {
    const secret = /senha|password|token|chave|secret|pin/i.test(p.name);
    inputs[p.name] = input(secret ? "" : p.example, secret ? "password" : "text");
    inputs[p.name].autocomplete = "off";
    box.appendChild(field(p.label || p.name, inputs[p.name], p.required ? "" : "Opcional"));
  }
  box.appendChild(el("p", "hint", "A rotina roda na aba aberta agora e começa abrindo a página inicial dela."));
  const row = el("div", "card__actions");
  row.append(button("Voltar", "ghost", actions.back), button("Rodar", "primary", () => actions.run(
    Object.fromEntries(Object.entries(inputs).map(([k, node]) => [k, node.value])))));
  box.appendChild(row);
}

/** Review a recording: name, steps (remove one) and which typed values become fields. */
export function drawSaveForm(draft, actions) {
  const box = $("routinesBody");
  box.replaceChildren();
  const name = input(draft.name);
  box.appendChild(field("Nome da Rotina", name));
  box.appendChild(el("p", "nx-field__label", `Passos (${draft.steps.length})`));
  const list = el("ol", "routine-steps");
  draft.steps.forEach((step, index) => {
    const item = el("li", "routine-step");
    item.appendChild(el("span", "routine-step__text", stepLine(step)));
    const remove = button("Tirar", "ghost", () => actions.removeStep(index, name.value));
    remove.setAttribute("aria-label", `Tirar o passo ${index + 1}`);
    item.appendChild(remove);
    list.appendChild(item);
  });
  box.appendChild(list);
  const names = {};
  if (draft.params.length) {
    box.appendChild(el("p", "nx-field__label", "Campos de Cada Execução"));
    box.appendChild(el("p", "hint", "Marque o que muda a cada vez; o que ficar desmarcado é escrito sempre igual. "
      + "Senha é sempre campo e nunca é guardada."));
    for (const p of draft.params) {
      const row = el("div", "routine-param");
      const check = el("input");
      check.type = "checkbox";
      check.checked = p.use || p.password;
      check.disabled = p.password;
      check.setAttribute("aria-label", `Usar ${p.label} como campo`);
      check.addEventListener("change", () => { p.use = check.checked; });
      names[p.index] = input(p.name);
      names[p.index].setAttribute("aria-label", `Nome do campo ${p.label}`);
      row.append(check, el("span", "routine-param__label", p.password ? `${p.label} (senha)` : `${p.label}: ${p.example}`),
        names[p.index]);
      box.appendChild(row);
    }
  }
  if (draft.error) box.appendChild(el("p", "task__run task__run--fail", draft.error));
  const row = el("div", "card__actions");
  const save = button("Salvar", "primary", () => {
    for (const p of draft.params) p.name = names[p.index].value.trim();
    actions.save(name.value);
  });
  save.disabled = draft.saving;
  row.append(button("Descartar", "ghost", actions.discard), save);
  box.appendChild(row);
  queueMicrotask(() => name.focus());
}

/** After saving: where to review and publish. */
export function drawSaved(saved, actions) {
  const box = $("routinesBody");
  box.replaceChildren(el("p", "task__title", `Rotina "${saved.name}" salva como rascunho no Web Pilot.`));
  box.appendChild(el("p", "hint", "Abra no nexStudio para revisar e publicar. Depois de publicada, ela aparece aqui "
    + "para rodar."));
  for (const warning of saved.warnings || []) {
    box.appendChild(el("p", "task__run", warning.message || String(warning)));
  }
  const row = el("div", "card__actions");
  row.append(button("Voltar", "ghost", actions.back), button("Abrir Rotina", "primary", actions.open));
  box.appendChild(row);
}

/** The bar shown while recording. */
export function drawRecordingBar(recording, onStop) {
  const bar = $("recordingBar");
  bar.hidden = !recording;
  if (!recording) return;
  bar.replaceChildren(el("span", "recording__dot"), el("span", "recording__text",
    `Gravando · ${recording.steps.length} passo(s). Faça o caminho na página.`), button("Concluir", "primary", onStop));
}
