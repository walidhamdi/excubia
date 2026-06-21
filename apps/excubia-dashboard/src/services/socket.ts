import { io } from 'socket.io-client'
import { API } from '../config'

export const socket = io(API)

// Expose for debugging (preserves the historical window.socket binding).
;(window as any).socket = socket
