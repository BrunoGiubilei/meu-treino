/* =========================================================
   Meu Treino — Páginas do menu: Nuvem, Backup e Aparência.
   ========================================================= */

import { cloud, describeState, getToken, syncLabel } from '../cloud.js';
import { escapeHtml } from '../helpers.js';
import { icon } from '../icons.js';
import { state } from '../state.js';
import { getTheme } from '../theme.js';
import { ui } from '../ui.js';

/** Cartão mostrado quando este aparelho e a nuvem têm dados diferentes. */
export function renderSyncConflict() {
  const remote = cloud.conflict.remote;
  const title = remote ? 'Dados diferentes na nuvem' : 'A nuvem ainda está vazia';
  const keepLocalLabel = remote ? 'Manter os deste aparelho' : 'Enviar os dados deste aparelho';

  return `
    <div class="card">
      <b>${title}</b>
      <div><small>Este aparelho: ${describeState(state)}</small></div>
      <div><small>Nuvem: ${remote ? describeState(remote.state) : 'vazia'}</small></div>
      <div class="row">
        ${remote ? '<button data-action="sync-use-remote">Usar os dados da nuvem</button>' : ''}
        <button class="primary" data-action="sync-keep-local">${keepLocalLabel}</button>
      </div>
    </div>`;
}

/** Painel para conectar (token) e sincronizar manualmente. */
export function renderSyncPanel() {
  const connected = getToken() && cloud.status !== 'auth';
  const controls = connected
    ? `<div class="row">
         <button class="tonal" data-action="sync-now">Sincronizar agora</button>
         <button data-action="sync-disconnect">Desconectar</button>
       </div>`
    : `<label class="field no-arrow">
         <input type="password" id="sync-token" placeholder=" " autocomplete="off">
         <span>Token da API</span>
       </label>
       <div class="row">
         <button class="primary" data-action="sync-connect">Conectar</button>
       </div>`;
  return `
    <div class="card">
      <small>Guarda uma cópia dos dados na nuvem para usar em mais de um aparelho. O token fica só neste aparelho e não entra no backup.</small>
      <div class="spacer-small"></div>
      ${controls}
    </div>`;
}

export function renderCloudPage() {
  return `
    <h1 class="sr-only">Nuvem</h1>
    <h2>Sincronização</h2>
    <small id="sync-status">${escapeHtml(syncLabel())}</small>
    <div class="spacer-small"></div>
    ${cloud.conflict ? renderSyncConflict() : ''}
    ${renderSyncPanel()}`;
}

export function renderBackupPage() {
  return `
    <h1 class="sr-only">Backup</h1>
    <h2>Backup e restauração</h2>
    <div class="card">
      <small>Os dados ficam só neste navegador. Gere o backup, copie o texto e guarde numa nota ou mensagem para você mesmo.</small>
      <div class="row">
        <button class="tonal" data-action="export-backup">Gerar backup</button>
        <button data-action="copy-backup">Copiar</button>
      </div>
      <label class="field no-arrow">
        <textarea id="backup-output" readonly placeholder=" ">${escapeHtml(ui.backupText)}</textarea>
        <span>Backup gerado</span>
      </label>
      <div class="spacer-small"></div>
      <label class="field no-arrow">
        <textarea id="backup-input" placeholder=" "></textarea>
        <span>Cole aqui o backup para restaurar</span>
      </label>
      <div class="row">
        <button class="primary" data-action="import-backup">Restaurar backup</button>
      </div>
    </div>`;
}

const THEME_OPTIONS = [
  { value: 'auto', label: 'Automático', icon: 'brightness_auto' },
  { value: 'light', label: 'Claro', icon: 'light_mode' },
  { value: 'dark', label: 'Escuro', icon: 'dark_mode' },
];

export function renderAppearancePage() {
  const current = getTheme();
  const buttons = THEME_OPTIONS.map(option => {
    const selected = option.value === current;
    return `
      <button class="segmented-button${selected ? ' selected' : ''}" data-action="set-theme" data-value="${option.value}" aria-pressed="${selected}">
        ${icon(option.icon, selected ? 'filled' : 'outlined')}<span>${option.label}</span>
      </button>`;
  }).join('');

  return `
    <h1 class="sr-only">Aparência</h1>
    <h2>Tema</h2>
    <div class="card">
      <div class="segmented" role="group" aria-label="Tema">${buttons}</div>
      <div class="spacer-small"></div>
      <small>Automático segue o tema do aparelho. A escolha vale só para este aparelho.</small>
    </div>
    <h2>Sobre</h2>
    <div class="card">
      <b>Meu Treino</b>
      <div><small>Versão: <span class="js-version">…</span></small></div>
      <div><small class="js-version-note" hidden></small></div>
    </div>`;
}
