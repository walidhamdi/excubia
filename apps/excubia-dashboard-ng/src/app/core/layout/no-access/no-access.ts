import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Session valide mais aucune section accordee : le role n'a encore aucun droit. */
@Component({
  selector: 'app-no-access',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 tabindex="-1">Aucune section disponible</h1>
    <p>Votre rôle ne donne encore accès à aucune section. Contactez votre administrateur.</p>
  `,
})
export class NoAccess {}
