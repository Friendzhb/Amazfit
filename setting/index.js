import { readMonitorConfig } from '../app-side/monitor-config'

AppSettingsPage({
  build(props) {
    var config = readMonitorConfig(props.settingsStorage)

    return View({ style: { padding: '16px' } }, [
      TextInput({
        label: '中继地址（HTTP 或 HTTPS）',
        settingsKey: config.urlKey,
        placeholder: config.preset || 'https://relay.example.com',
      }),
      TextInput({
        label: '中继只读令牌',
        settingsKey: config.tokenKey,
        placeholder: config.preset && config.url === config.preset ? '已预置只读令牌' : 'RELAY_READ_TOKEN',
      }),
      Text({ style: { marginTop: '12px' } }, config.url && config.token
        ? '当前中继 ' + config.url + '。打开手表上的环间智控即可同步。'
        : '填写中继地址和对应的只读令牌即可连接。')
    ])
  }
})
