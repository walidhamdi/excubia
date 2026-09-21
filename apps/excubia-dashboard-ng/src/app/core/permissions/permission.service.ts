import { Injectable, computed, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { selectCurrentRole } from '@core/state/auth/auth.selectors';
import { type Capability, capabilitiesOf } from './capability.model';

/**
 * Traduit le role courant en capacites.
 *
 * Volontairement mince : la connaissance metier est dans la table de
 * capacites, ce service ne fait que l'appliquer au role courant. Il expose des
 * signals calcules, donc reevalues uniquement quand le role change.
 */
@Injectable({ providedIn: 'root' })
export class PermissionService {
  private readonly role = inject(Store).selectSignal(selectCurrentRole);

  private readonly capabilities = computed(() => new Set(capabilitiesOf(this.role())));

  /** Signal, pour etre lu dans un template sans appel de methode. */
  can(capability: Capability) {
    return computed(() => this.capabilities().has(capability));
  }

  /** Lecture ponctuelle, pour les guards et les effects. */
  hasCapability(capability: Capability): boolean {
    return this.capabilities().has(capability);
  }
}
