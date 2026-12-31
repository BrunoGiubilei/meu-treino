import * as hmUI from '@zos/ui'
import { px } from '@zos/utils'
import { getDeviceInfo } from '@zos/device'
import {
  Vibrator,
  VIBRATOR_SCENE_DURATION,
  VIBRATOR_SCENE_DURATION_LONG,
} from '@zos/sensor'
import { LocalStorage } from '@zos/storage'
import { setPageBrightTime, setWakeUpRelaunch } from '@zos/display'
import { set as setAlarm, cancel as cancelAlarm, REPEAT_ONCE } from '@zos/alarm'
import {
  isValidSnapshot,
  normalizeSession,
  repsLowerBound,
} from '../shared/model'

const LOG_PREFIX = '[meu-treino][page]'

// Chaves de persistencia do app real
const KEY_SNAPSHOT = 'comp_snapshot'
const KEY_PENDING = 'comp_pending'
const KEY_ACTIVE = 'comp_active'
const KEY_REST = 'comp_rest'

// Chaves do diagnostico (Entrega 1)
const KEY_LAUNCHES = 'diag_launch_count'
const KEY_TIMER_ID = 'diag_timer_id'
const KEY_TIMER_START = 'diag_timer_start'
const KEY_TIMER_LAST = 'diag_timer_last'
const KEY_TIMER_LAST_MSG = 'diag_timer_last_msg'
const KEY_CAP = 'diag_cap_big'
const KEY_CAP_RESULT = 'diag_cap_result'

const CAP_SIZES_KB = [1, 2, 4, 8, 16, 32]
const CAP_STEP_DELAY_MS = 100
const VIBRATE_STOP_MS = 1500
const REST_DEFAULT_SECONDS = 60
const REST_PRESETS = [30, 60, 90]
const REST_STALE_MS = 10 * 60 * 1000
const WORKOUT_PAGE_SIZE = 3

const COLOR_ACCENT = 0xfc6950
const COLOR_TEXT = 0xffffff
const COLOR_MUTED = 0xbdbdbd
const COLOR_BUTTON = 0x2b2b2b
const COLOR_BUTTON_DISABLED = 0x3a3a3a
const COLOR_TILE = 0x33363b
const COLOR_DANGER = 0x8b2e24
const HOME_ICON = 'home.png'
const HOME_ICON_PRESS = 'home_press.png'

const MAX_RECENT_LOGS = 8
let storeInstance = null
let recentLogs = []

function getStore() {
  if (!storeInstance) storeInstance = new LocalStorage()
  return storeInstance
}

function getGlobalData() {
  try {
    const app = getApp()
    return (app && app._options && app._options.globalData) || {}
  } catch (error) {
    logError('getApp/globalData falhou', error)
    return {}
  }
}

function errorDetails(error) {
  if (!error) return 'erro desconhecido'
  if (typeof error === 'string') return error
  const parts = []
  if (error.name) parts.push('name=' + error.name)
  if (error.code !== undefined) parts.push('code=' + error.code)
  if (error.message) parts.push('message=' + error.message)
  else if (error.errMsg) parts.push('errMsg=' + error.errMsg)
  if (error.stack) parts.push('stack=' + error.stack)
  if (!parts.length) {
    try {
      parts.push(JSON.stringify(error))
    } catch (e) {
      parts.push(String(error))
    }
  }
  return parts.join(' | ')
}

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
    recentLogs.push(line.length > 220 ? line.slice(0, 217) + '...' : line)
    if (recentLogs.length > MAX_RECENT_LOGS) recentLogs.shift()
    if (typeof console !== 'undefined' && console && console[method]) {
      console[method](line)
    }
  } catch (error) {
    // Log nunca deve interromper o fluxo do app.
  }
}

function logInfo() {
  writeLog('log', arguments)
}

function logError(message, error) {
  if (error) writeLog('error', [message, errorDetails(error)])
  else writeLog('error', [message])
}

function shortError(error) {
  let text = ''
  if (!error) text = 'erro'
  else if (typeof error === 'string') text = error
  else text = String(error.message || error.errMsg || error)
  return text.length > 110 ? text.slice(0, 107) + '...' : text
}

function shortText(text, max) {
  const value = String(text || '')
  if (value.length <= max) return value
  return value.slice(0, max - 3) + '...'
}

function alertDurationFor(text) {
  const length = String(text || '').length
  return Math.max(2200, Math.min(6500, 1600 + length * 45))
}

function pad2(value) {
  return value < 10 ? '0' + value : String(value)
}

function formatNumber(value) {
  return String(Number(value) || 0).replace('.', ',')
}

function formatDateTime(ms) {
  if (!ms) return '--'
  const date = new Date(ms)
  return (
    pad2(date.getDate()) +
    '/' +
    pad2(date.getMonth() + 1) +
    ' ' +
    pad2(date.getHours()) +
    ':' +
    pad2(date.getMinutes())
  )
}

function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.ceil(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  return pad2(minutes) + ':' + pad2(seconds % 60)
}

function formatInfo() {
  const info = getDeviceInfo() || {}
  const width = info.width || 320
  const height = info.height || 380
  const source = info.deviceSource || '?'
  return width + 'x' + height + ' · src ' + source
}

function exerciseVolume(active) {
  let included = 0
  let skipped = 0
  active.plan.forEach((exercise) => {
    const entry = active.entries[exercise.id]
    if (entry && entry.skip) skipped++
    else included++
  })
  return { included, skipped }
}

Page({
  state: {},

  onInit(param) {
    this.store = getStore()
    this.widgets = []
    this.destroyed = false
    this.vibrator = null
    this.vibrateTimer = null
    this.renderTimer = null
    this.alertTimer = null
    this.alert = null
    this.storageTimer = null
    this.storageRunning = false
    this.restTicker = null
    this.pendingRestEnd = false
    this.restEndedAlert = false
    this.timerFired = false
    this.timerResultText = ''
    this.lastTimerText = ''
    this.diagStatus = ''
    this.statusWidget = null
    this.restTimeWidget = null
    this.workoutWidgets = null
    this.adjustField = ''
    this.adjustValueWidget = null
    this.syncing = false
    this.downloading = false
    this.choosePage = 0
    this.view = ''

    try {
      setWakeUpRelaunch({ relaunch: true })
    } catch (error) {
      logError('setWakeUpRelaunch na pagina falhou', error)
    }

    try {
      this.store.removeItem(KEY_CAP)
    } catch (error) {
      logError('falha ao limpar chave antiga de storage', error)
    }

    let previous = 0
    try {
      previous = Number(this.store.getItem(KEY_LAUNCHES, 0) || 0)
    } catch (error) {
      logError('falha ao ler contador de aberturas', error)
    }
    this.launchCount = previous + 1
    try {
      this.store.setItem(KEY_LAUNCHES, this.launchCount)
    } catch (error) {
      logError('falha ao salvar contador de aberturas', error)
    }

    try {
      this.lastTimerText = String(
        this.store.getItem(KEY_TIMER_LAST_MSG, '') || ''
      )
    } catch (error) {
      logError('falha ao ler ultimo resultado do timer', error)
    }

    this.snapshot = this.loadSnapshot()
    this.pending = this.loadPending()
    this.active = this.loadActive()
    this.rest = this.loadRest()

    let paramText = typeof param === 'string' ? param : ''
    const globalData = getGlobalData()
    const globalParam = globalData.launchParam
    if (!paramText && globalParam) paramText = String(globalParam)
    globalData.launchParam = ''

    logInfo(
      'onInit param=' + JSON.stringify(paramText),
      'launches=' + this.launchCount,
      'snapshot=' + (this.snapshot ? 'rev ' + this.snapshot.rev : 'nenhum'),
      'pending=' + this.pending.length,
      'active=' + (this.active ? this.active.w : 'nenhum'),
      'rest=' + (this.rest ? this.rest.alarmId : 'nenhum')
    )

    if (paramText.indexOf('diag_timer') >= 0) {
      this.timerFired = true
      this.handleDiagTimerLaunch()
    } else if (paramText.indexOf('rest_end') >= 0) {
      this.handleRestAlarmLaunch()
    } else if (this.rest) {
      if (this.rest.end > Date.now()) {
        this.view = 'rest'
      } else {
        const stale = Date.now() - this.rest.end
        if (stale <= REST_STALE_MS && this.active) {
          this.handleRestAlarmLaunch()
        } else {
          this.cancelRestAlarm(this.rest)
          this.rest = null
          this.clearRestStorage()
        }
      }
    }

    if (!this.view) {
      this.view = this.active ? 'workout' : 'home'
    }
  },

  build() {
    try {
      if (hmUI.setStatusBarVisible) hmUI.setStatusBarVisible(false)
    } catch (error) {
      logError('ocultar status bar falhou', error)
    }
    this.render()

    if (this.restEndedAlert) {
      this.restEndedAlert = false
      this.showAlert({
        title: 'DESCANSO',
        message: 'Descanso terminou.',
      })
    }

    if (this.view === 'rest' && this.rest && !this.restTicker) {
      this.startRestTicker()
    }

    if (this.pendingRestEnd) {
      this.pendingRestEnd = false
      this.vibrate(VIBRATOR_SCENE_DURATION_LONG, VIBRATE_STOP_MS)
      try {
        setPageBrightTime({ brightTime: 6000 })
      } catch (error) {
        logError('setPageBrightTime no descanso falhou', error)
      }
    }

    if (this.timerFired) {
      this.timerFired = false
      try {
        setPageBrightTime({ brightTime: 6000 })
      } catch (error) {
        logError('setPageBrightTime no disparo do timer falhou', error)
      }
      this.vibrate(VIBRATOR_SCENE_DURATION_LONG, VIBRATE_STOP_MS)
    }
  },

  onDestroy() {
    this.destroyed = true
    if (this.renderTimer) {
      clearTimeout(this.renderTimer)
      this.renderTimer = null
    }
    if (this.alertTimer) {
      clearTimeout(this.alertTimer)
      this.alertTimer = null
    }
    this.alert = null
    if (this.storageTimer) {
      clearTimeout(this.storageTimer)
      this.storageTimer = null
    }
    this.stopRestTicker()
    this.stopVibration()
    // O alarme do descanso e o estado comp_rest ficam salvos de proposito:
    // se o app fechar com a tela apagada, o alarme reabre e avisa o fim do descanso.
    logInfo('onDestroy')
  },

  /* ---------- ciclo de renderizacao ---------- */

  addText(options) {
    const widget = hmUI.createWidget(hmUI.widget.TEXT, options)
    this.widgets.push(widget)
    return widget
  },

  addButton(options) {
    const widget = hmUI.createWidget(hmUI.widget.BUTTON, options)
    this.widgets.push(widget)
    return widget
  },

  clearScreen() {
    for (let i = 0; i < this.widgets.length; i++) {
      try {
        hmUI.deleteWidget(this.widgets[i])
      } catch (error) {
        logError('deleteWidget falhou', error)
      }
    }
    this.widgets = []
    this.statusWidget = null
    this.restTimeWidget = null
    this.workoutWidgets = null
    this.adjustValueWidget = null
  },

  setWidgetText(widget, text) {
    if (!widget) return false
    try {
      widget.setProperty(hmUI.prop.TEXT, String(text))
      return true
    } catch (error) {
      logError('atualizar widget falhou', error)
      return false
    }
  },

  scheduleRender(delay) {
    if (this.renderTimer || this.destroyed) return
    const wait = Number.isFinite(Number(delay)) && Number(delay) >= 0
      ? Number(delay)
      : 50
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null
      if (!this.destroyed) this.render()
    }, wait)
  },

  render() {
    if (this.destroyed) return
    try {
      if (this.alert) this.renderAlert()
      else if (this.view === 'diag') this.renderDiag()
      else if (this.view === 'logs') this.renderLogs()
      else if (this.view === 'choose') this.renderChoose()
      else if (this.view === 'workout') this.renderWorkout()
      else if (this.view === 'workoutMenu') this.renderWorkoutMenu()
      else if (this.view === 'adjust') this.renderAdjust()
      else if (this.view === 'rest') this.renderRest()
      else if (this.view === 'more') this.renderMore()
      else if (this.view === 'summary') this.renderSummary()
      else this.renderHome()
    } catch (error) {
      logError('render falhou view=' + String(this.view || 'home'), error)
    }
  },

  /* ---------- alertas em tela cheia ---------- */

  clearAlertTimer() {
    if (this.alertTimer) {
      clearTimeout(this.alertTimer)
      this.alertTimer = null
    }
  },

  showAlert(options) {
    if (this.destroyed) return
    const opts = options || {}
    const message = String(opts.message || '')
    const decision =
      opts.kind === 'decision' ||
      typeof opts.onOk === 'function' ||
      typeof opts.onCancel === 'function'
    this.clearAlertTimer()
    this.alert = {
      title: String(opts.title || (decision ? 'CONFIRMAR' : 'AVISO')),
      message: message,
      kind: decision ? 'decision' : String(opts.kind || 'info'),
      okLabel: String(opts.okLabel || 'OK'),
      cancelLabel: String(opts.cancelLabel || 'Cancelar'),
      onOk: opts.onOk,
      onCancel: opts.onCancel,
    }
    if (!decision) {
      const duration =
        Number(opts.duration) > 0 ? Number(opts.duration) : alertDurationFor(message)
      this.alertTimer = setTimeout(() => {
        this.alertTimer = null
        if (this.destroyed || !this.alert) return
        this.alert = null
        this.scheduleRender()
      }, duration)
    }
    this.scheduleRender()
  },

  handleAlertChoice(choice) {
    const alert = this.alert
    if (!alert) return
    this.clearAlertTimer()
    this.alert = null
    try {
      if (choice === 'ok' && typeof alert.onOk === 'function') alert.onOk()
      else if (choice === 'cancel' && typeof alert.onCancel === 'function') {
        alert.onCancel()
      }
    } catch (error) {
      logError('acao do alerta falhou', error)
    }
    this.scheduleRender()
  },

  renderAlert() {
    this.clearScreen()
    const alert = this.alert
    if (!alert) return
    const width = 320
    const inner = width - 36
    const decision = alert.kind === 'decision'

    this.addText({
      x: 18,
      y: 16,
      w: inner,
      h: 34,
      color: COLOR_ACCENT,
      text_size: px(18),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: alert.title,
    })

    const message = alert.message || ''
    const length = message.length
    let fontSize = 22
    if (length > 60) fontSize = 20
    if (length > 110) fontSize = 18
    if (length > 180) fontSize = 16
    const messageY = 60
    const messageBottom = decision ? 268 : 330
    this.addText({
      x: 22,
      y: messageY,
      w: width - 44,
      h: messageBottom - messageY,
      color: COLOR_TEXT,
      text_size: px(fontSize),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.WRAP,
      text: message,
    })

    if (decision) {
      const gap = 10
      const buttonWidth = (inner - gap) / 2
      const buttonY = 288
      const buttonHeight = 64
      this.addButton({
        x: 18,
        y: buttonY,
        w: buttonWidth,
        h: buttonHeight,
        radius: 18,
        text: alert.cancelLabel,
        text_size: px(18),
        color: COLOR_TEXT,
        normal_color: COLOR_BUTTON,
        press_color: COLOR_ACCENT,
        click_func: () => this.handleAlertChoice('cancel'),
      })
      this.addButton({
        x: 18 + buttonWidth + gap,
        y: buttonY,
        w: buttonWidth,
        h: buttonHeight,
        radius: 18,
        text: alert.okLabel,
        text_size: px(18),
        color: COLOR_TEXT,
        normal_color: COLOR_ACCENT,
        press_color: COLOR_BUTTON,
        click_func: () => this.handleAlertChoice('ok'),
      })
    }
  },

  /* ---------- persistencia ---------- */

  loadSnapshot() {
    try {
      const raw = this.store.getItem(KEY_SNAPSHOT, '')
      if (!raw) return null
      const snapshot = JSON.parse(raw)
      return isValidSnapshot(snapshot) ? snapshot : null
    } catch (error) {
      logError('ler snapshot falhou', error)
      return null
    }
  },

  saveSnapshot() {
    try {
      if (this.snapshot) {
        this.store.setItem(KEY_SNAPSHOT, JSON.stringify(this.snapshot))
      } else {
        this.store.removeItem(KEY_SNAPSHOT)
      }
    } catch (error) {
      logError('salvar snapshot falhou', error)
    }
  },

  loadPending() {
    try {
      const raw = this.store.getItem(KEY_PENDING, '')
      if (!raw) return []
      const list = JSON.parse(raw)
      if (!Array.isArray(list)) return []
      const valid = []
      list.forEach((item) => {
        const session = normalizeSession(item)
        if (session) valid.push(session)
      })
      return valid
    } catch (error) {
      logError('ler sessoes pendentes falhou', error)
      return []
    }
  },

  savePending() {
    try {
      this.store.setItem(KEY_PENDING, JSON.stringify(this.pending || []))
    } catch (error) {
      logError('salvar sessoes pendentes falhou', error)
    }
  },

  normalizeActive(raw) {
    if (!raw || typeof raw !== 'object') return null
    if (!Array.isArray(raw.plan) || !raw.plan.length) return null
    if (!raw.entries || typeof raw.entries !== 'object') return null
    if (!Number.isFinite(Number(raw.st))) return null
    const plan = []
    raw.plan.forEach((item) => {
      if (!item || !item.id) return
      plan.push({
        id: String(item.id),
        n: String(item.n || ''),
        s: Number(item.s) || 1,
        r: String(item.r || ''),
        u: item.u === 's' ? 's' : 'rep',
      })
    })
    if (!plan.length) return null
    const entries = {}
    plan.forEach((exercise) => {
      const entry = raw.entries[exercise.id] || {}
      const sets = Math.max(1, Number(exercise.s) || 1)
      const done = Number(entry.ds)
      entries[exercise.id] = {
        kg: Number.isFinite(Number(entry.kg)) ? Number(entry.kg) : 0,
        s: sets,
        r: Number.isFinite(Number(entry.r))
          ? Number(entry.r)
          : repsLowerBound(exercise.r),
        ds: Number.isFinite(done) ? Math.max(0, Math.min(done, sets)) : 0,
        skip: !!entry.skip,
      }
    })
    let idx = Math.round(Number(raw.idx) || 0)
    if (idx < 0) idx = 0
    if (idx >= plan.length) idx = plan.length - 1
    return {
      w: String(raw.w || ''),
      wn: String(raw.wn || 'Treino ' + String(raw.w || '')),
      st: Number(raw.st),
      plan: plan,
      entries: entries,
      idx: idx,
    }
  },

  loadActive() {
    try {
      const raw = this.store.getItem(KEY_ACTIVE, '')
      if (!raw) return null
      return this.normalizeActive(JSON.parse(raw))
    } catch (error) {
      logError('ler treino em andamento falhou', error)
      return null
    }
  },

  saveActive() {
    try {
      if (this.active) {
        this.store.setItem(KEY_ACTIVE, JSON.stringify(this.active))
      } else {
        this.store.removeItem(KEY_ACTIVE)
      }
    } catch (error) {
      logError('salvar treino em andamento falhou', error)
    }
  },

  loadRest() {
    try {
      const raw = this.store.getItem(KEY_REST, '')
      if (!raw) return null
      const data = JSON.parse(raw)
      if (!data || !Number.isFinite(Number(data.end))) return null
      return {
        end: Number(data.end),
        alarmId: Number(data.alarmId) || 0,
        seconds: Number(data.seconds) || REST_DEFAULT_SECONDS,
      }
    } catch (error) {
      logError('ler descanso salvo falhou', error)
      return null
    }
  },

  saveRest() {
    try {
      if (this.rest) {
        this.store.setItem(KEY_REST, JSON.stringify(this.rest))
      } else {
        this.store.removeItem(KEY_REST)
      }
    } catch (error) {
      logError('salvar descanso falhou', error)
    }
  },

  clearRestStorage() {
    try {
      this.store.removeItem(KEY_REST)
    } catch (error) {
      logError('limpar descanso salvo falhou', error)
    }
  },

  cancelRestAlarm(rest) {
    if (!rest || !rest.alarmId) return
    try {
      cancelAlarm(rest.alarmId)
      logInfo('alarme de descanso cancelado id=' + rest.alarmId)
    } catch (error) {
      logError('cancelar alarme de descanso falhou id=' + rest.alarmId, error)
    }
  },

  /* ---------- tela inicial ---------- */

  computeSnapshotStats() {
    if (!this.snapshot) return { treinos: 0, exercicios: 0 }
    let exercicios = 0
    Object.keys(this.snapshot.plan).forEach((id) => {
      exercicios += (this.snapshot.plan[id] || []).length
    })
    return {
      treinos: Object.keys(this.snapshot.treinos || {}).length,
      exercicios: exercicios,
    }
  },

  renderHome() {
    this.clearScreen()
    const width = 320

    this.addButton({
      x: 250,
      y: 16,
      w: 48,
      h: 48,
      normal_src: HOME_ICON,
      press_src: HOME_ICON_PRESS,
      click_func: () => {
        this.view = 'more'
        this.scheduleRender()
      },
    })

    const lines = []
    if (this.snapshot) {
      const stats = this.computeSnapshotStats()
      lines.push(
        'Ficha rev ' +
          this.snapshot.rev +
          ' · ' +
          stats.treinos +
          ' treinos · ' +
          stats.exercicios +
          ' ex'
      )
      lines.push('Baixada: ' + formatDateTime(this.snapshot.syncAt))
    } else {
      lines.push('Ficha: nenhuma baixada')
    }
    lines.push('Pendentes: ' + this.pending.length)
    if (this.active) lines.push('Em andamento: ' + this.active.wn)

    this.addText({
      x: 20,
      y: 24,
      w: 214,
      h: 112,
      color: COLOR_MUTED,
      text_size: px(13),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: lines.join('\n'),
    })

    let label
    let onPress
    if (this.active) {
      label = 'CONTINUAR TREINO'
      onPress = () => this.continueActive()
    } else if (this.snapshot) {
      label = 'INICIAR TREINO'
      onPress = () => {
        this.choosePage = 0
        this.view = 'choose'
        this.scheduleRender()
      }
    } else {
      label = this.downloading ? 'BAIXANDO...' : 'BAIXAR FICHA'
      onPress = () => this.downloadSnapshotFromCloud()
    }

    this.addButton({
      x: 18,
      y: 200,
      w: width - 36,
      h: 100,
      radius: 20,
      text: label,
      text_size: px(21),
      color: COLOR_TEXT,
      normal_color: COLOR_ACCENT,
      press_color: COLOR_BUTTON,
      click_func: onPress,
    })
  },

  renderMore() {
    this.clearScreen()
    const width = 320
    this.addText({
      x: 18,
      y: 16,
      w: width - 36,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.CENTER_V,
      text: 'MAIS',
    })

    this.addText({
      x: 18,
      y: 52,
      w: width - 36,
      h: 40,
      color: COLOR_MUTED,
      text_size: px(12),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: 'Sincronizacao, diagnostico e opcoes.',
    })

    const busy = this.downloading || this.syncing
    const items = [
      {
        label: busy
          ? 'SINCRONIZANDO...'
          : this.pending.length > 0
            ? 'SINCRONIZAR (' + this.pending.length + ')'
            : 'SINCRONIZAR',
        disabled: busy,
        onPress: () => {
          if (!this.downloading && !this.syncing) this.syncAll()
        },
      },
      {
        label: 'DIAGNOSTICO',
        onPress: () => {
          this.deviceInfo = formatInfo()
          this.diagStatus =
            this.deviceInfo +
            '\nAberturas: ' +
            this.launchCount +
            (this.lastTimerText
              ? '\n' + this.lastTimerText
              : '\nTestes da Entrega 1.')
          this.view = 'diag'
          this.scheduleRender()
        },
      },
    ]

    if (this.active) {
      items.push({
        label: 'DESCARTAR TREINO',
        danger: true,
        onPress: () => this.handleDiscardPress(),
      })
    }

    items.push({
      label: 'VOLTAR',
      onPress: () => {
        this.view = 'home'
        this.scheduleRender()
      },
    })

    const startY = 100
    const height = 58
    const gap = 8
    items.forEach((item, index) => {
      this.addButton({
        x: 18,
        y: startY + index * (height + gap),
        w: width - 36,
        h: height,
        radius: 16,
        text: item.label,
        text_size: px(17),
        color: item.disabled ? COLOR_MUTED : COLOR_TEXT,
        normal_color: item.disabled
          ? COLOR_BUTTON_DISABLED
          : item.danger
            ? COLOR_DANGER
            : COLOR_BUTTON,
        press_color: item.danger ? COLOR_BUTTON : COLOR_ACCENT,
        click_func: item.onPress,
      })
    })
  },

  continueActive() {
    if (!this.active) {
      this.view = 'home'
    } else if (this.rest && this.rest.end > Date.now()) {
      this.view = 'rest'
    } else {
      this.view = 'workout'
    }
    this.scheduleRender()
  },

  handleDiscardPress() {
    if (!this.active) return
    this.showAlert({
      title: 'DESCARTAR TREINO',
      message: 'Descartar o treino em andamento?\nA sessao nao sera salva.',
      kind: 'decision',
      onOk: () => this.discardActive(),
    })
  },

  discardActive() {
    if (this.rest) {
      this.cancelRestAlarm(this.rest)
      this.rest = null
      this.clearRestStorage()
    }
    this.stopRestTicker()
    logInfo('treino descartado w=' + (this.active ? this.active.w : '?'))
    this.active = null
    this.saveActive()
    this.view = 'home'
    this.showAlert({
      title: 'TREINO DESCARTADO',
      message: 'Treino descartado.',
    })
  },

  /* ---------- nuvem: snapshot e sessoes ---------- */

  requestSide(data, timeout) {
    const limit = Number(timeout) > 0 ? Number(timeout) : 30000
    return new Promise((resolve, reject) => {
      let settled = false
      let timer = null
      const finish = (ok, value) => {
        if (settled) return
        settled = true
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        if (ok) resolve(value)
        else reject(value)
      }
      timer = setTimeout(() => {
        finish(
          false,
          new Error('Tempo esgotado ao falar com o Side Service (' + limit + 'ms).')
        )
      }, limit + 1500)
      Promise.resolve()
        .then(() => {
          const messageBuilder = getGlobalData().messageBuilder
          if (!messageBuilder) {
            throw new Error('MessageBuilder ausente no globalData')
          }
          return messageBuilder.request(data, { timeout: limit })
        })
        .then(
          (res) => finish(true, res),
          (error) => finish(false, error)
        )
    })
  },

  downloadSnapshotFromCloud(options) {
    const notify = !options || options.notify !== false
    if (this.downloading) {
      logInfo('download de snapshot ignorado: ja em andamento')
      return Promise.resolve({ ok: false, busy: true })
    }
    this.downloading = true
    if (notify) {
      this.showAlert({
        title: 'SINCRONIZAR',
        message: 'Baixando ficha da nuvem...',
        kind: 'progress',
      })
    }
    const startedAt = Date.now()
    let request
    try {
      // Envia primeiro; a atualizacao visual fica para depois e nunca bloqueia o BLE.
      logInfo('GET_SNAPSHOT enviado')
      request = this.requestSide({ method: 'GET_SNAPSHOT' }, 30000)
    } catch (error) {
      request = Promise.reject(error)
      logError('GET_SNAPSHOT falha ao enviar', error)
    }
    return request
      .then((res) => {
        this.downloading = false
        if (this.destroyed) return { ok: false, cancelled: true }
        const result = res || {}
        const elapsed = Date.now() - startedAt
        if (result.ok && isValidSnapshot(result.snapshot)) {
          this.snapshot = result.snapshot
          this.saveSnapshot()
          const stats = this.computeSnapshotStats()
          logInfo(
            'GET_SNAPSHOT ok em ' + elapsed + 'ms',
            'rev=' + result.rev,
            'treinos=' + stats.treinos,
            'exercicios=' + stats.exercicios
          )
          if (notify) {
            this.showAlert({
              title: 'FICHA ATUALIZADA',
              message:
                'Ficha atualizada em ' +
                elapsed +
                'ms.\nRev ' +
                result.rev +
                ' · ' +
                stats.treinos +
                ' treinos · ' +
                stats.exercicios +
                ' ex',
            })
          } else {
            this.scheduleRender()
          }
          return {
            ok: true,
            elapsed: elapsed,
            rev: result.rev,
            treinos: stats.treinos,
            exercicios: stats.exercicios,
          }
        }
        if (result.empty) {
          logInfo('GET_SNAPSHOT vazio (404) em ' + elapsed + 'ms')
          if (notify) {
            this.showAlert({
              title: 'FICHA',
              message: 'Nuvem vazia.\nAtualize a ficha no PWA.',
            })
          } else {
            this.scheduleRender()
          }
          return { ok: false, empty: true, elapsed: elapsed, error: 'nuvem vazia' }
        }
        const message = result.error
          ? shortError(result.error)
          : 'resposta invalida'
        logError('GET_SNAPSHOT falhou em ' + elapsed + 'ms', message)
        if (notify) {
          this.showAlert({
            title: 'ERRO AO BAIXAR',
            message: 'Falha ao baixar ficha:\n' + message,
          })
        } else {
          this.scheduleRender()
        }
        return { ok: false, elapsed: elapsed, error: message }
      })
      .catch((error) => {
        this.downloading = false
        if (this.destroyed) return { ok: false, cancelled: true }
        logError('GET_SNAPSHOT erro', error)
        const message = shortError(error)
        if (notify) {
          this.showAlert({
            title: 'ERRO AO BAIXAR',
            message: 'Falha ao baixar ficha:\n' + message,
          })
        } else {
          this.scheduleRender()
        }
        return { ok: false, error: message }
      })
  },

  syncPendingSessions(options) {
    const notify = !options || options.notify !== false
    if (this.syncing) {
      logInfo('envio de sessoes ignorado: ja em andamento')
      return Promise.resolve({ ok: false, busy: true, synced: 0 })
    }
    if (!this.pending.length) {
      if (notify) {
        this.showAlert({
          title: 'SINCRONIZAR',
          message: 'Nenhuma sessao pendente.',
        })
      }
      return Promise.resolve({ ok: true, synced: 0, hadPending: false })
    }
    this.syncing = true
    const total = this.pending.length
    let synced = 0
    if (notify) {
      this.showAlert({
        title: 'SINCRONIZAR',
        message: 'Enviando sessoes pendentes...\n0/' + total,
        kind: 'progress',
      })
    } else {
      this.scheduleRender()
    }

    return new Promise((resolve) => {
      const finish = (okAll, errorMessage) => {
        this.syncing = false
        if (okAll) {
          logInfo('SYNC finalizado ok synced=' + synced)
          if (notify && !this.destroyed) {
            this.showAlert({
              title: 'SINCRONIZADO',
              message: 'Sessoes sincronizadas: ' + synced,
            })
          }
        } else {
          logError('SYNC finalizado com falha', errorMessage)
          if (notify && !this.destroyed) {
            const remaining = this.pending.length
            this.showAlert({
              title: 'FALHA AO ENVIAR',
              message:
                'Falha ao enviar (' +
                remaining +
                ' pendente' +
                (remaining === 1 ? '' : 's') +
                '):\n' +
                (errorMessage || 'erro'),
            })
          }
        }
        resolve({
          ok: !!okAll,
          synced: synced,
          hadPending: true,
          error: errorMessage || '',
        })
      }

      const step = () => {
        if (this.destroyed) {
          this.syncing = false
          resolve({ ok: false, cancelled: true, synced: synced })
          return
        }
        if (!this.pending.length) {
          finish(true, '')
          return
        }
        const session = this.pending[0]
        if (notify) {
          this.showAlert({
            title: 'SINCRONIZAR',
            message:
              'Enviando sessao ' + (synced + 1) + '/' + total + '...',
            kind: 'progress',
          })
        } else {
          this.scheduleRender()
        }
        logInfo(
          'SYNC_SESSION enviado d=' +
            session.d +
            ' w=' +
            session.w +
            ' itens=' +
            session.it.length
        )
        this.requestSide({ method: 'SYNC_SESSION', params: { session } }, 30000)
          .then((res) => {
            if (this.destroyed) {
              this.syncing = false
              resolve({ ok: false, cancelled: true, synced: synced })
              return
            }
            const result = res || {}
            if (result.ok) {
              const d = Number(session.d)
              this.pending = this.pending.filter(
                (item) => Number(item.d) !== d
              )
              this.savePending()
              synced++
              logInfo(
                'SYNC_SESSION ok d=' +
                  d +
                  ' rev=' +
                  String(result.rev) +
                  ' already=' +
                  !!result.already
              )
              step()
            } else {
              finish(
                false,
                result.error ? shortError(result.error) : 'resposta invalida'
              )
            }
          })
          .catch((error) => {
            if (this.destroyed) {
              this.syncing = false
              resolve({ ok: false, cancelled: true, synced: synced })
              return
            }
            logError('SYNC_SESSION erro', error)
            finish(false, shortError(error))
          })
      }

      step()
    })
  },

  syncAll() {
    if (this.syncing || this.downloading) {
      logInfo('sync geral ignorado: ja em andamento')
      return Promise.resolve(false)
    }
    const pendingBefore = this.pending.length
    this.showAlert({
      title: 'SINCRONIZAR',
      message: 'Sincronizando...\nBaixando ficha da nuvem...',
      kind: 'progress',
    })
    return this.downloadSnapshotFromCloud({ notify: false }).then((snapRes) => {
      const snapOk = !!(snapRes && snapRes.ok)
      const snapLine = snapOk
        ? 'Ficha: rev ' + snapRes.rev + ' · ' + snapRes.treinos + ' treinos'
        : 'Ficha: ' +
          (snapRes && snapRes.empty
            ? 'nuvem vazia'
            : 'falha (' + ((snapRes && snapRes.error) || 'erro') + ')')
      const finishSummary = (syncRes) => {
        if (this.destroyed) return false
        const syncOk = !syncRes || syncRes.ok !== false
        const lines = [snapLine]
        if (pendingBefore && syncRes) {
          if (syncRes.ok) {
            lines.push('Sessoes enviadas: ' + syncRes.synced)
          } else if (!syncRes.busy) {
            const remaining = this.pending.length
            lines.push(
              'Sessoes: falha (' +
                remaining +
                ' pendente' +
                (remaining === 1 ? '' : 's') +
                ')'
            )
          }
        } else {
          lines.push('Sessoes: nenhuma pendente')
        }
        const allOk = snapOk && syncOk
        let title = 'SINCRONIZADO'
        if (!allOk) {
          title =
            snapOk || (syncRes && syncRes.ok)
              ? 'SINCRONIZACAO PARCIAL'
              : 'FALHA AO SINCRONIZAR'
        }
        this.showAlert({
          title: title,
          message: lines.join('\n'),
        })
        return allOk
      }
      if (pendingBefore && this.pending.length) {
        this.showAlert({
          title: 'SINCRONIZAR',
          message:
            'Sincronizando...\nEnviando ' +
            this.pending.length +
            ' sessao(oes) pendente(s)...',
          kind: 'progress',
        })
        return this.syncPendingSessions({ notify: false }).then(finishSummary)
      }
      return finishSummary(null)
    })
  },

  /* ---------- escolha e execucao do treino ---------- */

  buildWorkoutList() {
    const list = []
    const seen = {}
    const snapshot = this.snapshot
    if (!snapshot) return list
    const add = (id) => {
      const key = String(id)
      if (seen[key]) return
      const plan = snapshot.plan[key]
      if (!Array.isArray(plan) || !plan.length) return
      seen[key] = true
      const treino = (snapshot.treinos && snapshot.treinos[key]) || {}
      list.push({
        id: key,
        nome: treino.nome || 'Treino ' + key,
        count: plan.length,
      })
    }
    const fichas = Array.isArray(snapshot.fichas) ? snapshot.fichas : []
    fichas.forEach((ficha) => {
      const ids = Array.isArray(ficha.treinos) ? ficha.treinos : []
      ids.forEach(add)
    })
    Object.keys(snapshot.plan).forEach(add)
    return list
  },

  renderChoose() {
    this.clearScreen()
    const width = 320
    const list = this.buildWorkoutList()
    const pages = Math.max(1, Math.ceil(list.length / WORKOUT_PAGE_SIZE))
    if (this.choosePage >= pages) this.choosePage = pages - 1
    if (this.choosePage < 0) this.choosePage = 0

    this.addText({
      x: 18,
      y: 16,
      w: width - 36,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text:
        pages > 1
          ? 'TREINOS ' + (this.choosePage + 1) + '/' + pages
          : 'ESCOLHER TREINO',
    })

    if (!list.length) {
      this.addText({
        x: 24,
        y: 84,
        w: width - 48,
        h: 116,
        color: COLOR_MUTED,
        text_size: px(16),
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        text: 'Nenhum treino com exercicios na ficha.\nAtualize a ficha no PWA e sincronize.',
      })
      this.addButton({
        x: 18,
        y: 302,
        w: width - 36,
        h: 54,
        radius: 16,
        text: 'VOLTAR',
        text_size: px(18),
        color: COLOR_TEXT,
        normal_color: COLOR_BUTTON,
        press_color: COLOR_ACCENT,
        click_func: () => {
          this.view = 'home'
          this.scheduleRender()
        },
      })
      return
    }

    const start = this.choosePage * WORKOUT_PAGE_SIZE
    const slice = list.slice(start, start + WORKOUT_PAGE_SIZE)
    slice.forEach((item, index) => {
      this.addButton({
        x: 18,
        y: 58 + index * 78,
        w: width - 36,
        h: 70,
        radius: 18,
        text: item.nome + ' · ' + item.count + ' ex',
        text_size: px(17),
        color: COLOR_TEXT,
        normal_color: COLOR_TILE,
        press_color: COLOR_ACCENT,
        click_func: () => this.startWorkout(item.id),
      })
    })

    if (pages > 1) {
      const halfWidth = (width - 36 - 8) / 2
      this.addButton({
        x: 18,
        y: 302,
        w: halfWidth,
        h: 54,
        radius: 16,
        text: 'VOLTAR',
        text_size: px(17),
        color: COLOR_TEXT,
        normal_color: COLOR_BUTTON,
        press_color: COLOR_ACCENT,
        click_func: () => {
          this.view = 'home'
          this.scheduleRender()
        },
      })
      const isLast = this.choosePage >= pages - 1
      this.addButton({
        x: 18 + halfWidth + 8,
        y: 302,
        w: halfWidth,
        h: 54,
        radius: 16,
        text: isLast ? 'INICIO' : 'PROXIMA',
        text_size: px(17),
        color: COLOR_TEXT,
        normal_color: COLOR_BUTTON,
        press_color: COLOR_ACCENT,
        click_func: () => {
          this.choosePage = isLast ? 0 : this.choosePage + 1
          this.scheduleRender()
        },
      })
    } else {
      this.addButton({
        x: 18,
        y: 302,
        w: width - 36,
        h: 54,
        radius: 16,
        text: 'VOLTAR',
        text_size: px(18),
        color: COLOR_TEXT,
        normal_color: COLOR_BUTTON,
        press_color: COLOR_ACCENT,
        click_func: () => {
          this.view = 'home'
          this.scheduleRender()
        },
      })
    }
  },

  startWorkout(workoutId) {
    if (!this.snapshot) return
    const rawPlan = this.snapshot.plan[workoutId]
    if (!Array.isArray(rawPlan) || !rawPlan.length) return
    const treino = (this.snapshot.treinos && this.snapshot.treinos[workoutId]) || {}
    const plan = []
    const entries = {}
    rawPlan.forEach((exercise) => {
      if (!exercise || !exercise.id) return
      const id = String(exercise.id)
      plan.push({
        id: id,
        n: String(exercise.n || ''),
        s: Number(exercise.s) || 1,
        r: String(exercise.r || ''),
        u: exercise.u === 's' ? 's' : 'rep',
      })
      const last = this.snapshot.last && this.snapshot.last[exercise.n]
      const lastKg = last && Number.isFinite(Number(last.kg)) ? Number(last.kg) : 0
      const lastR =
        last && Number.isFinite(Number(last.r))
          ? Number(last.r)
          : repsLowerBound(exercise.r)
      entries[id] = {
        kg: lastKg,
        s: Math.max(1, Number(exercise.s) || 1),
        r: lastR,
        ds: 0,
        skip: false,
      }
    })
    if (!plan.length) return
    this.active = {
      w: String(workoutId),
      wn: String(treino.nome || 'Treino ' + workoutId),
      st: Date.now(),
      plan: plan,
      entries: entries,
      idx: 0,
    }
    this.saveActive()
    this.view = 'workout'
    this.scheduleRender()
    logInfo(
      'treino iniciado w=' +
        this.active.w +
        ' wn=' +
        this.active.wn +
        ' exercicios=' +
        plan.length
    )
  },

  getCurrentExercise() {
    if (!this.active) return null
    if (!Array.isArray(this.active.plan) || !this.active.plan.length) return null
    let idx = this.active.idx
    if (!Number.isFinite(idx) || idx < 0) idx = 0
    if (idx >= this.active.plan.length) idx = this.active.plan.length - 1
    this.active.idx = idx
    const exercise = this.active.plan[idx]
    let entry = this.active.entries[exercise.id]
    if (!entry) {
      entry = {
        kg: 0,
        s: exercise.s,
        r: repsLowerBound(exercise.r),
        ds: 0,
        skip: false,
      }
      this.active.entries[exercise.id] = entry
    }
    return { idx, exercise, entry }
  },

  workoutProgressText(entry) {
    if (entry.skip) return 'Exercicio pulado (fora da sessao)'
    return (
      'Series feitas: ' + Math.min(entry.ds, entry.s) + '/' + entry.s
    )
  },

  workoutPrimaryLabel(entry, idx, total) {
    if (entry.skip) return 'INCLUIR EXERCICIO'
    if (entry.ds < entry.s) return 'SERIE ' + (entry.ds + 1) + ' FEITA'
    if (idx < total - 1) return 'PROXIMO EXERCICIO'
    return 'FINALIZAR TREINO'
  },

  renderWorkout() {
    this.clearScreen()
    if (!this.active) {
      this.view = 'home'
      this.renderHome()
      return
    }
    const current = this.getCurrentExercise()
    if (!current) {
      this.view = 'home'
      this.renderHome()
      return
    }
    const active = this.active
    const { idx, exercise, entry } = current
    const width = 320
    const timed = exercise.u === 's'
    const last = this.snapshot && this.snapshot.last && this.snapshot.last[exercise.n]

    this.addText({
      x: 18,
      y: 16,
      w: 226,
      h: 40,
      color: COLOR_ACCENT,
      text_size: px(13),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: active.wn,
    })
    this.addButton({
      x: 254,
      y: 16,
      w: 48,
      h: 48,
      normal_src: HOME_ICON,
      press_src: HOME_ICON_PRESS,
      click_func: () => {
        this.view = 'workoutMenu'
        this.scheduleRender()
      },
    })
    this.addText({
      x: 18,
      y: 58,
      w: 226,
      h: 20,
      color: COLOR_MUTED,
      text_size: px(13),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.CENTER_V,
      text: 'Exercicio ' + (idx + 1) + '/' + active.plan.length,
    })

    this.addText({
      x: 18,
      y: 80,
      w: width - 36,
      h: 52,
      color: COLOR_TEXT,
      text_size: px(20),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.WRAP,
      text: exercise.n,
    })

    let metaText = 'Meta ' + exercise.s + '×' + exercise.r + (timed ? ' s' : '')
    if (last) {
      const lastKg =
        !timed && Number(last.kg) > 0 ? formatNumber(last.kg) + ' kg ' : ''
      metaText +=
        ' · Ult ' +
        lastKg +
        last.s +
        '×' +
        formatNumber(last.r) +
        (timed ? ' s' : '')
    } else {
      metaText += ' · Ult sem registro'
    }
    this.addText({
      x: 18,
      y: 132,
      w: width - 36,
      h: 22,
      color: COLOR_MUTED,
      text_size: px(12),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: metaText,
    })

    const cardY = 160
    const cardH = 66
    const cardW = (width - 36 - 10) / 2
    const cardDisabled = !!entry.skip
    if (!timed) {
      this.addButton({
        x: 18,
        y: cardY,
        w: cardW,
        h: cardH,
        radius: 18,
        text: 'CARGA ' + formatNumber(entry.kg) + ' kg',
        text_size: px(17),
        color: cardDisabled ? COLOR_MUTED : COLOR_TEXT,
        normal_color: cardDisabled ? COLOR_BUTTON_DISABLED : COLOR_TILE,
        press_color: COLOR_ACCENT,
        click_func: () => this.openAdjust('kg'),
      })
      this.addButton({
        x: 18 + cardW + 10,
        y: cardY,
        w: cardW,
        h: cardH,
        radius: 18,
        text: 'REPS ' + formatNumber(entry.r),
        text_size: px(17),
        color: cardDisabled ? COLOR_MUTED : COLOR_TEXT,
        normal_color: cardDisabled ? COLOR_BUTTON_DISABLED : COLOR_TILE,
        press_color: COLOR_ACCENT,
        click_func: () => this.openAdjust('reps'),
      })
    } else {
      this.addButton({
        x: 18,
        y: cardY,
        w: width - 36,
        h: cardH,
        radius: 18,
        text: 'TEMPO ' + formatNumber(entry.r) + ' s',
        text_size: px(19),
        color: cardDisabled ? COLOR_MUTED : COLOR_TEXT,
        normal_color: cardDisabled ? COLOR_BUTTON_DISABLED : COLOR_TILE,
        press_color: COLOR_ACCENT,
        click_func: () => this.openAdjust('reps'),
      })
    }

    this.addText({
      x: 18,
      y: 232,
      w: width - 36,
      h: 24,
      color: entry.skip ? COLOR_ACCENT : COLOR_MUTED,
      text_size: px(13),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: this.workoutProgressText(entry),
    })

    this.addButton({
      x: 18,
      y: 264,
      w: width - 36,
      h: 86,
      radius: 20,
      text: this.workoutPrimaryLabel(entry, idx, active.plan.length),
      text_size: px(20),
      color: COLOR_TEXT,
      normal_color: COLOR_ACCENT,
      press_color: COLOR_BUTTON,
      click_func: () => this.markSetDone(),
    })
  },

  renderWorkoutMenu() {
    this.clearScreen()
    if (!this.active) {
      this.view = 'home'
      this.renderHome()
      return
    }
    const current = this.getCurrentExercise()
    if (!current) {
      this.view = 'home'
      this.renderHome()
      return
    }
    const active = this.active
    const { idx, exercise, entry } = current
    const width = 320

    this.addText({
      x: 18,
      y: 16,
      w: width - 36,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: 'OPCOES',
    })
    this.addText({
      x: 18,
      y: 52,
      w: width - 36,
      h: 38,
      color: COLOR_MUTED,
      text_size: px(13),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.WRAP,
      text: exercise.n,
    })

    const items = []
    if (idx > 0) {
      items.push({
        label: 'EXERCICIO ANTERIOR',
        onPress: () => {
          this.active.idx--
          this.saveActive()
          this.view = 'workout'
          this.scheduleRender()
        },
      })
    }
    if (entry.skip) {
      items.push({
        label: 'INCLUIR EXERCICIO',
        onPress: () => {
          entry.skip = false
          this.saveActive()
          logInfo('exercicio incluido id=' + exercise.id)
          this.view = 'workout'
          this.scheduleRender()
        },
      })
    } else {
      items.push({
        label: 'PULAR EXERCICIO',
        onPress: () => {
          entry.skip = true
          if (idx < active.plan.length - 1) {
            active.idx = idx + 1
            this.view = 'workout'
          } else {
            this.view = 'summary'
          }
          this.saveActive()
          logInfo('exercicio pulado id=' + exercise.id)
          this.scheduleRender()
        },
      })
    }
    items.push({
      label: 'FINALIZAR',
      emphasis: true,
      onPress: () => this.confirmFinishWorkout(),
    })

    const startY = 98
    const height = 56
    const gap = 8
    items.forEach((item, index) => {
      this.addButton({
        x: 18,
        y: startY + index * (height + gap),
        w: width - 36,
        h: height,
        radius: 16,
        text: item.label,
        text_size: px(17),
        color: COLOR_TEXT,
        normal_color: item.emphasis ? COLOR_ACCENT : COLOR_BUTTON,
        press_color: item.emphasis ? COLOR_BUTTON : COLOR_ACCENT,
        click_func: item.onPress,
      })
    })

    const bottomGap = 8
    const halfWidth = (width - 36 - bottomGap) / 2
    this.addButton({
      x: 18,
      y: 302,
      w: halfWidth,
      h: 54,
      radius: 16,
      text: 'INICIO',
      text_size: px(17),
      color: COLOR_TEXT,
      normal_color: COLOR_BUTTON,
      press_color: COLOR_ACCENT,
      click_func: () => {
        this.view = 'home'
        this.scheduleRender()
      },
    })
    this.addButton({
      x: 18 + halfWidth + bottomGap,
      y: 302,
      w: halfWidth,
      h: 54,
      radius: 16,
      text: 'FECHAR',
      text_size: px(17),
      color: COLOR_TEXT,
      normal_color: COLOR_BUTTON,
      press_color: COLOR_ACCENT,
      click_func: () => {
        this.view = 'workout'
        this.scheduleRender()
      },
    })
  },

  confirmFinishWorkout() {
    if (!this.active) return
    this.showAlert({
      title: 'FINALIZAR TREINO',
      message: 'Finalizar o treino agora?\nO progresso sera salvo.',
      kind: 'decision',
      onOk: () => this.finishWorkout(),
    })
  },

  openAdjust(field) {
    const current = this.getCurrentExercise()
    if (!current) return
    if (current.entry.skip) {
      logInfo('ajuste ignorado: exercicio pulado id=' + current.exercise.id)
      this.scheduleRender()
      return
    }
    if (field === 'kg' && current.exercise.u === 's') field = 'reps'
    this.adjustField = field === 'kg' ? 'kg' : 'reps'
    this.view = 'adjust'
    this.scheduleRender()
  },

  adjustValueText() {
    const current = this.getCurrentExercise()
    if (!current) return ''
    if (this.adjustField === 'kg') {
      return formatNumber(current.entry.kg) + ' kg'
    }
    const timed = current.exercise.u === 's'
    return formatNumber(current.entry.r) + (timed ? ' s' : '')
  },

  updateAdjustValue() {
    if (!this.adjustValueWidget) return
    this.setWidgetText(this.adjustValueWidget, this.adjustValueText())
  },

  renderAdjust() {
    this.clearScreen()
    const current = this.getCurrentExercise()
    if (!this.active || !current) {
      this.adjustField = ''
      this.view = this.active ? 'workout' : 'home'
      if (this.active) this.renderWorkout()
      else this.renderHome()
      return
    }
    const timed = current.exercise.u === 's'
    let field = this.adjustField === 'kg' ? 'kg' : 'reps'
    if (field === 'kg' && timed) field = 'reps'
    this.adjustField = field
    const title = field === 'kg' ? 'CARGA' : timed ? 'TEMPO' : 'REPS'

    this.addText({
      x: 18,
      y: 18,
      w: 284,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: title,
    })

    this.adjustValueWidget = this.addText({
      x: 18,
      y: 56,
      w: 284,
      h: 84,
      color: COLOR_TEXT,
      text_size: px(46),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: this.adjustValueText(),
    })

    const stepButton = (x, label, delta) => {
      this.addButton({
        x: x,
        y: 156,
        w: 137,
        h: 132,
        radius: 20,
        text: label,
        text_size: px(64),
        color: COLOR_TEXT,
        normal_color: COLOR_TILE,
        press_color: COLOR_ACCENT,
        click_func: () => {
          if (field === 'kg') this.adjustKg(delta)
          else this.adjustReps(delta)
        },
      })
    }
    stepButton(18, '-', -1)
    stepButton(165, '+', 1)

    this.addButton({
      x: 18,
      y: 304,
      w: 284,
      h: 54,
      radius: 16,
      text: 'PRONTO',
      text_size: px(18),
      color: COLOR_TEXT,
      normal_color: COLOR_ACCENT,
      press_color: COLOR_BUTTON,
      click_func: () => {
        this.adjustField = ''
        this.view = 'workout'
        this.scheduleRender()
      },
    })
  },

  adjustKg(delta) {
    const current = this.getCurrentExercise()
    if (!current || current.exercise.u === 's') return
    const entry = current.entry
    let next = +(Number(entry.kg || 0) + delta).toFixed(2)
    if (next < 0) next = 0
    if (next > 999) next = 999
    entry.kg = next
    this.saveActive()
    if (this.view === 'adjust') this.updateAdjustValue()
    else this.scheduleRender()
  },

  adjustReps(delta) {
    const current = this.getCurrentExercise()
    if (!current) return
    const entry = current.entry
    const step = current.exercise.u === 's' ? 5 : 1
    let next = +(Number(entry.r || 0) + delta * step).toFixed(2)
    if (next < 0) next = 0
    if (next > 999) next = 999
    entry.r = next
    this.saveActive()
    if (this.view === 'adjust') this.updateAdjustValue()
    else this.scheduleRender()
  },

  markSetDone() {
    const current = this.getCurrentExercise()
    if (!current) return
    const { exercise, entry } = current
    if (entry.skip) {
      entry.skip = false
      this.saveActive()
      logInfo('exercicio incluido id=' + exercise.id)
      this.scheduleRender()
      return
    }
    if (entry.ds < entry.s) {
      entry.ds = Math.min(Number(entry.ds || 0) + 1, Number(entry.s) || 1)
      this.saveActive()
      logInfo(
        'serie feita id=' + exercise.id + ' ds=' + entry.ds + '/' + entry.s
      )
      this.startRest(REST_DEFAULT_SECONDS)
      return
    }
    this.goNext()
  },

  goPrevious() {
    if (!this.active) return
    if (this.active.idx > 0) {
      this.active.idx--
      this.saveActive()
    } else {
      this.view = 'home'
    }
    this.scheduleRender()
  },

  goNext() {
    if (!this.active) return
    if (this.active.idx < this.active.plan.length - 1) {
      this.active.idx++
      this.saveActive()
      this.scheduleRender()
    } else {
      this.view = 'summary'
      this.scheduleRender()
    }
  },

  /* ---------- descanso ---------- */

  startRest(seconds) {
    const duration = Math.max(1, Math.round(Number(seconds) || REST_DEFAULT_SECONDS))
    if (this.rest) this.cancelRestAlarm(this.rest)
    let alarmId = 0
    try {
      alarmId = setAlarm({
        url: 'page/index',
        delay: duration,
        param: 'rest_end',
        store: true,
        repeat_type: REPEAT_ONCE,
      })
    } catch (error) {
      logError('alarm.set do descanso falhou', error)
    }
    this.rest = {
      end: Date.now() + duration * 1000,
      alarmId: Number(alarmId) || 0,
      seconds: duration,
    }
    this.saveRest()
    this.stopRestTicker()
    this.view = 'rest'
    this.scheduleRender()
    this.startRestTicker()
    logInfo(
      'descanso armado id=' +
        this.rest.alarmId +
        ' segundos=' +
        duration +
        ' end=' +
        this.rest.end
    )
  },

  stopRestTicker() {
    if (this.restTicker) {
      clearInterval(this.restTicker)
      this.restTicker = null
    }
  },

  startRestTicker() {
    this.stopRestTicker()
    this.updateRestClock()
    this.restTicker = setInterval(() => {
      if (this.destroyed || !this.rest) {
        this.stopRestTicker()
        return
      }
      if (this.rest.end - Date.now() <= 0) {
        this.finishRestByTimer()
        return
      }
      this.updateRestClock()
    }, 500)
  },

  updateRestClock() {
    if (!this.rest || !this.restTimeWidget) return
    const remaining = Math.max(0, this.rest.end - Date.now())
    try {
      this.restTimeWidget.setProperty(
        hmUI.prop.TEXT,
        formatClock(remaining / 1000)
      )
    } catch (error) {
      logError('atualizar relogio do descanso falhou', error)
    }
  },

  renderRest() {
    this.clearScreen()
    if (!this.rest || !this.active) {
      this.view = this.active ? 'workout' : 'home'
      if (this.active) this.renderWorkout()
      else this.renderHome()
      return
    }
    const width = 320
    const current = this.getCurrentExercise()
    const exerciseName = current ? current.exercise.n : 'Descanso'

    this.addText({
      x: 18,
      y: 16,
      w: width - 36,
      h: 30,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: 'DESCANSO',
    })
    this.addText({
      x: 18,
      y: 48,
      w: width - 36,
      h: 40,
      color: COLOR_MUTED,
      text_size: px(14),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.WRAP,
      text: 'Proximo: ' + exerciseName,
    })

    this.restTimeWidget = this.addText({
      x: 0,
      y: 90,
      w: width,
      h: 80,
      color: COLOR_TEXT,
      text_size: px(56),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: formatClock(Math.max(0, this.rest.end - Date.now()) / 1000),
    })

    const gap = 8
    const buttonWidth = (width - 36 - gap * 2) / 3
    REST_PRESETS.forEach((value, index) => {
      const selected = this.rest && this.rest.seconds === value
      this.addButton({
        x: 18 + index * (buttonWidth + gap),
        y: 196,
        w: buttonWidth,
        h: 62,
        radius: 16,
        text: value + 's',
        text_size: px(19),
        color: COLOR_TEXT,
        normal_color: selected ? COLOR_ACCENT : COLOR_TILE,
        press_color: COLOR_ACCENT,
        click_func: () => this.startRest(value),
      })
    })

    this.addButton({
      x: 18,
      y: 282,
      w: width - 36,
      h: 66,
      radius: 18,
      text: 'PULAR DESCANSO',
      text_size: px(19),
      color: COLOR_TEXT,
      normal_color: COLOR_ACCENT,
      press_color: COLOR_BUTTON,
      click_func: () => this.skipRest(),
    })
  },

  skipRest() {
    const rest = this.rest || this.loadRest()
    this.cancelRestAlarm(rest)
    this.stopRestTicker()
    this.rest = null
    this.clearRestStorage()
    this.view = this.active ? 'workout' : 'home'
    logInfo('descanso pulado')
    this.scheduleRender()
  },

  finishRestByTimer() {
    const rest = this.rest || this.loadRest()
    if (!rest) return
    this.stopRestTicker()
    this.cancelRestAlarm(rest)
    this.rest = null
    this.clearRestStorage()
    this.vibrate(VIBRATOR_SCENE_DURATION_LONG, VIBRATE_STOP_MS)
    try {
      setPageBrightTime({ brightTime: 6000 })
    } catch (error) {
      logError('setPageBrightTime no descanso falhou', error)
    }
    if (this.active) {
      this.view = 'workout'
    } else {
      this.view = 'home'
    }
    logInfo('descanso terminou (timer na tela)')
    if (!this.destroyed) {
      this.showAlert({
        title: 'DESCANSO',
        message: 'Descanso terminou.',
      })
    }
  },

  handleRestAlarmLaunch() {
    const rest = this.rest || this.loadRest()
    this.stopRestTicker()
    this.rest = null
    this.clearRestStorage()
    if (rest) {
      this.pendingRestEnd = true
      logInfo(
        'alarme de descanso disparou id=' +
          rest.alarmId +
          ' atraso=' +
          Math.max(0, Date.now() - rest.end) +
          'ms'
      )
    } else {
      logInfo('alarme de descanso sem estado salvo')
    }
    this.restEndedAlert = true
    if (this.active) {
      this.view = 'workout'
    } else {
      this.view = 'home'
    }
  },

  /* ---------- resumo e conclusao ---------- */

  renderSummary() {
    this.clearScreen()
    if (!this.active) {
      this.view = 'home'
      this.renderHome()
      return
    }
    const active = this.active
    const width = 320
    const volume = exerciseVolume(active)
    const minutes = Math.max(
      1,
      Math.round((Date.now() - Number(active.st)) / 60000)
    )

    this.addText({
      x: 18,
      y: 16,
      w: width - 36,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: 'RESUMO DO TREINO',
    })
    this.addText({
      x: 18,
      y: 54,
      w: width - 36,
      h: 48,
      color: COLOR_TEXT,
      text_size: px(18),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text_style: hmUI.text_style.WRAP,
      text: active.wn,
    })
    this.addText({
      x: 24,
      y: 112,
      w: width - 48,
      h: 80,
      color: COLOR_MUTED,
      text_size: px(14),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text:
        volume.included +
        ' exercicios · ' +
        volume.skipped +
        ' pulados\n' +
        'Duracao: ' +
        minutes +
        ' min\n' +
        'Pendentes na fila: ' +
        this.pending.length,
    })

    this.addButton({
      x: 18,
      y: 204,
      w: width - 36,
      h: 84,
      radius: 20,
      text: 'SALVAR E CONCLUIR',
      text_size: px(20),
      color: COLOR_TEXT,
      normal_color: COLOR_ACCENT,
      press_color: COLOR_BUTTON,
      click_func: () => this.finishWorkout(),
    })
    this.addButton({
      x: 18,
      y: 302,
      w: width - 36,
      h: 56,
      radius: 16,
      text: 'VOLTAR AO TREINO',
      text_size: px(17),
      color: COLOR_TEXT,
      normal_color: COLOR_BUTTON,
      press_color: COLOR_ACCENT,
      click_func: () => {
        this.view = 'workout'
        this.scheduleRender()
      },
    })
  },

  finishWorkout() {
    if (!this.active) return
    const active = this.active
    const now = Date.now()
    const items = []
    active.plan.forEach((exercise) => {
      const entry = active.entries[exercise.id]
      if (!entry || entry.skip) return
      items.push({
        n: exercise.n,
        kg: Number(entry.kg) || 0,
        s: Number(entry.s) || 1,
        r: Number(entry.r) || 0,
        u: exercise.u === 's' ? 's' : 'rep',
      })
    })
    const rawSession = {
      d: now,
      w: active.w,
      wn: active.wn,
      m: Math.max(1, Math.round((now - Number(active.st)) / 60000)),
      it: items,
      cm: '',
      ck: '',
    }
    const session = normalizeSession(rawSession)
    if (!session) {
      logError('sessao invalida ao concluir', JSON.stringify(rawSession))
      this.showAlert({
        title: 'ERRO AO SALVAR',
        message: 'Erro ao montar a sessao.',
      })
      return
    }
    const alreadyQueued = this.pending.some(
      (item) => Number(item.d) === Number(session.d)
    )
    if (!alreadyQueued) this.pending.push(session)
    this.savePending()

    this.active = null
    this.saveActive()
    this.view = 'home'
    logInfo(
      'treino concluido w=' +
        session.w +
        ' d=' +
        session.d +
        ' m=' +
        session.m +
        ' itens=' +
        session.it.length +
        ' pendentes=' +
        this.pending.length
    )
    this.showAlert({
      title: 'TREINO SALVO',
      message: 'Sessao concluida e salva na fila.\nSincronizar agora?',
      kind: 'decision',
      onOk: () => this.syncPendingSessions(),
      onCancel: () => {
        this.showAlert({
          title: 'TREINO SALVO',
          message: 'Sessao mantida na fila.\nSincronize depois em Mais.',
        })
      },
    })
  },

  /* ---------- vibracao e diagnostico (Entrega 1) ---------- */

  stopVibration() {
    if (this.vibrateTimer) {
      clearTimeout(this.vibrateTimer)
      this.vibrateTimer = null
    }
    if (!this.vibrator) return
    try {
      this.vibrator.stop()
    } catch (error) {
      logError('vibrator.stop falhou', error)
    }
  },

  vibrate(mode, durationMs) {
    try {
      if (!this.vibrator) this.vibrator = new Vibrator()
      this.stopVibration()
      try {
        this.vibrator.setMode({ mode: mode || VIBRATOR_SCENE_DURATION })
      } catch (error) {
        logError('vibrator.setMode falhou (seguindo com start)', error)
      }
      this.vibrator.start({ mode: mode || VIBRATOR_SCENE_DURATION })
      const vibrator = this.vibrator
      this.vibrateTimer = setTimeout(() => {
        this.vibrateTimer = null
        try {
          vibrator.stop()
          logInfo('vibracao parada pelo timeout')
        } catch (error) {
          logError('vibrator.stop no timeout falhou', error)
        }
      }, durationMs || VIBRATE_STOP_MS)
      return true
    } catch (error) {
      logError('vibrator.start falhou', error)
      return false
    }
  },

  handleDiagTimerLaunch() {
    let startedAt = 0
    try {
      startedAt = Number(this.store.getItem(KEY_TIMER_START, 0) || 0)
      this.store.removeItem(KEY_TIMER_ID)
      this.store.removeItem(KEY_TIMER_START)
    } catch (error) {
      logError('falha ao limpar estado do timer', error)
    }
    const elapsedMs = startedAt ? Date.now() - startedAt : 0
    const seconds = (Math.max(0, elapsedMs) / 1000).toFixed(1)
    this.timerResultText =
      'Timer 10s disparou apos ' + seconds + 's (tela apagada).'
    try {
      this.store.setItem(KEY_TIMER_LAST, Date.now())
      this.store.setItem(KEY_TIMER_LAST_MSG, this.timerResultText)
      this.lastTimerText = this.timerResultText
    } catch (error) {
      logError('falha ao salvar resultado do timer', error)
    }
    this.diagStatus =
      this.timerResultText +
      '\nAberturas: ' +
      this.launchCount +
      '\n' +
      formatInfo()
    this.view = 'diag'
    logInfo('timer disparou apos', seconds, 's', 'elapsedMs=' + elapsedMs)
  },

  renderDiag() {
    this.clearScreen()
    const width = 320
    const margin = 18
    const buttonWidth = width - margin * 2

    this.addText({
      x: margin,
      y: 16,
      w: buttonWidth,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(19),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: 'DIAGNOSTICO',
    })

    if (!this.diagStatus) {
      this.diagStatus =
        formatInfo() +
        '\nAberturas: ' +
        this.launchCount +
        '\nTestes da Entrega 1.'
    }

    this.statusWidget = this.addText({
      x: margin,
      y: 50,
      w: buttonWidth,
      h: 58,
      color: COLOR_TEXT,
      text_size: px(12),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: this.diagStatus,
    })

    const items = [
      { label: 'Vibrar', onPress: () => this.testVibrate() },
      { label: 'Timer 10s (tela apaga)', onPress: () => this.testTimer() },
      { label: 'Storage (persistencia)', onPress: () => this.testStorage() },
      { label: 'BLE / Side Service', onPress: () => this.testBle() },
      { label: 'Nuvem (Worker)', onPress: () => this.testCloud() },
    ]

    const startY = 112
    const height = 34
    const gap = 4
    items.forEach((item, index) => {
      this.addButton({
        x: margin,
        y: startY + index * (height + gap),
        w: buttonWidth,
        h: height,
        radius: 9,
        text: item.label,
        text_size: px(15),
        color: COLOR_TEXT,
        normal_color: COLOR_BUTTON,
        press_color: COLOR_ACCENT,
        click_func: item.onPress,
      })
    })

    const bottomWidth = (buttonWidth - 8) / 2
    this.addButton({
      x: margin,
      y: 306,
      w: bottomWidth,
      h: 44,
      radius: 10,
      text: 'Logs recentes',
      text_size: px(14),
      color: COLOR_TEXT,
      normal_color: COLOR_BUTTON,
      press_color: COLOR_ACCENT,
      click_func: () => {
        this.view = 'logs'
        this.scheduleRender()
      },
    })
    this.addButton({
      x: margin + bottomWidth + 8,
      y: 306,
      w: bottomWidth,
      h: 44,
      radius: 10,
      text: 'Voltar',
      text_size: px(15),
      color: COLOR_TEXT,
      normal_color: COLOR_BUTTON,
      press_color: COLOR_ACCENT,
      click_func: () => {
        this.view = 'home'
        this.scheduleRender()
      },
    })
  },

  renderLogs() {
    this.clearScreen()
    const lines = recentLogs.length
      ? recentLogs.map((line) => shortText(line, 72))
      : ['Sem logs nesta sessao.']
    this.addText({
      x: 18,
      y: 16,
      w: 284,
      h: 32,
      color: COLOR_ACCENT,
      text_size: px(18),
      align_h: hmUI.align.CENTER_H,
      align_v: hmUI.align.CENTER_V,
      text: 'LOGS RECENTES',
    })
    this.addText({
      x: 18,
      y: 54,
      w: 284,
      h: 242,
      color: COLOR_TEXT,
      text_size: px(11),
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: lines.join('\n'),
    })
    this.addButton({
      x: 18,
      y: 306,
      w: 284,
      h: 54,
      radius: 16,
      text: 'Voltar ao diagnostico',
      text_size: px(17),
      color: COLOR_TEXT,
      normal_color: COLOR_BUTTON,
      press_color: COLOR_ACCENT,
      click_func: () => {
        this.view = 'diag'
        this.scheduleRender()
      },
    })
  },

  setDiagStatus(text) {
    this.diagStatus = String(text)
    if (this.statusWidget) {
      try {
        this.statusWidget.setProperty(hmUI.prop.TEXT, this.diagStatus)
      } catch (error) {
        logError('atualizar status do diagnostico falhou', error)
      }
    }
  },

  testVibrate() {
    this.setDiagStatus('Vibracao disparada.')
    const ok = this.vibrate(VIBRATOR_SCENE_DURATION, 900)
    if (!ok) this.setDiagStatus('Vibracao falhou (ver log).')
  },

  testTimer() {
    const store = this.store
    try {
      const oldId = Number(store.getItem(KEY_TIMER_ID, 0) || 0)
      if (oldId) {
        try {
          cancelAlarm(oldId)
          logInfo('alarme antigo cancelado id=' + oldId)
        } catch (error) {
          logError('cancelar alarme antigo falhou id=' + oldId, error)
        }
      }
    } catch (error) {
      logError('ler alarme antigo falhou', error)
    }

    let alarmId = 0
    try {
      alarmId = setAlarm({
        url: 'page/index',
        delay: 10,
        param: 'diag_timer',
        store: true,
        repeat_type: REPEAT_ONCE,
      })
    } catch (error) {
      logError('alarm.set falhou', error)
      this.setDiagStatus('Timer falhou:\n' + shortError(error))
      return
    }
    if (!alarmId) {
      logError('alarm.set retornou id invalido')
      this.setDiagStatus('Timer falhou: alarm.set retornou 0.')
      return
    }
    try {
      store.setItem(KEY_TIMER_ID, alarmId)
      store.setItem(KEY_TIMER_START, Date.now())
    } catch (error) {
      logError('salvar estado do timer falhou', error)
    }
    try {
      setPageBrightTime({ brightTime: 3000 })
    } catch (error) {
      logError('setPageBrightTime ao armar timer falhou', error)
    }
    logInfo(
      'alarme armado id=' + alarmId,
      'url=page/index',
      'delay=10s',
      'inicio=' + new Date().toISOString()
    )
    this.setDiagStatus(
      'Timer 10s armado (id ' +
        alarmId +
        ').\nTela apaga em ~3s.\nPode aguardar.'
    )
  },

  testStorage() {
    if (this.storageRunning) {
      logInfo('teste de storage ignorado: ja em andamento')
      return
    }
    this.storageRunning = true
    const store = this.store
    const startedAt = Date.now()
    let index = 0
    let maxOk = 0
    let failedAt = 0
    let failure = ''
    logInfo('storage: inicio', 'tamanhosKB=' + CAP_SIZES_KB.join(','))

    const clearTestKey = () => {
      try {
        store.removeItem(KEY_CAP)
      } catch (error) {
        logError('remover chave de teste falhou', error)
      }
    }

    const finish = () => {
      if (this.destroyed) return
      clearTestKey()
      const elapsed = Date.now() - startedAt
      try {
        store.setItem(
          KEY_CAP_RESULT,
          JSON.stringify({
            maxOk: maxOk,
            failedAt: failedAt,
            failure: failure,
            elapsed: elapsed,
            at: Date.now(),
          })
        )
      } catch (error) {
        logError('salvar resultado do storage falhou', error)
      }
      let message = 'Storage: ' + this.launchCount + ' aberturas ok\n'
      if (maxOk > 0) {
        message += '1 chave: ate ' + maxOk + ' KB ok'
        if (maxOk === CAP_SIZES_KB[CAP_SIZES_KB.length - 1]) {
          message += ' (max testado)'
        }
      } else {
        message += '1 chave: falhou'
      }
      if (failedAt) message += '\n' + failedAt + ' KB falhou: ' + failure
      message += '\nTeste: ' + elapsed + 'ms (limpo)'
      this.setDiagStatus(message)
      this.storageRunning = false
      logInfo(
        'storage: fim',
        'maxOk=' + maxOk,
        'failedAt=' + failedAt,
        'failure=' + JSON.stringify(failure),
        'elapsed=' + elapsed + 'ms'
      )
    }

    const attempt = () => {
      if (this.destroyed) return
      if (index >= CAP_SIZES_KB.length) {
        finish()
        return
      }
      const kb = CAP_SIZES_KB[index]
      this.setDiagStatus(
        'Storage: testando ' +
          kb +
          ' KB...\n(' +
          (index + 1) +
          '/' +
          CAP_SIZES_KB.length +
          ')'
      )
      this.storageTimer = setTimeout(() => {
        this.storageTimer = null
        if (this.destroyed) return
        let failureNow = ''
        try {
          const chunk = 'x'.repeat(kb * 1024)
          store.setItem(KEY_CAP, chunk)
          const readBack = store.getItem(KEY_CAP, '')
          if (
            typeof readBack !== 'string' ||
            readBack.length !== chunk.length
          ) {
            failureNow =
              'leitura diferente (' +
              (readBack && readBack.length ? readBack.length : 0) +
              '/' +
              chunk.length +
              ')'
          } else {
            maxOk = kb
            logInfo('storage: ' + kb + ' KB ok')
          }
        } catch (error) {
          failureNow = shortError(error)
          logError('storage falhou em ' + kb + ' KB', error)
        }
        clearTestKey()
        if (failureNow) {
          failedAt = kb
          failure = failureNow
          finish()
          return
        }
        index++
        this.storageTimer = setTimeout(attempt, CAP_STEP_DELAY_MS)
      }, 40)
    }

    attempt()
  },

  testBle() {
    const sentAt = Date.now()
    this.setDiagStatus('BLE: testando Side Service...')
    logInfo('BLE PING enviado sentAt=' + sentAt)
    this.requestSide({ method: 'PING', params: { sentAt } }, 10000)
      .then((res) => {
        if (this.destroyed) return
        const info = res || {}
        const rtt = Date.now() - sentAt
        const tokenText = info.hasToken ? 'configurado' : 'ausente'
        logInfo(
          'BLE PING resposta em ' + rtt + 'ms',
          'hasToken=' + !!info.hasToken,
          'apiUrl=' + String(info.apiUrl || ''),
          'res=' + JSON.stringify(info)
        )
        this.setDiagStatus(
          'BLE ok · ' +
            rtt +
            ' ms\nSide Service ativo\nToken: ' +
            tokenText
        )
      })
      .catch((error) => {
        if (this.destroyed) return
        logError('BLE PING falhou', error)
        this.setDiagStatus('BLE falhou:\n' + shortError(error))
      })
  },

  testCloud() {
    const sentAt = Date.now()
    this.setDiagStatus('Nuvem: GET /state...')
    logInfo('Nuvem CHECK_CLOUD enviado sentAt=' + sentAt)
    this.requestSide({ method: 'CHECK_CLOUD' }, 25000)
      .then((res) => {
        if (this.destroyed) return
        const result = res || {}
        const rtt = Date.now() - sentAt
        logInfo(
          'Nuvem resposta em ' + rtt + 'ms',
          'res=' + JSON.stringify(result)
        )
        if (result.ok && result.status === 200) {
          const histCount =
            result.histCount === undefined ? '?' : result.histCount
          this.setDiagStatus(
            'Nuvem OK (200) · ' +
              rtt +
              'ms\nrev ' +
              result.rev +
              ' · hist ' +
              histCount
          )
          return
        }
        if (result.ok && result.status === 404) {
          this.setDiagStatus(
            'Nuvem OK (404) · ' +
              rtt +
              'ms\nToken valido; sem estado salvo'
          )
          return
        }
        const statusText = result.status ? ' [' + result.status + ']' : ''
        const errorText = result.error
          ? shortError(result.error)
          : 'resposta inesperada'
        this.setDiagStatus('Nuvem falhou:\n' + errorText + statusText)
      })
      .catch((error) => {
        if (this.destroyed) return
        logError('Nuvem CHECK_CLOUD falhou', error)
        this.setDiagStatus('Nuvem falhou:\n' + shortError(error))
      })
  },
})
