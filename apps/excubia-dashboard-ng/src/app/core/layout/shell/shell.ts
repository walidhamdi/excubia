import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { ToastModule } from 'primeng/toast';
import { DrawerModule } from 'primeng/drawer';
import { AuthFacade } from '@core/state/auth/auth.facade';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PermissionService } from '@core/permissions/permission.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { RepairOrderInbox } from '@core/realtime/repair-order-inbox.service';
import { Sidebar } from '../components/sidebar/sidebar';
import { Topbar } from '../components/topbar/topbar';
import { PasswordConfirmDialog } from '../components/password-confirm-dialog/password-confirm-dialog';
import { IdleScreensaver } from '../components/idle-screensaver/idle-screensaver';
import { ThemeService } from '../theme.service';
import { NAVIGATION } from '../navigation';

/**
 * Coquille applicative — composant CONTENEUR.
 *
 * Il parle aux facades, prepare le modele de vue et le passe aux composants de
 * presentation. Aucune logique metier ici : seulement de l'assemblage.
 *
 * Le filtrage de la navigation par permission est un confort d'affichage, pas
 * une securite : les routes portent les memes guards, et le serveur reste seul
 * juge (403/404).
 *
 * Mise en page : barre laterale fixe a partir de 1024 px, tiroir en dessous.
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, ToastModule, DrawerModule, Sidebar, Topbar, PasswordConfirmDialog, IdleScreensaver],
  styles: `
    :host {
      display: flex;
      height: 100vh;
      height: 100dvh;
      overflow: hidden;
    }
    .skip {
      position: absolute;
      left: -999px;
      top: 0.5rem;
      z-index: 6000;
      padding: 0.5rem 0.75rem;
      background: var(--p-primary-color);
      color: var(--p-primary-contrast-color);
      border-radius: var(--p-border-radius-md);
    }
    .skip:focus {
      left: 0.5rem;
    }
    .desktop-nav {
      display: flex;
    }
    @media (max-width: 1023px) {
      .desktop-nav {
        display: none;
      }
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
      padding: 1.25rem;
    }
    @media (max-width: 639px) {
      .content {
        padding: 0.75rem;
      }
    }
    .content__inner {
      max-width: var(--app-content-max-width);
      margin: 0 auto;
    }
  `,
  template: `
    <a class="skip" href="#main-content">Aller au contenu</a>

    <div class="desktop-nav">
      <app-sidebar [items]="visibleNavigation()" [badges]="badges()" />
    </div>

    <p-drawer [(visible)]="drawerOpen" [modal]="true" styleClass="app-nav-drawer" [showCloseIcon]="true">
      <app-sidebar [items]="visibleNavigation()" [badges]="badges()" (navigated)="drawerOpen.set(false)" />
    </p-drawer>

    <div class="main">
      <app-topbar
        [user]="auth.user()"
        [companies]="tenant.selectableCompanies()"
        [activeCompanyId]="tenant.activeCompanyId()"
        [showCompanySwitcher]="auth.isSuperAdmin()"
        [realtimeStatus]="realtime.status()"
        [dark]="theme.theme() === 'dark'"
        [showTickets]="canReadTickets()"
        [newTickets]="repairInbox.pending()"
        (ticketsOpened)="router.navigate(['/repair-orders'])"
        (companySelected)="tenant.selectCompany($event)"
        (menuToggled)="drawerOpen.set(true)"
        (themeToggled)="theme.toggle()"
        (logout)="auth.logout()"
      />

      <main id="main-content" class="content" tabindex="-1">
        <div class="content__inner">
          <router-outlet />
        </div>
      </main>
    </div>

    <p-toast position="bottom-right" />
    <app-password-confirm-dialog />
    <app-idle-screensaver />
  `,
})
export class Shell {
  protected readonly auth = inject(AuthFacade);
  protected readonly tenant = inject(TenantFacade);
  protected readonly realtime = inject(RealtimeService);
  protected readonly theme = inject(ThemeService);
  private readonly permissions = inject(PermissionService);
  protected readonly repairInbox = inject(RepairOrderInbox);
  protected readonly router = inject(Router);
  protected readonly canReadTickets = this.permissions.can('ticket:read');

  protected readonly drawerOpen = signal(false);

  /**
   * Signal calcule : la liste n'est reevaluee que si les permissions ou le role
   * changent, et le template n'appelle aucune methode.
   */
  protected readonly visibleNavigation = computed(() => {
    const role = this.auth.role();
    return NAVIGATION.filter(
      (item) => this.permissions.hasAny(...item.anyOf) && (!item.roles || (role !== null && item.roles.includes(role))),
    );
  });

  protected readonly badges = computed(() => ({
    repairOrders: this.repairInbox.pending(),
  }));

  constructor() {
    // Accessibilite : apres un changement d'ECRAN, le focus va au titre de la
    // page, pour qu'un lecteur d'ecran annonce le nouvel ecran. Un simple
    // changement de parametres (filtres dans l'URL) ne deplace rien : il
    // arracherait le focus du champ de recherche.
    let previousPath: string | null = null;
    this.router.events.pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe((event) => {
        const path = event.urlAfterRedirects.split(/[?#]/)[0] ?? '';
        if (previousPath !== null && path !== previousPath) {
          setTimeout(() => (document.querySelector<HTMLElement>('main h1') ?? document.getElementById('main-content'))?.focus());
        }
        previousPath = path;
      });
  }
}
