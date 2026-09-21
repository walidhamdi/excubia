# excubia-dashboard-ng

Refonte Angular du tableau de bord. **Partielle et non démontrée** — voir les
limites plus bas avant de l'utiliser.

Angular 21 (standalone, zoneless) + NgRx + PrimeNG 21.

**Port :** `4201` — déplacé depuis `:4200`, que l'interface du simulateur
utilise et qui fait partie de la démonstration.

```bash
npm install
npm start
```

**La conception est documentée dans [`ARCHITECTURE.md`](ARCHITECTURE.md)** :
flux de données, signals contre NgRx, table des mappers, choix des opérateurs
RxJS, et une section « limites connues » honnête. C'est le document à lire, pas
celui-ci.

## État réel

**4 fonctionnalités sur ~13** : `login`, `companies`, `zones`, `machines`,
`staff`. Absents : tableau de bord, ordres de réparation, analytique, flotte
Jetson, base de connaissances, escalade, réglages, santé système, détail
machine.

Deux décalages connus avec le serveur :

- **`NoRefreshStrategy`** (`core/tokens/token-refresh.strategy.ts`) repose sur
  la prémisse que l'API n'a pas d'endpoint de rafraîchissement et délivre un
  JWT de 24 h. **Les deux moitiés sont fausses aujourd'hui** : `/auth/refresh`
  existe et les jetons d'accès durent 15 min. L'application déconnecte donc
  l'utilisateur toutes les quinze minutes.
- **`capability.model.ts`** code en dur neuf capacités dérivées des rôles,
  dont `staff:read` / `staff:manage`, qui **ne sont pas** au catalogue du
  serveur (`user:read` / `user:update`). Il n'appelle jamais
  `GET /roles/catalogue`. Sans danger — le masquage est cosmétique, le serveur
  reste l'autorité — mais les deux divergeront.

C'est pourquoi la démonstration passe par le tableau de bord React.
