import { unwrapSettingsScalar } from '../utils/bleCodec'
import { MONITOR_SETTINGS, monitorRelayUrl } from '../utils/monitorProtocol'
import { relayProfile } from './relay-profile'

export function readMonitorConfig(storage, profile = relayProfile) {
  var suffix = profile.id ? '_' + profile.id : ''
  var urlKey = MONITOR_SETTINGS.url + suffix
  var tokenKey = MONITOR_SETTINGS.token + suffix
  var preset = monitorRelayUrl(profile.url)
  var url = monitorRelayUrl(unwrapSettingsScalar(storage.getItem(urlKey)) || preset)
  var token = unwrapSettingsScalar(storage.getItem(tokenKey))
  if (!token && url && url === preset) token = profile.token
  return { urlKey: urlKey, tokenKey: tokenKey, url: url, token: token, preset: preset }
}
