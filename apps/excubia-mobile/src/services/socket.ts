import { io } from 'socket.io-client'
import { API } from '../../config'

export const socket = io(API, { transports: ['websocket'], reconnection: true, reconnectionDelay: 5000 })
