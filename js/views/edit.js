/* =========================================================
   Meu Treino — Tela de edição da lista de exercícios.
   ========================================================= */

import { escapeHtml, isPanelOpen, workoutColorKey, workoutName } from '../helpers.js';
import { state } from '../state.js';
import { ui } from '../ui.js';
import { renderSection } from './components.js';
import { renderHome } from './home.js';

export function renderEdit() {
  const id = ui.editingTreino;
  if (!state.plan[id]) return renderHome();   // o treino não existe mais
  const letter = workoutColorKey(id);         // chave de cor do treino

  let html = `
    <div class="header">
      <button class="icon-button" data-action="home" aria-label="Voltar ao início">←</button>
      <div>
        <h1>${escapeHtml(workoutName(id))}</h1>
        <small>Abra um exercício para editar os detalhes</small>
      </div>
    </div>`;

  state.plan[id].forEach((exercise, index) => {
    html += renderExerciseEditor(exercise, index, letter);
  });

  html += '<button class="primary btn-full" data-action="add-exercise">Adicionar exercício</button>';
  return html;
}

/** Botão do seletor "Repetições | Segundos". */
function renderUnitOption(value, label, current, index) {
  const selected = current === value;
  return `<button class="segmented-button${selected ? ' selected' : ''}" data-action="set-unit" data-index="${index}" data-value="${value}" aria-pressed="${selected}">${label}</button>`;
}

/** Cartão de um exercício na edição: recolhido mostra o resumo; aberto mostra todos os campos. */
export function renderExerciseEditor(exercise, index, letter) {
  const id = exercise.id;
  const open = isPanelOpen('ed:' + id);
  const unitSuffix = exercise.u === 's' ? ' s' : '';

  let html = `
    <div class="card workout-${letter}">
      <div class="row row-flush">
        <div>
          <div class="exercise-name">${escapeHtml(exercise.n)}</div>
          <small>${exercise.s}×${escapeHtml(exercise.r)}${unitSuffix}</small>
        </div>
        <button class="btn-side" data-action="toggle-panel" data-value="ed:${escapeHtml(id)}" aria-expanded="${open}">${open ? 'Fechar' : 'Editar'}</button>
      </div>`;

  if (open) {
    html += `
      <label class="field">
        <input data-field="n" data-index="${index}" value="${escapeHtml(exercise.n)}" placeholder=" ">
        <span>Nome</span>
      </label>
      <div class="row">
        <label class="field">
          <input type="number" inputmode="numeric" min="1" data-field="s" data-index="${index}" value="${exercise.s}" placeholder=" ">
          <span>Séries</span>
        </label>
        <label class="field">
          <input data-field="r" data-index="${index}" value="${escapeHtml(exercise.r)}" placeholder=" ">
          <span>Faixa (ex.: 8-12)</span>
        </label>
      </div>
      <div class="segmented" role="group" aria-label="Medida">
        ${renderUnitOption('rep', 'Repetições', exercise.u, index)}
        ${renderUnitOption('s', 'Segundos', exercise.u, index)}
      </div>`;

    html += renderSection('ed-how:' + id, 'Como executar',
      `<label class="field no-arrow"><textarea data-field="d" data-index="${index}" placeholder=" ">${escapeHtml(exercise.d || '')}</textarea><span>Passo a passo do movimento</span></label>`);
    html += renderSection('ed-tip:' + id, 'Dica',
      `<label class="field no-arrow"><textarea data-field="t" data-index="${index}" placeholder=" ">${escapeHtml(exercise.t || '')}</textarea><span>Uma dica curta (opcional)</span></label>`);
    html += renderSection('ed-alts:' + id, `Alternativas (${exercise.a.length})`, renderAlternativesEditor(exercise, index));

    html += `
      <div class="spacer-small"></div>
      <button class="btn-full" data-action="remove-exercise" data-index="${index}">Remover exercício</button>`;
  }

  return html + '</div>';
}

export function renderAlternativesEditor(exercise, index) {
  let html = '';
  exercise.a.forEach((alt, altIndex) => {
    html += `
      <div class="alt-editor">
        <label class="field">
          <input data-field="an" data-index="${index}" data-alt="${altIndex}" value="${escapeHtml(alt.n)}" placeholder=" ">
          <span>Nome da alternativa</span>
        </label>
        <label class="field no-arrow">
          <textarea data-field="ad" data-index="${index}" data-alt="${altIndex}" placeholder=" ">${escapeHtml(alt.d || '')}</textarea>
          <span>Como executar a alternativa</span>
        </label>
        <button class="text" data-action="remove-alt" data-index="${index}" data-value="${altIndex}">Remover alternativa</button>
      </div>`;
  });
  html += '<button class="btn-full" data-action="add-alt" data-index="' + index + '">Adicionar alternativa</button>';
  return html;
}
