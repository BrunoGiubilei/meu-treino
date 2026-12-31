// Modelo puro compartilhado entre o Device App (validacao/formatacao) e o
// Side Service (snapshot e fusao de sessoes). Nao depende de APIs do Zepp OS.

export const MAX_HISTORY = 200

function toNumber(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function toInt(value, fallback = 0) {
  const n = Math.round(toNumber(value, fallback))
  return Number.isFinite(n) ? n : fallback
}

/** Inicio da faixa de repeticoes: '8-12' -> 8 (igual ao PWA). */
export function repsLowerBound(range) {
  return parseInt(String(range || ''), 10) || 8
}

/** Topo da faixa de repeticoes: '8-12' -> 12 (igual ao PWA). */
export function repsUpperBound(range) {
  const text = String(range || '')
  const lastPart = text.split('-').pop()
  return parseInt(lastPart, 10) || 0
}

/**
 * Monta o snapshot somente leitura do relogio:
 * { rev, syncAt, plan, treinos, fichas, last }
 * Sem hist, cur, descricoes ou alternativas.
 */
export function buildSnapshot(state, rev, syncAt) {
  const source = state && typeof state === 'object' ? state : {}
  const sourcePlan =
    source.plan && typeof source.plan === 'object' ? source.plan : {}
  const sourceTreinos =
    source.treinos && typeof source.treinos === 'object' ? source.treinos : {}
  const sourceLast =
    source.last && typeof source.last === 'object' ? source.last : {}

  const plan = {}
  const planNames = {}

  Object.keys(sourcePlan).forEach((workoutId) => {
    const list = Array.isArray(sourcePlan[workoutId]) ? sourcePlan[workoutId] : []
    const compact = []
    list.forEach((exercise, index) => {
      if (!exercise || typeof exercise !== 'object') return
      const name = String(exercise.n || '')
      if (!name) return
      compact.push({
        id: String(exercise.id || workoutId + index),
        n: name,
        s: Math.max(1, toInt(exercise.s, 1)),
        r: String(exercise.r === undefined || exercise.r === null ? '' : exercise.r),
        u: exercise.u === 's' ? 's' : 'rep',
      })
      planNames[name] = true
    })
    plan[workoutId] = compact
  })

  const treinos = {}
  Object.keys(plan).forEach((workoutId, index) => {
    const treino =
      sourceTreinos[workoutId] && typeof sourceTreinos[workoutId] === 'object'
        ? sourceTreinos[workoutId]
        : {}
    treinos[workoutId] = {
      nome:
        typeof treino.nome === 'string' && treino.nome
          ? treino.nome
          : 'Treino ' + workoutId,
      cor:
        Number.isInteger(treino.cor) && treino.cor >= 0 ? treino.cor : index,
    }
  })

  const fichas = []
  const sourceFichas = Array.isArray(source.fichas) ? source.fichas : []
  sourceFichas.forEach((ficha, index) => {
    if (!ficha || typeof ficha !== 'object') return
    const ids = []
    const seen = {}
    const list = Array.isArray(ficha.treinos) ? ficha.treinos : []
    list.forEach((workoutId) => {
      const id = String(workoutId)
      if (plan[id] && !seen[id]) {
        seen[id] = true
        ids.push(id)
      }
    })
    fichas.push({
      id: String(ficha.id || 'ficha' + index),
      nome:
        typeof ficha.nome === 'string' && ficha.nome
          ? ficha.nome
          : 'Ficha',
      treinos: ids,
    })
  })

  const last = {}
  Object.keys(sourceLast).forEach((name) => {
    if (!planNames[name]) return
    const item = sourceLast[name]
    if (!item || typeof item !== 'object') return
    last[name] = {
      kg: toNumber(item.kg, 0),
      s: toNumber(item.s, 0),
      r: toNumber(item.r, 0),
      up: !!item.up,
    }
  })

  return {
    rev: toInt(rev, 0),
    syncAt: toNumber(syncAt, 0),
    plan,
    treinos,
    fichas,
    last,
  }
}

export function isValidSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false
  if (!snapshot.plan || typeof snapshot.plan !== 'object') return false
  if (!snapshot.treinos || typeof snapshot.treinos !== 'object') return false
  if (!Array.isArray(snapshot.fichas)) return false
  if (!snapshot.last || typeof snapshot.last !== 'object') return false
  if (!Number.isFinite(Number(snapshot.rev))) return false
  const ids = Object.keys(snapshot.plan)
  for (let i = 0; i < ids.length; i++) {
    if (!Array.isArray(snapshot.plan[ids[i]])) return false
  }
  return true
}

/** Whitelist do formato de sessao do PWA. */
export function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null
  const d = Number(raw.d)
  if (!Number.isFinite(d) || d <= 0) return null
  const w = raw.w === undefined || raw.w === null ? '' : String(raw.w)
  if (!w) return null
  if (!Array.isArray(raw.it)) return null

  const it = []
  for (let i = 0; i < raw.it.length; i++) {
    const item = raw.it[i]
    if (!item || typeof item !== 'object') return null
    const n = String(item.n || '')
    if (!n) return null
    const kg = Number(item.kg)
    const s = Number(item.s)
    const r = Number(item.r)
    if (!Number.isFinite(kg) || kg < 0) return null
    if (!Number.isFinite(s) || s < 0) return null
    if (!Number.isFinite(r) || r < 0) return null
    it.push({
      n,
      kg,
      s,
      r,
      u: item.u === 's' ? 's' : 'rep',
    })
  }

  const mRaw = Number(raw.m)
  return {
    d,
    w,
    wn: String(raw.wn || 'Treino ' + w),
    m: Math.max(1, Math.round(Number.isFinite(mRaw) ? mRaw : 1)),
    it,
    cm: String(raw.cm || ''),
    ck: String(raw.ck || ''),
  }
}

function findPlanExercise(state, name) {
  const plan = state && state.plan && typeof state.plan === 'object' ? state.plan : {}
  const ids = Object.keys(plan)
  for (let i = 0; i < ids.length; i++) {
    const list = Array.isArray(plan[ids[i]]) ? plan[ids[i]] : []
    for (let j = 0; j < list.length; j++) {
      const exercise = list[j]
      if (!exercise || typeof exercise !== 'object') continue
      if (exercise.n === name) return exercise
      const alts = Array.isArray(exercise.a) ? exercise.a : []
      for (let k = 0; k < alts.length; k++) {
        if (alts[k] && alts[k].n === name) return exercise
      }
    }
  }
  return null
}

/**
 * Aplica uma sessao concluida ao state completo da nuvem, na mesma regra do
 * finishWorkout do PWA: idempotente por `d`, atualiza `last`, insere no inicio
 * de `hist` e limita a 200. Nao mexe em `cur`.
 */
export function applySessionToState(state, session) {
  if (!state || typeof state !== 'object') {
    return { already: false, histCount: 0, error: 'state invalido' }
  }
  if (!Array.isArray(state.hist)) state.hist = []

  const exists = state.hist.some(
    (entry) => entry && Number(entry.d) === session.d
  )
  if (exists) {
    return { already: true, histCount: state.hist.length }
  }

  if (!state.last || typeof state.last !== 'object') state.last = {}
  if (!('cur' in state)) state.cur = null

  for (let i = 0; i < session.it.length; i++) {
    const item = session.it[i]
    const exercise = findPlanExercise(state, item.n)
    const up =
      !!exercise &&
      exercise.u !== 's' &&
      item.u !== 's' &&
      item.kg > 0 &&
      item.r >= repsUpperBound(exercise.r)
    state.last[item.n] = {
      kg: item.kg,
      s: item.s,
      r: item.r,
      up,
    }
  }

  state.hist.unshift(session)
  if (state.hist.length > MAX_HISTORY) {
    state.hist = state.hist.slice(0, MAX_HISTORY)
  }
  return { already: false, histCount: state.hist.length }
}
