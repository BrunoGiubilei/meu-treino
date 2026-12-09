/* =========================================================
   Meu Treino — Escolhe a tela certa e desenha.
   ========================================================= */

import { updateElapsed } from '../elapsed.js';
import { $, effectiveView } from '../helpers.js';
import { updateShell } from '../shell.js';
import { showVersion } from '../version.js';
import { renderEdit } from './edit.js';
import { renderHistoryEdit, renderHistoryList } from './history.js';
import { renderHome } from './home.js';
import { syncOverlay } from './overlays.js';
import { renderAppearancePage, renderBackupPage, renderCloudPage } from './pages.js';
import { renderFichaEdit, renderTreinoEdit } from './treino.js';
import { renderWorkout } from './workout.js';

const RENDERERS = {
  workout: renderWorkout,
  edit: renderEdit,
  'treino-edit': renderTreinoEdit,
  'ficha-edit': renderFichaEdit,
  history: renderHistoryList,
  'history-edit': renderHistoryEdit,
  cloud: renderCloudPage,
  backup: renderBackupPage,
  appearance: renderAppearancePage,
  home: renderHome,
};

let lastView = '';

/* ---------- foco: o app redesenha a tela inteira a cada ação; devolve o foco ao mesmo controle ---------- */

function focusDescriptor(element) {
  if (!element || !element.dataset || !element.dataset.action) return null;
  const data = element.dataset;
  return {
    action: data.action,
    id: data.id || '',
    index: data.index || '',
    field: data.field || '',
    value: data.value || '',
  };
}

function restoreFocus(descriptor) {
  if (!descriptor) return;
  if ($('#overlay') && $('#overlay').open) return;   // o diálogo cuida do próprio foco
  const parts = ['[data-action="' + descriptor.action + '"]'];
  if (descriptor.id) parts.push('[data-id="' + descriptor.id + '"]');
  if (descriptor.index) parts.push('[data-index="' + descriptor.index + '"]');
  if (descriptor.field) parts.push('[data-field="' + descriptor.field + '"]');
  if (descriptor.value) parts.push('[data-value="' + descriptor.value + '"]');
  const target = document.querySelector(parts.join(''));
  if (target && target.focus) target.focus({ preventScroll: true });
}

export function render() {
  const view = effectiveView();
  const focus = focusDescriptor(document.activeElement);
  const sameView = view === lastView;

  $('#app').innerHTML = RENDERERS[view]();

  // a barra de descanso só aparece durante o treino
  $('#rest-bar').hidden = view !== 'workout';

  updateShell(view);
  showVersion();
  updateElapsed();

  if (sameView) restoreFocus(focus);

  syncOverlay();

  // trocou de tela: volta ao topo
  if (!sameView) {
    lastView = view;
    try {
      window.scrollTo(0, 0);
    } catch (error) {
      // sem suporte: ignora
    }
  }
}
