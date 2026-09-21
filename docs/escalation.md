# Escalade

Une **règle** décide qui est prévenu quand une machine tombe, et dans quel
ordre. Elle est faite de **niveaux** ordonnés : chacun prévient ses
destinataires, puis attend son délai avant de passer au suivant.

## Où cela se configure

**Réglages → section Escalade.** Un seul endroit : règle et niveaux se créent
et se modifient dans la **même modale**. Il n'y a plus d'écran séparé
« Configurer les niveaux » — une règle créée sans niveau ne préviendrait
personne, et cet état intermédiaire n'a pas de raison d'exister.

## Affichage — l'échelle sous chaque règle

L'escalade est une **séquence** ; la liste l'affiche comme telle plutôt que par
un compteur (« 2 niveau(x) » ne disait ni qui, ni quand) :

```
WH-RG-001 · toutes zones · KOMAX · CUT          ✏️ Modifier  🗑️
 ├ N1 · immédiat      · 👤 Walid, Sami      · 📱 Push · 💬 SMS
 └ N2 · après 45 min  · 👤 Chef d'atelier   · 📧 Email
```

- **Toujours visible**, pas d'accordéon : peu de règles par société, et c'est
  l'information centrale de la section.
- **Lecture seule.** L'édition reste dans « ✏️ Modifier ».
- **Délai** en langage courant : « immédiat », « après 45 min », « après 2 h ».
- **Destinataires** : 3 premiers noms puis « +N ». Les noms sont résolus depuis
  le personnel déjà chargé par la page — une seule requête, pas de N+1.
- **Canaux** : 📱 Push · 💬 SMS · 📧 Email · 📞 Appel. Correspondance
  insensible à la casse (d'anciens niveaux portent `SMS`, les nouveaux `sms`).

### Signaux d'anomalie affichés

| Cas | Affichage |
|---|---|
| Règle sans niveau | « Aucun niveau configuré — ✏️ Modifier pour en ajouter » + badge `⚠️ AUCUN NIVEAU` |
| Niveau sans destinataire | 👤 **personne** en orange |
| Niveau sans canal | **aucun canal** en orange |
| Deux niveaux au même rang | badge orange + `⚠️ rang en double` |

Le dernier vient de données héritées de l'ancien écran, qui pouvait créer deux
niveaux `N1`. L'ordre d'escalade y est alors **indéfini** — on le signale
plutôt que de laisser croire à une séquence. Le tri serveur est
`level ASC, createdAt ASC` pour que l'affichage soit au moins stable.

## Matching d'une règle

À l'ouverture d'un ordre, la règle est choisie **du plus spécifique au plus
général**. `findMatchingRule()` essaie huit paliers dans l'ordre et rend le
premier qui répond :

| # | Critère |
|---|---|
| **0** | **`machineId` — la machine elle-même** |
| 1 | zone + marque + type |
| 2 | zone + marque |
| 3 | zone + type |
| 4 | zone seule |
| 5 | marque seule |
| 6 | priorité de l'ordre |
| 7 | `isDefault` |

**Toujours borné à la société de la machine**
(`{ isActive: true, companyId: machine.companyId }`). La borne est écrite
explicitement dans la méthode, et non déléguée à l'extension tenant : elle est
aussi appelée depuis la passerelle MQTT, qui tourne hors contexte de requête —
l'extension y serait inerte.

### Le palier 0 — une règle qui NOMME la machine

`EscalationRule.machineId` est nullable, et l'ajout est **additif** : les règles
historiques le portent à `NULL` et s'apparient exactement comme avant. Une règle
machine devient simplement l'étape la plus spécifique de la chaîne.

Pourquoi elle passe en premier : une règle qui désigne une machine par son
identifiant ne peut pas être un hasard — elle a été écrite pour elle. La zone et
la marque sont des approximations utiles, mais des approximations.

Les paliers 1 à 7 filtrent tous sur `machineId: null`. Sans cela une règle
machine pourrait être re-sélectionnée par un critère plus faible, et le palier 0
ne garantirait plus rien.

`onDelete: Cascade` — une règle qui désigne une machine supprimée ne
s'appliquerait plus à rien ; la garder ferait grossir la liste de règles mortes
que personne n'ose effacer.

## Machines sans politique

```
GET /escalation/coverage
```

Rend, par machine, l'état `ok` (règle machine ou critères) · `fallback`
(seulement `isDefault`) · `missing` (aucune règle), avec les compteurs
`total` / `missing` / `missingAndActive` / `fallbackOnly`.

Cette route existe parce que **une machine sans politique n'ouvre plus d'ordre
du tout** — voir [sensors-and-faults.md](sensors-and-faults.md), verrou n°3. Le
compteur `missingAndActive` est celui qui compte : une machine silencieuse sans
politique ne coûte rien, une machine qui émet en perd ses pannes.

L'encart correspondant est affiché **avant** la liste des règles dans Réglages ·
Escalade : en arrivant, ce qu'il faut voir n'est pas ce qui est configuré, c'est
ce qui ne l'est pas.

## Scoping

`EscalationRule` porte `companyId`. Les niveaux et leurs destinataires suivent
**par relation au parent**. Un `CLIENT_ADMIN` ne voit et ne modifie que les
siennes ; un `SUPER_ADMIN` suit le sélecteur.

Le `companyId` n'est **jamais** modifiable : les mutations passent par une
liste blanche de champs. Une règle ne change pas de propriétaire.

## Livraison

Les notifications **partent réellement** depuis
`escalation-delivery.service.ts`. Le `console.log` de placeholder a disparu.

Les destinataires d'un niveau sont **dédupliqués par utilisateur** avant envoi :
une personne joignable par push *et* par SMS figure deux fois dans les canaux du
niveau, et recevrait sinon deux fois le même appel.

> **Le push reste partiellement inerte** : `PushService.tokensFor()` renvoie une
> liste vide tant que l'enregistrement des appareils n'est pas livré. La méthode
> journalise ce qu'elle aurait envoyé — un no-op **visible**, pas un stub
> silencieux. Voir [validation-requests.md](validation-requests.md) § 3.

## Limite connue

`EscalationLevelUser.userId` **porte désormais une clé étrangère** vers `User`,
en `onDelete: Restrict` : un compte destinataire d'un niveau d'escalade ne peut
plus être supprimé sans qu'on retire d'abord le niveau. Le destinataire fantôme
décrit ici auparavant n'est plus possible.

`Restrict` et non `Cascade`, délibérément : supprimer un compte ne doit pas
vider en silence un niveau d'escalade et laisser une astreinte sans personne.
