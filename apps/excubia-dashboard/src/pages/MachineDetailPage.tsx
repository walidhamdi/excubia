import { MachineDetailContent } from '../components/MachineDetailContent'
import type { Event, Machine, Ticket } from '../types/domain'

/**
 * La route `/machines/:id`.
 *
 * Tout le contenu vit dans `MachineDetailContent`, que la fenêtre modale du
 * dashboard monte également. Cette page n'existe plus que pour garder l'URL
 * partageable et le bouton Précédent du navigateur fonctionnels.
 */
export function MachineDetailPage({ machine, tickets, events, onBack, onWake, onExtend, onReset }: {
  machine: Machine; tickets: Ticket[]; events: Event[]; onBack: () => void; onWake: () => void; onExtend: (minutes: number) => void; onReset: () => void
}) {
  return (
    <MachineDetailContent
      machine={machine}
      tickets={tickets}
      events={events}
      onBack={onBack}
      onWake={onWake}
      onExtend={onExtend}
      onReset={onReset}
      variant="page"
    />
  )
}
