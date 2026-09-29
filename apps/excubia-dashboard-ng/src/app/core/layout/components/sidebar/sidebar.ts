import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { BadgeModule } from 'primeng/badge';

export interface NavigationItem {
  readonly label: string;
  readonly icon: string;
  readonly path: string;
  readonly group: string;
  /** Cle d'un compteur fourni par le conteneur (ex. `validations`). */
  readonly badge?: string;
}

/**
 * Navigation laterale — presentationnel.
 *
 * Il ne DECIDE pas quels liens afficher : il affiche ceux qu'on lui donne. Le
 * filtrage par permission appartient au conteneur, ce qui evite de dupliquer la
 * regle d'autorisation dans un composant de presentation.
 */
@Component({
  selector: 'app-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, BadgeModule],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      width: var(--app-shell-sidebar-width);
      height: 100%;
      flex: 0 0 auto;
      border-right: 1px solid var(--p-content-border-color);
      background: var(--p-content-background);
      overflow-y: auto;
    }
    .brand {
      padding: 1rem;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .brand__name {
      font-weight: 700;
      letter-spacing: 0.18em;
      color: var(--p-primary-color);
    }
    .brand__tagline {
      font-size: 0.625rem;
      letter-spacing: 0.14em;
      color: var(--p-text-muted-color);
      margin-top: 0.25rem;
    }
    nav {
      padding: 0.5rem;
    }
    h2 {
      font-size: 0.6875rem;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--p-text-muted-color);
      margin: 0.75rem 0.75rem 0.25rem;
      font-weight: 600;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    a {
      display: flex;
      align-items: center;
      gap: 0.625rem;
      padding: 0.5rem 0.75rem;
      border-radius: var(--p-border-radius-md);
      color: var(--p-text-muted-color);
      text-decoration: none;
      font-size: 0.875rem;
    }
    a:hover {
      background: var(--p-content-hover-background);
      color: var(--p-text-color);
    }
    a:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    a.is-active {
      background: var(--p-highlight-background);
      color: var(--p-highlight-color);
      font-weight: 600;
    }
    .label {
      flex: 1 1 auto;
    }
  `,
  template: `
    <div class="brand">
      <div class="brand__name">EXCUBIA</div>
      <div class="brand__tagline">FACTORY AI SUPERVISOR</div>
    </div>
    <nav aria-label="Navigation principale">
      @for (group of groups(); track group.name) {
        <h2>{{ group.name }}</h2>
        <ul>
          @for (item of group.items; track item.path) {
            <li>
              <a
                [routerLink]="item.path"
                routerLinkActive="is-active"
                ariaCurrentWhenActive="page"
                (click)="navigated.emit()"
              >
                <i [class]="item.icon" aria-hidden="true"></i>
                <span class="label">{{ item.label }}</span>
                @if (item.badge && (badges()[item.badge] ?? 0) > 0) {
                  <p-badge [value]="badges()[item.badge]" severity="danger" />
                }
              </a>
            </li>
          }
        </ul>
      }
    </nav>
  `,
})
export class Sidebar {
  readonly items = input.required<readonly NavigationItem[]>();
  readonly badges = input<Readonly<Record<string, number>>>({});
  /** Un lien a ete suivi — le shell ferme le tiroir mobile. */
  readonly navigated = output<void>();

  protected readonly groups = computed(() => {
    const groups: { name: string; items: NavigationItem[] }[] = [];
    for (const item of this.items()) {
      let group = groups.find((g) => g.name === item.group);
      if (!group) groups.push((group = { name: item.group, items: [] }));
      group.items.push(item);
    }
    return groups;
  });
}
