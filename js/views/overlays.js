/* =========================================================
   Meu Treino — Folhas e diálogos (um único <dialog id="overlay">).

   - ui.sheet   -> folha de informações do exercício, com abas
                   (celular: sobe de baixo; desktop: abre pela lateral)
   - ui.confirm -> diálogo de confirmação genérico: remover, apagar, descartar,
                   substituir dados da nuvem... A ação confirmada é um
                   data-action comum, executado pelo tratador de cliques.
   render() chama syncOverlay() no fim para abrir, atualizar ou fechar.
   ========================================================= */

import { $, displayName, escapeHtml, getEntry } from '../helpers.js';
import { state } from '../state.js';
import { ui } from '../ui.js';

const TAB_TITLES = { how: 'Como executar', tip: 'Dica', alts: 'Alternativas' };

function currentExercise() {
  const session = state.cur;
  if (!session || !ui.sheet) return undefined;
  return (state.plan[session.w] || []).find(item => item.id === ui.sheet.id);
}

function renderSheet(exercise) {
  const entry = getEntry(exercise);
  const alternative = entry.alt >= 0 ? exercise.a[entry.alt] : null;

  // abas que existem para este exercício
  const tabs = ['how'];
  if (exercise.t && !alternative) tabs.push('tip');
  if (exercise.a.length) tabs.push('alts');
  const tab = tabs.includes(ui.sheet.tab) ? ui.sheet.tab : 'how';

  let body = '';
  if (tab === 'how') {
    const how = alternative ? alternative.d : exercise.d;
    body = how ? `<p>${escapeHtml(how)}</p>` : '<p class="muted">Sem descrição.</p>';
  } else if (tab === 'tip') {
    body = `<p>${escapeHtml(exercise.t)}</p>`;
  } else {
    const option = (name, description, value) => `
      <div class="sheet-option">
        <div>
          <b>${escapeHtml(name)}</b>
          ${description ? `<div class="muted">${escapeHtml(description)}</div>` : ''}
        </div>
        ${entry.alt === value
          ? '<span class="chip-inuse">Em uso</span>'
          : `<button data-action="pick-alternative" data-id="${exercise.id}" data-value="${value}">Usar</button>`}
      </div>`;
    body = option(exercise.n, exercise.d, -1)
      + exercise.a.map((alt, index) => option(alt.n, alt.d, index)).join('');
  }

  return `
    <div class="overlay-head">
      <h2 id="overlay-title">${escapeHtml(displayName(exercise, entry))}</h2>
      <button class="icon-button" data-action="overlay-close" aria-label="Fechar">✕</button>
    </div>
    <div class="sheet-tabs" role="tablist">
      ${tabs.map(key => `<button role="tab" aria-selected="${key === tab}" class="${key === tab ? 'selected' : ''}" data-action="sheet-tab" data-value="${key}">${TAB_TITLES[key]}</button>`).join('')}
    </div>
    <div class="sheet-body">${body}</div>`;
}

/** Atributos data-* com o que a ação confirmada precisa receber. */
function payloadAttrs(payload) {
  return Object.entries(payload || {})
    .map(([key, value]) => ` data-${key}="${escapeHtml(value)}"`)
    .join('');
}

function renderConfirm(confirm) {
  return `
    <h2 id="overlay-title">${escapeHtml(confirm.title)}</h2>
    ${confirm.text ? `<p class="dialog-body">${escapeHtml(confirm.text)}</p>` : ''}
    <div class="overlay-actions">
      <button data-action="overlay-close">Cancelar</button>
      <button class="${confirm.danger ? 'danger' : 'primary'}" data-action="confirm-ok"${payloadAttrs(confirm.payload)}>${escapeHtml(confirm.confirmLabel || 'Confirmar')}</button>
    </div>`;
}

/** Abre, atualiza ou fecha o <dialog> conforme ui.sheet e ui.confirm. */
export function syncOverlay() {
  const dialog = $('#overlay');
  if (!dialog) return;

  let kind = '';
  let html = '';
  if (ui.confirm) {
    kind = 'confirm';
    html = renderConfirm(ui.confirm);
  } else {
    const exercise = currentExercise();
    if (exercise) {
      kind = 'sheet';
      html = renderSheet(exercise);
    }
  }

  if (!kind) {
    ui.sheet = null;
    ui.confirm = null;
    if (dialog.open) dialog.close();
    return;
  }

  dialog.className = 'overlay ' + kind;
  dialog.setAttribute('aria-labelledby', 'overlay-title');
  dialog.innerHTML = html;
  if (!dialog.open) dialog.showModal();
}

/** Esc, botão voltar do sistema ou toque fora fecham a folha/diálogo. */
export function bindOverlay() {
  const dialog = $('#overlay');
  if (!dialog) return;
  dialog.addEventListener('close', () => {
    ui.sheet = null;
    ui.confirm = null;
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
}
