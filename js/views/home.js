/* =========================================================
   Meu Treino — Tela inicial.
   ========================================================= */

import { cloud, syncLabel } from '../cloud.js';
import { HISTORY_SHOWN, WEEKLY_GOAL } from '../config.js';
import { countWorkoutsThisWeek, escapeHtml, isPanelOpen, nextWorkoutIn, unassignedWorkouts, workoutColorKey, workoutName } from '../helpers.js';
import { state } from '../state.js';
import { renderSection } from './components.js';
import { historyRow } from './history.js';
import { renderSyncConflict } from './pages.js';

/** Uma ficha: menu com os cartões dos seus treinos e os botões de adicionar/editar. */
export function renderFicha(ficha) {
  const ids = ficha.treinos.filter(id => state.plan[id]);
  const next = nextWorkoutIn(ficha);

  let body = ids.length
    ? ids.map(id => renderWorkoutCard(id, id === next)).join('')
    : '<small>Nenhum treino nesta ficha ainda.</small>';

  body += `
    <div class="row">
      <button data-action="add-treino" data-value="${escapeHtml(ficha.id)}">Adicionar treino</button>
      <button data-action="ficha-edit" data-value="${escapeHtml(ficha.id)}">Editar ficha</button>
    </div>`;

  return renderSection('ficha:' + ficha.id, `${escapeHtml(ficha.nome)} (${ids.length})`, body, 'section-ficha');
}

/** Cartão de um treino na tela inicial: iniciar e menu ⋯. */
export function renderWorkoutCard(id, isNext) {
  const treino = state.treinos[id];
  const nextTag = isNext ? '<span class="tag">próximo</span>' : '';
  const count = state.plan[id].length;
  const summary = [treino.desc, `${count} ${count === 1 ? 'exercício' : 'exercícios'}`]
    .filter(Boolean).map(escapeHtml).join(', ');
  const menuOpen = isPanelOpen('menu:' + id);
  const safeId = escapeHtml(id);

  return `
    <div class="card workout-${workoutColorKey(id)}">
      <div class="exercise-name">${escapeHtml(treino.nome)} ${nextTag}</div>
      <small>${summary}</small>
      <div class="row">
        <button class="primary" data-action="start" data-value="${safeId}">Iniciar treino</button>
        <button class="icon-button" data-action="toggle-panel" data-value="menu:${safeId}" aria-label="Mais opções de ${escapeHtml(treino.nome)}" aria-expanded="${menuOpen}">⋯</button>
      </div>
      ${menuOpen ? `
      <div class="menu">
        <button data-action="edit" data-value="${safeId}">Editar lista de exercícios</button>
        <button data-action="treino-edit" data-value="${safeId}">Configurar treino</button>
      </div>` : ''}
    </div>`;
}

export function renderHome() {
  const session = state.cur;

  let html = `
    <h1>Meu treino</h1>
    <small>${countWorkoutsThisWeek()} de ${WEEKLY_GOAL} treinos nesta semana</small>
    <div><small id="sync-status">${escapeHtml(syncLabel())}</small></div>
    <div class="spacer"></div>`;

  // Dados diferentes entre este aparelho e a nuvem: precisa escolher
  if (cloud.conflict) html += renderSyncConflict();

  // Aviso de treino em andamento
  if (session) {
    html += `
      <div class="card workout-${workoutColorKey(session.w)}">
        <b>${escapeHtml(workoutName(session.w))} em andamento</b>
        <div class="row">
          <button class="primary" data-action="continue">Continuar</button>
          <button data-action="discard">Descartar</button>
        </div>
      </div>`;
  }

  // Fichas, cada uma com os seus treinos
  state.fichas.forEach(ficha => {
    html += renderFicha(ficha);
  });

  // Treinos que não estão em nenhuma ficha
  const loose = unassignedWorkouts();
  if (loose.length) {
    html += renderSection('ficha:_sem', `Sem ficha (${loose.length})`,
      loose.map(id => renderWorkoutCard(id, false)).join(''), 'section-ficha');
  }

  html += '<button class="btn-full" data-action="add-ficha">Nova ficha</button>';

  // Histórico
  html += '<h2>Histórico</h2>';
  if (!state.hist.length) {
    html += '<small>Nenhum treino concluído ainda. Inicie o treino do dia.</small>';
  }
  state.hist.slice(0, HISTORY_SHOWN).forEach(workout => {
    html += historyRow(workout);
  });
  if (state.hist.length) {
    html += '<button class="btn-full" data-action="history">Ver e editar histórico</button>';
  }

  return html;
}
