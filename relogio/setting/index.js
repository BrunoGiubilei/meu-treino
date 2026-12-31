import {
  DEFAULT_API_URL,
  SETTING_API_URL,
  SETTING_TOKEN,
} from '../shared/config'

AppSettingsPage({
  state: {
    apiUrl: DEFAULT_API_URL,
    token: '',
  },

  saveApiUrl(value) {
    this.state.apiUrl = value
    this.state.storage.setItem(SETTING_API_URL, String(value || '').trim())
  },

  saveToken(value) {
    this.state.token = value
    this.state.storage.setItem(SETTING_TOKEN, String(value || '').trim())
  },

  build(props) {
    const storage = props.settingsStorage
    this.state.storage = storage
    this.state.apiUrl = storage.getItem(SETTING_API_URL) || DEFAULT_API_URL
    this.state.token = storage.getItem(SETTING_TOKEN) || ''

    return View(
      {
        style: {
          padding: '16px',
          background: '#ffffff',
          color: '#222222',
        },
      },
      [
        View(
          {
            style: {
              fontSize: '20px',
              fontWeight: 'bold',
              marginBottom: '8px',
            },
          },
          ['Meu Treino — Relógio']
        ),
        View(
          {
            style: {
              fontSize: '13px',
              color: '#666666',
              lineHeight: '20px',
              marginBottom: '16px',
            },
          },
          [
            'Configure o endereço da API e o token da nuvem. O token fica guardado no celular (app Zepp) e não é enviado ao relógio.',
          ]
        ),
        View(
          {
            style: {
              marginBottom: '12px',
            },
          },
          [
            TextInput({
              label: 'URL da API',
              value: this.state.apiUrl,
              onChange: (val) => {
                this.saveApiUrl(val)
              },
            }),
          ]
        ),
        View(
          {
            style: {
              marginBottom: '16px',
            },
          },
          [
            TextInput({
              label: 'Token (Bearer)',
              value: this.state.token,
              onChange: (val) => {
                this.saveToken(val)
              },
            }),
          ]
        ),
        View(
          {
            style: {
              fontSize: '12px',
              color: '#666666',
              lineHeight: '18px',
            },
          },
          [
            'Salvo automaticamente neste aparelho. Depois abra o app no relógio e toque em "Nuvem (Worker)" para testar a conexão.',
          ]
        ),
      ]
    )
  },
})
