/* =========================================================
   Meu Treino — Ações dos botões (data-action) e gravação dos campos de texto.
   ========================================================= */

import { adoptRemote, cloud, pushPending, saveSyncMeta, setToken, syncNow } from './cloud.js';
import { COLOR_KEYS, HISTORY_PAGE, HOLD_STEP_SECONDS, LOAD_STEP_KEY, LOAD_STEPS, MAX_HISTORY, TOKEN_KEY } from './config.js';
import { $, createEntry, displayName, findFicha, findHistoryWorkout, getEntry, hideSnackbar, historyName, moveWorkoutToFicha, repsLowerBound, repsUpperBound, showSnackbar, showToast, snapshotForUndo, togglePanel, workoutName } from './helpers.js';
import { startRest, stopRest } from './rest.js';
import { applyRoute, currentHash } from './router.js';
import { setTheme } from './theme.js';
import { normalizeState, setState, state } from './state.js';
import { openPanels, ui } from './ui.js';

export function finishWorkout() {
  const session = state.cur;
  const doneItems = [];

  state.plan[session.w].forEach(exercise => {
    const entry = getEntry(exercise);
    if (entry.skip) return;

    const name = displayName(exercise, entry);
    doneItems.push({ n: name, kg: entry.kg, s: entry.s, r: entry.r, u: exercise.u });

    // guarda a "última vez" e marca se bateu o topo da faixa (base da sugestão de carga)
    state.last[name] = {
      kg: entry.kg,
      s: entry.s,
      r: entry.r,
      up: exercise.u !== 's' && entry.kg > 0 && entry.r >= repsUpperBound(exercise),
    };
  });

  const now = Date.now();
  const minutes = Math.max(1, Math.round((now - session.st) / 60000));
  state.hist.unshift({
    d: now,
    w: session.w,
    wn: workoutName(session.w),
    m: minutes,
    it: doneItems,
    cm: session.cm || '',
    ck: session.ck || '',
  });
  state.hist = state.hist.slice(0, MAX_HISTORY);

  state.cur = null;
  ui.currentView = 'home';
  stopRest();
  showToast(`${workoutName(session.w)} concluído e registrado`);
}

/** Aumenta ou diminui carga, séries ou repetições (direction = 1 ou -1). */
export function changeValue(exercise, field, direction) {
  const entry = getEntry(exercise);
  let step = 1;
  if (field === 'kg') step = ui.loadStep;
  else if (field === 'r' && exercise.u === 's') step = HOLD_STEP_SECONDS;

  // toFixed evita erros de ponto flutuante (ex.: 0.1 + 0.2); nunca fica abaixo de zero
  entry[field] = Math.max(0, +((entry[field] || 0) + direction * step).toFixed(1));

  // séries feitas (ds) nunca passam do total de séries do exercício
  if (entry.ds > entry.s) entry.ds = entry.s;
}

/** Carga digitada direto no campo do exercício (aceita vírgula ou ponto). */
export function changeLoadField(input) {
  const session = state.cur;
  const exercise = session ? (state.plan[session.w] || []).find(item => item.id === input.dataset.id) : undefined;
  if (!exercise) return;

  const value = parseFloat(String(input.value).replace(',', '.'));
  if (!Number.isFinite(value) || value < 0) return;   // valor inválido: mantém o anterior
  getEntry(exercise).kg = Math.min(Math.round(value * 100) / 100, 999);
}

/** Exercício da lista cujo nome (ou o de uma alternativa) é `name`. */
export function findPlanExerciseByName(name) {
  for (const id of Object.keys(state.plan)) {
    const found = state.plan[id].find(exercise =>
      exercise.n === name || exercise.a.some(alt => alt.n === name));
    if (found) return found;
  }
  return undefined;
}

/**
 * Refaz a "última carga" de um exercício a partir do treino mais recente que o contém.
 * É o que mantém o valor pré-preenchido e a sugestão de aumento certos depois de
 * corrigir ou apagar um treino. Sem nenhum treino com esse exercício, apaga a entrada.
 */
export function syncLastFor(name) {
  for (const workout of state.hist) {          // do mais recente para o mais antigo
    const item = workout.it.find(entry => entry.n === name);
    if (!item) continue;

    const exercise = findPlanExerciseByName(name);
    state.last[name] = {
      kg: item.kg,
      s: item.s,
      r: item.r,
      up: !!exercise && item.u !== 's' && item.kg > 0 && item.r >= repsUpperBound(exercise),
    };
    return;
  }
  delete state.last[name];
}

/** Grava no histórico o valor digitado na tela de edição de um treino. */
export function changeHistoryField(input) {
  const workout = findHistoryWorkout(ui.editingWorkoutD);
  const item = workout && workout.it[input.dataset.index];
  const key = { hkg: 'kg', hs: 's', hr: 'r' }[input.dataset.field];
  if (!item || !key) return;

  const typed = parseFloat(String(input.value).replace(',', '.'));
  if (Number.isFinite(typed) && typed >= 0) {
    if (key === 'kg') item.kg = Math.round(typed * 100) / 100;
    else if (key === 's') item.s = Math.max(1, Math.round(typed));
    else item.r = Math.round(typed);
  }
  input.value = item[key] || 0;   // mostra o valor aceito (ou volta ao anterior se o texto era inválido)
  syncLastFor(item.n);
}

/** Grava nome, descrição ou ficha do treino aberto nas configurações. */
export function changeTreinoField(input) {
  const treino = state.treinos[ui.editingTreino];
  if (!treino) return;
  const field = input.dataset.field;

  if (field === 'tn') {
    treino.nome = input.value.trim() || treino.nome;   // o nome não pode ficar vazio
    input.value = treino.nome;
  } else if (field === 'td') {
    treino.desc = input.value.trim();
  } else if (field === 'tf') {
    moveWorkoutToFicha(ui.editingTreino, input.value);
  }
}

/** Grava o nome da ficha aberta. */
export function changeFichaField(input) {
  const ficha = findFicha(ui.editingFicha);
  if (!ficha || input.dataset.field !== 'fn') return;
  ficha.nome = input.value.trim() || ficha.nome;      // o nome não pode ficar vazio
  input.value = ficha.nome;
}

export function copyBackup() {
  const textarea = $('#backup-output');
  if (!textarea || !textarea.value) {
    showToast('Gere o backup primeiro');
    return;
  }
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch (error) {
    // navegador sem suporte: avisa abaixo
  }
  showToast(copied ? 'Backup copiado' : 'Selecione o texto e copie manualmente');
}

/** Restaura os dados a partir do texto colado. Devolve false se o texto for inválido. */
export function importBackup() {
  try {
    const imported = JSON.parse($('#backup-input').value);
    if (!imported.plan || !imported.hist) throw new Error('backup inválido');
    imported.cur = null;
    setState(normalizeState(imported));
    showToast('Backup restaurado');
  } catch (error) {
    showToast('Texto de backup inválido');
    return false;
  }
}

export const actions = {
  // ----- navegação -----
  'home'() {
    ui.currentView = 'home';
  },

  'start'({ value, session }) {
    if (session && session.w !== value) {
      showToast('Há um treino em andamento. Continue ou descarte.');
      return false;
    }
    if (!session && !(state.plan[value] && state.plan[value].length)) {
      showToast('Adicione exercícios a este treino antes de iniciar');
      return false;
    }
    if (!session) {
      state.cur = { w: value, st: Date.now(), it: {}, cm: '', ck: '' };
    }
    ui.currentView = 'workout';
  },

  'continue'() {
    ui.currentView = 'workout';
  },

  // abre o diálogo de confirmação; o descarte acontece em 'discard-confirm'
  'discard'() {
    if (!state.cur) return false;
    ui.confirm = {
      title: 'Descartar treino?',
      text: `${workoutName(state.cur.w)} em andamento será apagado e nada vai para o histórico.`,
      confirmLabel: 'Descartar',
      danger: true,
      action: 'discard-confirm',
    };
  },

  'discard-confirm'() {
    state.cur = null;
    stopRest();
  },

  'overlay-close'() {
    ui.sheet = null;
    ui.confirm = null;
  },

  // executa a ação guardada no diálogo de confirmação aberto
  'confirm-ok'(payload) {
    const confirm = ui.confirm;
    if (!confirm) {
      // diálogo órfão (a tela mudou por baixo): fecha em vez de ficar preso aberto
      const dialog = document.querySelector('#overlay');
      if (dialog && dialog.open) dialog.close();
      return false;
    }
    ui.confirm = null;
    const handler = actions[confirm.action];
    return handler ? handler(payload) : undefined;
  },

  // recarrega a página para ativar uma versão nova do app
  'reload-app'() {
    location.reload();
  },

  // restaura o estado guardado antes da última remoção
  'undo'() {
    const undo = ui.undo;
    if (!undo) return false;
    hideSnackbar();
    setState(JSON.parse(undo.json));
    // aplica a tela de origem já agora; o syncHash seguinte acerta o endereço
    if (undo.route) applyRoute(undo.route);
  },

  // ----- treino em andamento -----
  'info'({ id }) {
    ui.sheet = { id, tab: 'how' };
  },

  'sheet-tab'({ value }) {
    if (ui.sheet) ui.sheet.tab = value;
  },

  'toggle-alternatives'({ id }) {
    togglePanel('alts:' + id);
  },

  'pick-alternative'({ id, value, exercise }) {
    const entry = getEntry(exercise);
    const wasSkipped = entry.skip;
    Object.assign(entry, createEntry(exercise, +value), { skip: wasSkipped });
    openPanels['alts:' + id] = false;
    ui.sheet = null;   // se escolheu pela folha de informações, ela fecha
  },

  'toggle-skip'({ exercise }) {
    const entry = getEntry(exercise);
    entry.skip = !entry.skip;
  },

  'decrease'({ exercise, field }) {
    changeValue(exercise, field, -1);
  },

  'increase'({ exercise, field }) {
    changeValue(exercise, field, +1);
  },

  // aplica a carga sugerida (última carga + passo) e volta às repetições iniciais
  // escolhe o passo dos botões +/− de carga (vale para todos os exercícios, só neste aparelho)
  'set-load-step'({ value }) {
    const step = +value;
    if (!LOAD_STEPS.includes(step)) return false;
    ui.loadStep = step;
    try { localStorage.setItem(LOAD_STEP_KEY, String(step)); } catch (error) { /* ignora */ }
  },

  'apply-suggestion'({ exercise }) {
    const entry = getEntry(exercise);
    entry.kg = +(state.last[displayName(exercise, entry)].kg + ui.loadStep).toFixed(2);
    entry.r = repsLowerBound(exercise);
  },

  'finish'() {
    finishWorkout();
  },

  // ----- cronômetro (não precisa salvar nem redesenhar) -----
  'rest'({ value }) {
    startRest(+value);
    return false;
  },

  'stop-timer'() {
    stopRest();
    return false;
  },

  // ----- edição da lista -----
  'edit'({ value }) {
    ui.editingTreino = value;
    openPanels['menu:' + value] = false;
    ui.currentView = 'edit';
  },

  // abre ou fecha qualquer menu recolhível (a chave vem em data-value)
  'toggle-panel'({ value }) {
    togglePanel(value);
  },

  'add-exercise'() {
    const id = 'x' + Date.now();
    state.plan[ui.editingTreino].push({
      id,
      n: 'Novo exercício',
      s: 3,
      r: '8-12',
      d: '',
      t: '',
      a: [],
      u: 'rep',
    });
    openPanels['ed:' + id] = true;   // o novo exercício já aparece aberto para preencher
  },

  // pede confirmação; a remoção acontece em 'remove-exercise-confirm'
  'remove-exercise'({ index }) {
    const exercise = state.plan[ui.editingTreino] && state.plan[ui.editingTreino][+index];
    if (!exercise) return false;
    ui.confirm = {
      title: 'Remover exercício?',
      text: `"${exercise.n}" será removido deste treino.`,
      confirmLabel: 'Remover',
      danger: true,
      action: 'remove-exercise-confirm',
      payload: { index },
    };
  },

  'remove-exercise-confirm'({ index }) {
    const undo = snapshotForUndo(currentHash());
    const [removed] = state.plan[ui.editingTreino].splice(+index, 1);
    if (removed) showSnackbar(`"${removed.n}" removido`, { actionLabel: 'Desfazer', undo });
  },

  // medida do exercício: repetições ou segundos (botão segmentado do editor)
  'set-unit'({ index, value }) {
    const exercise = state.plan[ui.editingTreino] && state.plan[ui.editingTreino][+index];
    if (!exercise) return false;
    exercise.u = value === 's' ? 's' : 'rep';
  },

  'add-alt'({ index }) {
    const exercise = state.plan[ui.editingTreino][+index];
    if (!exercise) return;
    exercise.a.push({ n: 'Nova alternativa', d: '' });
    openPanels['ed-alts:' + exercise.id] = true;
  },

  'remove-alt'({ index, value }) {
    const exercise = state.plan[ui.editingTreino][+index];
    if (exercise) exercise.a.splice(+value, 1);
  },

  // ----- treinos e fichas -----
  'add-ficha'() {
    const id = 'f' + Date.now();
    state.fichas.push({ id, nome: 'Nova ficha', treinos: [] });
    ui.editingFicha = id;
    ui.currentView = 'ficha-edit';
  },

  'ficha-edit'({ value }) {
    ui.editingFicha = value;
    ui.currentView = 'ficha-edit';
  },

  // cria um treino vazio dentro da ficha e abre as configurações para dar nome
  'add-treino'({ value }) {
    const ficha = findFicha(value);
    if (!ficha) return false;
    const id = 'w' + Date.now();
    state.plan[id] = [];
    state.treinos[id] = { nome: 'Novo treino', desc: '', cor: Object.keys(state.treinos).length % COLOR_KEYS.length };
    ficha.treinos.push(id);
    ui.editingTreino = id;
    ui.currentView = 'treino-edit';
  },

  'treino-edit'({ value }) {
    ui.editingTreino = value;
    openPanels['menu:' + value] = false;
    ui.currentView = 'treino-edit';
  },

  'set-color'({ value }) {
    const treino = state.treinos[ui.editingTreino];
    if (treino) treino.cor = +value;
  },

  'move-treino'({ index, value }) {
    const ficha = findFicha(ui.editingFicha);
    if (!ficha) return;
    const from = +index;
    const to = value === 'up' ? from - 1 : from + 1;
    if (to < 0 || to >= ficha.treinos.length) return;
    [ficha.treinos[from], ficha.treinos[to]] = [ficha.treinos[to], ficha.treinos[from]];
  },

  // Pede confirmação; a remoção acontece em 'delete-treino-confirm'. O histórico é mantido.
  'delete-treino'() {
    const id = ui.editingTreino;
    if (state.cur && state.cur.w === id) {
      showToast('Há um treino em andamento. Conclua ou descarte antes de remover.');
      return false;
    }
    const treino = state.treinos[id];
    if (!treino) return false;
    ui.confirm = {
      title: 'Remover treino?',
      text: `"${treino.nome}" será removido. O histórico dele é mantido.`,
      confirmLabel: 'Remover',
      danger: true,
      action: 'delete-treino-confirm',
    };
  },

  'delete-treino-confirm'() {
    const undo = snapshotForUndo(currentHash());
    const id = ui.editingTreino;
    const treino = state.treinos[id];
    delete state.plan[id];
    delete state.treinos[id];
    state.fichas.forEach(ficha => {
      ficha.treinos = ficha.treinos.filter(item => item !== id);
    });
    ui.editingTreino = '';
    ui.currentView = 'home';
    showSnackbar(`"${treino ? treino.nome : 'Treino'}" removido`, { actionLabel: 'Desfazer', undo });
  },

  // Pede confirmação; a remoção acontece em 'delete-ficha-confirm'. Os treinos ficam em "Sem ficha".
  'delete-ficha'() {
    const ficha = findFicha(ui.editingFicha);
    if (!ficha) return false;
    ui.confirm = {
      title: 'Remover ficha?',
      text: `"${ficha.nome}" será removida. Os treinos não são apagados: ficam em "Sem ficha".`,
      confirmLabel: 'Remover',
      danger: true,
      action: 'delete-ficha-confirm',
    };
  },

  'delete-ficha-confirm'() {
    const undo = snapshotForUndo(currentHash());
    const id = ui.editingFicha;
    const ficha = findFicha(id);
    state.fichas = state.fichas.filter(item => item.id !== id);
    ui.editingFicha = '';
    ui.currentView = 'home';
    showSnackbar(`"${ficha ? ficha.nome : 'Ficha'}" removida`, { actionLabel: 'Desfazer', undo });
  },

  // ----- histórico -----
  'history'() {
    ui.currentView = 'history';
  },

  'history-more'() {
    ui.historyShown += HISTORY_PAGE;
  },

  'history-edit'({ value }) {
    ui.editingWorkoutD = +value;
    ui.currentView = 'history-edit';
  },

  // Pede confirmação; a exclusão acontece em 'history-delete-confirm'
  'history-delete'() {
    const workout = findHistoryWorkout(ui.editingWorkoutD);
    if (!workout) return false;
    const date = new Date(workout.d).toLocaleDateString('pt-BR');
    ui.confirm = {
      title: 'Apagar este treino?',
      text: `${historyName(workout)} de ${date} será apagado do histórico.`,
      confirmLabel: 'Apagar',
      danger: true,
      action: 'history-delete-confirm',
    };
  },

  'history-delete-confirm'() {
    const undo = snapshotForUndo(currentHash());
    const workout = findHistoryWorkout(ui.editingWorkoutD);
    if (workout) {
      state.hist = state.hist.filter(item => item !== workout);
      workout.it.forEach(item => syncLastFor(item.n));
      showSnackbar('Treino apagado', { actionLabel: 'Desfazer', undo });
    }
    ui.editingWorkoutD = null;
    ui.currentView = 'history';
  },

  // ----- backup -----
  'toggle-backup'() {
    togglePanel('backup');
  },

  'export-backup'() {
    ui.backupText = JSON.stringify({ ...state, cur: null });
  },

  'copy-backup'() {
    copyBackup();
    return false;
  },

  'import-backup'() {
    return importBackup();
  },

  // ----- aparência (o tema é só deste aparelho: não entra no state nem na nuvem) -----
  'set-theme'({ value }) {
    setTheme(value);
  },

  // ----- nuvem -----
  'toggle-sync'() {
    togglePanel('sync');
  },

  'sync-connect'() {
    const token = ($('#sync-token').value || '').trim();
    if (!token) {
      showToast('Cole o token primeiro');
      return false;
    }
    setToken(token);
    cloud.status = 'idle';
    syncNow();
  },

  'sync-disconnect'() {
    clearTimeout(cloud.pushTimer);
    localStorage.removeItem(TOKEN_KEY);
    cloud.conflict = null;
    cloud.status = 'idle';
    showToast('Nuvem desconectada neste aparelho');
  },

  'sync-now'() {
    if (cloud.conflict) {
      showToast('Escolha primeiro qual versão manter');
      return false;
    }
    syncNow();
    return false;
  },

  // Troca os dados deste aparelho pelos da nuvem (com confirmação)
  'sync-use-remote'() {
    if (!cloud.conflict || !cloud.conflict.remote) return false;
    ui.confirm = {
      title: 'Usar os dados da nuvem?',
      text: 'Os dados deste aparelho serão substituídos pela cópia da nuvem. Antes, uma cópia dos atuais é guardada no aparelho.',
      confirmLabel: 'Trocar',
      danger: true,
      action: 'sync-use-remote-confirm',
    };
  },

  'sync-use-remote-confirm'() {
    if (!cloud.conflict || !cloud.conflict.remote) return false;
    adoptRemote(cloud.conflict.remote);
    showToast('Dados da nuvem carregados');
  },

  // Mantém os dados deste aparelho e grava por cima da nuvem (com confirmação, se a nuvem tiver dados)
  'sync-keep-local'() {
    if (!cloud.conflict) return false;
    const remote = cloud.conflict.remote;
    if (remote) {
      ui.confirm = {
        title: 'Substituir a nuvem?',
        text: 'Os dados guardados na nuvem serão substituídos pelos deste aparelho.',
        confirmLabel: 'Substituir',
        danger: true,
        action: 'sync-keep-local-confirm',
      };
      return;
    }
    cloud.conflict = null;
    cloud.meta = { rev: 0, dirty: true };
    saveSyncMeta();
    cloud.status = 'idle';
    pushPending();
  },

  'sync-keep-local-confirm'() {
    if (!cloud.conflict) return false;
    const remote = cloud.conflict.remote;
    cloud.conflict = null;
    cloud.meta = { rev: remote ? remote.rev : 0, dirty: true };
    saveSyncMeta();
    cloud.status = 'idle';
    pushPending();
  },
};
