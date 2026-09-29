import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { Sidebar } from '../components/sidebar/sidebar';
import { Topbar } from '../components/topbar/topbar';
import { NAVIGATION } from '../navigation';

/**
 * Coquille applicative — composant CONTENEUR.
 *
 * Il parle aux facades, prepare le modele de vue et le passe aux composants de
 * presentation. Aucune logique metier ici : seulement de l'assemblage.
 *
 * Le filtrage de la navigation par permission est un confort d'affichage, pas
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

  /**
   * Signal calcule : la liste n'est reevaluee que si les permissions changent,
   * et le template n'appelle aucune methode (ce qui la ferait recalculer a
   * chaque cycle de detection).
   */
  protected readonly visibleNavigation = computed(() =>
    NAVIGATION.filter((item) => this.permissions.hasAny(...item.anyOf)),
  );
}
