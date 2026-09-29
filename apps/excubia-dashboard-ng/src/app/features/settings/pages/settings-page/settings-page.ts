import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MessageModule } from 'primeng/message';
import { PermissionService } from '@core/permissions/permission.service';
import { TenantFacade } from '@core/state/tenant/tenant.facade';
import { PageHeader } from '@shared/ui/page-header';
import { SETTINGS_SECTIONS } from '../../settings-sections';

/**
 * Cadre des Reglages : en-tete, onglets (liens de route) et section courante.
 *
 * Onglets plutot que la page unique du React : chaque section a sa propre
 * route, donc son propre chargement et son lien partageable. La couverture
 * d'escalade reste en tete de l'onglet Escalade, pour que ce qui n'est PAS
 * configure soit la premiere chose vue.
 */
@Component({
  selector: 'app-settings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MessageModule, PageHeader],
  styles: `
    nav {
      display: flex;
      gap: 0.25rem;
      overflow-x: auto;
      border-bottom: 1px solid var(--p-content-border-color);
      margin-bottom: 1rem;
      scrollbar-width: thin;
    }
    a {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.625rem 0.875rem;
      color: var(--p-text-muted-color);
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 500;
      white-space: nowrap;
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;
    }
    a:hover {
      color: var(--p-text-color);
    }
    a:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    a.active {
      color: var(--p-primary-color);
      border-bottom-color: var(--p-primary-color);
    }
    p-message {
      display: block;
      margin-bottom: 0.75rem;
    }
  `,
  template: `
    <app-page-header title="Réglages" [subtitle]="subtitle()" />

    @if (tenant.requiresCompanySelection()) {
      <p-message
        severity="warn"
        text="Aucune société sélectionnée : vous voyez l'ensemble des sociétés. Sélectionnez-en une dans l'en-tête pour créer ou modifier ses réglages."
      />
    }

    <nav aria-label="Sections des réglages">
      @for (section of sections(); track section.path) {
        <a
          [routerLink]="section.path"
          routerLinkActive="active"
          ariaCurrentWhenActive="page"
        >
          <i [class]="section.icon" aria-hidden="true"></i>{{ section.label }}
        </a>
      }
    </nav>

    <router-outlet />
  `,
})
export class SettingsPage {
  protected readonly tenant = inject(TenantFacade);
  private readonly permissions = inject(PermissionService);

  /** Signals lus ici pour que les onglets suivent un changement de permissions (`/auth/me`). */
  private readonly allowed = SETTINGS_SECTIONS.map((section) => ({
    section,
    granted: section.anyOf.map((permission) => this.permissions.can(permission)),
  }));

  protected readonly sections = computed(() =>
    this.allowed.filter(({ granted }) => granted.some((can) => can())).map(({ section }) => section),
  );

  protected readonly subtitle = computed(() => {
    const name = this.tenant.activeCompanyName();
    return name ? `Société : ${name}` : 'Toutes les sociétés';
  });
}
