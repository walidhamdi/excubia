import { io } from 'socket.io-client'
import { API } from '../../config'
import { getAccessToken, getRefreshToken, refreshAccessToken } from './session'

/**
 * Le serveur exige un JWT dans le handshake : sans lui, il coupe la connexion
 * et aucun `ticket:new` n'arrive. Le jeton est relu à CHAQUE tentative
 * (callback), donc une reconnexion part toujours avec le jeton courant.
 *
 * Connexion pilotée par la session (`useAuth`) : jamais ouverte sans jeton.
 */
export const socket = io(API, {
  transports: ['websocket'],
  autoConnect: false,
  reconnection: true,
  reconnectionDelay: 5000,
  auth: (cb) => cb({ token: getAccessToken() }),
})

// Coupure décidée par le serveur (jeton expiré au balayage, ou refusé) :
// socket.io ne se reconnecte PAS de lui-même dans ce cas. On renouvelle la
// session puis on rouvre. Un échec de renouvellement renvoie au login.
socket.on('disconnect', (reason) => {
  if (reason !== 'io server disconnect' || !getRefreshToken()) return
  refreshAccessToken().then(() => socket.connect()).catch(() => {})
})
