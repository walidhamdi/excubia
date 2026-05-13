import { WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: { origin: '*' },
})
export class EventsGateway {
  @WebSocketServer()
  server: Server;

  // Tech mobile envoie 'join:zone' à la connexion
  // → Le rejoint dans la room "zone:<zoneName>"
  @SubscribeMessage('join:zone')
  handleJoinZone(@ConnectedSocket() client: Socket, @MessageBody() zone: string) {
    if (!zone) return;
    // Quitter d'abord toutes les zones précédentes (sauf room de socket)
    for (const room of client.rooms) {
      if (room.startsWith('zone:')) client.leave(room);
    }
    const roomName = `zone:${zone}`;
    client.join(roomName);
    return { joined: roomName };
  }

  emitMachineUpdate(machine: any) {
    this.server.emit('machine:update', machine);
  }
  emitNewEvent(event: any) {
    this.server.emit('event:new', event);
  }
  emitNewTicket(ticket: any) {
    this.server.emit('ticket:new', ticket);
  }
  emitTicketUpdate(ticket: any) {
    this.server.emit('ticket:update', ticket);
  }
  emitEscalation(data: any) {
    this.server.emit('escalation:triggered', data);
  }

  // Wake events — broadcast (admin) + zone-targeted (techs)
  emitWakePending(data: any) {
    // Broadcast à tous (admin verra dans dashboard)
    this.server.emit('wake:pending', data);
    // Cible la zone de la machine pour les techs mobile
    if (data.zone) {
      this.server.to(`zone:${data.zone}`).emit('wake:pending:zone', data);
    }
  }
  emitWakeDone(data: any) {
    this.server.emit('wake:done', data);
    if (data.zone) {
      this.server.to(`zone:${data.zone}`).emit('wake:done:zone', data);
    }
  }
}