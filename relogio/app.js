import { MessageBuilder } from './shared/message'
import { getPackageInfo } from '@zos/app'
import * as ble from '@zos/ble'
import { setWakeUpRelaunch } from '@zos/display'

const LOG_PREFIX = '[meu-treino][app]'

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

function describe(value) {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === undefined) return 'undefined'
  try {
    return JSON.stringify(value)
  } catch (error) {
    return String(value)
  }
}

function extractParam(options) {
  if (typeof options === 'string') return options
  if (options && typeof options === 'object') {
    if (typeof options.param === 'string') return options.param
    if (typeof options.launchParam === 'string') return options.launchParam
    try {
      return JSON.stringify(options)
    } catch (error) {
      return ''
    }
  }
  return ''
}

App({
  globalData: {
    launchParam: '',
    messageBuilder: null,
  },

  onCreate(options) {
    const param = extractParam(options)
    this.globalData.launchParam = param
    console.log(
      LOG_PREFIX,
      'onCreate options=' + describe(options),
      'param=' + describe(param)
    )

    try {
      setWakeUpRelaunch({ relaunch: true })
      console.log(LOG_PREFIX, 'setWakeUpRelaunch({ relaunch: true }) ok')
    } catch (error) {
      console.error(
        LOG_PREFIX,
        'setWakeUpRelaunch falhou:',
        errorDetails(error)
      )
    }

    try {
      const { appId } = getPackageInfo()
      const messageBuilder = new MessageBuilder({
        appId,
        appDevicePort: 20,
        appSidePort: 0,
        ble,
      })
      this.globalData.messageBuilder = messageBuilder
      messageBuilder.connect()
      console.log(LOG_PREFIX, 'MessageBuilder conectado appId=' + appId)
    } catch (error) {
      console.error(
        LOG_PREFIX,
        'criar/conectar MessageBuilder falhou:',
        errorDetails(error)
      )
    }
  },

  onDestroy(options) {
    console.log(LOG_PREFIX, 'onDestroy options=' + describe(options))
    try {
      if (this.globalData.messageBuilder) {
        this.globalData.messageBuilder.disConnect()
      }
    } catch (error) {
      console.error(
        LOG_PREFIX,
        'desconectar MessageBuilder falhou:',
        errorDetails(error)
      )
    }
  },
})
