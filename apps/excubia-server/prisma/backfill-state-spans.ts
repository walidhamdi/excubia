/**
 * Reconstitue l'histoire des états à partir de la télémétrie déjà en base.
 *
 *     npx ts-node prisma/backfill-state-spans.ts [--apply] [--from ISO] [--to ISO]
 *
 * Sans `--apply`, le script CALCULE et AFFICHE sans rien écrire. C'est le mode
 * par défaut, délibérément : un script qui reconstruit des dizaines de milliers
 * de lignes doit pouvoir être jugé avant d'écrire.
 *
 * ═══ UN SCRIPT, PAS UNE MIGRATION ═══
 *
 * Une migration qui calcule des lignes dérivées ne se rejoue pas et ne se
 * corrige pas : elle est marquée appliquée, et le jour où l'on découvre que la
 * dérivation était fausse, il n'existe aucun chemin propre pour la refaire.
 * Ici l'idempotence est explicite — on supprime les lignes `backfill:%` et on
 * recommence.
 *
 * ═══ CE QUI EST RÉCUPÉRABLE, ET CE QUI NE L'EST PAS ═══
 *
 * RÉCUPÉRABLE, parce que la trace existe :
 *   · `TELEMETRY_LOSS` — un trou entre deux relevés plus long que le seuil de
 *     présence est la preuve directe que le boîtier s'est tu. Le trou se mesure
 *     sur l'horloge du CAPTEUR, pas sur celle de l'ingestion — voir
 *     `instantOf`, qui est la correction la plus importante de ce script.
 *   · `ERROR` — en rejouant `FaultEpisodeRegistry` sur le flux CURRENT.
 *     187 relevés `OVERCURRENT` donnent 7 épisodes de 48 à 54 s.
 *   · `RUNNING` — par complément, dans les fenêtres observées.
 *
 * NON RÉCUPÉRABLE, et surtout pas à inventer :
 *   · TOUT MOTIF, pour toute période. `PlannedStop` est vide ; l'historique de
 *     sommeil est détruit par `wake()`, qui met `sleepReason` et
 *     `sleepStartedAt` à null ; et personne ne peut se rappeler aujourd'hui
 *     pourquoi une machine s'est arrêtée il y a un mois. Toute période
 *     reconstituée porte donc `reasonSource = UNRESOLVED` — qui est une
 *     RÉPONSE (« on a cherché, on ne sait pas »), distincte d'un `null` qui
 *     signifierait « on n'a pas encore cherché ».
 *   · LE MOTIF d'un `IDLE`. La CATÉGORIE, elle, est bien reconstituable : tout
 *     relevé qui n'est pas `RUNNING` y tombe par le repli de `resolve()`, donc
 *     un `OFF` produit `IDLE` avec `rawStatus = OFF`. Une version précédente de
 *     ce commentaire affirmait le contraire — elle n'avait considéré que
 *     `STANDBY`/`ORANGE`/`RED` et manqué le repli.
 *
 * ═══ POURQUOI IL RÉUTILISE LES DEUX REGISTRES ═══
 *
 * `MachineStateRegistry` et `FaultEpisodeRegistry` sont des classes PURES. Le
 * script les instancie et leur passe les relevés dans l'ordre, exactement comme
 * le fait le chemin vivant. C'est ce qui garantit qu'une période reconstituée
 * et une période enregistrée en direct sortent de la MÊME définition — une
 * réimplémentation « équivalente » aurait divergé au premier cas limite.
 */

import { PrismaClient } from '@prisma/client';

import { LIVENESS_MAX_THRESHOLD_MS } from '../src/common/liveness-registry';
import { FaultEpisodeRegistry } from '../src/mqtt-gateway/fault-episode-registry';
import { machineStatusFor } from '../src/mqtt-gateway/machine-status-map';
import { MachineStateRegistry } from '../src/machine-state/machine-state-registry';

const prisma = new PrismaClient();

const OPENED_BY = 'backfill:v1';

/**
 * Les capteurs qui alimentent le statut machine.
 *
 * `VIBRATION` en est ABSENT, et ce n'est pas un oubli : `handleVibrationEvent`
 * ne touche pas `Machine.status`. L'inclure ici ferait diverger la
 * reconstitution du chemin vivant dès le premier relevé.
 */
const STATUS_SENSORS = ['CURRENT', 'TOWER', 'VISION', 'FUSION'] as const;

interface Reading {
  machineId: string;
  sensorType: string;
  state: string;
  at: number;
}

interface Span {
  machineId: string;
  companyId: string;
  category: string;
  rawStatus: string;
  startedAt: Date;
  endedAt: Date;
  durationSec: number;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const hours = (sec: number) => (sec / 3600).toFixed(1);

async function main(): Promise<number> {
  const apply = process.argv.includes('--apply');
  const fromArg = argValue('--from');
  const toArg = argValue('--to');

  const machines = await prisma.machine.findMany({ select: { id: true, name: true, companyId: true } });
  const byId = new Map(machines.map((m) => [m.id, m]));

  // Les bornes sont VALIDÉES avant la lecture. Une date illisible donnait un
  // `Invalid Date` qui n'explosait qu'au fond de Prisma, sur un message qui ne
  // nommait pas le drapeau fautif.
  const fromMs = parseBound('--from', fromArg);
  const toMs = parseBound('--to', toArg);

  // PAS DE FILTRE DE DATE DANS LA REQUÊTE. Le bornage porte sur l'horloge du
  // capteur (voir `instantOf`), que Postgres ne peut pas trier ici : elle vit
  // dans `data`. On lit large et on borne en mémoire.
  const readings = await prisma.event.findMany({
    where: { sensorType: { in: STATUS_SENSORS as unknown as any[] } },
    select: { machineId: true, sensorType: true, state: true, createdAt: true, data: true },
  });

  let fromSensorClock = 0;
  const perMachine = new Map<string, Reading[]>();
  for (const r of readings) {
    const at = instantOf(r);
    if (at !== r.createdAt.getTime()) fromSensorClock += 1;
    if (fromMs !== undefined && at < fromMs) continue;
    if (toMs !== undefined && at > toMs) continue;
    const list = perMachine.get(r.machineId) ?? [];
    list.push({
      machineId: r.machineId,
      sensorType: r.sensorType as string,
      state: r.state,
      at,
    });
    perMachine.set(r.machineId, list);
  }

  // Le tri se fait ICI, sur l'horloge retenue. Trier en SQL sur `createdAt`
  // donnerait un ordre différent dès que la télémétrie a été rejouée, et les
  // registres, qui sont des automates séquentiels, en sortiraient faux.
  for (const list of perMachine.values()) list.sort((a, b) => a.at - b.at);

  const kept = [...perMachine.values()].reduce((n, l) => n + l.length, 0);
  console.log(`${readings.length} relevé(s) de statut lus, ${machines.length} machine(s)`);
  console.log(
    `${fromSensorClock} relevé(s) daté(s) par le capteur, ` +
      `${readings.length - fromSensorClock} par l'ingestion`,
  );
  if (kept !== readings.length) console.log(`${kept} relevé(s) retenu(s) après bornage`);
  const window = [...perMachine.values()].flat();
  if (window.length > 0) {
    const lo = Math.min(...window.map((r) => r.at));
    const hi = Math.max(...window.map((r) => r.at));
    console.log(`fenêtre rejouée : ${iso(lo)} → ${iso(hi)}`);
  }
  console.log('');
  if (kept === 0) return 0;

  const spans: Span[] = [];
  for (const [machineId, stream] of perMachine) {
    const machine = byId.get(machineId);
    if (machine === undefined) continue;
    spans.push(...replay(machineId, machine.companyId, stream));
  }

  report(spans, byId);

  if (!apply) {
    console.log('\nMode SIMULATION — aucune écriture. Relancer avec --apply pour écrire.');
    return 0;
  }
  return write(spans);
}

/**
 * Rejoue un flux de relevés à travers les deux registres.
 *
 * L'ordre des opérations reproduit celui de la passerelle : le statut d'abord,
 * l'épisode ensuite — donc `anyFaulted` reflète le relevé PRÉCÉDENT, avec le
 * même décalage d'une trame que le chemin vivant. Reproduire le décalage plutôt
 * que le corriger est ce qui rend les deux populations comparables.
 */
function replay(machineId: string, companyId: string, stream: Reading[]): Span[] {
  const state = new MachineStateRegistry();
  const episodes = new FaultEpisodeRegistry();
  const out: Span[] = [];
  let lastAt = stream[0].at;

  const push = (t: ReturnType<MachineStateRegistry['observe']>) => {
    if (t.kind !== 'changed' || t.closed === null) return;
    const startedAt = new Date(t.closed.startedAt);
    const endedAt = new Date(t.opened.startedAt);
    const durationSec = Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));
    if (durationSec === 0) return;
    out.push({
      machineId,
      companyId,
      category: t.closed.category,
      rawStatus: t.closed.rawStatus,
      startedAt,
      endedAt,
      durationSec,
    });
  };

  for (const r of stream) {
    // TROU DE TÉLÉMÉTRIE. Déclaré au moment où le chemin vivant l'aurait
    // remarqué — dernier relevé + seuil — et non à l'instant du dernier relevé.
    // Les deux se défendent, mais une seule est comparable au direct : les
    // premières `LIVENESS_MAX_THRESHOLD_MS` d'une coupure sont attribuées à
    // l'état précédent, des deux côtés.
    const gap = r.at - lastAt;
    if (gap > LIVENESS_MAX_THRESHOLD_MS) {
      push(state.observe(machineId, 'LIVENESS', { active: true }, lastAt + LIVENESS_MAX_THRESHOLD_MS));
    }
    lastAt = r.at;

    // AVANT la résolution, comme dans la passerelle depuis le lot « statut
    // temps réel » : `episodes.observe` précède désormais
    // `updateMachineStatus`, donc `anyFaulted` reflète la trame COURANTE.
    // Cette ligne doit bouger avec elle, sinon la reconstruction et le direct
    // décrivent deux systèmes différents — et c'est la reconstruction qui sert
    // d'oracle.
    if (r.sensorType === 'CURRENT') {
      episodes.observe(machineId, 'CURRENT', r.state === 'OVERCURRENT', r.at);
    }

    const faulted = episodes.anyFaulted(machineId);
    const { status } = machineStatusFor(r.state);
    push(
      state.observeAll(
        machineId,
        [
          ['SENSOR', { status }],
          ['FAULT', { active: faulted }],
        ],
        r.at,
      ),
    );
  }

  // La dernière période reste OUVERTE dans le registre. On ne l'écrit pas : sa
  // fin est inconnue, et lui en inventer une fabriquerait de la donnée.
  return out;
}

function report(spans: Span[], byId: Map<string, { name: string }>): void {
  const byCategory = new Map<string, { sec: number; n: number }>();
  for (const s of spans) {
    const e = byCategory.get(s.category) ?? { sec: 0, n: 0 };
    e.sec += s.durationSec;
    e.n += 1;
    byCategory.set(s.category, e);
  }

  console.log('  catégorie          périodes      heures');
  for (const [category, e] of [...byCategory].sort((a, b) => b[1].sec - a[1].sec)) {
    console.log(`  ${category.padEnd(18)}${String(e.n).padStart(8)}${hours(e.sec).padStart(12)}`);
  }

  const perMachine = new Map<string, number>();
  for (const s of spans) perMachine.set(s.machineId, (perMachine.get(s.machineId) ?? 0) + 1);
  console.log('\n  par machine :');
  for (const [id, n] of perMachine) {
    console.log(`    ${(byId.get(id)?.name ?? id).padEnd(14)}${String(n).padStart(6)} période(s)`);
  }

  // LES ÉPISODES DE PANNE, EN DÉTAIL — l'oracle de la reconstitution.
  //
  // LA PÉRIODE EST PLUS LONGUE QUE L'ÉPISODE D'UNE TRAME, et c'est attendu, pas
  // un défaut. La passerelle appelle `updateMachineStatus` AVANT
  // `episodes.observe`, donc `anyFaulted` reflète toujours la trame précédente :
  //
  //   · la période ERROR s'ouvre une trame APRÈS le premier relevé fautif ;
  //   · elle se ferme deux trames APRÈS le dernier — l'épisode ne se referme
  //     qu'au relevé suivant, et l'état ne le voit qu'au relevé d'après.
  //
  // Net : période ≈ épisode + 1 trame. Le script REPRODUIT ce décalage au lieu
  // de le corriger, parce que c'est ce qui rend une période reconstituée
  // comparable à une période enregistrée en direct. Corriger ici et pas là
  // ferait deux populations qu'on ne pourrait plus additionner.
  //
  // L'ORACLE N'EST PAS ÉCRIT EN DUR. Une version précédente attendait
  // « 7 épisodes de 48 à 54 s », mesurés sur un jeu de données qui n'est plus
  // en base : le contrôle annonçait donc un écart à chaque exécution, et un
  // contrôle qui échoue toujours ne se lit plus. La vérification indépendante
  // se fait en SQL, sur les relevés eux-mêmes :
  //
  //   WITH e AS (SELECT to_timestamp((data->>'timestamp')::bigint) t, state
  //              FROM "Event" WHERE "machineId" = '<id>'),
  //        m AS (SELECT t, state, CASE WHEN state IS DISTINCT FROM
  //                lag(state) OVER (ORDER BY t) THEN 1 ELSE 0 END s FROM e),
  //        g AS (SELECT t, state, sum(s) OVER (ORDER BY t) grp FROM m)
  //   SELECT count(*), min(t), max(t) FROM g
  //   WHERE state = 'OVERCURRENT' GROUP BY grp;
  //
  // Chaque groupe doit correspondre à une période ERROR ci-dessous, une trame
  // plus longue. Un ÉCART se juge sur ce compte-là, pas sur une constante.
  const errors = spans.filter((s) => s.category === 'ERROR');
  if (errors.length > 0) {
    const min = Math.min(...errors.map((e) => e.durationSec));
    const max = Math.max(...errors.map((e) => e.durationSec));
    console.log(
      `\n  épisodes ERROR : ${errors.length} de ${min} à ${max} s` +
        `\n  détail : ${errors.map((e) => `${e.durationSec}s`).join(' · ')}` +
        `\n  à comparer au décompte SQL des groupes OVERCURRENT ` +
        `(attendu : autant de groupes, chacun ~1 trame plus court)`,
    );
  }

  const longest = [...spans].sort((a, b) => b.durationSec - a.durationSec).slice(0, 3);
  if (longest.length > 0) {
    console.log('\n  les plus longues :');
    for (const s of longest) {
      console.log(
        `    ${s.category.padEnd(16)}${hours(s.durationSec).padStart(7)} h   ` +
          `${iso(s.startedAt.getTime())} → ${iso(s.endedAt.getTime())}   ${byId.get(s.machineId)?.name}`,
      );
    }
  }
}

async function write(spans: Span[]): Promise<number> {
  // ═══ LA GARDE QUI DÉCIDE SI L'ÉCRITURE EST LÉGITIME ═══
  //
  // Les deux populations ne doivent JAMAIS se chevaucher : le direct écrit avec
  // l'horloge de Node, la reconstitution avec celle du capteur, et un
  // recouvrement compterait le même temps deux fois — avec deux horloges
  // différentes, donc sans même que les doublons soient identiques.
  //
  // ELLE PASSE AVANT LA SUPPRESSION, et l'ordre inverse était un piège : un
  // `--apply` refusé avait déjà effacé la reconstitution précédente avant de
  // rendre 1, laissant la base avec MOINS de données qu'avant l'appel.
  //
  // Le `_min` EXCLUT les lignes `backfill:` — sans quoi, la garde passée devant
  // la suppression, la reconstitution précédente se bloquerait elle-même et le
  // script ne serait plus rejouable.
  const live = await prisma.machineStateSpan.aggregate({
    _min: { startedAt: true },
    where: { NOT: { openedBy: { startsWith: 'backfill:' } } },
  });
  const liveStart = live._min.startedAt;
  const latest = spans.reduce((max, s) => Math.max(max, s.endedAt.getTime()), 0);

  if (liveStart !== null && latest > liveStart.getTime()) {
    console.error(
      `\nARRÊT : la reconstitution va jusqu'à ${iso(latest)} alors que\n` +
        `l'enregistrement en direct commence à ${iso(liveStart.getTime())}.\n` +
        `Les deux se chevaucheraient et le temps serait compté deux fois.\n` +
        `Soit borner la reconstitution avec --to, soit retirer les périodes\n` +
        `écrites en direct sur cette fenêtre — rien n'a été modifié.`,
    );
    return 1;
  }

  // Idempotence : on efface CE QU'ON A ÉCRIT, jamais ce que le direct a écrit.
  // Le préfixe `backfill:` est ce qui rend les deux populations séparables.
  const { count: removed } = await prisma.machineStateSpan.deleteMany({
    where: { openedBy: { startsWith: 'backfill:' } },
  });
  console.log(`\n${removed} période(s) reconstituée(s) précédemment supprimée(s)`);

  const created = await prisma.machineStateSpan.createMany({
    data: spans.map((s) => ({
      machineId: s.machineId,
      companyId: s.companyId,
      category: s.category as any,
      rawStatus: s.rawStatus as any,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      durationSec: s.durationSec,
      // AUCUN motif n'est reconstituable. `UNRESOLVED` dit « on a cherché, on
      // ne sait pas » — ce qui n'est pas la même information qu'un `null`,
      // lequel signifierait « on n'a pas encore cherché » et ferait poser la
      // question au technicien un mois après les faits.
      reasonSource: 'UNRESOLVED',
      openedBy: OPENED_BY,
    })),
    skipDuplicates: true,
  });

  console.log(`${created.count} période(s) écrite(s), toutes en reasonSource=UNRESOLVED`);
  return 0;
}

/**
 * L'INSTANT D'UN RELEVÉ — celui du capteur, pas celui de l'écriture en base.
 *
 * `createdAt` date l'INGESTION. Tant que la télémétrie arrive en direct, les
 * deux se confondent à la latence près et le choix n'a pas d'importance. Dès
 * qu'elle est REJOUÉE — banc de démonstration, réimport d'un fichier, rattrapage
 * après une coupure — des heures de mesures entrent en quelques secondes. Rejouer
 * sur `createdAt` écrase alors toutes les durées à zéro, `replay` les jette
 * (`durationSec === 0`), et il ne reste qu'un unique trou de télémétrie entre
 * les rafales : la reconstitution ne dit plus rien de ce qui s'est passé.
 *
 * La charge utile porte l'heure du capteur dans `data.timestamp`. C'est elle qui
 * dit QUAND la machine était dans cet état ; `createdAt` ne dit que quand on l'a
 * apprise.
 *
 * Repli sur `createdAt` si la trame n'en porte pas : une horloge approximative
 * vaut mieux que pas d'horloge. Le mélange des deux dans un même flux est
 * possible et légitime, donc ANNONCÉ — `main` affiche la répartition.
 */
function instantOf(r: { data: unknown; createdAt: Date }): number {
  const t = (r.data as { timestamp?: unknown } | null)?.timestamp;
  if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) return r.createdAt.getTime();
  // Secondes ou millisecondes ? 1e11 s tombe en l'an 5138 et 1e11 ms en 1973 :
  // aucune donnée réelle ne vit près de la frontière, elle sépare donc sans risque.
  return t > 1e11 ? t : t * 1000;
}

function parseBound(flag: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) throw new Error(`${flag} : date illisible « ${value} » (ISO 8601 attendu)`);
  return ms;
}

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

main()
  .then(async (code) => {
    await prisma.$disconnect();
    process.exit(code);
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
