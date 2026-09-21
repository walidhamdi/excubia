# Documentation Excubia

**Convention (2026-08-01) : chaque lot de changements met ce dossier à jour** —
au même titre que les tests. Un lot n'est pas terminé tant que `/docs` ne
reflète pas ce qu'il a changé.

Les décisions qui *changent* sont consignées avec leur **raison** : sans elle,
la décision suivante refait le même détour.

## Référence courante — comment le système se comporte aujourd'hui

| Document | Contenu |
|---|---|
| [multi-tenant.md](multi-tenant.md) | Isolation par société : quel modèle est scopé, comment, et ce qui ne l'est pas |
| [knowledge-base.md](knowledge-base.md) | Base de connaissances : modèle, cycle de vie d'une fiche, scoping |
| [grouped-repair-orders.md](grouped-repair-orders.md) | Vue groupée par machine : règle de fer, MAX() sur enum, $queryRaw et isolation tenant |
| [validation-requests.md](validation-requests.md) | Étiquetage : routage par assignation, file persistée, **deux protocoles (file v1 / intervention v2)**, traçabilité de l'étiquette |
| [rbac.md](rbac.md) | Rôles & permissions : catalogue, rôles système, garde-fous anti-escalade/anti-lockout, interface |
| [securite.md](securite.md) | Authentification : access/refresh, rotation et détection de vol, verrouillage, en-têtes, CORS, validation, WS |
| [liveness.md](liveness.md) | Présence des boîtiers et état machine : seuil adaptatif, balayage unique |
| [escalation-slices.md](escalation-slices.md) | Escalade : règles par machine, livraison réelle des notifications, historique de pannes |
| [escalation.md](escalation.md) | Règles d'escalade : niveaux, affichage en échelle, **matching à 8 paliers dont la machine**, couverture |
| [sensors-and-faults.md](sensors-and-faults.md) | Seuils capteurs, épisodes de panne, **les trois verrous** qui bloquent la création d'ordre |
| [machine-downtime.md](machine-downtime.md) | Temps d'arrêt : périodes d'état, précédence des motifs, question au technicien, reconstitution |
| [domain-map.md](domain-map.md) | Carte du domaine — 25 domaines, dépendances, propriété |
| [engineering-rules.md](engineering-rules.md) | Règles d'ingénierie du projet |

## Exploitation

| Document | Contenu |
|---|---|
| [runbooks/demo.md](runbooks/demo.md) | La démonstration : le parcours, les comptes réels, et le diagnostic quand rien ne se passe — classé par fréquence |

## Historique — instantanés datés, non maintenus

Ces documents décrivent l'état du projet **à leur date**. Ils ne sont pas mis à
jour ; ils servent de trace.

- [audit-2026-05-20.md](audit-2026-05-20.md)
- [repository-map-2026-05-20.md](repository-map-2026-05-20.md)
- [PROD_AUDIT_2026-05-12.md](PROD_AUDIT_2026-05-12.md)
- [PROJECT_ANALYSIS_2026-05-12.md](PROJECT_ANALYSIS_2026-05-12.md)
- [refactor-roadmap.md](refactor-roadmap.md)
- [repository-separation-plan.md](repository-separation-plan.md)

## Ailleurs dans le dépôt

- `apps/jetson-simulator/README.md` — le simulateur de boîtiers
- [`apps/jetson-simulator/docs/signal-model.md`](../apps/jetson-simulator/docs/signal-model.md)
  — modèle de signal AR(1), composition des pannes, vérité terrain
  `FaultInjectionEpisode`
- [`datasets/v1/README.md`](../datasets/v1/README.md) — jeu de données Isolation
  Forest v1 : sources, requêtes, fenêtrage, features, split
- `apps/excubia-server/RUN.md` — démarrage du serveur
- `apps/excubia-dashboard-ng/ARCHITECTURE.md` — la refonte Angular

## Modèle & données

| Document | Contenu |
|---|---|
| [ml-accuracy-report-v3-2026-09-20.md](ml-accuracy-report-v3-2026-09-20.md) | `v3-current-1m` : pourquoi aucun taux d'exactitude n'y figure, et ce qui le remplace |
| [ml-readiness-review-2026-08-04.md](ml-readiness-review-2026-08-04.md) | Le schéma peut-il nourrir un détecteur ? Instantané daté — **voir son addendum** |
| [sensor-data-provenance.md](sensor-data-provenance.md) | Les huit capteurs simulés : lequel est mesuré, lequel est inventé, et pourquoi la distinction est un champ du code |

## Non indexés

Ces fichiers vivent dans `/docs` sans être rattachés aux listes ci-dessus :
`architect agent.md` et `Capteur Ce qui est émis.txt` — notes de travail.

`architect agent.md` contient des `<placeholders>` jamais remplis et renvoie à
`docs/STATE.md`, qui n'existe pas.
