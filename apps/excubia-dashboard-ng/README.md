# excubia-dashboard-ng

Refonte Angular du tableau de bord Excubia : Angular 21 (standalone, zoneless),
PrimeNG 21, NgRx pour la session, signalStore pour les pages.

**Port :** `4201` — `:4200` est pris par l'interface du simulateur.

```bash
npm install
npm start          # proxy /api et /socket.io vers le backend :3001
```

**La conception est documentée dans [`ARCHITECTURE.md`](ARCHITECTURE.md)** :
couches, flux de données, authentification, temps réel, règles de performance,
limites connues.

## Sections

Tableau de bord, ordres de réparation (+ détail et actions), mon activité,
validations, analytique (export PDF / CSV), machines (+ détail temps réel et
configuration), boîtiers, base de connaissances, zones, personnel, sociétés,
réglages (escalade, arrêts planifiés, rôles & permissions, apprentissage),
santé système.

Le dashboard React (`../excubia-dashboard`) reste la référence et le secours
jusqu'à la bascule.
