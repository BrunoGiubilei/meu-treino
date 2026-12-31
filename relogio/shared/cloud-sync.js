// Cliente da API do Worker para o Side Service. As funcoes recebem o
// `fetchImpl` (o fetch do ambiente Zepp OS) para poderem ser testadas em Node.

import {
  applySessionToState,
  buildSnapshot,
  isValidSnapshot,
  normalizeSession,
} from './model'

// Timeout explicito aceito pelo fetch do Side Service (validado na 0.4.1).
const FETCH_TIMEOUT_MS = 20000

function parseBody(body) {
  if (typeof body !== 'string') return body || {}
  try {
    return JSON.parse(body)
  } catch (error) {
    return { raw: body }
  }
}

function errorText(error) {
  if (!error) return 'erro desconhecido'
  if (typeof error === 'string') return error
  return String(error.message || error.errMsg || error)
}

function errorDetail(error) {
  if (!error) return 'erro desconhecido'
  if (typeof error === 'string') return error
  const parts = []
  if (error.name) parts.push('name=' + error.name)
  if (error.code !== undefined) parts.push('code=' + error.code)
  if (error.message) parts.push('message=' + error.message)
  else if (error.errMsg) parts.push('errMsg=' + error.errMsg)
  if (!parts.length) {
    try {
      parts.push(JSON.stringify(error))
    } catch (e) {
      parts.push(String(error))
    }
  }
  return parts.join(' | ')
}

function networkError(error) {
  return {
    ok: false,
    network: true,
    error: 'Rede: ' + errorText(error),
    detail: errorDetail(error),
  }
}

async function requestJson(fetchImpl, apiUrl, token, method, path, payload) {
  const options = {
    url: apiUrl + path,
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
    },
    timeout: FETCH_TIMEOUT_MS,
  }
  if (payload !== undefined) {
    options.headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(payload)
  }

  const response = await fetchImpl(options)
  const statusRaw =
    response && response.status !== undefined
      ? response.status
      : response && response.statusCode
  const status = Number(statusRaw) || 0
  return {
    status,
    statusText: String((response && response.statusText) || ''),
    body: parseBody(response && response.body),
  }
}

function responseError(status, body) {
  if (status === 401) return 'Token recusado (401)'
  if (status === 403) return 'Bloqueado por origem/CORS (403)'
  if (status === 404) return 'Nuvem vazia. Sincronize o PWA primeiro.'
  const detail = body && body.error ? String(body.error) : ''
  return detail || 'Resposta inesperada (' + status + ')'
}

export async function fetchCloudState({ apiUrl, token, fetchImpl }) {
  if (!token) {
    return { ok: false, needToken: true, error: 'Sem token. Configure no app Zepp.' }
  }

  let response
  try {
    response = await requestJson(fetchImpl, apiUrl, token, 'GET', '/state')
  } catch (error) {
    return networkError(error)
  }

  const { status, body } = response
  if (status === 404) {
    return {
      ok: false,
      status,
      empty: true,
      error: 'Nuvem vazia. Sincronize o PWA primeiro.',
    }
  }
  if (status < 200 || status >= 300) {
    return { ok: false, status, error: responseError(status, body) }
  }
  if (
    !body ||
    !Number.isInteger(body.rev) ||
    !body.state ||
    typeof body.state !== 'object' ||
    !body.state.plan ||
    !Array.isArray(body.state.hist)
  ) {
    return {
      ok: false,
      status,
      error: 'Resposta da nuvem em formato inesperado.',
    }
  }

  return {
    ok: true,
    status,
    rev: body.rev,
    state: body.state,
  }
}

export async function putCloudState({
  apiUrl,
  token,
  baseRev,
  state,
  fetchImpl,
}) {
  if (!token) {
    return { ok: false, needToken: true, error: 'Sem token. Configure no app Zepp.' }
  }

  let response
  try {
    response = await requestJson(fetchImpl, apiUrl, token, 'PUT', '/state', {
      baseRev,
      state,
    })
  } catch (error) {
    return networkError(error)
  }

  const { status, body } = response
  if (status === 409) {
    return {
      ok: false,
      status,
      conflict: true,
      error: 'Conflito: a nuvem mudou desde a leitura (409).',
    }
  }
  if (status < 200 || status >= 300) {
    return { ok: false, status, error: responseError(status, body) }
  }

  const rev = body && Number.isInteger(body.rev) ? body.rev : null
  if (rev === null) {
    return {
      ok: false,
      status,
      error: 'Resposta do PUT sem rev.',
    }
  }
  return { ok: true, status, rev }
}

export async function downloadSnapshot({
  apiUrl,
  token,
  fetchImpl,
  syncAt,
}) {
  const remote = await fetchCloudState({ apiUrl, token, fetchImpl })
  if (!remote.ok) return remote

  const snapshot = buildSnapshot(
    remote.state,
    remote.rev,
    syncAt || Date.now()
  )
  if (!isValidSnapshot(snapshot)) {
    return { ok: false, status: remote.status, error: 'Snapshot invalido.' }
  }
  return {
    ok: true,
    status: remote.status,
    rev: remote.rev,
    histCount: remote.state.hist.length,
    snapshot,
  }
}

/**
 * Envia uma sessao concluida: GET /state -> append idempotente por d ->
 * atualizar last -> PUT com baseRev; em 409, repete a leitura e a fusao.
 */
export async function syncSessionToCloud({
  apiUrl,
  token,
  session,
  fetchImpl,
  maxAttempts = 3,
}) {
  const normalized = normalizeSession(session)
  if (!normalized) {
    return {
      ok: false,
      code: 'INVALID_SESSION',
      error: 'Sessao invalida.',
    }
  }
  if (!token) {
    return {
      ok: false,
      needToken: true,
      error: 'Sem token. Configure no app Zepp.',
    }
  }

  let attempts = 0
  for (let i = 0; i < maxAttempts; i++) {
    attempts++
    const remote = await fetchCloudState({ apiUrl, token, fetchImpl })
    if (!remote.ok) {
      return Object.assign({}, remote, { attempts })
    }

    const applied = applySessionToState(remote.state, normalized)
    if (applied.already) {
      return {
        ok: true,
        already: true,
        status: remote.status,
        rev: remote.rev,
        syncedD: normalized.d,
        histCount: applied.histCount,
        attempts,
      }
    }

    const put = await putCloudState({
      apiUrl,
      token,
      baseRev: remote.rev,
      state: remote.state,
      fetchImpl,
    })
    if (put.ok) {
      return {
        ok: true,
        already: false,
        status: put.status,
        rev: put.rev,
        syncedD: normalized.d,
        histCount: applied.histCount,
        attempts,
      }
    }
    if (put.status === 409) {
      continue
    }
    return Object.assign({}, put, { attempts })
  }

  return {
    ok: false,
    status: 409,
    conflict: true,
    attempts,
    error: 'Conflito persistente (409). Tente novamente.',
  }
}
