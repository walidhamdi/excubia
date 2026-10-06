import { Alert, AppState, Platform, Vibration } from 'react-native'
import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import notifee, { AndroidCategory, AndroidImportance, AndroidVisibility, EventType, type Event } from '@notifee/react-native'
import * as SecureStore from 'expo-secure-store'
import { api } from './apiClient'

/**
 * Notifications push (Expo → FCM).
 *
 * Le jeton de l'appareil est enregistré côté serveur à la connexion
 * (`POST /push/tokens`) et retiré à la déconnexion. Le serveur envoie alors
 * les alertes d'escalade même application fermée.
 *
 * LIMITES CONNUES — et pourquoi tout est en `try` :
 *   - sans `projectId` EAS (`eas init`), Expo ne délivre pas de jeton ;
 *   - sans `google-services.json` dans le build Android, FCM non plus ;
 *   - un téléphone sans services Google (Huawei récents) n'aura JAMAIS de
 *     jeton FCM. Il reste alors l'alerte en direct (socket) et la
 *     notification locale tant que l'application tourne.
 * Aucun de ces cas ne doit empêcher la connexion.
 */

/** Canal Android des alertes : son, vibration, priorité maximale. */
export const ESCALATION_CHANNEL = 'escalation'

let currentToken: string | null = null

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

async function ensureChannel() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(ESCALATION_CHANNEL, {
    name: "Alertes d'intervention",
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500],
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  })
}

const projectId = (): string | undefined =>
  (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
  Constants.easConfig?.projectId ??
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID

/** Demande l'autorisation, récupère le jeton et l'enregistre. Ne lève jamais. */
export async function registerForPush(token: string): Promise<void> {
  try {
    await ensureChannel()
    let { status } = await Notifications.getPermissionsAsync()
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status
    if (status !== 'granted') {
      console.warn('[push] autorisation refusée : alertes uniquement application ouverte')
      return
    }
    const id = projectId()
    if (!id) {
      console.warn('[push] aucun projectId EAS (eas init) : push désactivé')
      return
    }
    const expoToken = (await Notifications.getExpoPushTokenAsync({ projectId: id })).data
    await api.post('/push/tokens', { token: expoToken, platform: Platform.OS }, token)
    currentToken = expoToken
  } catch (e) {
    console.warn('[push] enregistrement impossible :', (e as Error).message)
  }
}

/** Déconnexion : l'appareil ne doit plus sonner pour ce compte. */
export async function unregisterPush(token: string): Promise<void> {
  if (!currentToken) return
  const t = currentToken
  currentToken = null
  try {
    await api.del(`/push/tokens/${encodeURIComponent(t)}`, token)
  } catch { /* le jeton expirera côté serveur au premier envoi refusé */ }
}

/**
 * ═══ ALARME LOCALE (Notifee) ═══
 *
 * Le push serveur n'atteint pas les téléphones sans services Google (Huawei).
 * Le relais : un service de premier plan (`startWatch`) garde le socket ouvert
 * en arrière-plan, et chaque alerte qui m'est destinée déclenche une alarme
 * locale INSISTANTE — son et vibration en boucle jusqu'à la réponse, plein
 * écran sur l'écran verrouillé.
 */
const ALARM_CHANNEL = 'escalation-alarm' // nouvel id : un canal Android ne se modifie plus après création
const WATCH_CHANNEL = 'watch'
const RING_PATTERN = [0, 800, 400, 800, 400]
/** Durée max de la vibration au premier plan. */
const RING_MAX_MS = 60_000

async function ensureAlarmChannels() {
  await notifee.createChannel({
    id: ALARM_CHANNEL,
    name: "Alarme d'intervention",
    importance: AndroidImportance.HIGH,
    sound: 'default',
    vibration: true,
    vibrationPattern: [300, 800, 400, 800, 400, 800],
    bypassDnd: true,
    visibility: AndroidVisibility.PUBLIC,
  })
  await notifee.createChannel({ id: WATCH_CHANNEL, name: 'Veille des alertes', importance: AndroidImportance.LOW })
}

let ringTimer: ReturnType<typeof setTimeout> | null = null
let openHandler: ((repairOrderId: string) => void) | null = null

export function stopRinging(repairOrderId?: string) {
  Vibration.cancel()
  if (ringTimer) clearTimeout(ringTimer)
  ringTimer = null
  if (repairOrderId) void notifee.cancelNotification(repairOrderId).catch(() => {})
}

/**
 * Une alerte qui DOIT être vue, application ouverte ou non : notification
 * insistante (son en boucle, plein écran). Au premier plan, en plus, vibration
 * répétée et boîte de dialogue ; répondre coupe tout.
 */
export async function ring(
  title: string,
  body: string,
  data: { repairOrderId: string },
  onOpen?: () => void,
) {
  const id = data.repairOrderId
  try {
    await ensureAlarmChannels()
    await notifee.displayNotification({
      id, // une alerte par ordre : la relance remplace, n'empile pas
      title,
      body,
      data,
      android: {
        channelId: ALARM_CHANNEL,
        category: AndroidCategory.ALARM,
        importance: AndroidImportance.HIGH,
        loopSound: true, // FLAG_INSISTENT : sonne jusqu'à ce qu'on réponde
        ongoing: true,
        autoCancel: true,
        fullScreenAction: { id: 'default', launchActivity: 'default' },
        pressAction: { id: 'default', launchActivity: 'default' },
        actions: [
          { title: 'Voir', pressAction: { id: 'open', launchActivity: 'default' } },
          { title: 'Plus tard', pressAction: { id: 'dismiss' } },
        ],
      },
    })
  } catch { /* au pire, l'alerte en direct ci-dessous */ }

  stopRinging()
  ringTimer = setTimeout(() => stopRinging(), RING_MAX_MS) // la vibration s'arrête ; la notification, elle, sonne jusqu'à la réponse
  if (AppState.currentState !== 'active') return
  Vibration.vibrate(RING_PATTERN, true)
  Alert.alert(title, body, [
    { text: 'Plus tard', style: 'cancel', onPress: () => stopRinging(id) },
    { text: 'Voir', onPress: () => { stopRinging(id); onOpen?.() } },
  ], { onDismiss: () => stopRinging(id) })
}

/** Appui sur l'alarme ou une de ses actions — premier plan comme arrière-plan. */
export function handleNotifeeEvent({ type, detail }: Event) {
  const id = detail.notification?.data?.repairOrderId
  if (typeof id !== 'string') return
  const action = detail.pressAction?.id
  if (type === EventType.DISMISSED || (type === EventType.ACTION_PRESS && action === 'dismiss')) {
    stopRinging(id)
  } else if (type === EventType.PRESS || (type === EventType.ACTION_PRESS && action === 'open')) {
    stopRinging(id)
    openHandler?.(id)
  }
}

/**
 * Appui sur une notification → l'intervention concernée. Couvre aussi le
 * démarrage à froid : l'application ouverte PAR la notification.
 */
export function onNotificationOpened(handler: (repairOrderId: string) => void): () => void {
  openHandler = handler
  const read = (r: Notifications.NotificationResponse | null) => {
    const id = r?.notification.request.content.data?.repairOrderId
    if (typeof id === 'string') handler(id)
  }
  Notifications.getLastNotificationResponseAsync().then(read).catch(() => {})
  const sub = Notifications.addNotificationResponseReceivedListener(read)
  notifee.getInitialNotification().then((n) => {
    const id = n?.notification.data?.repairOrderId
    if (typeof id === 'string') { stopRinging(id); handler(id) }
  }).catch(() => {})
  const offNotifee = notifee.onForegroundEvent(handleNotifeeEvent)
  return () => { sub.remove(); offNotifee(); openHandler = null }
}

/**
 * Veille : notification permanente discrète liée au service de premier plan
 * (enregistré dans `index.ts`). Tant qu'elle est là, Android garde le JS et le
 * socket en vie — les alertes arrivent application en arrière-plan.
 */
const WATCH_ID = 'excubia-watch'
export async function startWatch() {
  if (Platform.OS !== 'android') return
  try {
    await notifee.requestPermission()
    await ensureAlarmChannels()
    await notifee.displayNotification({
      id: WATCH_ID,
      title: 'Excubia — en veille des alertes',
      body: 'Vous serez alerté dès qu\'une intervention vous concerne.',
      android: { channelId: WATCH_CHANNEL, asForegroundService: true, ongoing: true, pressAction: { id: 'default' } },
    })
    await askBatteryWhitelist()
  } catch (e) {
    console.warn('[veille] démarrage impossible :', (e as Error).message)
  }
}

export async function stopWatch() {
  if (Platform.OS !== 'android') return
  try { await notifee.stopForegroundService() } catch { /* déjà arrêté */ }
}

/**
 * EMUI/MIUI tuent même un service de premier plan si l'application n'est pas
 * exemptée d'économie d'énergie. On le demande UNE fois ; sans cela, la veille
 * meurt écran éteint.
 */
const BATTERY_ASKED_KEY = 'excubia.batteryAsked'
async function askBatteryWhitelist() {
  if (await SecureStore.getItemAsync(BATTERY_ASKED_KEY)) return
  await SecureStore.setItemAsync(BATTERY_ASKED_KEY, '1')
  const optimized = await notifee.isBatteryOptimizationEnabled()
  const power = await notifee.getPowerManagerInfo()
  if (!optimized && !power.activity) return
  Alert.alert(
    'Recevoir les alertes écran éteint',
    "Pour que le téléphone sonne même verrouillé, autorisez Excubia à fonctionner en arrière-plan " +
      "(désactivez l'optimisation de batterie, et sur Huawei : Lancement d'applications → gestion manuelle, tout activer).",
    [
      { text: 'Plus tard', style: 'cancel' },
      {
        text: 'Ouvrir les réglages',
        onPress: () => {
          if (power.activity) void notifee.openPowerManagerSettings()
          else void notifee.openBatteryOptimizationSettings()
        },
      },
    ],
  )
}
