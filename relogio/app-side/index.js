import { MessageBuilder } from '../shared/message-side'
import {
  DEFAULT_API_URL,
  SETTING_API_URL,
  SETTING_TOKEN,
} from '../shared/config'
import {
  downloadSnapshot,
  fetchCloudState,
  syncSessionToCloud,
} from '../shared/cloud-sync'

const LOG_PREFIX = '[meu-treino][side]'
const messageBuilder = new MessageBuilder()

function stringifyLogArg(value) {
  if (typeof value === 'string') return value
  try {
    const json = JSON.stringify(value)
    return json === undefined ? String(value) : json
  } catch (e) {
    return String(value)
  }
}

function writeLog(method, args) {
  try {
    let line = LOG_PREFIX
    for (let i = 0; i < args.length; i++) {
      line += ' ' + stringifyLogArg(args[i])
    }
    if (typeof console !== 'undefined' && console && console[method]) {
      console[method](line)
    }
  } catch (error) {
    // Log nunca deve interromper o Side Service.
  }
}

function logInfo() {
  writeLog('log', arguments)
}

function errorDetails(error) {
  if (!error) return 'erro desconhecido'
  if (typeof error === 'string') return error
  const parts = []
  if (error.name) parts.push('name=' + error.name)
  if (error.code !== undefined) parts.push('code=' + error.code)
  if (error.message) parts.push('message=' + error.message)
  else if (error.errMsg) parts.push('errMsg=' + error.errMsg)
  if (error.data !== undefined) {
    try {
      parts.push('data=' + JSON.stringify(error.data))
    } catch (e) {
      parts.push('data=' + String(error.data))
    }
  }
  if (!parts.length) {
    try {
      parts.push(JSON.stringify(error))
    } catch (e) {
      parts.push(String(error))
    }
  }
  return parts.join(' | ')
}

function logError(message, error) {
  if (error) writeLog('error', [message, errorDetails(error)])
  else writeLog('error', [message])
}

function errorText(error) {
  if (!error) return 'erro desconhecido'
  if (typeof error === 'string') return error
  return String(error.message || error.errMsg || error)
}

function readSetting(key) {
  try {
    return settings.settingsStorage.getItem(key) || ''
  } catch (error) {
    logError('ler settingsStorage falhou key=' + String(key), error)
    return ''
  }
}

function getConfig() {
  const rawUrl = readSetting(SETTING_API_URL)
  const rawToken = readSetting(SETTING_TOKEN)
  const apiUrl = String(rawUrl).trim().replace(/\/+$/, '') || DEFAULT_API_URL
  const token = String(rawToken).trim()
  return { apiUrl, token }
}

function fetchImpl(options) {
  return fetch(options)
}

function responseSummary(result) {
  if (!result) return '{}'
  const keys = [
    'ok',
    'status',
    'rev',
    'already',
    'syncedD',
    'histCount',
    'attempts',
    'empty',
    'needToken',
    'network',
    'error',
    'detail',
  ]
  const summary = {}
  keys.forEach((key) => {
    if (result[key] !== undefined) summary[key] = result[key]
  })
  return JSON.stringify(summary)
}

async function checkCloud() {
  const { apiUrl, token } = getConfig()
  const startedAt = Date.now()
  logInfo(
    'CHECK_CLOUD inicio',
    'url=' + apiUrl + '/state',
    'hasToken=' + !!token,
    'tokenLength=' + token.length
  )
  if (!token) {
    logInfo('CHECK_CLOUD abortado: sem token configurado')
    return { ok: false, needToken: true, error: 'Sem token. Configure no app Zepp.' }
  }

  const result = await fetchCloudState({ apiUrl, token, fetchImpl })
  const elapsed = Date.now() - startedAt
  if (result.ok) {
    const summary = {
      ok: true,
      status: 200,
      rev: result.rev,
      histCount: result.state.hist.length,
    }
    logInfo(
      'CHECK_CLOUD resposta',
      'elapsed=' + elapsed + 'ms',
      responseSummary(summary)
    )
    return summary
  }
  if (result.empty) {
    const summary = { ok: true, status: 404, empty: true }
    logInfo(
      'CHECK_CLOUD resposta',
      'elapsed=' + elapsed + 'ms',
      responseSummary(summary)
    )
    return summary
  }
  logError(
    'CHECK_CLOUD falhou elapsed=' + elapsed + 'ms ' + responseSummary(result)
  )
  return result
}

async function getSnapshot() {
  const { apiUrl, token } = getConfig()
  const startedAt = Date.now()
  logInfo(
    'GET_SNAPSHOT inicio',
    'url=' + apiUrl + '/state',
    'hasToken=' + !!token,
    'tokenLength=' + token.length
  )
  if (!token) {
    logInfo('GET_SNAPSHOT abortado: sem token configurado')
    return { ok: false, needToken: true, error: 'Sem token. Configure no app Zepp.' }
  }

  const result = await downloadSnapshot({
    apiUrl,
    token,
    fetchImpl,
    syncAt: Date.now(),
  })
  const elapsed = Date.now() - startedAt
  if (result.ok) {
    const snapshot = result.snapshot
    const workoutIds = Object.keys(snapshot.plan)
    let exerciseCount = 0
    workoutIds.forEach((id) => {
      exerciseCount += snapshot.plan[id].length
    })
    logInfo(
      'GET_SNAPSHOT ok',
      'elapsed=' + elapsed + 'ms',
      'rev=' + result.rev,
      'treinos=' + workoutIds.length,
      'exercicios=' + exerciseCount,
      'last=' + Object.keys(snapshot.last).length,
      'bytes=' + JSON.stringify(snapshot).length
    )
    return result
  }
  logError(
    'GET_SNAPSHOT falhou elapsed=' + elapsed + 'ms ' + responseSummary(result)
  )
  return result
}

async function syncSession(req) {
  const { apiUrl, token } = getConfig()
  const params = (req && req.params) || {}
  const session = params.session
  const startedAt = Date.now()
  const itemCount =
    session && Array.isArray(session.it) ? session.it.length : '?'
  logInfo(
    'SYNC_SESSION inicio',
    'url=' + apiUrl + '/state',
    'hasToken=' + !!token,
    'tokenLength=' + token.length,
    'd=' + String(session && session.d),
    'w=' + String(session && session.w),
    'itens=' + String(itemCount)
  )
  if (!token) {
    logInfo('SYNC_SESSION abortado: sem token configurado')
    return { ok: false, needToken: true, error: 'Sem token. Configure no app Zepp.' }
  }

  const result = await syncSessionToCloud({
    apiUrl,
    token,
    session,
    fetchImpl,
  })
  const elapsed = Date.now() - startedAt
  if (result.ok) {
    logInfo(
      'SYNC_SESSION ok',
      'elapsed=' + elapsed + 'ms',
      responseSummary(result)
    )
  } else {
    logError(
      'SYNC_SESSION falhou elapsed=' + elapsed + 'ms ' + responseSummary(result)
    )
  }
  return result
}

function respond(ctx, data) {
  try {
    ctx.response({ data: data })
  } catch (error) {
    logError('ctx.response falhou', error)
  }
}

function handleRequest(ctx) {
  let req = {}
  try {
    req = messageBuilder.buf2Json(ctx.request.payload)
  } catch (error) {
    logError('decodificar requisicao falhou', error)
    respond(ctx, { ok: false, error: 'Requisicao invalida' })
    return
  }

  const method = req && req.method
  logInfo('request method=' + String(method))

  const finish = (promise) => {
    Promise.resolve()
      .then(() => promise)
      .then((result) => respond(ctx, result))
      .catch((error) => {
        logError('request falhou method=' + String(method), error)
        respond(ctx, { ok: false, error: errorText(error) })
      })
  }

  try {
    if (method === 'PING') {
      const { apiUrl, token } = getConfig()
      respond(ctx, {
        ok: true,
        now: Date.now(),
        echo: req.params || null,
        hasToken: !!token,
        tokenLength: token.length,
        apiUrl: apiUrl,
      })
      return
    }

    if (method === 'CHECK_CLOUD') {
      finish(checkCloud())
      return
    }

    if (method === 'GET_SNAPSHOT') {
      finish(getSnapshot())
      return
    }

    if (method === 'SYNC_SESSION') {
      finish(syncSession(req))
      return
    }

    logInfo('metodo desconhecido: ' + String(method))
    respond(ctx, {
      ok: false,
      error: 'Metodo desconhecido: ' + String(method),
    })
  } catch (error) {
    logError('tratar request falhou method=' + String(method), error)
    respond(ctx, { ok: false, error: errorText(error) })
  }
}

AppSideService({
  onInit() {
    logInfo('side service onInit')
    messageBuilder.listen(() => {
      logInfo('side service listen ativo')
    })
    messageBuilder.on('request', handleRequest)
    messageBuilder.on('error', (error) => {
      logError('messageBuilder error', error)
    })
  },

  onRun() {
    logInfo('side service onRun')
  },

  onDestroy() {
    logInfo('side service onDestroy')
  },
})
