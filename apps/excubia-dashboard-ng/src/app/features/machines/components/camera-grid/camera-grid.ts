import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { TagModule } from 'primeng/tag';
import type { JetsonCamera } from '@domain/machines/machine-detail.model';
import { EmptyState } from '@shared/ui/state-views';

const ROLE_LABELS: Readonly<Record<string, string>> = {
  screen: 'Écran IHM',
  thermal: 'Thermique',
  inside: 'Intérieur machine',
  global: 'Vue globale',
  unknown: 'Non assignée',
};

/**
 * Flux cameras MJPEG servis par le boitier — presentationnel.
 *
 * Un flux MJPEG ne s'arrete jamais : tant que l'`<img>` a une source, le
 * navigateur telecharge. La source n'est donc posee que si la grille est a
 * l'ecran ET l'onglet visible ; sinon elle est retiree, ce qui ferme la
 * connexion.
 */
@Component({
  selector: 'app-camera-grid',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TagModule, EmptyState],
  styles: `
    :host {
      display: block;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
      gap: 0.75rem;
    }
    figure {
      position: relative;
      margin: 0;
      aspect-ratio: 16 / 9;
      background: var(--p-surface-900);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      overflow: hidden;
    }
    img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    figcaption {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      padding: 0.25rem 0.5rem;
      font-size: 0.75rem;
      color: var(--p-surface-0);
      background: color-mix(in srgb, var(--p-surface-950) 70%, transparent);
    }
    .offline {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      font-size: 0.75rem;
      color: var(--p-surface-400);
    }
  `,
  template: `
    @if (cameras().length === 0) {
      <app-empty-state
        icon="pi pi-video"
        [message]="
          failed()
            ? 'Boîtier injoignable : liste des caméras indisponible.'
            : 'Aucune caméra déclarée par le boîtier.'
        "
      />
    } @else {
      <div class="grid">
        @for (camera of view(); track camera.id) {
          <figure>
            @if (camera.src) {
              <img [src]="camera.src" [alt]="camera.label" loading="lazy" />
            } @else {
              <div class="offline">{{ camera.streamUrl ? 'Flux en pause' : 'Hors ligne' }}</div>
            }
            <figcaption>
              <span>{{ camera.label }} · {{ camera.roleLabel }}</span>
              <p-tag [value]="camera.statusLabel" [severity]="camera.severity" />
            </figcaption>
          </figure>
        }
      </div>
    }
  `,
})
export class CameraGrid {
  readonly cameras = input.required<readonly JetsonCamera[]>();
  readonly failed = input(false);

  private readonly onScreen = signal(false);
  private readonly pageVisible = signal(!document.hidden);
  private readonly streaming = computed(() => this.onScreen() && this.pageVisible());

  protected readonly view = computed(() => {
    const streaming = this.streaming();
    return this.cameras().map((camera) => ({
      ...camera,
      src: streaming ? camera.streamUrl : null,
      roleLabel: ROLE_LABELS[camera.role] ?? camera.role,
      statusLabel:
        camera.status === 'detected'
          ? 'Direct'
          : camera.status === 'simulated'
            ? 'Simulée'
            : 'Hors ligne',
      severity: (camera.status === 'detected'
        ? 'success'
        : camera.status === 'simulated'
          ? 'warn'
          : 'danger') as 'success' | 'warn' | 'danger',
    }));
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const destroyRef = inject(DestroyRef);

    const onVisibility = () => this.pageVisible.set(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', onVisibility));

    afterNextRender(() => {
      const observer = new IntersectionObserver(([entry]) =>
        this.onScreen.set(entry?.isIntersecting ?? false),
      );
      observer.observe(host.nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
