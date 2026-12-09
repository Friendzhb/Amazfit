// Zepp App 手机端应用设置页 (Companion Settings Module)
// 用于在手机 Zepp App 内配置云服务器域名 / 公网 IP、端口、HTTP/HTTPS 协议及 RELAY_SECRET 鉴权口令，
// 保存后自动触发 app-side/index.js 热重载并通过蓝牙同步状态至 T-Rex 3 手表（全程免开手机热点）。

import { buildHttpRelayPrefix, normalizeEndpointConfig, unwrapSettingsScalar } from '../utils/bleCodec'

function readField(storage, key, fallback) {
  if (!storage || typeof storage.getItem !== 'function') return fallback
  var val = unwrapSettingsScalar(storage.getItem(key))
  return val !== '' ? val : fallback
}

AppSettingsPage({
  build(props) {
    var storage = props && props.settingsStorage
    var mode = readField(storage, 'relay_mode', 'cloud_relay')
    var host = readField(storage, 'relay_host', '')
    var port = readField(storage, 'relay_port', '8787')
    var tlsMode = readField(storage, 'relay_tls', 'auto')
    var token = readField(storage, 'relay_token', '')

    var resolved = normalizeEndpointConfig({
      mode: mode,
      host: host || 'relay.example.com',
      port: port,
      tls: tlsMode,
      token: token
    })
    var resolvedPreview = host
      ? buildHttpRelayPrefix(resolved)
      : '请先在下方填写云服务器公网 IP 或域名'

    return View(
      {
        style: {
          padding: '16px',
          backgroundColor: '#0b0f17',
          color: '#f1f5f9',
          minHeight: '100vh'
        }
      },
      [
        View(
          {
            style: {
              padding: '14px 16px',
              borderRadius: '12px',
              backgroundColor: '#131b29',
              border: '1px solid #1e293b',
              marginBottom: '14px'
            }
          },
          [
            Text(
              {
                style: {
                  fontSize: '16px',
                  fontWeight: 'bold',
                  color: '#f8fafc',
                  display: 'block',
                  marginBottom: '4px'
                }
              },
              '环间智控 · 免热点云中继设置'
            ),
            Text(
              {
                style: {
                  fontSize: '12px',
                  color: '#94a3b8',
                  lineHeight: '18px',
                  display: 'block'
                }
              },
              '统一适配 Codex · Claude · Antigravity。修改后无需重启 Zepp App，伴侣服务将立即热重载并同步至手表。'
            )
          ]
        ),

        View(
          {
            style: {
              padding: '14px 16px',
              borderRadius: '12px',
              backgroundColor: '#131b29',
              border: '1px solid #1e293b',
              marginBottom: '14px'
            }
          },
          [
            Text(
              {
                style: {
                  fontSize: '13px',
                  fontWeight: 'bold',
                  color: '#cbd5e1',
                  display: 'block',
                  marginBottom: '8px'
                }
              },
              '1. 链路模式'
            ),
            View(
              {
                style: {
                  display: 'flex',
                  flexDirection: 'row',
                  gap: '8px',
                  marginBottom: '14px'
                }
              },
              [
                Button({
                  label: '云服务器中继 (免热点推荐)',
                  style: {
                    flex: 1,
                    fontSize: '12px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: mode !== 'lan_direct' ? '#f59e0b' : '#1e293b',
                    color: mode !== 'lan_direct' ? '#090d16' : '#cbd5e1',
                    fontWeight: 'bold'
                  },
                  onClick: function() {
                    if (storage) storage.setItem('relay_mode', 'cloud_relay')
                  }
                }),
                Button({
                  label: '局域网直连 (同 Wi-Fi)',
                  style: {
                    flex: 1,
                    fontSize: '12px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    backgroundColor: mode === 'lan_direct' ? '#10b981' : '#1e293b',
                    color: mode === 'lan_direct' ? '#090d16' : '#cbd5e1',
                    fontWeight: 'bold'
                  },
                  onClick: function() {
                    if (storage) storage.setItem('relay_mode', 'lan_direct')
                  }
                })
              ]
            ),

            View(
              {
                style: {
                  padding: '8px 0',
                  borderTop: '1px solid #1e293b',
                  borderBottom: '1px solid #1e293b',
                  marginBottom: '10px'
                }
              },
              [
                TextInput({
                  label: '2. 服务器公网 IP 或域名 (支持粘贴 http://IP:8787 或 https://域名)',
                  bold: true,
                  value: host,
                  placeholder: '例如 47.100.12.34 或 https://relay.yourdomain.com',
                  maxLength: 180,
                  subStyle: {
                    color: '#fbbf24',
                    fontSize: '14px'
                  },
                  onChange: function(val) {
                    if (!storage) return
                    var trimmed = String(val || '').trim()
                    if (!trimmed) {
                      storage.setItem('relay_host', '')
                      return
                    }
                    var parsed = normalizeEndpointConfig({
                      host: trimmed,
                      port: port,
                      mode: mode,
                      tls: tlsMode
                    })
                    storage.setItem('relay_host', parsed.host)
                    if (/^https:\/\//i.test(trimmed)) {
                      storage.setItem('relay_tls', 'true')
                      storage.setItem('relay_port', String(parsed.port))
                    } else if (/^http:\/\//i.test(trimmed)) {
                      storage.setItem('relay_tls', 'false')
                      storage.setItem('relay_port', String(parsed.port))
                    } else if (trimmed.indexOf(':') !== -1) {
                      storage.setItem('relay_port', String(parsed.port))
                    }
                  }
                })
              ]
            ),

            View(
              {
                style: {
                  padding: '6px 0 10px',
                  borderBottom: '1px solid #1e293b',
                  marginBottom: '10px'
                }
              },
              [
                TextInput({
                  label: '3. 服务端口 (默认 8787，HTTPS 反代常用 443)',
                  bold: true,
                  value: String(port),
                  placeholder: '8787',
                  maxLength: 6,
                  subStyle: {
                    color: '#38bdf8',
                    fontSize: '14px'
                  },
                  onChange: function(val) {
                    if (!storage) return
                    var p = parseInt(String(val || '').trim(), 10)
                    if (!isNaN(p) && p >= 1 && p <= 65535) {
                      storage.setItem('relay_port', String(p))
                    }
                  }
                })
              ]
            ),

            Text(
              {
                style: {
                  fontSize: '13px',
                  fontWeight: 'bold',
                  color: '#cbd5e1',
                  display: 'block',
                  marginBottom: '8px'
                }
              },
              '4. 传输协议 (8787 裸端口默认 HTTP，443 默认 HTTPS)'
            ),
            View(
              {
                style: {
                  display: 'flex',
                  flexDirection: 'row',
                  gap: '8px',
                  paddingBottom: '12px',
                  borderBottom: '1px solid #1e293b',
                  marginBottom: '10px'
                }
              },
              [
                Button({
                  label: '自动识别',
                  style: {
                    flex: 1,
                    fontSize: '12px',
                    padding: '7px 8px',
                    borderRadius: '8px',
                    backgroundColor: tlsMode === 'auto' ? '#38bdf8' : '#1e293b',
                    color: tlsMode === 'auto' ? '#090d16' : '#cbd5e1',
                    fontWeight: 'bold'
                  },
                  onClick: function() {
                    if (storage) storage.setItem('relay_tls', 'auto')
                  }
                }),
                Button({
                  label: 'HTTP (明文端口)',
                  style: {
                    flex: 1,
                    fontSize: '12px',
                    padding: '7px 8px',
                    borderRadius: '8px',
                    backgroundColor: tlsMode === 'false' ? '#38bdf8' : '#1e293b',
                    color: tlsMode === 'false' ? '#090d16' : '#cbd5e1',
                    fontWeight: 'bold'
                  },
                  onClick: function() {
                    if (storage) storage.setItem('relay_tls', 'false')
                  }
                }),
                Button({
                  label: 'HTTPS (TLS)',
                  style: {
                    flex: 1,
                    fontSize: '12px',
                    padding: '7px 8px',
                    borderRadius: '8px',
                    backgroundColor: tlsMode === 'true' ? '#38bdf8' : '#1e293b',
                    color: tlsMode === 'true' ? '#090d16' : '#cbd5e1',
                    fontWeight: 'bold'
                  },
                  onClick: function() {
                    if (storage) storage.setItem('relay_tls', 'true')
                  }
                })
              ]
            ),

            View(
              {
                style: {
                  padding: '4px 0'
                }
              },
              [
                TextInput({
                  label: '5. 中继鉴权口令 RELAY_SECRET (与云服务器和电脑端 .env 保持一致)',
                  bold: true,
                  value: token ? '•••••••• (已保存，点击可重新输入覆盖)' : '',
                  placeholder: '输入高强度 RELAY_SECRET 口令',
                  maxLength: 200,
                  subStyle: {
                    color: '#34d399',
                    fontSize: '14px'
                  },
                  onChange: function(val) {
                    if (!storage) return
                    var clean = String(val || '').trim()
                    if (clean.indexOf('••••') === 0) return
                    storage.setItem('relay_token', clean)
                  }
                })
              ]
            )
          ]
        ),

        View(
          {
            style: {
              padding: '12px 16px',
              borderRadius: '12px',
              backgroundColor: '#0f172a',
              border: '1px solid #1e293b'
            }
          },
          [
            Text(
              {
                style: {
                  fontSize: '12px',
                  color: '#94a3b8',
                  display: 'block',
                  marginBottom: '4px'
                }
              },
              '当前生效请求前缀：' + resolvedPreview
            ),
            Text(
              {
                style: {
                  fontSize: '12px',
                  color: token ? '#34d399' : '#fb923c',
                  display: 'block'
                }
              },
              token
                ? 'Bearer 鉴权状态：已配置口令（长度 ' + token.length + ' 位，仅存于手机本地安全存储）'
                : 'Bearer 鉴权状态：尚未配置 RELAY_SECRET 口令'
            )
          ]
        )
      ]
    )
  }
})
