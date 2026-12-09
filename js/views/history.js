/* =========================================================
   Meu Treino — Telas do histórico.

   Celular: a lista e a edição de um treino são telas separadas.
   Desktop (≥ 840 px): lista à esquerda e painel de edição à direita,
   juntos na mesma tela (o CSS decide o que aparece).
   ========================================================= */

import { escapeHtml, findHistoryWorkout, historyColorKey, historyName } from '../helpers.js';
import { state } from '../state.js';
import { ui } from '../ui.js';
import { formatHistoryLines } from './components.js';

const LONG_DATE = { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' };

export function historyRow(workout) {
  const date = new Date(workout.d).toLocaleDateString('pt-BR', LONG_DATE);
  const count = workout.it.length;
  const cardio = workout.cm ? ` · esteira ${escapeHtml(workout.cm)} min` : '';
  const selected = ui.editingWorkoutD === workout.d;

  return `
    <button class="history-row workout-${historyColorKey(workout)}${selected ? ' selected' : ''}"
      data-action="history-edit" data-value="${workout.d}" aria-current="${selected ? 'true' : 'false'}">
      <span class="history-row-date">${date}</span>
      <span class="history-row-main">
        <b>${escapeHtml(historyName(workout))}</b>
        <small>${workout.m} min · ${count} ${count === 1 ? 'exercício' : 'exercícios'}${cardio}</small>
      </span>
      <span class="history-row-chevron" aria-hidden="true">›</span>
    </button>`;
}

function historyList() {
  let html = '';
  state.hist.slice(0, ui.historyShown).forEach(workout => { html += historyRow(workout); });
  if (state.hist.length > ui.historyShown) {
    html += '<button class="btn-full" data-action="history-more">Mostrar mais</button>';
  }
  if (!state.hist.length) html += '<small>Nenhum treino concluído ainda. Inicie o treino do dia.</small>';
  return html;
}

function historyDetail(workout) {
  if (!workout) {
    return '<div class="history-empty"><small>Escolha um treino na lista para ver e corrigir os dados.</small></div>';
  }

  const date = new Date(workout.d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

  let html = `
    <div class="history-detail-head workout-${historyColorKey(workout)}">
      <div>
        <h2>${escapeHtml(historyName(workout))}</h2>
        <small>${date} · ${workout.m} min</small>
      </div>
      <button class="icon-button" data-action="history" aria-label="Fechar painel">←</button>
    </div>`;

  workout.it.forEach((item, index) => {
    const timed = item.u === 's';
    html += `
      <div class="card workout-${historyColorKey(workout)}">
        <div class="exercise-name">${escapeHtml(item.n)}</div>
        <div class="row">
          <label class="field">
            <input type="number" inputmode="decimal" step="any" min="0" data-field="hkg" data-index="${index}" value="${item.kg || 0}" placeholder=" ">
            <span>Carga (kg)</span>
          </label>
          <label class="field">
            <input type="number" inputmode="numeric" min="1" data-field="hs" data-index="${index}" value="${item.s || 0}" placeholder=" ">
            <span>Séries</span>
          </label>
          <label class="field">
            <input type="number" inputmode="numeric" min="0" data-field="hr" data-index="${index}" value="${item.r || 0}" placeholder=" ">
            <span>${timed ? 'Segundos' : 'Repetições'}</span>
          </label>
        </div>
      </div>`;
  });

  html += `
    <div class="spacer-small"></div>
    <button class="btn-full" data-action="history-delete">Apagar este treino</button>`;
  return html;
}

/** Lista (e, no desktop, o painel do treino aberto). */
function renderHistoryScreen(selectedD) {
  const workout = selectedD ? findHistoryWorkout(selectedD) : null;
  return `
    <h1 class="sr-only">Histórico</h1>
    <div class="history-layout${workout ? ' has-selection' : ''}">
      <div class="history-list">
        <div class="history-list-head">
          <small>${state.hist.length} ${state.hist.length === 1 ? 'treino guardado' : 'treinos guardados'}</small>
        </div>
        ${historyList()}
      </div>
      <div class="history-detail">${historyDetail(workout)}</div>
    </div>`;
}

export function renderHistoryList() {
  return renderHistoryScreen(null);
}

export function renderHistoryEdit() {
  // se o treino não existe mais (ex.: veio outra versão da nuvem), volta para a lista
  if (!findHistoryWorkout(ui.editingWorkoutD)) return renderHistoryScreen(null);
  return renderHistoryScreen(ui.editingWorkoutD);
}
