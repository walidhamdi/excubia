import { io } from 'socket.io-client'
import { API } from '../config'
import { getAccessToken, onTokenRefreshed } from './session'

/**
 * La passerelle temps réel exige un JWT au handshake et place chaque socket
 * dans la room de sa société : sans token, la connexion est refusée et l'app ne
 * reçoit plus rien.
 *
 * `autoConnect: false` parce que le token n'existe pas encore au chargement du
 * module (l'utilisateur n'est pas forcément connecté). C'est `connectSocket()`
 * qui ouvre la connexion, après login ou après restauration de session.
 */
export const socket = io(API, {
  autoConnect: false,
  auth: (cb) => cb({ token: getAccessToken() }),
})

/**
 * (Re)connecte avec le token courant. Le callback `auth` étant réévalué à
 * chaque tentative, une reconnexion après changement de compte présente
 * naturellement le bon token — d'où la déconnexion préalable.
 */
export const connectSocket = () => {
  if (socket.connected) socket.disconnect()
  if (getAccessToken()) socket.connect()
}

export const disconnectSocket = () => {
  if (socket.connected) socket.disconnect()
}

/**
 * Le serveur coupe désormais un socket dont l'access token a expiré (30 s de
 * marge). Sans ceci, le temps réel tomberait toutes les 15 minutes.
 *
 * On pousse donc le nouveau jeton dès qu'il existe, plutôt que d'attendre la
 * coupure et de rouvrir : la connexion n'est jamais interrompue, et le serveur
 * revérifie l'identité à chaque présentation — un compte désactivé entre-temps
 * est éjecté à ce moment-là.
 */
onTokenRefreshed((token) => {
  if (socket.connected) socket.emit('auth:refresh', { token })
})

/**
 * Le serveur a refusé ou clos la session. On se contente de fermer : c'est
 * `apiClient` qui pilote le renouvellement, et sa prochaine requête réussie
 * déclenchera `onTokenRefreshed`, donc une reconnexion.
 */
socket.on('auth:error', () => {
  socket.disconnect()
})

/**
 * Sélecteur de société d'un SUPER_ADMIN, appliqué au FLUX.
 *
 * Auparavant un SUPER_ADMIN recevait le trafic de toutes les sociétés et le
 * dashboard tamisait à l'affichage — la donnée traversait donc le réseau avant
 * d'être filtrée. `null` = « Toutes », choix explicite du seul rôle qui a le
 * droit de tout voir.
 */
export const selectSocketCompany = (companyId: string | null) => {
  if (socket.connected) socket.emit('select:company', { companyId })
}

// Expose for debugging (preserves the historical window.socket binding).
;(window as any).socket = socket
