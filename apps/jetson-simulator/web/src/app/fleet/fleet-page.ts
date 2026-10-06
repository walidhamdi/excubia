import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { SimulatorApi, type VirtualJetson, type VirtualSensor, type Band, type ContractThresholds } from '../core/simulator-api';

const ANOMALY_MODES = [
  { value: 'none', label: 'Aucune' },
  // En tête : c'est le seul mode dont le déclenchement est CERTAIN, donc le
  // bon choix par défaut pour une panne programmée qu'on veut voir escalader.
  { value: 'target', label: 'Valeur d’alarme (certaine)' },
  { value: 'spike', label: 'Pic (rare, amplifié)' },
  { value: 'drift', label: 'Dérive (lente)' },
  { value: 'dropout', label: 'Capteur muet' },
];

/**
 * Valeur de panne par défaut, franchement au-delà du seuil d'Excubia — pas
 * dessus.
 *
 * Excubia déclenche à ≥9 A (overcurrent), >0.8 (vibration) et >66 (tour
 * rouge). Viser le seuil exact rendrait le déclenchement dépendant du bruit ;
 * on le dépasse donc largement pour que la panne soit un fait, pas un pari.
 */
const FAULT_TARGETS: Record<string, number> = {
  current: 14,
  vibration: 0.95,
  tower: 90,
  vision: 101,
};

/** Délais proposés — de l'immédiat à l'heure, pour les tests longs. */
const FAULT_DELAYS = [
  { value: 0, label: 'immédiat' },
  { value: 30, label: '30 s' },
  { value: 60, label: '1 min' },
  { value: 300, label: '5 min' },
  { value: 1800, label: '30 min' },
  { value: 3600, label: '60 min' },
];

const FAULT_DURATIONS = [
  { value: 0, label: "jusqu'à réinitialisation" },
  { value: 30, label: '30 s' },
  { value: 60, label: '1 min' },
  { value: 300, label: '5 min' },
  { value: 1800, label: '30 min' },
];

const FAULT_REPEATS = [
  { value: 0, label: 'une seule fois' },
  { value: 120, label: 'toutes les 2 min' },
  { value: 600, label: 'toutes les 10 min' },
  { value: 3600, label: 'toutes les heures' },
];

/** Types réellement consommés par Excubia, plus la saisie libre. */
const SENSOR_TYPES = [
  { value: 'current', label: 'current — courant (rms)' },
  { value: 'vibration', label: 'vibration — score [0,1]' },
  { value: 'tower', label: 'tower — feu tricolore' },
  { value: 'vision', label: 'vision — code erreur OCR' },
  { value: 'temperature', label: 'temperature (générique)' },
  { value: 'pressure', label: 'pressure (générique)' },
];

/**
 * Console de pilotage de la flotte simulée.
 *
 * Un seul écran : la table des boîtiers, leur configuration, leurs capteurs et
 * le journal live. Découper en pages obligerait à naviguer pendant qu'on
 * observe l'effet d'une anomalie — exactement ce qu'on veut éviter.
 */
@Component({
  selector: 'app-fleet-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, TableModule, ButtonModule, DialogModule, InputTextModule,
    InputNumberModule, SelectModule, TagModule, ToggleSwitchModule, TooltipModule,
  ],
  styles: `
    :host { display: block; padding: 1.5rem; max-width: 80rem; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem; }
    h1 { font-size: 1.375rem; font-weight: 700; margin: 0; }
    .subtitle { font-size: 0.8125rem; color: var(--p-text-muted-color); margin-top: .25rem; }
    .actions { display: flex; gap: .5rem; flex-wrap: wrap; }
    code { font-size: .75rem; background: var(--p-content-hover-background); padding: .1rem .4rem; border-radius: 4px; }
    .field { display: flex; flex-direction: column; gap: .375rem; margin-bottom: 1rem; }
    label { font-size: .8125rem; color: var(--p-text-muted-color); }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; }
    .console { margin-top: 2rem; }
    .console__box { background: #0b0f17; border: 1px solid var(--p-content-border-color); border-radius: 8px; padding: .75rem; height: 16rem; overflow-y: auto; font-family: ui-monospace, monospace; font-size: .75rem; }
    .line--info { color: #94a3b8; }
    .line--warn { color: #fbbf24; }
    .line--error { color: #f87171; }
    .sensor-row { display: flex; align-items: center; justify-content: space-between; gap: .75rem; padding: .5rem .75rem; background: var(--p-content-hover-background); border-radius: 6px; margin-bottom: .375rem; }
    .sensor-card { background: var(--p-content-hover-background); border-radius: 6px; padding: .625rem .75rem; margin-bottom: .5rem; display: flex; flex-direction: column; gap: .625rem; }
    .fault-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .5rem; }
    .fault-grid label { font-size: .6875rem; }
    .error-box { background: color-mix(in srgb, red 8%, transparent); border: 1px solid color-mix(in srgb, red 35%, transparent); border-radius: 6px; padding: .625rem .75rem; font-size: .8125rem; margin-bottom: 1rem; }
  `,
  template: `
    <header>
      <div>
        <h1>🛰️ Simulateur de Jetson</h1>
        <div class="subtitle">
          {{ jetsons().length }} boîtier(s) · {{ runningCount() }} en marche —
          Excubia ne peut pas les distinguer d'un vrai appareil
        </div>
      </div>
      <div class="actions">
        <p-button label="Tout démarrer" icon="pi pi-play" severity="secondary" [outlined]="true" (onClick)="startAll()" />
        <p-button label="Tout arrêter" icon="pi pi-stop" severity="secondary" [outlined]="true" (onClick)="stopAll()" />
        <p-button label="Nouveau boîtier" icon="pi pi-plus" (onClick)="openCreate()" />
      </div>
    </header>

    <p-table [value]="jetsons()" dataKey="id" styleClass="p-datatable-sm" [rowHover]="true">
      <ng-template #header>
        <tr>
          <th>Boîtier</th>
          <th>Matricule</th>
          <th>Cible</th>
          <th>Capteurs</th>
          <th>État</th>
          <th style="width: 16rem"></th>
        </tr>
      </ng-template>
      <ng-template #body let-j>
        <tr>
          <td>
            <div style="font-weight:600">{{ j.label }}</div>
            <div style="font-size:.75rem;color:var(--p-text-muted-color)">
              heartbeat toutes les {{ j.heartbeatIntervalMs / 1000 }} s
            </div>
          </td>
          <td>
            @if (j.matricule) {
              <div style="display:flex;align-items:center;gap:.25rem">
                <code>{{ j.matricule }}</code>
                <!-- La même chaîne se colle dans « Déclarer un boîtier » côté
                     Excubia : c'est la clé d'alignement entre les deux. -->
                <p-button icon="pi pi-copy" severity="secondary" [text]="true" size="small"
                          pTooltip="Copier le matricule" (onClick)="copyMatricule(j)" />
              </div>
            } @else {
              <span style="font-size:.75rem;color:var(--p-text-muted-color)">
                attribué à l'enrôlement
              </span>
            }
            @if (j.pairingCode) {
              <!-- Ce qu'un vrai boîtier afficherait : l'admin de l'usine le
                   saisit dans l'onglet Boîtier de la machine pour le lier. -->
              <div style="display:flex;align-items:center;gap:.25rem;margin-top:.25rem">
                <span style="font-size:.75rem;color:var(--p-text-muted-color)">Code d'appairage</span>
                <code style="font-weight:700;letter-spacing:.05em">{{ j.pairingCode }}</code>
                <p-button icon="pi pi-copy" severity="secondary" [text]="true" size="small"
                          pTooltip="Copier le code d'appairage" (onClick)="copyPairingCode(j)" />
              </div>
            } @else if (j.running && j.companyToken) {
              <div style="font-size:.75rem;color:var(--p-text-muted-color);margin-top:.25rem">
                enrôlé par jeton société
              </div>
            }
          </td>
          <td style="font-size:.75rem">
            {{ j.mqttHost }}:{{ j.mqttPort }}<br />
            <span style="color:var(--p-text-muted-color)">{{ j.apiUrl }}</span>
          </td>
          <td>
            {{ j.sensors.length }}
            <!-- Une anomalie armée est une DÉCISION, pas un état de fond : si
                 elle reste active on croit observer un défaut réel alors qu'on
                 observe son propre réglage. Elle doit se voir sans ouvrir la
                 config. -->
            @if (armed(j); as n) {
              <p-tag [value]="n + ' panne' + (n > 1 ? 's' : '') + ' programmée' + (n > 1 ? 's' : '')"
                     severity="warn" styleClass="ml-1" />
            }
          </td>
          <td>
            @if (j.running) {
              <p-tag value="En marche" severity="success" />
            } @else {
              <p-tag value="Arrêté" severity="secondary" />
            }
            @if (j.lastError) {
              <div style="font-size:.6875rem;color:#f87171;margin-top:.25rem">{{ j.lastError }}</div>
            }
          </td>
          <td style="text-align:right">
            @if (j.running) {
              <p-button icon="pi pi-stop" label="Arrêter" severity="warn" [text]="true" size="small" (onClick)="stop(j)" />
            } @else {
              <p-button icon="pi pi-play" label="Démarrer" severity="success" [text]="true" size="small" (onClick)="start(j)" />
            }
            <p-button icon="pi pi-cog" severity="secondary" [text]="true" size="small" (onClick)="openConfig(j)" />
            <p-button icon="pi pi-trash" severity="danger" [text]="true" size="small" (onClick)="remove(j)" />
          </td>
        </tr>
      </ng-template>
      <ng-template #emptymessage>
        <tr><td colspan="6" style="text-align:center;padding:2rem">
          Aucun boîtier simulé. Créez-en un pour le voir apparaître dans Excubia.
        </td></tr>
      </ng-template>
    </p-table>

    <!-- ---------- Console live ---------- -->
    <section class="console">
      <h2 style="font-size:.9375rem;font-weight:700;margin:0 0 .5rem">📟 Console</h2>
      <div class="console__box">
        @for (line of logs(); track $index) {
          <div [class]="'line--' + line.level">
            {{ line.at.slice(11, 19) }} · {{ line.message }}
          </div>
        } @empty {
          <div class="line--info">Aucun message. Démarrez un boîtier.</div>
        }
      </div>
    </section>

    <!-- ---------- Création / édition ---------- -->
    <p-dialog [(visible)]="editorOpen" [modal]="true" [style]="{ width: '34rem' }"
              [header]="draft().id ? 'Configurer le boîtier' : 'Nouveau boîtier virtuel'" [draggable]="false">
      <div class="field">
        <label for="label">Nom</label>
        <input pInputText id="label" [(ngModel)]="draft().label" />
      </div>

      <div class="field">
        <label for="matricule">Matricule (optionnel)</label>
        <input pInputText id="matricule" [(ngModel)]="draft().matricule" placeholder="laisser vide pour qu'Excubia l'attribue" />
        <small style="color:var(--p-text-muted-color);font-size:.75rem">
          Vide = Excubia en génère un au premier enrôlement. Renseignez-le si le boîtier a déjà
          été déclaré côté Excubia par un super-admin.
        </small>
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="host">Broker MQTT</label>
          <input pInputText id="host" [(ngModel)]="draft().mqttHost" />
        </div>
        <div class="field">
          <label for="port">Port</label>
          <p-inputNumber inputId="port" [(ngModel)]="draft().mqttPort" [useGrouping]="false" />
        </div>
      </div>

      <div class="field">
        <label for="api">API Excubia</label>
        <input pInputText id="api" [(ngModel)]="draft().apiUrl" />
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="secret">Secret d'enrôlement</label>
          <input pInputText id="secret" [(ngModel)]="draft().enrollmentSecret" />
        </div>
        <div class="field">
          <label for="hb">Heartbeat (ms)</label>
          <p-inputNumber inputId="hb" [(ngModel)]="draft().heartbeatIntervalMs" [useGrouping]="false" />
        </div>
      </div>

      <div class="field">
        <label for="companyToken">Jeton société (optionnel)</label>
        <input pInputText id="companyToken" [(ngModel)]="draft().companyToken"
               placeholder="laisser vide pour obtenir un code d'appairage" />
        <small style="color:var(--p-text-muted-color);font-size:.75rem">
          Renseigné (Excubia › Boîtiers › Enrôlement automatique) : le boîtier rejoint
          directement la société au démarrage. Vide : il affiche un code d'appairage que
          l'admin saisit dans l'onglet Boîtier d'une machine.
        </small>
      </div>

      @if (draft().id) {
        <div style="display:flex;align-items:center;justify-content:space-between;margin:1.25rem 0 .625rem;gap:.5rem">
          <h3 style="font-size:.875rem;font-weight:700;margin:0">Capteurs</h3>
          @if (armed(draft())) {
            <p-button label="Tout remettre au nominal" icon="pi pi-undo" severity="secondary"
                      [text]="true" size="small" (onClick)="disarmAll(draft())" />
          }
        </div>
        @for (s of draft().sensors; track s.id) {
          <div class="sensor-card">
            <div class="sensor-row" style="margin:0;background:none;padding:0">
              <div>
                <div style="font-size:.8125rem;font-weight:600">
                  {{ s.type }}{{ s.unit ? ' (' + s.unit + ')' : '' }}
                  <!-- État live, calculé par le serveur. -->
                  @if (s.fault?.phase === 'faulted') {
                    <p-tag [value]="'EN PANNE' + countdown(s)" severity="danger" />
                  } @else if (s.fault?.phase === 'pending') {
                    <p-tag [value]="'Panne dans' + countdown(s)" severity="warn" />
                  } @else {
                    <p-tag value="Sain" severity="success" />
                  }
                </div>
                <div style="font-size:.6875rem;color:var(--p-text-muted-color)">
                  {{ s.baselineMin }}–{{ s.baselineMax }} · φ {{ s.phi }} · toutes les {{ s.publishIntervalMs / 1000 }} s
                </div>
              </div>
              <p-button icon="pi pi-trash" severity="danger" [text]="true" size="small" (onClick)="deleteSensor(s)" />
            </div>

            <!-- Légende des bandes (langage non-technique, 🟢🟠🔴 + seuils) -->
            <div style="display:flex;flex-wrap:wrap;gap:.35rem 1rem;font-size:.6875rem;margin:.35rem 0 .15rem">
              @for (b of bandsOf(s.type); track b.range) {
                <span style="display:inline-flex;align-items:center;gap:.3rem">
                  <span [style.background]="bandColor(b.color)" style="width:.6rem;height:.6rem;border-radius:50%;display:inline-block"></span>
                  <span style="color:var(--p-text-muted-color)">{{ b.range }}{{ b.ticket ? ' → ticket ' + b.ticket : '' }}</span>
                </span>
              }
            </div>

            <div class="fault-grid">
              <div class="field" style="margin:0">
                <label>Type de panne</label>
                <p-select [options]="anomalyModes" optionLabel="label" optionValue="value"
                          [ngModel]="s.anomalyMode" (ngModelChange)="setFaultField(s, { anomalyMode: $event })"
                          appendTo="body" />
              </div>
              @if (s.anomalyMode === 'target') {
                <div class="field" style="margin:0">
                  <label>Valeur d’alarme</label>
                  <p-inputNumber [ngModel]="s.faultValue" (ngModelChange)="setFaultField(s, { faultValue: $event })"
                                 [useGrouping]="false" [minFractionDigits]="0" [maxFractionDigits]="2" />
                </div>
              }
              <div class="field" style="margin:0">
                <label>Déclencher après</label>
                <p-select [options]="faultDelays" optionLabel="label" optionValue="value"
                          [ngModel]="s.faultAfterSec" (ngModelChange)="setFaultField(s, { faultAfterSec: $event })"
                          appendTo="body" />
              </div>
              <div class="field" style="margin:0">
                <label>Durée</label>
                <p-select [options]="faultDurations" optionLabel="label" optionValue="value"
                          [ngModel]="s.faultDurationSec ?? 0" (ngModelChange)="setFaultField(s, { faultDurationSec: $event })"
                          appendTo="body" />
              </div>
              <div class="field" style="margin:0">
                <label>Répétition</label>
                <p-select [options]="faultRepeats" optionLabel="label" optionValue="value"
                          [ngModel]="s.faultRepeatSec ?? 0" (ngModelChange)="setFaultField(s, { faultRepeatSec: $event })"
                          appendTo="body" />
              </div>
            </div>

            <!-- Indicateur live : ce que CETTE valeur d'alarme provoquera dans Excubia -->
            @if (s.anomalyMode === 'target') {
              @if (bandFor(s.type, s.faultValue); as band) {
                <div style="margin-top:.5rem;padding:.5rem .625rem;border-radius:.5rem;font-size:.75rem;line-height:1.45"
                     [style.background]="bandColor(band.color) + '22'"
                     [style.border]="'1px solid ' + bandColor(band.color) + '66'">
                  <span [style.color]="bandColor(band.color)" style="font-weight:700">{{ bandBadge(band.level) }}</span>
                  <span style="color:var(--p-text-color)"> — {{ band.label }}</span>
                </div>
              }
            }

            <div style="display:flex;gap:.375rem;flex-wrap:wrap">
              <p-button label="Armer" icon="pi pi-clock" size="small" [outlined]="true"
                        [disabled]="s.anomalyMode === 'none'" (onClick)="armFault(s)" />
              <p-button label="Déclencher maintenant" icon="pi pi-bolt" size="small" severity="danger"
                        [outlined]="true" [disabled]="s.anomalyMode === 'none'" (onClick)="triggerFault(s)" />
              <p-button label="Réinitialiser" icon="pi pi-undo" size="small" severity="secondary"
                        [text]="true" [disabled]="!s.faultArmedAt" (onClick)="resetFault(s)" />
            </div>
          </div>
        } @empty {
          <div style="font-size:.8125rem;color:var(--p-text-muted-color);margin-bottom:.75rem">
            Aucun capteur — le boîtier n'enverra que des heartbeats.
          </div>
        }

        <div style="display:flex;gap:.5rem;align-items:flex-end;margin-top:.75rem">
          <div class="field" style="flex:1;margin:0">
            <label>Ajouter un capteur</label>
            <p-select [options]="sensorTypes" optionLabel="label" optionValue="value"
                      [(ngModel)]="newSensorType" appendTo="body" />
          </div>
          <p-button label="Ajouter" icon="pi pi-plus" severity="secondary" [outlined]="true" (onClick)="addSensor()" />
        </div>
      }

      @if (error()) { <div class="error-box">{{ error() }}</div> }

      <ng-template #footer>
        <p-button label="Fermer" severity="secondary" [outlined]="true" (onClick)="editorOpen.set(false)" />
        <p-button label="Enregistrer" (onClick)="save()" />
      </ng-template>
    </p-dialog>
  `,
})
export class FleetPage implements OnDestroy {
  private readonly api = inject(SimulatorApi);
  private readonly messages = inject(MessageService);

  protected readonly anomalyModes = ANOMALY_MODES;
  protected readonly faultDelays = FAULT_DELAYS;
  protected readonly faultDurations = FAULT_DURATIONS;
  protected readonly faultRepeats = FAULT_REPEATS;
  protected readonly sensorTypes = SENSOR_TYPES;

  protected readonly jetsons = this.api.jetsons;
  protected readonly logs = this.api.logs;
  protected readonly runningCount = computed(() => this.jetsons().filter(j => j.running).length);

  protected readonly editorOpen = signal(false);
  protected readonly draft = signal<Partial<VirtualJetson> & { sensors: VirtualSensor[] }>({ sensors: [] });
  /**
   * Matricule tel qu'a l'ouverture de l'editeur. Le brouillon est un instantane :
   * si le boitier s'enrole pendant que l'editeur est ouvert, Excubia lui
   * attribue un matricule que le brouillon ignore. Renvoyer ce `null` perime a
   * l'enregistrement effacait l'identite — au redemarrage suivant le boitier
   * se presentait comme un appareil neuf, et perdait son appairage.
   */
  private openedMatricule: string | null | undefined;
  protected readonly error = signal('');
  protected newSensorType = 'current';

  // Seuils/bandes servis par l'API du simulateur (source unique, synchro Excubia).
  protected readonly contract = signal<ContractThresholds | null>(null);

  // Rafraîchissement périodique : le journal et l'état des runners vivent côté
  // serveur, un simple poll suffit pour un outil local — un WebSocket serait
  // de l'infrastructure pour rien.
  private readonly poll = setInterval(() => void this.refresh(), 2000);

  constructor() {
    void this.refresh();
    // Charge les bandes/seuils une fois (données quasi statiques).
    void this.api.contractThresholds().then(c => this.contract.set(c)).catch(() => {});
  }

  ngOnDestroy(): void {
    clearInterval(this.poll);
  }

  private async refresh() {
    try {
      await Promise.all([this.api.reload(), this.api.reloadLogs()]);
      // Le boîtier ouvert dans l'éditeur doit refléter ses capteurs à jour —
      // mais SEULEMENT eux. Les capteurs s'éditent par appels API immédiats,
      // les resynchroniser est donc sûr. Les champs texte (matricule, cible,
      // secret…) sont en cours de frappe : les écraser toutes les 2 s rendait
      // impossible de coller un matricule — il « revenait » à la valeur
      // stockée avant qu'on ait pu enregistrer.
      const open = this.draft().id;
      if (open) {
        const fresh = this.jetsons().find(j => j.id === open);
        if (fresh) this.draft.update(d => ({ ...d, sensors: fresh.sensors }));
      }
    } catch {
      // API injoignable : silencieux, le poll réessaiera. Un toast toutes les
      // deux secondes serait inutilisable.
    }
  }

  protected async openCreate() {
    const d = await this.api.defaults();
    this.error.set('');
    this.draft.set({
      label: 'Jetson virtuel', matricule: null, companyToken: null,
      mqttHost: d.mqttHost, mqttPort: d.mqttPort, apiUrl: d.apiUrl,
      enrollmentSecret: d.enrollmentSecret, heartbeatIntervalMs: 2000, sensors: [],
    });
    this.editorOpen.set(true);
  }

  protected openConfig(j: VirtualJetson) {
    this.error.set('');
    this.draft.set({ ...j });
    this.openedMatricule = j.matricule;
    this.editorOpen.set(true);
  }

  // Ces deux helpers servent la table (VirtualJetson complet) ET le brouillon
  // de l'éditeur (partiel) : ils ne demandent donc que les capteurs.
  /**
   * Nombre de capteurs dont une panne est PROGRAMMÉE — en attente ou en cours.
   *
   * Le critère est `faultArmedAt`, pas le type de panne : depuis la
   * planification, un capteur réglé sur « valeur d'alarme » mais non armé
   * émet sa baseline saine. Compter le type configuré signalerait une panne
   * là où il n'y en a aucune. 0 → aucun tag (falsy dans `@if as`).
   */
  protected armed(j: { sensors: VirtualSensor[] }): number {
    return j.sensors.filter(s => s.faultArmedAt != null).length;
  }

  /** Désarme toutes les pannes programmées du boîtier. */
  protected async disarmAll(j: { id?: string; sensors: VirtualSensor[] }) {
    if (!j.id) return;
    const armed = j.sensors.filter(s => s.faultArmedAt != null);
    for (const s of armed) await this.api.resetFault(j.id, s.id);
    await this.refresh();
    this.messages.add({
      severity: 'success', summary: 'Pannes désarmées',
      detail: `${armed.length} capteur(s) remis en nominal`, life: 3000,
    });
  }

  protected async copyPairingCode(j: VirtualJetson) {
    if (!j.pairingCode) return;
    await navigator.clipboard?.writeText(j.pairingCode);
    this.messages.add({ severity: 'info', summary: "Code d'appairage copié", detail: j.pairingCode, life: 2500 });
  }

  protected async copyMatricule(j: VirtualJetson) {
    if (!j.matricule) return;
    await navigator.clipboard?.writeText(j.matricule);
    this.messages.add({ severity: 'info', summary: 'Matricule copié', detail: j.matricule, life: 2500 });
  }

  protected async save() {
    const d = this.draft();
    this.error.set('');
    try {
      if (d.id) {
        // Matricule non modifie dans l'editeur : on ne l'envoie pas (cf. `openedMatricule`).
        const { matricule, ...rest } = d;
        await this.api.update(d.id, matricule === this.openedMatricule ? rest : d);
        this.openedMatricule = matricule;
      }
      else {
        const created = await this.api.create(d);
        this.draft.set({ ...created });
        this.openedMatricule = created.matricule;
      }
      await this.refresh();
      this.messages.add({ severity: 'success', summary: 'Enregistré', detail: d.label ?? '' });
    } catch (e) {
      this.error.set(this.messageOf(e));
    }
  }

  protected async start(j: VirtualJetson) {
    try {
      await this.api.start(j.id);
      this.messages.add({ severity: 'success', summary: 'Démarré', detail: j.label });
    } catch (e) {
      // L'échec le plus fréquent : secret d'enrôlement différent de celui
      // d'Excubia. On le remonte tel quel plutôt qu'un « erreur » générique.
      this.messages.add({ severity: 'error', summary: 'Démarrage refusé', detail: this.messageOf(e), life: 10000 });
    }
    await this.refresh();
  }

  protected async stop(j: VirtualJetson) {
    await this.api.stop(j.id);
    await this.refresh();
  }

  protected async startAll() { await this.api.startAll(); await this.refresh(); }
  protected async stopAll() { await this.api.stopAll(); await this.refresh(); }

  protected async remove(j: VirtualJetson) {
    await this.api.remove(j.id);
    await this.refresh();
  }

  protected async addSensor() {
    const id = this.draft().id;
    if (!id) return;
    // Profils par défaut calés sur les SEUILS d'Excubia, pour qu'un capteur
    // neuf soit NOMINAL. Un défaut qui déclenche d'emblée une alerte critique
    // rendrait l'outil inutilisable : on ne saurait plus distinguer l'anomalie
    // injectée du bruit de fond.
    //
    // current : Excubia classe <5 A « RUNNING », 5–9 « PEAK », ≥9
    // « OVERCURRENT » (surconsommation → ordre CRITICAL). On reste donc sous
    // 5 A, et c'est le mode « spike » qui fait franchir le seuil.
    const presets: Record<string, Partial<VirtualSensor>> = {
      current: { unit: 'A', baselineMin: 2, baselineMax: 4, noise: 0.3, phi: 0.9, anomalyFactor: 3 },
      // vibration : anomalie serveur au-delà de 0.8, avertissement dès 0.5.
      vibration: { unit: 'g', baselineMin: 0.1, baselineMax: 0.3, noise: 0.05, phi: 0.9, anomalyFactor: 4 },
      // tower : ≤33 vert, 34–66 orange, >66 rouge. Nominal = vert.
      tower: { unit: null, baselineMin: 0, baselineMax: 25, noise: 2, phi: 0.9, anomalyFactor: 4 },
      vision: { unit: null, baselineMin: 100, baselineMax: 999, noise: 0, phi: 0, publishIntervalMs: 30000 },
    };
    await this.api.addSensor(id, { type: this.newSensorType, ...(presets[this.newSensorType] ?? {}) });
    await this.refresh();
  }

  /**
   * Écrit un champ de la panne. N'ARME PAS.
   *
   * Configurer et déclencher sont deux gestes distincts : régler « courant à
   * 14 A dans 30 minutes » ne doit pas lancer le compte à rebours à l'instant
   * où l'on choisit la valeur — sinon la moitié du délai serait consommée
   * pendant qu'on finit de remplir le formulaire.
   */
  protected async setFaultField(sensor: VirtualSensor, patch: Partial<VirtualSensor>) {
    // Passer à `target` sans valeur cible n'émettrait rien de franc : on
    // pré-remplit avec un dépassement net du seuil pour ce type de capteur.
    if (patch.anomalyMode === 'target' && sensor.faultValue == null) {
      patch = { ...patch, faultValue: FAULT_TARGETS[sensor.type] ?? sensor.baselineMax * 3 };
    }
    await this.api.updateSensor(sensor.jetsonId, sensor.id, patch);
    await this.refresh();
  }

  protected async armFault(sensor: VirtualSensor) {
    await this.api.armFault(sensor.jetsonId, sensor.id);
    await this.refresh();
    const delay = sensor.faultAfterSec ? `dans ${this.humanDelay(sensor.faultAfterSec)}` : 'immédiatement';
    this.messages.add({ severity: 'warn', summary: 'Panne armée', detail: `${sensor.type} — ${delay}`, life: 4000 });
  }

  protected async triggerFault(sensor: VirtualSensor) {
    await this.api.triggerFault(sensor.jetsonId, sensor.id);
    await this.refresh();
    this.messages.add({ severity: 'error', summary: 'Panne déclenchée', detail: sensor.type, life: 4000 });
  }

  protected async resetFault(sensor: VirtualSensor) {
    await this.api.resetFault(sensor.jetsonId, sensor.id);
    await this.refresh();
    this.messages.add({ severity: 'success', summary: 'Retour au sain', detail: sensor.type, life: 3000 });
  }

  /** Compte à rebours affiché dans le tag. Vide quand la phase n'a pas de fin. */
  protected countdown(sensor: VirtualSensor): string {
    const left = sensor.fault?.secondsLeft;
    return left == null ? '' : ` ${this.humanDelay(left)}`;
  }

  private humanDelay(seconds: number): string {
    if (seconds < 60) return `${seconds} s`;
    const min = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return rest ? `${min} min ${rest} s` : `${min} min`;
  }

  // ---- Indicateur non-technique : que provoquera cette valeur dans Excubia ? ----
  // MIROIR EXACT des comparaisons d'Excubia, mais avec les SEUILS servis par
  // l'API (aucun nombre en dur ici).

  /** Bande dans laquelle tombe `value` pour ce type de capteur (ou null si non chargé). */
  protected bandFor(type: string, value: number | null): Band | null {
    const c = this.contract();
    if (!c) return null;
    const spec = c.sensors[type];
    if (!spec) return null;
    if (spec.never)
      return { level: 'safe', color: 'green', range: 'toute valeur', ticket: null,
        label: "Cette valeur ne déclenche jamais d'alerte." };
    if (spec.always) return spec.always;
    if (value == null) return null;
    const t = c.thresholds;
    if (type === 'current')
      return value < t.current.runningBelow ? spec.bands[0] : value < t.current.peakBelow ? spec.bands[1] : spec.bands[2];
    if (type === 'vibration')
      return value > t.vibration.anomalyAbove ? spec.bands[2] : value > t.vibration.warningAbove ? spec.bands[1] : spec.bands[0];
    if (type === 'tower')
      return value <= t.tower.greenMax ? spec.bands[0] : value <= t.tower.orangeMax ? spec.bands[1] : spec.bands[2];
    return spec.bands[0] ?? null;
  }

  /** Bandes à afficher dans la légende du capteur. */
  protected bandsOf(type: string): Band[] {
    const spec = this.contract()?.sensors[type];
    if (!spec) return [];
    if (spec.always) return [spec.always];
    if (spec.never)
      return [{ level: 'safe', color: 'green', range: 'toute valeur', ticket: null, label: 'Aucune alerte' }];
    return spec.bands;
  }

  protected bandColor(color: string): string {
    return color === 'red' ? '#ef4444' : color === 'amber' ? '#f59e0b' : '#22c55e';
  }

  protected bandBadge(level: string): string {
    return level === 'trigger' ? '🔴 Déclenche' : level === 'intermediate' ? '🟠 Intermédiaire' : '🟢 Sûr';
  }

  protected async deleteSensor(sensor: VirtualSensor) {
    await this.api.removeSensor(sensor.jetsonId, sensor.id);
    await this.refresh();
  }

  private messageOf(e: unknown): string {
    const err = e as { error?: { message?: string }; message?: string };
    return err?.error?.message ?? err?.message ?? 'Erreur inconnue';
  }
}
