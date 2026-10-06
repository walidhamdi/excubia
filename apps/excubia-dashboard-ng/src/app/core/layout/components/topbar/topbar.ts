import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { BadgeModule } from 'primeng/badge';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { CompanySwitcher } from '../company-switcher/company-switcher';
import { Clock } from '../clock/clock';
import type { CompanyRef } from '@core/models/company-ref.model';
import type { AuthenticatedUser } from '@core/models/authenticated-user.model';
import { ROLE_LABELS } from '@core/models/role.model';
import type { RealtimeStatus } from '@core/realtime/realtime.service';

const CONNECTION: Readonly<Record<RealtimeStatus, { label: string; tone: string }>> = {
  connected: { label: 'Temps réel connecté', tone: 'ok' },
  connecting: { label: 'Connexion au temps réel…', tone: 'wait' },
  reconnecting: { label: 'Temps réel interrompu — reconnexion…', tone: 'wait' },
  disconnected: { label: 'Temps réel déconnecté', tone: 'off' },
};

/**
 * Barre superieure — presentationnel.
 *
 * Le selecteur de societe n'apparait que pour un SUPER_ADMIN ; les autres
 * voient simplement le nom de leur societe. La decision est prise par le
 * conteneur.
 */
@Component({
  selector: 'app-topbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BadgeModule, ButtonModule, TagModule, TooltipModule, CompanySwitcher, Clock],
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.5rem 1rem;
      border-bottom: 1px solid var(--p-content-border-color);
      background: var(--p-content-background);
      min-height: 3.25rem;
    }
    .group {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-width: 0;
    }
    .menu {
      display: none;
    }
    @media (max-width: 1023px) {
      .menu {
        display: inline-flex;
      }
    }
    @media (max-width: 639px) {
      app-clock,
      .identity__text {
        display: none;
      }
    }
    .identity__name {
      font-size: 0.875rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .identity__meta {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .dot {
      width: 0.625rem;
      height: 0.625rem;
      border-radius: 50%;
      flex: 0 0 auto;
    }
    .dot--ok {
      background: var(--p-green-500);
    }
    .dot--wait {
      background: var(--p-orange-400);
    }
    .dot--off {
      background: var(--p-surface-400);
    }
  `,
  template: `
    <div class="group">
      <p-button
        class="menu"
        icon="pi pi-bars"
        severity="secondary"
        [text]="true"
        ariaLabel="Ouvrir le menu"
        (onClick)="menuToggled.emit()"
      />
      @if (showCompanySwitcher()) {
        <app-company-switcher
          [companies]="companies()"
          [selectedId]="activeCompanyId()"
          (selected)="companySelected.emit($event)"
        />
      } @else if (user()?.company; as company) {
        <p-tag [value]="company.name" severity="info" />
      }
    </div>

    <div class="group">
      <app-clock />
      <span
        class="dot"
        [class]="'dot dot--' + connection().tone"
        role="status"
        [attr.aria-label]="connection().label"
        [pTooltip]="connection().label"
        tooltipPosition="bottom"
      ></span>
      @if (showTickets()) {
        <p-button
          icon="pi pi-bell"
          severity="secondary"
          [text]="true"
          [badge]="newTickets() > 0 ? '' + newTickets() : undefined"
          badgeSeverity="success"
          [ariaLabel]="newTickets() + ' ordres de réparation non pris en charge'"
          [pTooltip]="newTickets() + ' ordres non pris en charge'"
          tooltipPosition="bottom"
          (onClick)="ticketsOpened.emit()"
        />
      }
      <p-button
        [icon]="dark() ? 'pi pi-sun' : 'pi pi-moon'"
        severity="secondary"
        [text]="true"
        [ariaLabel]="dark() ? 'Passer en thème clair' : 'Passer en thème sombre'"
        (onClick)="themeToggled.emit()"
      />
      <div class="identity__text">
        <div class="identity__name">{{ user()?.name }}</div>
        <div class="identity__meta">{{ roleLabel() }}</div>
      </div>
      <p-button
        icon="pi pi-sign-out"
        severity="secondary"
        [text]="true"
        ariaLabel="Se déconnecter"
        (onClick)="logout.emit()"
      />
    </div>
  `,
})
export class Topbar {
  readonly user = input.required<AuthenticatedUser | null>();
  readonly companies = input.required<readonly CompanyRef[]>();
  readonly activeCompanyId = input.required<string | null>();
  readonly showCompanySwitcher = input.required<boolean>();
  readonly realtimeStatus = input<RealtimeStatus>('disconnected');
  readonly dark = input(false);
  readonly showTickets = input(false);
  readonly newTickets = input(0);

  readonly companySelected = output<string | null>();
  readonly logout = output<void>();
  readonly menuToggled = output<void>();
  readonly themeToggled = output<void>();
  readonly ticketsOpened = output<void>();

  protected readonly connection = computed(() => CONNECTION[this.realtimeStatus()]);

  /** Libelle du role dynamique s'il existe, sinon celui du role historique. */
  protected readonly roleLabel = computed(() => {
    const user = this.user();
    if (!user) return '';
    return user.roleName ?? ROLE_LABELS[user.role];
  });
}
