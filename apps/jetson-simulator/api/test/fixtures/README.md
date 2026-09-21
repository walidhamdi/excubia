# Fixtures « golden » — le contrat device

Ces fichiers figent **ce qu'un vrai Jetson envoie**. Le test de contrat
(`src/contract/contract.spec.ts`) compare la sortie du simulateur à ces
fixtures : si le simulateur dérive, le test passe au rouge.

## Provenance — à lire avant de s'y fier

Ces fixtures sont **dérivées du code de l'edge**, pas capturées sur un appareil
réel. Au moment de leur écriture, le broker du vrai Jetson
(`192.168.1.40/.22/.30:1883`) était **injoignable** — device éteint ou hors du
réseau. La capture passive prévue n'a donc pas pu avoir lieu.

Source exacte : `apps/excubia-edge/excubia_edge/app.py`, lignes ~745-761
(heartbeat) et ~627-636 (vision).

## Rafraîchir depuis un vrai appareil

Quand le Jetson est joignable, capturer **sans rien déployer dessus** :

```bash
mosquitto_sub -h <ip-du-jetson> -p 1883 -t 'excubia/#' -v | tee capture.log
```

Laisser tourner assez longtemps pour voir au moins un heartbeat (30 s) et un
événement vision. Puis remplacer les payloads ci-contre par les vrais, relancer
`npm test` : les écarts détectés sont exactement ce que le simulateur doit
corriger.

## Divergences assumées

**Topic des capteurs.** Le vrai edge publie la vision sur
`excubia/machines/{machine_name}/vision` — par NOM. Le simulateur publie sur
`excubia/machines/{matricule}/{type}`. Raison : depuis le lot flotte, Excubia
résout par matricule, et deux sociétés peuvent nommer une machine à
l'identique — le nom n'est pas une identité. Le repli par nom existe encore
côté serveur, mais s'appuyer dessus dans un outil neuf serait reconduire un
défaut connu.

**Types jamais émis par le vrai edge.** L'appareil réel ne publie QUE
`heartbeat` et `vision`. `current`, `vibration`, `tower` et `fusion` sont
consommés par Excubia mais jamais produits par le device. Le simulateur les
émet — c'est tout son intérêt, tu n'as pas ces capteurs — mais leurs payloads
sont validés contre le **contrat serveur**, pas contre une capture réelle.
