import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { Sidebar, type NavigationItem } from '../components/sidebar/sidebar';
import { Topbar } from '../components/topbar/topbar';
import type { Capability } from '@core/permissions/capability.model';

interface GuardedNavigationItem extends NavigationItem {
  readonly capability: Capability;
}

/**
 * Coquille applicative — composant CONTENEUR.
 *
 * Il parle aux facades, prepare le modele de vue et le passe aux composants de
 * presentation. Aucune logique metier ici : seulement de l'assemblage.
 *
 * Le filtrage de la navigation par capacite est un confort d'affichage, pas
 * une securite : les routes portent les memes guards, et le serveur reste seul
 * juge (403/404). L'objectif est de ne pas proposer une section qui ne
 * chargerait rien.
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, ToastModule, Sidebar, Topbar],
  styles: `
    :host {
      display: flex;
      height: 100vh;
      overflow: hidden;
    }
    .main {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-width: 0;
    }
    .content {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 1.5rem;
    }
    .content__inner {
      max-width: var(--app-content-max-width);
      margin: 0 auto;
    }
  `,
  template: `
    <app-sidebar [items]="visibleNavigation()" />

    <div class="main">
      <app-topbar
        [user]="auth.user()"
        [companies]="tenant.selectableCompanies()"
        [activeCompanyId]="tenant.activeCompanyId()"
        [showCompanySwitcher]="auth.isSuperAdmin()"
        (companySelected)="tenant.selectCompany($event)"
        (logout)="auth.logout()"
      />

      <main class="content">
        <div class="content__inner">
          <router-outlet />
        </div>
      </main>
    </div>

    <p-toast position="bottom-right" />
  `,
})
export class Shell {
  protected readonly auth = inject(AuthFacade);
  protected readonly tenant = inject(TenantFacade);
  private readonly permissions = inject(PermissionService);

  private readonly navigation: readonly GuardedNavigationItem[] = [
    { label: 'Machines', icon: 'pi pi-cog', path: '/machines', capability: 'machine:read' },
    { label: 'Zones', icon: 'pi pi-map-marker', path: '/zones', capability: 'zone:read' },
    { label: 'Personnel', icon: 'pi pi-users', path: '/staff', capability: 'staff:read' },
    { label: 'Societes', icon: 'pi pi-building', path: '/companies', capability: 'company:read' },
  ];

  /**
   * Signal calcule : la liste n'est reevaluee que si le role change, et le
   * template n'appelle aucune methode (ce qui la ferait recalculer a chaque
   * cycle de detection).
   */
  protected readonly visibleNavigation = computed(() =>
    this.navigation.filter((item) => this.permissions.hasCapability(item.capability)),
  );
}
