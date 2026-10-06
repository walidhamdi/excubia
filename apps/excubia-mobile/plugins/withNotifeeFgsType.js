const { withAndroidManifest } = require('expo/config-plugins')

/**
 * Notifee déclare son ForegroundService en `shortService` : Android 14+ le
 * coupe au bout de ~3 min. La veille des alertes doit tenir toute la journée,
 * d'où `dataSync` (socket ouvert), imposé par fusion de manifeste.
 */
module.exports = (config) =>
  withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools'
    const app = manifest.application[0]
    app.service = (app.service ?? []).filter(s => s.$['android:name'] !== 'app.notifee.core.ForegroundService')
    app.service.push({
      $: {
        'android:name': 'app.notifee.core.ForegroundService',
        'android:exported': 'false',
        'android:foregroundServiceType': 'dataSync',
        'tools:replace': 'android:foregroundServiceType',
      },
    })
    return cfg
  })
