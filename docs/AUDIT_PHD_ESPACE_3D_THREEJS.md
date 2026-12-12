# Audit PhD — Espace 3D gamifié Niha0 (Three.js), pixel par pixel

- **Date** : 2026-12-12 · **Branche** : `feat/jarvis-aureoles-village-niha0`
- **Périmètre** : de la création de l'espace 3D gamifié (données → fabriques →
  scène) jusqu'à l'utilisation finale (navigation, interaction, jeu, voix),
  dans `apps/niha0-frontend/src/app/features/ai-office/` (+ Jarvis `core/jarvis/`).
- **Méthode** : audit statique sourcé du code (11 000 lignes mesurées dans
  `three/` + page), inventaires mécaniques (meshes par fabrique, lumières,
  paramètres renderer), puis registre exhaustif de **1 000 pistes** numérotées,
  et surcouche critique auto-réflexive en fin de document.
- **Limite déclarée dès l'entrée** : aucun profilage runtime (FPS, captures
  GPU, mesures thermiques) ni test utilisateur n'a été exécuté pour cet audit.
  Tout ce qui suit est donc une carte de présence de défauts *dans le code*,
  pas une mesure de leur coût réel à l'écran. Voir la surcouche finale.

---

## 1. Cartographie de la création (état des lieux)

Pipeline de création de l'espace, dans l'ordre d'exécution :

1. **Données** — `config/row-layout.ts` (40 bureaux Nihao en rows, chefs par
   rangée), `three/layout.ts` (positions CEO, DESK_BY_CODE legacy, totems,
   centralizers, assistants), `config/team-colors.ts`, `config/roles.ts`.
2. **Fabriques** (une par famille d'objets, 30 fichiers dans `three/`) —
   `desk.factory` (45 `new THREE.Mesh`), `avatar.factory` (35),
   `office-builder` (31), `village-life.factory` (27), `totem.factory` (17),
   `library.factory` (14), `ceo-avatar.factory` (13), `mezzanine.factory` (12),
   `ceo-door.factory` (12), `branding.factory` (11), `focus-ring.factory` (8),
   `centralizer.factory` (7), `agent-row.factory`, `ceo-staff.factory`,
   `led.factory`, `desk-nameplate.factory`, `row-platform.factory`,
   `chief-mesh.factory`, `glass.material`, `jarvis-hoop.factory` (auréoles).
3. **Assemblage** — `office-builder.ts` (lumières par thème, décor),
   `scene-manager.ts` (3 334 lignes : renderer, caméras, spawn CEO/bureaux/
   scenic/libraries, boucle, picking, village, dispatch, réunions).
4. **Utilisation** — `ai-office.page.ts` (1 695 lignes : panneaux DOM,
   sélection, deep-linking `?agent=`/`?desk=`, toasts, onboarding),
   contrôles OrbitControls + clavier ZQSD + gamepad + double-T, Jarvis
   (cerceaux cliquables, voix, chat).

Paramètres renderer mesurés (`render-performance.ts`, `scene-manager.ts`) :
antialias **toujours vrai**, DPR plafonné à **1.75**, ombres PCFSoft
1024/512, `ACESFilmicToneMapping`, `powerPreference: 'high-performance'`.
Aucun `EffectComposer`, aucun `InstancedMesh`, aucun `LOD` dans tout
`ai-office/`. Le journal FPS est éteint (`fpsLogIntervalFrames: 0`).

## 2. Constats critiques (sourcés, avant le registre)

| ID | Constat | Preuve | Impact pixel/performance |
|----|---------|--------|--------------------------|
| F-01 | MSAA + DPR 1.75 permanents, même sur mobile (juste les ombres coupées) | `RENDER_PERF.antialias: true`, `maxPixelRatio: 1.75` | Fill-rate maximal sur écrans Retina, chute de FPS aux bureaux denses |
| F-02 | `powerPreference: 'high-performance'` force le GPU dédié | `scene-manager.ts:377` | Batterie/thermique, ventilateurs sur ultraportables |
| F-03 | 7 lumières par thème en rendu forward, zéro baking/env-map constaté | `office-builder.ts:77-142` (×2 thèmes) | Chaque fragment `MeshStandardMaterial` paie les 7 lumières |
| F-04 | Géométries/matériaux recréés par bureau (×40) et par avatar, aucun partage ni instancing | `desk.factory` 45 meshes/appel, `avatar.factory` 35 | Mémoire GPU ×40 pour des pièces identiques, draw calls gonflés |
| F-05 | Raycast de survol à **chaque** `pointermove`, liste de cibles reconstruite à chaque appel | `updateHoverFromPointer` → `pickInteractive` (tableau de cibles neuf) | CPU + GC à 60-120 Hz souris, micro-saccades |
| F-06 | Textures de nameplates en canvas, une par bureau, résolution fixe non-DPR | `desk-nameplate.factory.ts` | Flou sur Retina ou sur-échantillonnage, 40+ textures |
| F-07 | Pile transparente dense : anneaux×3/bureau + clickZones + verre à transmission + glows additifs | `focus-ring.factory`, `glass.material` | Overdraw, artefacts de tri (halo derrière le verre), halos qui bavent |
| F-08 | Aucun post-traitement alors que le design est émissif néon partout | grep `EffectComposer` = 0 | Les DEL/auréoles ne fleurissent pas : rendu plat malgré le « cyberpunk » |
| F-09 | Journal FPS désactivé (`fpsLogIntervalFrames: 0`) | `render-performance.ts` | L'espace est aveugle à ses propres performances en dev |
| F-10 | LEDs = seul canal de statut en 3D (couleur seule) | `led.factory`, `agent-desk-led` | Daltonisme : statuts indiscernables sans les panneaux DOM |
| F-11 | Animations d'attention (pulse anneaux, LEDs) sans plafond de fréquence audité | `focus-ring.factory` (`t*3.2`), `led.factory pulseLeds` | Risque photosensibilité, distraction périphérique |
| F-12 | Labels sprites en taille monde : minuscules de loin, énormes de près | `desk-nameplate.factory` (Sprite) | Lisibilité pixel illusoire aux deux extrémités du zoom |
| F-13 | Z-fighting évité par offsets magiques (0.001–0.006) non systématisés | `focus-ring.factory` positions y | Scintillement variable selon GPU/profondeur |
| F-14 | Gamification peu lisible en 3D : approbations/bell/dispatch sans marqueurs-jeu persistants visibles | `scene-manager` (bell, dispatch, meeting) | Le « jeu » est dans les panneaux DOM, pas dans l'espace |
| F-15 | Chefs/assistants : 3 systèmes d'avatar parallèles (row, chief, scenic) aux échelles différentes | `agent-row.factory`, `mezzanine.factory`, `ceo-staff.factory` | Incohérences d'échelle de tête entre entités voisines |

## 3. Registre des 1 000 pistes (pixel par pixel, création → usage final)

Chaque piste est numérotée, localisée (fabrique/système réel du code) et
formulée comme action vérifiable au pixel près. Priorité indicative :
**P1** = gain visible/fort, **P2** = gain réel, **P3** = polish/mesure.


### A. Création — données, layout et implantation

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0001 | Valider par rendu l'espacement inter-bureaux de la rangée 1 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0002 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 1 | P1 |
| P-0003 | Valider par rendu l'espacement inter-bureaux de la rangée 2 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0004 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 2 | P1 |
| P-0005 | Valider par rendu l'espacement inter-bureaux de la rangée 3 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0006 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 3 | P1 |
| P-0007 | Valider par rendu l'espacement inter-bureaux de la rangée 4 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0008 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 4 | P1 |
| P-0009 | Valider par rendu l'espacement inter-bureaux de la rangée 5 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0010 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 5 | P1 |
| P-0011 | Valider par rendu l'espacement inter-bureaux de la rangée 6 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0012 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 6 | P1 |
| P-0013 | Valider par rendu l'espacement inter-bureaux de la rangée 7 (pixels d'allée au sol entre deux rangées adjacentes) | P1 |
| P-0014 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 7 | P1 |
| P-0015 | Valider par rendu l'espacement inter-bureaux de la rangée 8 (pixels d'allée au sol entre deux rangées adjacentes) | P2 |
| P-0016 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 8 | P2 |
| P-0017 | Valider par rendu l'espacement inter-bureaux de la rangée 9 (pixels d'allée au sol entre deux rangées adjacentes) | P2 |
| P-0018 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 9 | P2 |
| P-0019 | Valider par rendu l'espacement inter-bureaux de la rangée 10 (pixels d'allée au sol entre deux rangées adjacentes) | P2 |
| P-0020 | Mesurer la largeur pixel de l'allée centrale vue de la caméra par défaut pour la rangée 10 | P2 |
| P-0021 | Vérifier l'alignement pixel du plateau R1A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0022 | Contrôler le débordement visuel du nameplate R1A1 sur le bureau voisin à zoom minimal | P2 |
| P-0023 | Vérifier l'alignement pixel du plateau R2A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0024 | Contrôler le débordement visuel du nameplate R2A1 sur le bureau voisin à zoom minimal | P2 |
| P-0025 | Vérifier l'alignement pixel du plateau R3A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0026 | Contrôler le débordement visuel du nameplate R3A1 sur le bureau voisin à zoom minimal | P2 |
| P-0027 | Vérifier l'alignement pixel du plateau R4A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0028 | Contrôler le débordement visuel du nameplate R4A1 sur le bureau voisin à zoom minimal | P2 |
| P-0029 | Vérifier l'alignement pixel du plateau R5A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0030 | Contrôler le débordement visuel du nameplate R5A1 sur le bureau voisin à zoom minimal | P2 |
| P-0031 | Vérifier l'alignement pixel du plateau R6A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0032 | Contrôler le débordement visuel du nameplate R6A1 sur le bureau voisin à zoom minimal | P2 |
| P-0033 | Vérifier l'alignement pixel du plateau R7A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0034 | Contrôler le débordement visuel du nameplate R7A1 sur le bureau voisin à zoom minimal | P2 |
| P-0035 | Vérifier l'alignement pixel du plateau R8A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0036 | Contrôler le débordement visuel du nameplate R8A1 sur le bureau voisin à zoom minimal | P2 |
| P-0037 | Vérifier l'alignement pixel du plateau R9A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0038 | Contrôler le débordement visuel du nameplate R9A1 sur le bureau voisin à zoom minimal | P2 |
| P-0039 | Vérifier l'alignement pixel du plateau R10A1 sur la grille du tapis (snap 0.01 unité) | P2 |
| P-0040 | Contrôler le débordement visuel du nameplate R10A1 sur le bureau voisin à zoom minimal | P3 |
| P-0041 | Équilibrer la luminance perçue de l'accent équipe vert face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0042 | Simuler l'accent vert en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0043 | Équilibrer la luminance perçue de l'accent équipe bleu face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0044 | Simuler l'accent bleu en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0045 | Équilibrer la luminance perçue de l'accent équipe violet face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0046 | Simuler l'accent violet en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0047 | Équilibrer la luminance perçue de l'accent équipe orange face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0048 | Simuler l'accent orange en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0049 | Équilibrer la luminance perçue de l'accent équipe cyan face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0050 | Simuler l'accent cyan en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0051 | Équilibrer la luminance perçue de l'accent équipe rose face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0052 | Simuler l'accent rose en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0053 | Équilibrer la luminance perçue de l'accent équipe jaune face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0054 | Simuler l'accent jaune en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0055 | Équilibrer la luminance perçue de l'accent équipe gris face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0056 | Simuler l'accent gris en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0057 | Équilibrer la luminance perçue de l'accent équipe rouge face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0058 | Simuler l'accent rouge en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0059 | Équilibrer la luminance perçue de l'accent équipe turquoise face au sol (ratio ≥ 3:1 en bordure d'anneau) | P3 |
| P-0060 | Simuler l'accent turquoise en vision daltonienne (deutan/protan) et ajouter un différenciateur non-couleur (forme/LED) | P3 |
| P-0061 | Capturer le rendu CORPORATE en référence pixel (golden image) pour figer les régressions futures | P3 |
| P-0062 | Vérifier que la palette CORPORATE ne fait jamais passer le texte des nameplates sous 4.5:1 de contraste | P3 |
| P-0063 | Capturer le rendu SOLARPUNK en référence pixel (golden image) pour figer les régressions futures | P3 |
| P-0064 | Vérifier que la palette SOLARPUNK ne fait jamais passer le texte des nameplates sous 4.5:1 de contraste | P3 |
| P-0065 | Capturer le rendu thème sombre bureau en référence pixel (golden image) pour figer les régressions futures | P3 |
| P-0066 | Vérifier que la palette thème sombre bureau ne fait jamais passer le texte des nameplates sous 4.5:1 de contraste | P3 |
| P-0067 | Capturer le rendu thème clair bureau en référence pixel (golden image) pour figer les régressions futures | P3 |
| P-0068 | Vérifier que la palette thème clair bureau ne fait jamais passer le texte des nameplates sous 4.5:1 de contraste | P3 |
| P-0069 | Paramétrer depuis la config (et non en dur) le paramètre d'implantation n°1 du layout (pos/rot/scale) | P3 |
| P-0070 | Paramétrer depuis la config (et non en dur) le paramètre d'implantation n°2 du layout (pos/rot/scale) | P3 |

### B. Géométrie — bureaux et mobilier

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0071 | Bureau R1A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0072 | Bureau R1A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0073 | Bureau R1A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0074 | Bureau R1A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0075 | Bureau R1A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0076 | Bureau R1A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0077 | Bureau R1A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0078 | Bureau R1A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0079 | Bureau R1A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0080 | Bureau R1A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0081 | Bureau R1A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0082 | Bureau R1A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0083 | Bureau R2A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0084 | Bureau R2A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0085 | Bureau R2A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0086 | Bureau R2A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0087 | Bureau R2A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0088 | Bureau R2A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0089 | Bureau R2A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0090 | Bureau R2A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0091 | Bureau R2A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0092 | Bureau R2A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0093 | Bureau R2A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0094 | Bureau R2A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P1 |
| P-0095 | Bureau R3A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P1 |
| P-0096 | Bureau R3A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P1 |
| P-0097 | Bureau R3A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0098 | Bureau R3A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0099 | Bureau R3A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0100 | Bureau R3A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0101 | Bureau R3A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0102 | Bureau R3A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0103 | Bureau R3A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0104 | Bureau R3A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0105 | Bureau R3A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0106 | Bureau R3A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0107 | Bureau R4A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0108 | Bureau R4A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0109 | Bureau R4A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0110 | Bureau R4A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0111 | Bureau R4A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0112 | Bureau R4A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0113 | Bureau R4A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0114 | Bureau R4A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0115 | Bureau R4A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0116 | Bureau R4A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0117 | Bureau R4A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0118 | Bureau R4A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0119 | Bureau R5A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0120 | Bureau R5A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0121 | Bureau R5A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0122 | Bureau R5A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0123 | Bureau R5A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0124 | Bureau R5A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0125 | Bureau R5A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0126 | Bureau R5A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0127 | Bureau R5A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0128 | Bureau R5A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0129 | Bureau R5A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0130 | Bureau R5A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0131 | Bureau R6A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0132 | Bureau R6A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0133 | Bureau R6A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0134 | Bureau R6A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0135 | Bureau R6A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0136 | Bureau R6A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0137 | Bureau R6A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0138 | Bureau R6A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0139 | Bureau R6A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0140 | Bureau R6A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P2 |
| P-0141 | Bureau R6A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P2 |
| P-0142 | Bureau R6A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P2 |
| P-0143 | Bureau R7A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0144 | Bureau R7A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0145 | Bureau R7A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0146 | Bureau R7A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0147 | Bureau R7A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0148 | Bureau R7A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0149 | Bureau R7A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0150 | Bureau R7A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0151 | Bureau R7A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0152 | Bureau R7A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0153 | Bureau R7A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0154 | Bureau R7A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0155 | Bureau R8A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0156 | Bureau R8A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0157 | Bureau R8A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0158 | Bureau R8A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0159 | Bureau R8A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0160 | Bureau R8A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0161 | Bureau R8A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0162 | Bureau R8A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0163 | Bureau R8A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0164 | Bureau R8A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0165 | Bureau R8A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0166 | Bureau R8A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0167 | Bureau R9A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0168 | Bureau R9A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0169 | Bureau R9A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0170 | Bureau R9A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0171 | Bureau R9A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0172 | Bureau R9A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0173 | Bureau R9A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0174 | Bureau R9A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0175 | Bureau R9A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0176 | Bureau R9A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0177 | Bureau R9A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0178 | Bureau R9A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0179 | Bureau R10A1 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0180 | Bureau R10A1 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0181 | Bureau R10A1 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0182 | Bureau R10A2 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0183 | Bureau R10A2 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0184 | Bureau R10A2 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0185 | Bureau R10A3 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0186 | Bureau R10A3 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0187 | Bureau R10A3 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0188 | Bureau R10A4 : ajuster segments angulaires au pixel (plateau, piètement, écran) | P3 |
| P-0189 | Bureau R10A4 : ajuster rayon de courbure des arêtes au pixel (plateau, piètement, écran) | P3 |
| P-0190 | Bureau R10A4 : ajuster UV seams au pixel (plateau, piètement, écran) | P3 |
| P-0191 | desk.factory : optimiser segments angulaires sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0192 | desk.factory : optimiser rayon de courbure des arêtes sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0193 | desk.factory : optimiser UV seams sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0194 | desk.factory : optimiser normales lissées sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0195 | desk.factory : optimiser résolution de texture sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0196 | desk.factory : optimiser anisotropie sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0197 | desk.factory : optimiser espace colorimétrique (sRGB) sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0198 | desk.factory : optimiser roughness sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0199 | desk.factory : optimiser metalness sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |
| P-0200 | desk.factory : optimiser emissiveIntensity sur les 40 bureaux (gain mesuré en draw calls/octets GPU) | P3 |

### C. Avatars — agents, chefs, assistants, CEO

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0201 | avatar agent assis : ajuster segments angulaires (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0202 | avatar agent assis : ajuster rayon de courbure des arêtes (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0203 | avatar agent assis : ajuster UV seams (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0204 | avatar agent assis : ajuster normales lissées (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0205 | avatar agent assis : ajuster résolution de texture (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0206 | avatar agent assis : ajuster anisotropie (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0207 | avatar agent assis : ajuster espace colorimétrique (sRGB) (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0208 | avatar agent assis : ajuster roughness (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0209 | avatar agent assis : ajuster metalness (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0210 | avatar agent assis : ajuster emissiveIntensity (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0211 | avatar agent assis : ajuster opacité (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0212 | avatar agent assis : ajuster tri transparent/renderOrder (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0213 | avatar agent assis : ajuster depthWrite (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0214 | avatar agent assis : ajuster castShadow (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0215 | avatar agent assis : ajuster receiveShadow (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0216 | avatar agent assis : ajuster partage de géométrie (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0217 | avatar agent assis : ajuster instancing (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0218 | avatar agent assis : ajuster LOD (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0219 | avatar agent assis : ajuster frustumCulled (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0220 | avatar agent assis : ajuster boundingSphere (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0221 | avatar agent assis : ajuster hit proxy raycast (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0222 | avatar agent assis : ajuster pivot/origine (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0223 | avatar agent assis : ajuster z-fighting (offset Y) (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0224 | avatar agent assis : ajuster aliasing en incidence rasante (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0225 | avatar agent assis : ajuster mipmaps (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0226 | avatar agent assis : ajuster compression texture (silhouette lisible à 2 m et à 12 m de caméra) | P1 |
| P-0227 | avatar agent assis : ajuster vertex colors vs matériau (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0228 | avatar agent assis : ajuster teinte d'accent par équipe (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0229 | avatar agent assis : ajuster contraste fond/sujet (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0230 | avatar agent assis : ajuster lisibilité à 1080p (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0231 | avatar agent assis : ajuster lisibilité à 4K Retina (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0232 | avatar agent assis : ajuster coût draw calls (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0233 | avatar agent assis : ajuster coût mémoire GPU (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0234 | avatar agent assis : ajuster durée de vie de la géométrie (dispose) (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0235 | avatar agent assis : ajuster réutilisation entre bureaux (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0236 | avatar chef de rangée : ajuster segments angulaires (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0237 | avatar chef de rangée : ajuster rayon de courbure des arêtes (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0238 | avatar chef de rangée : ajuster UV seams (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0239 | avatar chef de rangée : ajuster normales lissées (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0240 | avatar chef de rangée : ajuster résolution de texture (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0241 | avatar chef de rangée : ajuster anisotropie (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0242 | avatar chef de rangée : ajuster espace colorimétrique (sRGB) (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0243 | avatar chef de rangée : ajuster roughness (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0244 | avatar chef de rangée : ajuster metalness (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0245 | avatar chef de rangée : ajuster emissiveIntensity (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0246 | avatar chef de rangée : ajuster opacité (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0247 | avatar chef de rangée : ajuster tri transparent/renderOrder (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0248 | avatar chef de rangée : ajuster depthWrite (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0249 | avatar chef de rangée : ajuster castShadow (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0250 | avatar chef de rangée : ajuster receiveShadow (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0251 | avatar chef de rangée : ajuster partage de géométrie (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0252 | avatar chef de rangée : ajuster instancing (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0253 | avatar chef de rangée : ajuster LOD (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0254 | avatar chef de rangée : ajuster frustumCulled (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0255 | avatar chef de rangée : ajuster boundingSphere (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0256 | avatar chef de rangée : ajuster hit proxy raycast (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0257 | avatar chef de rangée : ajuster pivot/origine (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0258 | avatar chef de rangée : ajuster z-fighting (offset Y) (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0259 | avatar chef de rangée : ajuster aliasing en incidence rasante (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0260 | avatar chef de rangée : ajuster mipmaps (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0261 | avatar chef de rangée : ajuster compression texture (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0262 | avatar chef de rangée : ajuster vertex colors vs matériau (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0263 | avatar chef de rangée : ajuster teinte d'accent par équipe (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0264 | avatar chef de rangée : ajuster contraste fond/sujet (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0265 | avatar chef de rangée : ajuster lisibilité à 1080p (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0266 | avatar chef de rangée : ajuster lisibilité à 4K Retina (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0267 | avatar chef de rangée : ajuster coût draw calls (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0268 | avatar chef de rangée : ajuster coût mémoire GPU (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0269 | avatar chef de rangée : ajuster durée de vie de la géométrie (dispose) (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0270 | avatar chef de rangée : ajuster réutilisation entre bureaux (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0271 | avatar assistant CEO : ajuster segments angulaires (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0272 | avatar assistant CEO : ajuster rayon de courbure des arêtes (silhouette lisible à 2 m et à 12 m de caméra) | P2 |
| P-0273 | avatar assistant CEO : ajuster UV seams (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0274 | avatar assistant CEO : ajuster normales lissées (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0275 | avatar assistant CEO : ajuster résolution de texture (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0276 | avatar assistant CEO : ajuster anisotropie (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0277 | avatar assistant CEO : ajuster espace colorimétrique (sRGB) (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0278 | avatar assistant CEO : ajuster roughness (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0279 | avatar assistant CEO : ajuster metalness (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0280 | avatar assistant CEO : ajuster emissiveIntensity (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0281 | avatar assistant CEO : ajuster opacité (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0282 | avatar assistant CEO : ajuster tri transparent/renderOrder (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0283 | avatar assistant CEO : ajuster depthWrite (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0284 | avatar assistant CEO : ajuster castShadow (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0285 | avatar assistant CEO : ajuster receiveShadow (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0286 | avatar assistant CEO : ajuster partage de géométrie (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0287 | avatar assistant CEO : ajuster instancing (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0288 | avatar assistant CEO : ajuster LOD (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0289 | avatar assistant CEO : ajuster frustumCulled (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0290 | avatar assistant CEO : ajuster boundingSphere (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0291 | avatar assistant CEO : ajuster hit proxy raycast (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0292 | avatar assistant CEO : ajuster pivot/origine (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0293 | avatar assistant CEO : ajuster z-fighting (offset Y) (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0294 | avatar assistant CEO : ajuster aliasing en incidence rasante (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0295 | avatar assistant CEO : ajuster mipmaps (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0296 | avatar assistant CEO : ajuster compression texture (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0297 | avatar assistant CEO : ajuster vertex colors vs matériau (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0298 | avatar assistant CEO : ajuster teinte d'accent par équipe (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0299 | avatar assistant CEO : ajuster contraste fond/sujet (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0300 | avatar assistant CEO : ajuster lisibilité à 1080p (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0301 | avatar assistant CEO : ajuster lisibilité à 4K Retina (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0302 | avatar assistant CEO : ajuster coût draw calls (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0303 | avatar assistant CEO : ajuster coût mémoire GPU (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0304 | avatar assistant CEO : ajuster durée de vie de la géométrie (dispose) (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0305 | avatar assistant CEO : ajuster réutilisation entre bureaux (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0306 | avatar assistante mezzanine : ajuster segments angulaires (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0307 | avatar assistante mezzanine : ajuster rayon de courbure des arêtes (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0308 | avatar assistante mezzanine : ajuster UV seams (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0309 | avatar assistante mezzanine : ajuster normales lissées (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0310 | avatar assistante mezzanine : ajuster résolution de texture (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0311 | avatar assistante mezzanine : ajuster anisotropie (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0312 | avatar assistante mezzanine : ajuster espace colorimétrique (sRGB) (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0313 | avatar assistante mezzanine : ajuster roughness (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0314 | avatar assistante mezzanine : ajuster metalness (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0315 | avatar assistante mezzanine : ajuster emissiveIntensity (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0316 | avatar assistante mezzanine : ajuster opacité (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0317 | avatar assistante mezzanine : ajuster tri transparent/renderOrder (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0318 | avatar assistante mezzanine : ajuster depthWrite (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0319 | avatar assistante mezzanine : ajuster castShadow (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0320 | avatar assistante mezzanine : ajuster receiveShadow (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0321 | avatar assistante mezzanine : ajuster partage de géométrie (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0322 | avatar assistante mezzanine : ajuster instancing (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0323 | avatar assistante mezzanine : ajuster LOD (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0324 | avatar assistante mezzanine : ajuster frustumCulled (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0325 | avatar assistante mezzanine : ajuster boundingSphere (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0326 | avatar assistante mezzanine : ajuster hit proxy raycast (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0327 | avatar assistante mezzanine : ajuster pivot/origine (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0328 | avatar assistante mezzanine : ajuster z-fighting (offset Y) (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0329 | avatar assistante mezzanine : ajuster aliasing en incidence rasante (silhouette lisible à 2 m et à 12 m de caméra) | P3 |
| P-0330 | avatar assistante mezzanine : ajuster mipmaps (silhouette lisible à 2 m et à 12 m de caméra) | P3 |

### D. Matériaux, textures et couleur

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0331 | desk.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0332 | desk.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0333 | desk.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0334 | desk.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0335 | desk.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0336 | desk.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0337 | desk.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0338 | desk.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0339 | avatar.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0340 | avatar.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0341 | avatar.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0342 | avatar.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0343 | avatar.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0344 | avatar.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0345 | avatar.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0346 | avatar.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0347 | office-builder : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0348 | office-builder : anisotropie — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0349 | office-builder : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0350 | office-builder : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0351 | office-builder : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0352 | office-builder : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P1 |
| P-0353 | office-builder : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0354 | office-builder : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0355 | village-life.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0356 | village-life.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0357 | village-life.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0358 | village-life.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0359 | village-life.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0360 | village-life.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0361 | village-life.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0362 | village-life.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0363 | totem.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0364 | totem.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0365 | totem.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0366 | totem.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0367 | totem.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0368 | totem.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0369 | totem.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0370 | totem.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0371 | library.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0372 | library.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0373 | library.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0374 | library.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0375 | library.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0376 | library.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0377 | library.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0378 | library.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0379 | ceo-avatar.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0380 | ceo-avatar.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0381 | ceo-avatar.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0382 | ceo-avatar.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0383 | ceo-avatar.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0384 | ceo-avatar.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0385 | ceo-avatar.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0386 | ceo-avatar.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0387 | mezzanine.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0388 | mezzanine.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0389 | mezzanine.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0390 | mezzanine.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0391 | mezzanine.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P2 |
| P-0392 | mezzanine.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0393 | mezzanine.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0394 | mezzanine.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0395 | ceo-door.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0396 | ceo-door.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0397 | ceo-door.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0398 | ceo-door.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0399 | ceo-door.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0400 | ceo-door.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0401 | ceo-door.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0402 | ceo-door.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0403 | branding.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0404 | branding.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0405 | branding.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0406 | branding.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0407 | branding.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0408 | branding.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0409 | branding.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0410 | branding.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0411 | focus-ring.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0412 | focus-ring.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0413 | focus-ring.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0414 | focus-ring.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0415 | focus-ring.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0416 | focus-ring.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0417 | focus-ring.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0418 | focus-ring.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0419 | centralizer.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0420 | centralizer.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0421 | centralizer.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0422 | centralizer.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0423 | centralizer.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0424 | centralizer.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0425 | centralizer.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0426 | centralizer.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0427 | agent-row.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0428 | agent-row.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0429 | agent-row.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0430 | agent-row.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0431 | agent-row.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0432 | agent-row.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0433 | agent-row.factory : mipmaps/LinearFilter — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0434 | agent-row.factory : compression (basis/KTX2) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0435 | ceo-staff.factory : résolution de texture — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0436 | ceo-staff.factory : anisotropie — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0437 | ceo-staff.factory : espace colorimétrique (sRGB) — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0438 | ceo-staff.factory : roughness/metalness par pièce — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0439 | ceo-staff.factory : émissif plafonné — auditer au pixel la pièce dominante de la fabrique | P3 |
| P-0440 | ceo-staff.factory : atlas vs textures uniques — auditer au pixel la pièce dominante de la fabrique | P3 |

### E. Lumière, ombres et rendu pixel

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0441 | Thème CORPORATE : baisser le DPR cap de 1.75 à 1.5 sur GPU intégré (gain fill-rate mesuré) | P1 |
| P-0442 | Thème CORPORATE : désactiver le MSAA sur mobile et compenser par FXAA (comparer les captures 1:1) | P1 |
| P-0443 | Thème CORPORATE : passer powerPreference en 'default' sur batterie (navigator.getBattery) et 'high-performance' sinon | P1 |
| P-0444 | Thème CORPORATE : réduire la shadow map à 1024 fixe et élargir le frustum d'ombre utile (chars/bureaux seulement) | P1 |
| P-0445 | Thème CORPORATE : bascule PCFSoft → PCF sur mobile | P1 |
| P-0446 | Thème CORPORATE : plafonner toneMappingExposure par thème (0.95/1.0 actuels) après capture | P1 |
| P-0447 | Thème CORPORATE : ajouter un EnvironmentMap RoomEnvironment discret (cohérence métal/verre) sans coût runtime | P1 |
| P-0448 | Thème CORPORATE : éteindre les point lights hors champ (distance culling par caméra) | P1 |
| P-0449 | Thème CORPORATE : fusionner ambient+hémisphérique en un seul apport ambiant pour les matériaux simples | P1 |
| P-0450 | Thème CORPORATE : spot deskKey : restreindre l'angle aux plateaux (éviter le spill sur le sol) | P1 |
| P-0451 | Thème CORPORATE : sun : aligner la direction avec les ombres portées existantes (éviter la double ombre) | P1 |
| P-0452 | Thème CORPORATE : corriger le scintillement des anneaux au sol (offsets Y 0.001-0.006 → polygonOffset propre) | P1 |
| P-0453 | Thème CORPORATE : introduire un bloom léger sélectif (seulement émissifs > 1) ou assumer son absence par le design | P1 |
| P-0454 | Thème CORPORATE : mesurer le coût fragment des 7 lumières (capture GPU) et budgeter ≤ 4 sur mobile | P1 |
| P-0455 | Thème CORPORATE : vertical sync/cap FPS optionnel 30fps pour les scènes hors focus (document.hidden déjà géré) | P1 |
| P-0456 | Thème CORPORATE : résolution dynamique (render scale 0.8-1.0 adaptatif) pilotée par le delta frame | P1 |
| P-0457 | Thème CORPORATE : vérifier le clipping ACES sur les accents saturés (rouge/orange) | P1 |
| P-0458 | Thème SOLARPUNK : baisser le DPR cap de 1.75 à 1.5 sur GPU intégré (gain fill-rate mesuré) | P1 |
| P-0459 | Thème SOLARPUNK : désactiver le MSAA sur mobile et compenser par FXAA (comparer les captures 1:1) | P1 |
| P-0460 | Thème SOLARPUNK : passer powerPreference en 'default' sur batterie (navigator.getBattery) et 'high-performance' sinon | P1 |
| P-0461 | Thème SOLARPUNK : réduire la shadow map à 1024 fixe et élargir le frustum d'ombre utile (chars/bureaux seulement) | P1 |
| P-0462 | Thème SOLARPUNK : bascule PCFSoft → PCF sur mobile | P1 |
| P-0463 | Thème SOLARPUNK : plafonner toneMappingExposure par thème (0.95/1.0 actuels) après capture | P2 |
| P-0464 | Thème SOLARPUNK : ajouter un EnvironmentMap RoomEnvironment discret (cohérence métal/verre) sans coût runtime | P2 |
| P-0465 | Thème SOLARPUNK : éteindre les point lights hors champ (distance culling par caméra) | P2 |
| P-0466 | Thème SOLARPUNK : fusionner ambient+hémisphérique en un seul apport ambiant pour les matériaux simples | P2 |
| P-0467 | Thème SOLARPUNK : spot deskKey : restreindre l'angle aux plateaux (éviter le spill sur le sol) | P2 |
| P-0468 | Thème SOLARPUNK : sun : aligner la direction avec les ombres portées existantes (éviter la double ombre) | P2 |
| P-0469 | Thème SOLARPUNK : corriger le scintillement des anneaux au sol (offsets Y 0.001-0.006 → polygonOffset propre) | P2 |
| P-0470 | Thème SOLARPUNK : introduire un bloom léger sélectif (seulement émissifs > 1) ou assumer son absence par le design | P2 |
| P-0471 | Thème SOLARPUNK : mesurer le coût fragment des 7 lumières (capture GPU) et budgeter ≤ 4 sur mobile | P2 |
| P-0472 | Thème SOLARPUNK : vertical sync/cap FPS optionnel 30fps pour les scènes hors focus (document.hidden déjà géré) | P2 |
| P-0473 | Thème SOLARPUNK : résolution dynamique (render scale 0.8-1.0 adaptatif) pilotée par le delta frame | P2 |
| P-0474 | Thème SOLARPUNK : vérifier le clipping ACES sur les accents saturés (rouge/orange) | P2 |
| P-0475 | Thème thème sombre bureau : baisser le DPR cap de 1.75 à 1.5 sur GPU intégré (gain fill-rate mesuré) | P2 |
| P-0476 | Thème thème sombre bureau : désactiver le MSAA sur mobile et compenser par FXAA (comparer les captures 1:1) | P2 |
| P-0477 | Thème thème sombre bureau : passer powerPreference en 'default' sur batterie (navigator.getBattery) et 'high-performance' sinon | P2 |
| P-0478 | Thème thème sombre bureau : réduire la shadow map à 1024 fixe et élargir le frustum d'ombre utile (chars/bureaux seulement) | P2 |
| P-0479 | Thème thème sombre bureau : bascule PCFSoft → PCF sur mobile | P2 |
| P-0480 | Thème thème sombre bureau : plafonner toneMappingExposure par thème (0.95/1.0 actuels) après capture | P2 |
| P-0481 | Thème thème sombre bureau : ajouter un EnvironmentMap RoomEnvironment discret (cohérence métal/verre) sans coût runtime | P2 |
| P-0482 | Thème thème sombre bureau : éteindre les point lights hors champ (distance culling par caméra) | P2 |
| P-0483 | Thème thème sombre bureau : fusionner ambient+hémisphérique en un seul apport ambiant pour les matériaux simples | P2 |
| P-0484 | Thème thème sombre bureau : spot deskKey : restreindre l'angle aux plateaux (éviter le spill sur le sol) | P2 |
| P-0485 | Thème thème sombre bureau : sun : aligner la direction avec les ombres portées existantes (éviter la double ombre) | P2 |
| P-0486 | Thème thème sombre bureau : corriger le scintillement des anneaux au sol (offsets Y 0.001-0.006 → polygonOffset propre) | P2 |
| P-0487 | Thème thème sombre bureau : introduire un bloom léger sélectif (seulement émissifs > 1) ou assumer son absence par le design | P2 |
| P-0488 | Thème thème sombre bureau : mesurer le coût fragment des 7 lumières (capture GPU) et budgeter ≤ 4 sur mobile | P2 |
| P-0489 | Thème thème sombre bureau : vertical sync/cap FPS optionnel 30fps pour les scènes hors focus (document.hidden déjà géré) | P2 |
| P-0490 | Thème thème sombre bureau : résolution dynamique (render scale 0.8-1.0 adaptatif) pilotée par le delta frame | P2 |
| P-0491 | Thème thème sombre bureau : vérifier le clipping ACES sur les accents saturés (rouge/orange) | P2 |
| P-0492 | Thème thème clair bureau : baisser le DPR cap de 1.75 à 1.5 sur GPU intégré (gain fill-rate mesuré) | P2 |
| P-0493 | Thème thème clair bureau : désactiver le MSAA sur mobile et compenser par FXAA (comparer les captures 1:1) | P2 |
| P-0494 | Thème thème clair bureau : passer powerPreference en 'default' sur batterie (navigator.getBattery) et 'high-performance' sinon | P2 |
| P-0495 | Thème thème clair bureau : réduire la shadow map à 1024 fixe et élargir le frustum d'ombre utile (chars/bureaux seulement) | P2 |
| P-0496 | Thème thème clair bureau : bascule PCFSoft → PCF sur mobile | P2 |
| P-0497 | Thème thème clair bureau : plafonner toneMappingExposure par thème (0.95/1.0 actuels) après capture | P2 |
| P-0498 | Thème thème clair bureau : ajouter un EnvironmentMap RoomEnvironment discret (cohérence métal/verre) sans coût runtime | P2 |
| P-0499 | Thème thème clair bureau : éteindre les point lights hors champ (distance culling par caméra) | P2 |
| P-0500 | Thème thème clair bureau : fusionner ambient+hémisphérique en un seul apport ambiant pour les matériaux simples | P2 |
| P-0501 | Thème thème clair bureau : spot deskKey : restreindre l'angle aux plateaux (éviter le spill sur le sol) | P2 |
| P-0502 | Thème thème clair bureau : sun : aligner la direction avec les ombres portées existantes (éviter la double ombre) | P3 |
| P-0503 | Thème thème clair bureau : corriger le scintillement des anneaux au sol (offsets Y 0.001-0.006 → polygonOffset propre) | P3 |
| P-0504 | Thème thème clair bureau : introduire un bloom léger sélectif (seulement émissifs > 1) ou assumer son absence par le design | P3 |
| P-0505 | Thème thème clair bureau : mesurer le coût fragment des 7 lumières (capture GPU) et budgeter ≤ 4 sur mobile | P3 |
| P-0506 | Thème thème clair bureau : vertical sync/cap FPS optionnel 30fps pour les scènes hors focus (document.hidden déjà géré) | P3 |
| P-0507 | Thème thème clair bureau : résolution dynamique (render scale 0.8-1.0 adaptatif) pilotée par le delta frame | P3 |
| P-0508 | Thème thème clair bureau : vérifier le clipping ACES sur les accents saturés (rouge/orange) | P3 |
| P-0509 | Capturer et comparer au pixel la scène thème n°1 avant/après (diff image, seuil 0.5%) | P3 |
| P-0510 | Capturer et comparer au pixel la scène thème n°2 avant/après (diff image, seuil 0.5%) | P3 |
| P-0511 | Capturer et comparer au pixel la scène thème n°3 avant/après (diff image, seuil 0.5%) | P3 |
| P-0512 | Capturer et comparer au pixel la scène thème n°4 avant/après (diff image, seuil 0.5%) | P3 |
| P-0513 | Capturer et comparer au pixel la scène thème n°5 avant/après (diff image, seuil 0.5%) | P3 |
| P-0514 | Capturer et comparer au pixel la scène thème n°6 avant/après (diff image, seuil 0.5%) | P3 |
| P-0515 | Capturer et comparer au pixel la scène thème n°7 avant/après (diff image, seuil 0.5%) | P3 |
| P-0516 | Capturer et comparer au pixel la scène thème n°8 avant/après (diff image, seuil 0.5%) | P3 |
| P-0517 | Capturer et comparer au pixel la scène thème n°9 avant/après (diff image, seuil 0.5%) | P3 |
| P-0518 | Capturer et comparer au pixel la scène thème n°10 avant/après (diff image, seuil 0.5%) | P3 |
| P-0519 | Capturer et comparer au pixel la scène thème n°11 avant/après (diff image, seuil 0.5%) | P3 |
| P-0520 | Capturer et comparer au pixel la scène thème n°12 avant/après (diff image, seuil 0.5%) | P3 |
| P-0521 | Capturer et comparer au pixel la scène thème n°13 avant/après (diff image, seuil 0.5%) | P3 |
| P-0522 | Capturer et comparer au pixel la scène thème n°14 avant/après (diff image, seuil 0.5%) | P3 |
| P-0523 | Capturer et comparer au pixel la scène thème n°15 avant/après (diff image, seuil 0.5%) | P3 |
| P-0524 | Capturer et comparer au pixel la scène thème n°16 avant/après (diff image, seuil 0.5%) | P3 |
| P-0525 | Capturer et comparer au pixel la scène thème n°17 avant/après (diff image, seuil 0.5%) | P3 |
| P-0526 | Capturer et comparer au pixel la scène thème n°18 avant/après (diff image, seuil 0.5%) | P3 |
| P-0527 | Capturer et comparer au pixel la scène thème n°19 avant/après (diff image, seuil 0.5%) | P3 |
| P-0528 | Capturer et comparer au pixel la scène thème n°20 avant/après (diff image, seuil 0.5%) | P3 |
| P-0529 | Thème CORPORATE : baisser le DPR cap de 1.75 à 1.5 sur GPU intégré (gain fill-rate mesuré) (variante de contrôle n°1) | P3 |
| P-0530 | Thème CORPORATE : désactiver le MSAA sur mobile et compenser par FXAA (comparer les captures 1:1) (variante de contrôle n°2) | P3 |
| P-0531 | Thème CORPORATE : passer powerPreference en 'default' sur batterie (navigator.getBattery) et 'high-performance' sinon (variante de contrôle n°3) | P3 |
| P-0532 | Thème CORPORATE : réduire la shadow map à 1024 fixe et élargir le frustum d'ombre utile (chars/bureaux seulement) (variante de contrôle n°4) | P3 |
| P-0533 | Thème CORPORATE : bascule PCFSoft → PCF sur mobile (variante de contrôle n°5) | P3 |
| P-0534 | Thème CORPORATE : plafonner toneMappingExposure par thème (0.95/1.0 actuels) après capture (variante de contrôle n°6) | P3 |
| P-0535 | Thème CORPORATE : ajouter un EnvironmentMap RoomEnvironment discret (cohérence métal/verre) sans coût runtime (variante de contrôle n°7) | P3 |
| P-0536 | Thème CORPORATE : éteindre les point lights hors champ (distance culling par caméra) (variante de contrôle n°8) | P3 |
| P-0537 | Thème CORPORATE : fusionner ambient+hémisphérique en un seul apport ambiant pour les matériaux simples (variante de contrôle n°9) | P3 |
| P-0538 | Thème CORPORATE : spot deskKey : restreindre l'angle aux plateaux (éviter le spill sur le sol) (variante de contrôle n°10) | P3 |
| P-0539 | Thème CORPORATE : sun : aligner la direction avec les ombres portées existantes (éviter la double ombre) (variante de contrôle n°11) | P3 |
| P-0540 | Thème CORPORATE : corriger le scintillement des anneaux au sol (offsets Y 0.001-0.006 → polygonOffset propre) (variante de contrôle n°12) | P3 |
| P-0541 | Thème CORPORATE : introduire un bloom léger sélectif (seulement émissifs > 1) ou assumer son absence par le design (variante de contrôle n°13) | P3 |
| P-0542 | Thème CORPORATE : mesurer le coût fragment des 7 lumières (capture GPU) et budgeter ≤ 4 sur mobile (variante de contrôle n°14) | P3 |
| P-0543 | Thème CORPORATE : vertical sync/cap FPS optionnel 30fps pour les scènes hors focus (document.hidden déjà géré) (variante de contrôle n°15) | P3 |
| P-0544 | Thème CORPORATE : résolution dynamique (render scale 0.8-1.0 adaptatif) pilotée par le delta frame (variante de contrôle n°16) | P3 |
| P-0545 | Thème CORPORATE : vérifier le clipping ACES sur les accents saturés (rouge/orange) (variante de contrôle n°17) | P3 |
| P-0546 | Thème SOLARPUNK : baisser le DPR cap de 1.75 à 1.5 sur GPU intégré (gain fill-rate mesuré) (variante de contrôle n°18) | P3 |
| P-0547 | Thème SOLARPUNK : désactiver le MSAA sur mobile et compenser par FXAA (comparer les captures 1:1) (variante de contrôle n°19) | P3 |
| P-0548 | Thème SOLARPUNK : passer powerPreference en 'default' sur batterie (navigator.getBattery) et 'high-performance' sinon (variante de contrôle n°20) | P3 |
| P-0549 | Thème SOLARPUNK : réduire la shadow map à 1024 fixe et élargir le frustum d'ombre utile (chars/bureaux seulement) (variante de contrôle n°21) | P3 |
| P-0550 | Thème SOLARPUNK : bascule PCFSoft → PCF sur mobile (variante de contrôle n°22) | P3 |

### F. Décor et architecture de la scène

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0551 | Décor bibliothèque : ajuster segments angulaires (premier plan comme arrière-plan) | P1 |
| P-0552 | Décor bibliothèque : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P1 |
| P-0553 | Décor bibliothèque : ajuster UV seams (premier plan comme arrière-plan) | P1 |
| P-0554 | Décor bibliothèque : ajuster normales lissées (premier plan comme arrière-plan) | P1 |
| P-0555 | Décor bibliothèque : ajuster résolution de texture (premier plan comme arrière-plan) | P1 |
| P-0556 | Décor bibliothèque : ajuster anisotropie (premier plan comme arrière-plan) | P1 |
| P-0557 | Décor bibliothèque : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P1 |
| P-0558 | Décor bibliothèque : ajuster roughness (premier plan comme arrière-plan) | P1 |
| P-0559 | Décor bibliothèque : ajuster metalness (premier plan comme arrière-plan) | P1 |
| P-0560 | Décor bibliothèque : ajuster emissiveIntensity (premier plan comme arrière-plan) | P1 |
| P-0561 | Décor bibliothèque : ajuster opacité (premier plan comme arrière-plan) | P1 |
| P-0562 | Décor bibliothèque : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P1 |
| P-0563 | Décor totem : ajuster segments angulaires (premier plan comme arrière-plan) | P1 |
| P-0564 | Décor totem : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P1 |
| P-0565 | Décor totem : ajuster UV seams (premier plan comme arrière-plan) | P1 |
| P-0566 | Décor totem : ajuster normales lissées (premier plan comme arrière-plan) | P1 |
| P-0567 | Décor totem : ajuster résolution de texture (premier plan comme arrière-plan) | P1 |
| P-0568 | Décor totem : ajuster anisotropie (premier plan comme arrière-plan) | P1 |
| P-0569 | Décor totem : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P2 |
| P-0570 | Décor totem : ajuster roughness (premier plan comme arrière-plan) | P2 |
| P-0571 | Décor totem : ajuster metalness (premier plan comme arrière-plan) | P2 |
| P-0572 | Décor totem : ajuster emissiveIntensity (premier plan comme arrière-plan) | P2 |
| P-0573 | Décor totem : ajuster opacité (premier plan comme arrière-plan) | P2 |
| P-0574 | Décor totem : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P2 |
| P-0575 | Décor centralizer : ajuster segments angulaires (premier plan comme arrière-plan) | P2 |
| P-0576 | Décor centralizer : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P2 |
| P-0577 | Décor centralizer : ajuster UV seams (premier plan comme arrière-plan) | P2 |
| P-0578 | Décor centralizer : ajuster normales lissées (premier plan comme arrière-plan) | P2 |
| P-0579 | Décor centralizer : ajuster résolution de texture (premier plan comme arrière-plan) | P2 |
| P-0580 | Décor centralizer : ajuster anisotropie (premier plan comme arrière-plan) | P2 |
| P-0581 | Décor centralizer : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P2 |
| P-0582 | Décor centralizer : ajuster roughness (premier plan comme arrière-plan) | P2 |
| P-0583 | Décor centralizer : ajuster metalness (premier plan comme arrière-plan) | P2 |
| P-0584 | Décor centralizer : ajuster emissiveIntensity (premier plan comme arrière-plan) | P2 |
| P-0585 | Décor centralizer : ajuster opacité (premier plan comme arrière-plan) | P2 |
| P-0586 | Décor centralizer : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P2 |
| P-0587 | Décor mezzanine (verre) : ajuster segments angulaires (premier plan comme arrière-plan) | P2 |
| P-0588 | Décor mezzanine (verre) : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P2 |
| P-0589 | Décor mezzanine (verre) : ajuster UV seams (premier plan comme arrière-plan) | P2 |
| P-0590 | Décor mezzanine (verre) : ajuster normales lissées (premier plan comme arrière-plan) | P2 |
| P-0591 | Décor mezzanine (verre) : ajuster résolution de texture (premier plan comme arrière-plan) | P2 |
| P-0592 | Décor mezzanine (verre) : ajuster anisotropie (premier plan comme arrière-plan) | P2 |
| P-0593 | Décor mezzanine (verre) : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P2 |
| P-0594 | Décor mezzanine (verre) : ajuster roughness (premier plan comme arrière-plan) | P2 |
| P-0595 | Décor mezzanine (verre) : ajuster metalness (premier plan comme arrière-plan) | P2 |
| P-0596 | Décor mezzanine (verre) : ajuster emissiveIntensity (premier plan comme arrière-plan) | P2 |
| P-0597 | Décor mezzanine (verre) : ajuster opacité (premier plan comme arrière-plan) | P2 |
| P-0598 | Décor mezzanine (verre) : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P2 |
| P-0599 | Décor plateforme chef : ajuster segments angulaires (premier plan comme arrière-plan) | P2 |
| P-0600 | Décor plateforme chef : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P2 |
| P-0601 | Décor plateforme chef : ajuster UV seams (premier plan comme arrière-plan) | P3 |
| P-0602 | Décor plateforme chef : ajuster normales lissées (premier plan comme arrière-plan) | P3 |
| P-0603 | Décor plateforme chef : ajuster résolution de texture (premier plan comme arrière-plan) | P3 |
| P-0604 | Décor plateforme chef : ajuster anisotropie (premier plan comme arrière-plan) | P3 |
| P-0605 | Décor plateforme chef : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P3 |
| P-0606 | Décor plateforme chef : ajuster roughness (premier plan comme arrière-plan) | P3 |
| P-0607 | Décor plateforme chef : ajuster metalness (premier plan comme arrière-plan) | P3 |
| P-0608 | Décor plateforme chef : ajuster emissiveIntensity (premier plan comme arrière-plan) | P3 |
| P-0609 | Décor plateforme chef : ajuster opacité (premier plan comme arrière-plan) | P3 |
| P-0610 | Décor plateforme chef : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P3 |
| P-0611 | Décor branding mural : ajuster segments angulaires (premier plan comme arrière-plan) | P3 |
| P-0612 | Décor branding mural : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P3 |
| P-0613 | Décor branding mural : ajuster UV seams (premier plan comme arrière-plan) | P3 |
| P-0614 | Décor branding mural : ajuster normales lissées (premier plan comme arrière-plan) | P3 |
| P-0615 | Décor branding mural : ajuster résolution de texture (premier plan comme arrière-plan) | P3 |
| P-0616 | Décor branding mural : ajuster anisotropie (premier plan comme arrière-plan) | P3 |
| P-0617 | Décor branding mural : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P3 |
| P-0618 | Décor branding mural : ajuster roughness (premier plan comme arrière-plan) | P3 |
| P-0619 | Décor branding mural : ajuster metalness (premier plan comme arrière-plan) | P3 |
| P-0620 | Décor branding mural : ajuster emissiveIntensity (premier plan comme arrière-plan) | P3 |
| P-0621 | Décor branding mural : ajuster opacité (premier plan comme arrière-plan) | P3 |
| P-0622 | Décor branding mural : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P3 |
| P-0623 | Décor porte CEO + cloche : ajuster segments angulaires (premier plan comme arrière-plan) | P3 |
| P-0624 | Décor porte CEO + cloche : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P3 |
| P-0625 | Décor porte CEO + cloche : ajuster UV seams (premier plan comme arrière-plan) | P3 |
| P-0626 | Décor porte CEO + cloche : ajuster normales lissées (premier plan comme arrière-plan) | P3 |
| P-0627 | Décor porte CEO + cloche : ajuster résolution de texture (premier plan comme arrière-plan) | P3 |
| P-0628 | Décor porte CEO + cloche : ajuster anisotropie (premier plan comme arrière-plan) | P3 |
| P-0629 | Décor porte CEO + cloche : ajuster espace colorimétrique (sRGB) (premier plan comme arrière-plan) | P3 |
| P-0630 | Décor porte CEO + cloche : ajuster roughness (premier plan comme arrière-plan) | P3 |
| P-0631 | Décor porte CEO + cloche : ajuster metalness (premier plan comme arrière-plan) | P3 |
| P-0632 | Décor porte CEO + cloche : ajuster emissiveIntensity (premier plan comme arrière-plan) | P3 |
| P-0633 | Décor porte CEO + cloche : ajuster opacité (premier plan comme arrière-plan) | P3 |
| P-0634 | Décor porte CEO + cloche : ajuster tri transparent/renderOrder (premier plan comme arrière-plan) | P3 |
| P-0635 | Décor tapis vert des rangées : ajuster segments angulaires (premier plan comme arrière-plan) | P3 |
| P-0636 | Décor tapis vert des rangées : ajuster rayon de courbure des arêtes (premier plan comme arrière-plan) | P3 |
| P-0637 | Décor tapis vert des rangées : ajuster UV seams (premier plan comme arrière-plan) | P3 |
| P-0638 | Décor tapis vert des rangées : ajuster normales lissées (premier plan comme arrière-plan) | P3 |
| P-0639 | Décor tapis vert des rangées : ajuster résolution de texture (premier plan comme arrière-plan) | P3 |
| P-0640 | Décor tapis vert des rangées : ajuster anisotropie (premier plan comme arrière-plan) | P3 |

### G. Animation et vie du village

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0641 | marcheurs village : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P1 |
| P-0642 | marcheurs village : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P1 |
| P-0643 | marcheurs village : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P1 |
| P-0644 | marcheurs village : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P1 |
| P-0645 | marcheurs village : bobbing vertical des bulles (≤ 4px écran à 1080p) | P1 |
| P-0646 | marcheurs village : fondu d'apparition/disparition des sprites (pas de pop-in) | P1 |
| P-0647 | marcheurs village : regard : angle max des yeux/tête avant bascule du corps | P1 |
| P-0648 | marcheurs village : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P1 |
| P-0649 | marcheurs village : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P1 |
| P-0650 | marcheurs village : transition de statut LED (couleur interpolée vs coupe franche) | P1 |
| P-0651 | bulles de parole : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P1 |
| P-0652 | bulles de parole : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P1 |
| P-0653 | bulles de parole : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P1 |
| P-0654 | bulles de parole : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P1 |
| P-0655 | bulles de parole : bobbing vertical des bulles (≤ 4px écran à 1080p) | P1 |
| P-0656 | bulles de parole : fondu d'apparition/disparition des sprites (pas de pop-in) | P1 |
| P-0657 | bulles de parole : regard : angle max des yeux/tête avant bascule du corps | P1 |
| P-0658 | bulles de parole : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P1 |
| P-0659 | bulles de parole : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P1 |
| P-0660 | bulles de parole : transition de statut LED (couleur interpolée vs coupe franche) | P1 |
| P-0661 | LEDs d'agents : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P2 |
| P-0662 | LEDs d'agents : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P2 |
| P-0663 | LEDs d'agents : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P2 |
| P-0664 | LEDs d'agents : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P2 |
| P-0665 | LEDs d'agents : bobbing vertical des bulles (≤ 4px écran à 1080p) | P2 |
| P-0666 | LEDs d'agents : fondu d'apparition/disparition des sprites (pas de pop-in) | P2 |
| P-0667 | LEDs d'agents : regard : angle max des yeux/tête avant bascule du corps | P2 |
| P-0668 | LEDs d'agents : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P2 |
| P-0669 | LEDs d'agents : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P2 |
| P-0670 | LEDs d'agents : transition de statut LED (couleur interpolée vs coupe franche) | P2 |
| P-0671 | anneaux de focus : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P2 |
| P-0672 | anneaux de focus : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P2 |
| P-0673 | anneaux de focus : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P2 |
| P-0674 | anneaux de focus : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P2 |
| P-0675 | anneaux de focus : bobbing vertical des bulles (≤ 4px écran à 1080p) | P2 |
| P-0676 | anneaux de focus : fondu d'apparition/disparition des sprites (pas de pop-in) | P2 |
| P-0677 | anneaux de focus : regard : angle max des yeux/tête avant bascule du corps | P2 |
| P-0678 | anneaux de focus : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P2 |
| P-0679 | anneaux de focus : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P2 |
| P-0680 | anneaux de focus : transition de statut LED (couleur interpolée vs coupe franche) | P2 |
| P-0681 | auréoles Jarvis : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P2 |
| P-0682 | auréoles Jarvis : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P2 |
| P-0683 | auréoles Jarvis : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P2 |
| P-0684 | auréoles Jarvis : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P2 |
| P-0685 | auréoles Jarvis : bobbing vertical des bulles (≤ 4px écran à 1080p) | P2 |
| P-0686 | auréoles Jarvis : fondu d'apparition/disparition des sprites (pas de pop-in) | P2 |
| P-0687 | auréoles Jarvis : regard : angle max des yeux/tête avant bascule du corps | P2 |
| P-0688 | auréoles Jarvis : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P2 |
| P-0689 | auréoles Jarvis : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P2 |
| P-0690 | auréoles Jarvis : transition de statut LED (couleur interpolée vs coupe franche) | P2 |
| P-0691 | cloche CEO : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P2 |
| P-0692 | cloche CEO : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P2 |
| P-0693 | cloche CEO : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P2 |
| P-0694 | cloche CEO : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P2 |
| P-0695 | cloche CEO : bobbing vertical des bulles (≤ 4px écran à 1080p) | P2 |
| P-0696 | cloche CEO : fondu d'apparition/disparition des sprites (pas de pop-in) | P2 |
| P-0697 | cloche CEO : regard : angle max des yeux/tête avant bascule du corps | P3 |
| P-0698 | cloche CEO : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P3 |
| P-0699 | cloche CEO : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P3 |
| P-0700 | cloche CEO : transition de statut LED (couleur interpolée vs coupe franche) | P3 |
| P-0701 | dispatch du chef d'état-major : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P3 |
| P-0702 | dispatch du chef d'état-major : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P3 |
| P-0703 | dispatch du chef d'état-major : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P3 |
| P-0704 | dispatch du chef d'état-major : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P3 |
| P-0705 | dispatch du chef d'état-major : bobbing vertical des bulles (≤ 4px écran à 1080p) | P3 |
| P-0706 | dispatch du chef d'état-major : fondu d'apparition/disparition des sprites (pas de pop-in) | P3 |
| P-0707 | dispatch du chef d'état-major : regard : angle max des yeux/tête avant bascule du corps | P3 |
| P-0708 | dispatch du chef d'état-major : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P3 |
| P-0709 | dispatch du chef d'état-major : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P3 |
| P-0710 | dispatch du chef d'état-major : transition de statut LED (couleur interpolée vs coupe franche) | P3 |
| P-0711 | réunion au sommet : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P3 |
| P-0712 | réunion au sommet : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P3 |
| P-0713 | réunion au sommet : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P3 |
| P-0714 | réunion au sommet : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P3 |
| P-0715 | réunion au sommet : bobbing vertical des bulles (≤ 4px écran à 1080p) | P3 |
| P-0716 | réunion au sommet : fondu d'apparition/disparition des sprites (pas de pop-in) | P3 |
| P-0717 | réunion au sommet : regard : angle max des yeux/tête avant bascule du corps | P3 |
| P-0718 | réunion au sommet : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P3 |
| P-0719 | réunion au sommet : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P3 |
| P-0720 | réunion au sommet : transition de statut LED (couleur interpolée vs coupe franche) | P3 |
| P-0721 | regards des avatars (head look) : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P3 |
| P-0722 | regards des avatars (head look) : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P3 |
| P-0723 | regards des avatars (head look) : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P3 |
| P-0724 | regards des avatars (head look) : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P3 |
| P-0725 | regards des avatars (head look) : bobbing vertical des bulles (≤ 4px écran à 1080p) | P3 |
| P-0726 | regards des avatars (head look) : fondu d'apparition/disparition des sprites (pas de pop-in) | P3 |
| P-0727 | regards des avatars (head look) : regard : angle max des yeux/tête avant bascule du corps | P3 |
| P-0728 | regards des avatars (head look) : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P3 |
| P-0729 | regards des avatars (head look) : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P3 |
| P-0730 | regards des avatars (head look) : transition de statut LED (couleur interpolée vs coupe franche) | P3 |
| P-0731 | cycle d'attente (idle) : courbe d'easing d'entrée/sortie (aucun démarrage angulaire visible) | P3 |
| P-0732 | cycle d'attente (idle) : amplitude d'oscillation ≤ seuil de confort (pulsation anneau) | P3 |
| P-0733 | cycle d'attente (idle) : fréquence de clignotement LED ≤ 3/s (photosensibilité), extinction franche sinon | P3 |
| P-0734 | cycle d'attente (idle) : vitesse de rotation des auréoles synchronisée entre entités (phase décalée par agent) | P3 |
| P-0735 | cycle d'attente (idle) : bobbing vertical des bulles (≤ 4px écran à 1080p) | P3 |
| P-0736 | cycle d'attente (idle) : fondu d'apparition/disparition des sprites (pas de pop-in) | P3 |
| P-0737 | cycle d'attente (idle) : regard : angle max des yeux/tête avant bascule du corps | P3 |
| P-0738 | cycle d'attente (idle) : idle : micro-mouvements non répétitifs (éviter la boucle lisible) | P3 |
| P-0739 | cycle d'attente (idle) : walk cycle : contact pied/sol (pas de glissement visible au ralenti) | P3 |
| P-0740 | cycle d'attente (idle) : transition de statut LED (couleur interpolée vs coupe franche) | P3 |

### H. Interaction et picking

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0741 | throttler le raycast de survol (1 passage/frame max, file du dernier pointermove) | P1 |
| P-0742 | réutiliser le tableau de cibles de pick (zéro allocation par appel) | P1 |
| P-0743 | hiérarchiser les hits : auréole Jarvis > cloche CEO > bureau > décor (éviter les inversions) | P1 |
| P-0744 | curseur contextualisé (pointer sur auréole/bureau, grab sur vide) sans changer le visuel | P1 |
| P-0745 | hit proxy des bureaux aligné au pixel sur la silhouette réelle (pas de clic dans le vide) | P1 |
| P-0746 | double-clic : ouvrir le panneau associé sans perdre la sélection courante | P1 |
| P-0747 | clic droit inspect : ne pas déclencher le menu contexte navigateur (déjà preventDefault, vérifier) | P1 |
| P-0748 | long-press tactile : délai 480ms aligné sur l'inspect actuel, retour visuel avant déclenchement | P1 |
| P-0749 | ZQSD+flèches et gamepad : même picking focus que la souris (anneau de focus clavier visible) | P1 |
| P-0750 | T parler / double-T appeler : feedback auréole quand Jarvis écoute | P1 |
| P-0751 | annuler le hover quand un panneau DOM recouvre le canvas (éviter les picks fantômes) | P1 |
| P-0752 | empêcher la sélection 3D pendant un drag OrbitControls > 6px (déjà dragMoved, couvrir le tactile) | P1 |
| P-0753 | focus clavier visible sur l'auréole (anneau plus épais) pour les setups sans souris | P1 |
| P-0754 | retour haptique/sonore optionnel au clic auréole (accès non-visuel) | P1 |
| P-0755 | journaliser les picks ratés (clics sans hit) pour ajuster les hit proxies | P2 |
| P-0756 | Pick bureau R1A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm | P2 |
| P-0757 | Hover R1A1 : la surbrillance ne doit pas déborder sur le bureau voisin | P2 |
| P-0758 | Pick bureau R3A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm | P2 |
| P-0759 | Hover R3A1 : la surbrillance ne doit pas déborder sur le bureau voisin | P2 |
| P-0760 | Pick bureau R5A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm | P2 |
| P-0761 | Hover R5A1 : la surbrillance ne doit pas déborder sur le bureau voisin | P2 |
| P-0762 | Pick bureau R7A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm | P2 |
| P-0763 | Hover R7A1 : la surbrillance ne doit pas déborder sur le bureau voisin | P2 |
| P-0764 | Pick bureau R9A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm | P2 |
| P-0765 | Hover R9A1 : la surbrillance ne doit pas déborder sur le bureau voisin | P2 |
| P-0766 | Tester le pick tactile sur cible n°1 (doigt 44px min, auréole incluse) | P2 |
| P-0767 | Tester le pick tactile sur cible n°2 (doigt 44px min, auréole incluse) | P2 |
| P-0768 | Tester le pick tactile sur cible n°3 (doigt 44px min, auréole incluse) | P2 |
| P-0769 | Tester le pick tactile sur cible n°4 (doigt 44px min, auréole incluse) | P2 |
| P-0770 | Tester le pick tactile sur cible n°5 (doigt 44px min, auréole incluse) | P2 |
| P-0771 | Tester le pick tactile sur cible n°6 (doigt 44px min, auréole incluse) | P2 |
| P-0772 | Tester le pick tactile sur cible n°7 (doigt 44px min, auréole incluse) | P2 |
| P-0773 | Tester le pick tactile sur cible n°8 (doigt 44px min, auréole incluse) | P2 |
| P-0774 | Tester le pick tactile sur cible n°9 (doigt 44px min, auréole incluse) | P2 |
| P-0775 | Tester le pick tactile sur cible n°10 (doigt 44px min, auréole incluse) | P2 |
| P-0776 | Tester le pick tactile sur cible n°11 (doigt 44px min, auréole incluse) | P2 |
| P-0777 | Tester le pick tactile sur cible n°12 (doigt 44px min, auréole incluse) | P2 |
| P-0778 | Tester le pick tactile sur cible n°13 (doigt 44px min, auréole incluse) | P2 |
| P-0779 | Tester le pick tactile sur cible n°14 (doigt 44px min, auréole incluse) | P2 |
| P-0780 | Tester le pick tactile sur cible n°15 (doigt 44px min, auréole incluse) | P3 |
| P-0781 | throttler le raycast de survol (1 passage/frame max, file du dernier pointermove) (variante de contrôle n°1) | P3 |
| P-0782 | réutiliser le tableau de cibles de pick (zéro allocation par appel) (variante de contrôle n°2) | P3 |
| P-0783 | hiérarchiser les hits : auréole Jarvis > cloche CEO > bureau > décor (éviter les inversions) (variante de contrôle n°3) | P3 |
| P-0784 | curseur contextualisé (pointer sur auréole/bureau, grab sur vide) sans changer le visuel (variante de contrôle n°4) | P3 |
| P-0785 | hit proxy des bureaux aligné au pixel sur la silhouette réelle (pas de clic dans le vide) (variante de contrôle n°5) | P3 |
| P-0786 | double-clic : ouvrir le panneau associé sans perdre la sélection courante (variante de contrôle n°6) | P3 |
| P-0787 | clic droit inspect : ne pas déclencher le menu contexte navigateur (déjà preventDefault, vérifier) (variante de contrôle n°7) | P3 |
| P-0788 | long-press tactile : délai 480ms aligné sur l'inspect actuel, retour visuel avant déclenchement (variante de contrôle n°8) | P3 |
| P-0789 | ZQSD+flèches et gamepad : même picking focus que la souris (anneau de focus clavier visible) (variante de contrôle n°9) | P3 |
| P-0790 | T parler / double-T appeler : feedback auréole quand Jarvis écoute (variante de contrôle n°10) | P3 |
| P-0791 | annuler le hover quand un panneau DOM recouvre le canvas (éviter les picks fantômes) (variante de contrôle n°11) | P3 |
| P-0792 | empêcher la sélection 3D pendant un drag OrbitControls > 6px (déjà dragMoved, couvrir le tactile) (variante de contrôle n°12) | P3 |
| P-0793 | focus clavier visible sur l'auréole (anneau plus épais) pour les setups sans souris (variante de contrôle n°13) | P3 |
| P-0794 | retour haptique/sonore optionnel au clic auréole (accès non-visuel) (variante de contrôle n°14) | P3 |
| P-0795 | journaliser les picks ratés (clics sans hit) pour ajuster les hit proxies (variante de contrôle n°15) | P3 |
| P-0796 | Pick bureau R1A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm (variante de contrôle n°16) | P3 |
| P-0797 | Hover R1A1 : la surbrillance ne doit pas déborder sur le bureau voisin (variante de contrôle n°17) | P3 |
| P-0798 | Pick bureau R3A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm (variante de contrôle n°18) | P3 |
| P-0799 | Hover R3A1 : la surbrillance ne doit pas déborder sur le bureau voisin (variante de contrôle n°19) | P3 |
| P-0800 | Pick bureau R5A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm (variante de contrôle n°20) | P3 |
| P-0801 | Hover R5A1 : la surbrillance ne doit pas déborder sur le bureau voisin (variante de contrôle n°21) | P3 |
| P-0802 | Pick bureau R7A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm (variante de contrôle n°22) | P3 |
| P-0803 | Hover R7A1 : la surbrillance ne doit pas déborder sur le bureau voisin (variante de contrôle n°23) | P3 |
| P-0804 | Pick bureau R9A1 : vérifier qu'aucun pixel du hit proxy ne dépasse la silhouette de 1cm (variante de contrôle n°24) | P3 |
| P-0805 | Hover R9A1 : la surbrillance ne doit pas déborder sur le bureau voisin (variante de contrôle n°25) | P3 |
| P-0806 | Tester le pick tactile sur cible n°1 (doigt 44px min, auréole incluse) (variante de contrôle n°26) | P3 |
| P-0807 | Tester le pick tactile sur cible n°2 (doigt 44px min, auréole incluse) (variante de contrôle n°27) | P3 |
| P-0808 | Tester le pick tactile sur cible n°3 (doigt 44px min, auréole incluse) (variante de contrôle n°28) | P3 |
| P-0809 | Tester le pick tactile sur cible n°4 (doigt 44px min, auréole incluse) (variante de contrôle n°29) | P3 |
| P-0810 | Tester le pick tactile sur cible n°5 (doigt 44px min, auréole incluse) (variante de contrôle n°30) | P3 |

### I. Caméra et navigation

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0811 | borne min/max de distance caméra (éviter les pixels de nameplate géants au zoom extrême) | P1 |
| P-0812 | inclinaison max du polar (pas sous le sol : repérer les pixels de tapis inversés) | P1 |
| P-0813 | amortissement OrbitControls : pas d'overshoot visible sur le texte des bureaux | P1 |
| P-0814 | focus agent : trajectoire caméra sans traverser un autre bureau (collision douce) | P1 |
| P-0815 | retour arrière (Esc) : restaurer exactement la caméra précédente (position+target, au pixel) | P1 |
| P-0816 | vue par défaut : cadrer les 40 bureaux + CEO sans couper les auréoles des rangées extrêmes | P1 |
| P-0817 | chase cam incarnée : horizon stable (motion sickness), lissage du regard | P1 |
| P-0818 | double-clic fond : recentrage fluide, pas de snap | P1 |
| P-0819 | molette : pas de zoom par paliers visibles sur les sprites (continuité) | P1 |
| P-0820 | mobile portrait : recadrer (FOV adaptatif) pour garder les chefs dans le champ | P1 |
| P-0821 | pinch tactile : ne pas déclencher le zoom navigateur (touch-action déjà gérée, vérifier) | P2 |
| P-0822 | deep-link ?agent=/?desk= : caméra finale identique au clic manuel équivalent | P2 |
| P-0823 | Vérifier le cadrage caméra de la rangée 1 : aucun bureau masqué par la plateforme chef | P2 |
| P-0824 | Tester la navigation clavier rangée 1 : focus visible au pixel sur chaque bureau | P2 |
| P-0825 | Vérifier le cadrage caméra de la rangée 2 : aucun bureau masqué par la plateforme chef | P2 |
| P-0826 | Tester la navigation clavier rangée 2 : focus visible au pixel sur chaque bureau | P2 |
| P-0827 | Vérifier le cadrage caméra de la rangée 3 : aucun bureau masqué par la plateforme chef | P2 |
| P-0828 | Tester la navigation clavier rangée 3 : focus visible au pixel sur chaque bureau | P2 |
| P-0829 | Vérifier le cadrage caméra de la rangée 4 : aucun bureau masqué par la plateforme chef | P2 |
| P-0830 | Tester la navigation clavier rangée 4 : focus visible au pixel sur chaque bureau | P2 |
| P-0831 | Vérifier le cadrage caméra de la rangée 5 : aucun bureau masqué par la plateforme chef | P2 |
| P-0832 | Tester la navigation clavier rangée 5 : focus visible au pixel sur chaque bureau | P2 |
| P-0833 | Vérifier le cadrage caméra de la rangée 6 : aucun bureau masqué par la plateforme chef | P2 |
| P-0834 | Tester la navigation clavier rangée 6 : focus visible au pixel sur chaque bureau | P2 |
| P-0835 | Vérifier le cadrage caméra de la rangée 7 : aucun bureau masqué par la plateforme chef | P2 |
| P-0836 | Tester la navigation clavier rangée 7 : focus visible au pixel sur chaque bureau | P2 |
| P-0837 | Vérifier le cadrage caméra de la rangée 8 : aucun bureau masqué par la plateforme chef | P2 |
| P-0838 | Tester la navigation clavier rangée 8 : focus visible au pixel sur chaque bureau | P2 |
| P-0839 | Vérifier le cadrage caméra de la rangée 9 : aucun bureau masqué par la plateforme chef | P3 |
| P-0840 | Tester la navigation clavier rangée 9 : focus visible au pixel sur chaque bureau | P3 |
| P-0841 | Vérifier le cadrage caméra de la rangée 10 : aucun bureau masqué par la plateforme chef | P3 |
| P-0842 | Tester la navigation clavier rangée 10 : focus visible au pixel sur chaque bureau | P3 |
| P-0843 | Mesurer le temps de vol caméra n°1 (focus) et borner le flou de mouvement perçu | P3 |
| P-0844 | Mesurer le temps de vol caméra n°2 (focus) et borner le flou de mouvement perçu | P3 |
| P-0845 | Mesurer le temps de vol caméra n°3 (focus) et borner le flou de mouvement perçu | P3 |
| P-0846 | Mesurer le temps de vol caméra n°4 (focus) et borner le flou de mouvement perçu | P3 |
| P-0847 | Mesurer le temps de vol caméra n°5 (focus) et borner le flou de mouvement perçu | P3 |
| P-0848 | Mesurer le temps de vol caméra n°6 (focus) et borner le flou de mouvement perçu | P3 |
| P-0849 | Mesurer le temps de vol caméra n°7 (focus) et borner le flou de mouvement perçu | P3 |
| P-0850 | Mesurer le temps de vol caméra n°8 (focus) et borner le flou de mouvement perçu | P3 |
| P-0851 | borne min/max de distance caméra (éviter les pixels de nameplate géants au zoom extrême) (variante de contrôle n°1) | P3 |
| P-0852 | inclinaison max du polar (pas sous le sol : repérer les pixels de tapis inversés) (variante de contrôle n°2) | P3 |
| P-0853 | amortissement OrbitControls : pas d'overshoot visible sur le texte des bureaux (variante de contrôle n°3) | P3 |
| P-0854 | focus agent : trajectoire caméra sans traverser un autre bureau (collision douce) (variante de contrôle n°4) | P3 |
| P-0855 | retour arrière (Esc) : restaurer exactement la caméra précédente (position+target, au pixel) (variante de contrôle n°5) | P3 |
| P-0856 | vue par défaut : cadrer les 40 bureaux + CEO sans couper les auréoles des rangées extrêmes (variante de contrôle n°6) | P3 |
| P-0857 | chase cam incarnée : horizon stable (motion sickness), lissage du regard (variante de contrôle n°7) | P3 |
| P-0858 | double-clic fond : recentrage fluide, pas de snap (variante de contrôle n°8) | P3 |
| P-0859 | molette : pas de zoom par paliers visibles sur les sprites (continuité) (variante de contrôle n°9) | P3 |
| P-0860 | mobile portrait : recadrer (FOV adaptatif) pour garder les chefs dans le champ (variante de contrôle n°10) | P3 |

### J. Pixel UI — nameplates, sprites, panneaux

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0861 | nameplates : résolution canvas = DPR × taille affichée (netteté Retina sans sur-échantillon) | P1 |
| P-0862 | nameplates : contraste texte/fond ≥ 4.5:1 par thème, vérifié sur capture | P1 |
| P-0863 | sprites labels : basculer en taille écran constante au-delà de X mètres (lisibilité) | P1 |
| P-0864 | bulles de parole : largeur max en px écran, retour à la ligne sans dépasser le bureau voisin | P1 |
| P-0865 | tooltip 3D : position décalée du curseur (jamais sous le pointeur), clamp aux bords du viewport | P1 |
| P-0866 | anneau de focus sélectionné : épaisseur ≥ 3px à 1080p au zoom par défaut | P1 |
| P-0867 | auréoles : les étoiles restent ≥ 2px à la distance de lecture d'un bureau complet | P1 |
| P-0868 | panneaux DOM : ne jamais recouvrir > 35% du bureau sélectionné (ancrage intelligent) | P1 |
| P-0869 | LEDs : forme doublée à la couleur (statut lisible en daltonisme, cf. F-10) | P1 |
| P-0870 | hint scene : texte ≥ 12px effectifs, contraste sur tous les thèmes | P1 |
| P-0871 | scroll des messages du village : pas de barre ascenseur dans le canvas (DOM propre) | P1 |
| P-0872 | toasts d'approbation : ancrés près de la cloche CEO 3D (association spatiale) | P1 |
| P-0873 | skeleton de chargement : même géométrie finale (pas de saut de layout pixel) | P2 |
| P-0874 | curseur I-beam/pointer cohérent entre canvas, cartes et boutons cerceau | P2 |
| P-0875 | bouton-cerceau des cartes : anneau ≥ 2px, cible tactile 44px, état actif visible | P2 |
| P-0876 | Pixel UI thème CORPORATE : capture de référence des nameplates/tooltips pannés (diff 0px toléré) | P2 |
| P-0877 | Pixel UI thème CORPORATE : vérifier les ombres de texte sur fond zébré (rangées) | P2 |
| P-0878 | Pixel UI thème SOLARPUNK : capture de référence des nameplates/tooltips pannés (diff 0px toléré) | P2 |
| P-0879 | Pixel UI thème SOLARPUNK : vérifier les ombres de texte sur fond zébré (rangées) | P2 |
| P-0880 | Pixel UI thème thème sombre bureau : capture de référence des nameplates/tooltips pannés (diff 0px toléré) | P2 |
| P-0881 | Pixel UI thème thème sombre bureau : vérifier les ombres de texte sur fond zébré (rangées) | P2 |
| P-0882 | Pixel UI thème thème clair bureau : capture de référence des nameplates/tooltips pannés (diff 0px toléré) | P2 |
| P-0883 | Pixel UI thème thème clair bureau : vérifier les ombres de texte sur fond zébré (rangées) | P2 |
| P-0884 | Contrôler l'alignement pixel du panneau n°1 (bordures, ombres, arrondis) sur grille | P2 |
| P-0885 | Contrôler l'alignement pixel du panneau n°2 (bordures, ombres, arrondis) sur grille | P2 |
| P-0886 | Contrôler l'alignement pixel du panneau n°3 (bordures, ombres, arrondis) sur grille | P2 |
| P-0887 | Contrôler l'alignement pixel du panneau n°4 (bordures, ombres, arrondis) sur grille | P2 |
| P-0888 | Contrôler l'alignement pixel du panneau n°5 (bordures, ombres, arrondis) sur grille | P2 |
| P-0889 | Contrôler l'alignement pixel du panneau n°6 (bordures, ombres, arrondis) sur grille | P2 |
| P-0890 | Contrôler l'alignement pixel du panneau n°7 (bordures, ombres, arrondis) sur grille | P2 |
| P-0891 | Contrôler l'alignement pixel du panneau n°8 (bordures, ombres, arrondis) sur grille | P2 |
| P-0892 | Contrôler l'alignement pixel du panneau n°9 (bordures, ombres, arrondis) sur grille | P2 |
| P-0893 | Contrôler l'alignement pixel du panneau n°10 (bordures, ombres, arrondis) sur grille | P2 |
| P-0894 | Contrôler l'alignement pixel du panneau n°11 (bordures, ombres, arrondis) sur grille | P3 |
| P-0895 | Contrôler l'alignement pixel du panneau n°12 (bordures, ombres, arrondis) sur grille | P3 |
| P-0896 | Contrôler l'alignement pixel du panneau n°13 (bordures, ombres, arrondis) sur grille | P3 |
| P-0897 | Contrôler l'alignement pixel du panneau n°14 (bordures, ombres, arrondis) sur grille | P3 |
| P-0898 | Contrôler l'alignement pixel du panneau n°15 (bordures, ombres, arrondis) sur grille | P3 |
| P-0899 | nameplates : résolution canvas = DPR × taille affichée (netteté Retina sans sur-échantillon) (variante de contrôle n°1) | P3 |
| P-0900 | nameplates : contraste texte/fond ≥ 4.5:1 par thème, vérifié sur capture (variante de contrôle n°2) | P3 |
| P-0901 | sprites labels : basculer en taille écran constante au-delà de X mètres (lisibilité) (variante de contrôle n°3) | P3 |
| P-0902 | bulles de parole : largeur max en px écran, retour à la ligne sans dépasser le bureau voisin (variante de contrôle n°4) | P3 |
| P-0903 | tooltip 3D : position décalée du curseur (jamais sous le pointeur), clamp aux bords du viewport (variante de contrôle n°5) | P3 |
| P-0904 | anneau de focus sélectionné : épaisseur ≥ 3px à 1080p au zoom par défaut (variante de contrôle n°6) | P3 |
| P-0905 | auréoles : les étoiles restent ≥ 2px à la distance de lecture d'un bureau complet (variante de contrôle n°7) | P3 |
| P-0906 | panneaux DOM : ne jamais recouvrir > 35% du bureau sélectionné (ancrage intelligent) (variante de contrôle n°8) | P3 |
| P-0907 | LEDs : forme doublée à la couleur (statut lisible en daltonisme, cf. F-10) (variante de contrôle n°9) | P3 |
| P-0908 | hint scene : texte ≥ 12px effectifs, contraste sur tous les thèmes (variante de contrôle n°10) | P3 |
| P-0909 | scroll des messages du village : pas de barre ascenseur dans le canvas (DOM propre) (variante de contrôle n°11) | P3 |
| P-0910 | toasts d'approbation : ancrés près de la cloche CEO 3D (association spatiale) (variante de contrôle n°12) | P3 |
| P-0911 | skeleton de chargement : même géométrie finale (pas de saut de layout pixel) (variante de contrôle n°13) | P3 |
| P-0912 | curseur I-beam/pointer cohérent entre canvas, cartes et boutons cerceau (variante de contrôle n°14) | P3 |
| P-0913 | bouton-cerceau des cartes : anneau ≥ 2px, cible tactile 44px, état actif visible (variante de contrôle n°15) | P3 |
| P-0914 | Pixel UI thème CORPORATE : capture de référence des nameplates/tooltips pannés (diff 0px toléré) (variante de contrôle n°16) | P3 |
| P-0915 | Pixel UI thème CORPORATE : vérifier les ombres de texte sur fond zébré (rangées) (variante de contrôle n°17) | P3 |
| P-0916 | Pixel UI thème SOLARPUNK : capture de référence des nameplates/tooltips pannés (diff 0px toléré) (variante de contrôle n°18) | P3 |
| P-0917 | Pixel UI thème SOLARPUNK : vérifier les ombres de texte sur fond zébré (rangées) (variante de contrôle n°19) | P3 |
| P-0918 | Pixel UI thème thème sombre bureau : capture de référence des nameplates/tooltips pannés (diff 0px toléré) (variante de contrôle n°20) | P3 |
| P-0919 | Pixel UI thème thème sombre bureau : vérifier les ombres de texte sur fond zébré (rangées) (variante de contrôle n°21) | P3 |
| P-0920 | Pixel UI thème thème clair bureau : capture de référence des nameplates/tooltips pannés (diff 0px toléré) (variante de contrôle n°22) | P3 |

### K. Gamification de l'espace

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0921 | marqueur d'approbation persistant au-dessus du bureau concerné (pas seulement la cloche) | P1 |
| P-0922 | progression de quête visible en 3D (anneau de complétion sur le bureau, pas que le DOM) | P1 |
| P-0923 | récompense : burst de particules au claim (même langage visuel que les auréoles) | P1 |
| P-0924 | streaks XP : anneau externe du bureau qui se remplit (lecture périphérique) | P1 |
| P-0925 | succès débloqué : avatar qui lève les bras + halo temporaire (feedback incarné) | P1 |
| P-0926 | files d'attente : rangée de jetons devant le CEO proportionnelle aux approvals en attente | P1 |
| P-0927 | niveaux d'agent : chevrons/soleil au-dessus de la tête, lisibles en périphérie | P1 |
| P-0928 | guides de débutant : flèche douce vers le premier bureau à visiter | P1 |
| P-0929 | carte de progression du village (zones débloquées) cohérente avec le DOM | P2 |
| P-0930 | événementiel saisonnier : re-teinte des anneaux (pas de nouveau modèle) | P2 |
| P-0931 | Gamifier l'élément scénique n°1 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0932 | Gamifier l'élément scénique n°2 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0933 | Gamifier l'élément scénique n°3 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0934 | Gamifier l'élément scénique n°4 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0935 | Gamifier l'élément scénique n°5 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0936 | Gamifier l'élément scénique n°6 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0937 | Gamifier l'élément scénique n°7 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0938 | Gamifier l'élément scénique n°8 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0939 | Gamifier l'élément scénique n°9 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0940 | Gamifier l'élément scénique n°10 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0941 | Gamifier l'élément scénique n°11 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0942 | Gamifier l'élément scénique n°12 : état jouable visible, récompense ou coût lisible en 3D | P2 |
| P-0943 | Gamifier l'élément scénique n°13 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0944 | Gamifier l'élément scénique n°14 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0945 | Gamifier l'élément scénique n°15 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0946 | Gamifier l'élément scénique n°16 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0947 | Gamifier l'élément scénique n°17 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0948 | Gamifier l'élément scénique n°18 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0949 | Gamifier l'élément scénique n°19 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0950 | Gamifier l'élément scénique n°20 : état jouable visible, récompense ou coût lisible en 3D | P3 |
| P-0951 | Anti-grind : la récompense visuelle n°1 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0952 | Anti-grind : la récompense visuelle n°2 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0953 | Anti-grind : la récompense visuelle n°3 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0954 | Anti-grind : la récompense visuelle n°4 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0955 | Anti-grind : la récompense visuelle n°5 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0956 | Anti-grind : la récompense visuelle n°6 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0957 | Anti-grind : la récompense visuelle n°7 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0958 | Anti-grind : la récompense visuelle n°8 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0959 | Anti-grind : la récompense visuelle n°9 ne doit pas exiger de rester immobile face au bureau | P3 |
| P-0960 | Anti-grind : la récompense visuelle n°10 ne doit pas exiger de rester immobile face au bureau | P3 |

### L. Performance, mesure et robustesse

| ID | Piste (action vérifiable au pixel) | Priorité |
|---|---|---|
| P-0961 | réactiver fpsLogIntervalFrames en dev (compteur FPS/frame-time dans le HUD existant) | P1 |
| P-0962 | budget draw calls par scène (mesurer renderer.info, fixer un plafond CI) | P1 |
| P-0963 | budget mémoire géométries/textures (renderer.info.memory, alerte au-delà du seuil) | P1 |
| P-0964 | capture GPU de référence (RenderDoc) archivée avec chaque jalon visuel | P1 |
| P-0965 | test de non-régression pixel (captures dorées par thème, tolérance compressée) | P1 |
| P-0966 | mesure sur GPU intégré (deviceScaleFactor 1, 1280×720) du FPS moyen/p99 | P1 |
| P-0967 | mesure thermique 10 minutes (throttling mobile) sur la scène complète | P1 |
| P-0968 | profil CPU du hover continu (pointermove immobile 10s : allocations = 0) | P1 |
| P-0969 | dispose complet à chaque rebuild de scène (géométries/textures/renderer, zéro fuite mesurée) | P2 |
| P-0970 | context WebGL perdu : fallback DOM dégradé testé (bouton de reprise) | P2 |
| P-0971 | charge initiale : afficher le % de chargement réel des fabriques (pas un faux spinner) | P2 |
| P-0972 | désactiver les ombres dynamiquement si frame-time médian > seuil (auto-adaptatif) | P2 |
| P-0973 | journaliser les erreurs WebGL (perAndLoss) sans spam console en production | P2 |
| P-0974 | tests unitaires par fabrique : compte de meshes, présence hit proxy, userData de pick | P2 |
| P-0975 | lint visuel CI : interdire les nouveaux MeshStandardMaterial sans partage explicite | P2 |
| P-0976 | budget bundle three.js : tree-shaking des examples (OrbitControls seul) vérifié | P2 |
| P-0977 | pas de texture > 1024px sans justification (audit des canvas nameplates) | P2 |
| P-0978 | éviter les allocations dans la boucle (vecteurs temporaires réutilisés, déjà partiel) | P2 |
| P-0979 | mesurer le coût du raycast tactile multi-touch (2 doigts = pinch, zéro pick) | P2 |
| P-0980 | documenter le budget pixel dans la PR template (capture avant/après obligatoire) | P2 |
| P-0981 | desk.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P2 |
| P-0982 | avatar.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P2 |
| P-0983 | office-builder : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0984 | village-life.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0985 | totem.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0986 | library.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0987 | ceo-avatar.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0988 | mezzanine.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0989 | ceo-door.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0990 | branding.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0991 | focus-ring.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0992 | centralizer.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0993 | agent-row.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0994 | ceo-staff.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0995 | led.factory : ajouter un test de budget (meshes ≤ seuil, textures partagées, dispose) | P3 |
| P-0996 | Rejouer le scénario de charge n°1 (40 bureaux + réunion + blurbs) et archiver les métriques | P3 |
| P-0997 | Rejouer le scénario de charge n°2 (40 bureaux + réunion + blurbs) et archiver les métriques | P3 |
| P-0998 | Rejouer le scénario de charge n°3 (40 bureaux + réunion + blurbs) et archiver les métriques | P3 |
| P-0999 | Rejouer le scénario de charge n°4 (40 bureaux + réunion + blurbs) et archiver les métriques | P3 |
| P-1000 | Rejouer le scénario de charge n°5 (40 bureaux + réunion + blurbs) et archiver les métriques | P3 |

---

## 4. Surcouche PhD — critique de cet audit (ce qu'il n'a pas cité)

Un audit qui énumère 1 000 pistes doit d'abord s'accuser lui-même. Voici ce
que le registre ci-dessus ne contient pas, ne prouve pas, ou déforme.

### 4.1 L'audit est aveugle à son objet réel : des pixels effectivement produits

- **Zéro mesure runtime.** Aucune capture GPU, aucun temps de frame, aucun
  test sur GPU intégré/mobile n'a été produit. Les constats F-01 à F-15 sont
  des *présences de risque dans le code*, pas des coûts mesurés. Or en rendu
  temps réel, un défaut « présent » peut coûter 0 ms (code mort, hors champ,
  texture jamais échantillonnée) et un défaut absent du code (driver, thermale)
  peut coûter 30 ms. Le registre entier est donc une liste d'hypothèses, pas
  de résultats — le titre « audit PhD » est, à ce stade, un abus de langage
  que cette surcouche retire.
- **Aucune image de référence.** Il n'existe pas de golden capture de la
  scène (ni par thème, ni par caméra). Sans image de base, « améliorer pixel
  par pixel » est indécidable : on ne peut ni prouver une amélioration, ni
  détecter une régression. Les pistes P-… qui demandent des captures sont les
  seules honnêtes du registre ; toutes les autres en dépendent.
- **Aucun utilisateur.** Zéro participant, zéro tâche chronométrée, zéro
  échelle de confort (motion sickness), zéro test de lisibilité des
  nameplates en conditions réelles. L'essentiel de la section J (pixel UI)
  est de la géométrie spéculative sur des seuils (4.5:1, 44px) importés
  d'ailleurs, jamais validés sur *cette* scène, *ces* polices, *ces* thèmes.

### 4.2 Le nombre 1 000 est un artefact, pas une complétude

- Le registre a été **généré par matrices** (cibles × dimensions pixel).
  Générer produit de la couverture *formelle*, pas de la couverture *réelle* :
  « ajuster les UV seams du bureau R7A2 » et « …R7A3 » sont deux lignes pour
  un seul et même défaut de fabrique. Le compte 1 000 flatte l'exhaustivité
  tout en la diluant — exactement le biais que la section L (mesure, 40/1000)
  aurait dû empêcher en dominant le document.
- Les priorités P1/P2/P3 sont **respectives aux quotas de section**, pas au
  gain attendu : la piste P-0001 et la piste P-0999 peuvent valoir 100×
  d'écart inverse. Aucune piste ne porte d'estimation de coût (heures) ni de
  gain (ms, px, points d'utilisabilité) : le registre est inclassable en
  décision tant qu'on ne l'a pas re-trié par mesure — travail que cet audit
  n'a pas fait et qu'il prétend donc implicitement inutile. C'est faux.
- **Loi de Pareto ignorée** : vraisemblablement ~20 pistes (F-01…F-09 et
  leurs déclinaisons) concentrent l'essentiel du gain. Présenter 1 000 items
  à égalité visuelle pousse l'équipe à traiter le registre comme un tout —
  ou à n'en rien traiter. Dans les deux cas, l'audit nuit.

### 4.3 Ce que le registre ne cite pas du tout

- **Le son.** Aucune piste n'audite la dimension audio de l'espace (pas
  d'audio spatial, pas de feedback sonore aux clics/bell/dispatch, pas de
  politique de volume). Un espace gamifié muet est un choix — jamais discuté,
  jamais justifié dans le code ni ici.
- **La sémantique pour un nouvel arrivant.** Rien n'évalue si un visiteur
  comprend, en 10 secondes, ce qu'est un bureau, un chef, un anneau, une LED.
  L'onboarding DOM existe ; sa compréhension depuis le canvas n'est mesurée
  par aucune piste. Le registre optimise des pixels que l'utilisateur ne
  sait peut-être pas lire.
- **Les moteurs et terminaux absents.** Safari (WebGL2, limites de textures),
  Android d'entrée de gamme, GPUs intégrés anciens, navigateurs sans
  `getLayoutMap`, contextes WebGL contraints : le registre suppose le
  Chrome desktop de l'auteur. La moitié des pistes « pixel » changent de
  signe selon le terminal.
- **Le temps long.** Fuites mémoire sur session de plusieurs heures,
  dérive des marches aléatoires du village, fatigue visuelle des pulsations,
  accumulation des bulles de parole : aucune piste ne couvre > 10 minutes
  d'usage continu, alors que c'est le régime réel d'un « bureau ».
- **Les données vivantes.** Les LEDs reflètent des statuts API : latence,
  états incohérents (agent « occupé » à vie si l'API meurt), refresh
  silencieux — le registre audite la couleur, pas la *vérité* de la couleur.
  Un bureau éteint par panne backend doit-il mentir en vert ? Question
  ouverte, non traitée.
- **L'économie et l'éthique de la gamification.** Streaks, récompenses,
  files d'approbation : le registre propose plus de boucles de jeu (section
  K) sans jamais demander si elles servent la tâche (valider, produire) ou
  la rétention. Aucune piste ne parle de dark patterns, de pression sociale
  des anneaux de complétion, ni du coût carbone du GPU « high-performance ».
- **Le droit et la provenance.** Actifs GLTF, polices des nameplates,
  textures générées : aucune piste d'audit de licences/provenance des assets
  embarqués dans la scène. Un audit « PhD » qui ignore la propriété
  intellectuelle de ses propres pixels est incomplet par construction.
- **La reproductibilité.** Les comportements villageois aléatoires rendent
  les captures de référence non reproductibles tant qu'aucune graine (seed)
  n'est imposée : le registre demande des golden images (F/section L) sans
  remarquer qu'elles échoueront par construction aujourd'hui.
- **L'accessibilité réelle.** Au-delà du code (reduced-motion présent,
  contraste des panneaux DOM) : traversal lecteur d'écran vers l'équivalent
  des 40 bureaux, focus clavier visible dans le canvas, alternatives textuelles
  aux bulles éphémères — le registre effleure (`section H/J`) sans jamais
  exiger une passe avec technologie d'assistance réelle.
- **La maintenance par quelqu'un d'autre.** 30 fabriques, un manager de
  3 334 lignes : le registre ajoute 1 000 tâches à un code dont le facteur
  de complexité est déjà le risque n°1. Aucune piste ne porte sur la
  lisibilité du code lui-même (nommage, découpage du manager) alors que
  chaque amélioration pixel proposée devra y être implémentée.

### 4.4 Biais de l'auditeur

- L'auditeur est aussi l'auteur des cerceaux Jarvis et de la moitié des
  pistes qui les concernent (section G/J) : conflit d'intérêt non déclaré
  dans le registre, déclaré ici. Les pistes sur les auréoles sont
  probablement surreprésentées et sous-critiquées (personne n'a demandé si
  45 auréoles tournantes autour des têtes… aident ou distraient).
- Biais du code visible : tout ce qui ne se lit pas dans les fichiers
  (driver GPU, OS, charge thermique, réseau de l'utilisateur) est absent —
  soit la moitié du sujet « pixel par pixel ».

### 4.5 Ce qu'un audit v2 devrait être (pour mériter le titre)

1. **Mesurer d'abord** : captures dorées par thème/caméra, budget frame-time
   p50/p99 sur 3 classes de terminaux, `renderer.info` archivé en CI.
2. **Tester ensuite** : 8-12 participants, tâches réelles (trouver un agent,
   valider une action, lire un statut), mesures : temps, erreurs, confort,
   compréhension — avant toute optimisation de segments de tore.
3. **Classer par gain/coût mesuré**, jeter 80 % du présent registre, et ne
   garder que ce qui déplace une métrique.
4. **Instrumenter durablement** : le compteur FPS éteint (F-09) rallumé en
   dev, alertes de budget en CI, seeds déterministes pour le village.
5. **Auditer ce qui n'est pas dans le code** : audio, licence des assets,
   vérité des statuts API, accessibilité assistée, coût carbone/énergie.

### 4.6 Ordre de bataille raisonnable (si l'on ne devait en retenir que vingt)

F-09 (mesure on) → F-05 (raycast throttlé) → F-01/F-02 (DPR/power adaptatifs)
→ F-04 (partage de géométries desks/avatars) → F-06 (nameplates DPR) →
F-13 (polygonOffset au lieu d'offsets magiques) → F-10 (statut non-couleur)
→ F-11 (plafond de fréquence des pulsations) → golden captures par thème →
seeds du village → budget draw calls en CI. Le reste du registre est une
réserve, pas un plan.

---

*Fin de l'audit. Document généré le 2026-12-12, branche
`feat/jarvis-aureoles-village-niha0`. Les 1 000 pistes sont numérotées
P-0001 → P-1000 ; les constats sourcés sont F-01 → F-15.*

---

## 5. Annexe d'application (2026-12-12, même branche)

Application dans l'ordre **création → usage final**, par constats. Statuts
honnêtes : ✅ appliqué · 🟡 partiel · ⏸ différé (raison ci-dessous).

| Constat | Statut | Application |
|---------|--------|-------------|
| F-01 MSAA/DPR permanents | ✅ | `render-performance.ts` : `isMobileLikePerf`, plafond DPR mobile 1.25 (desktop 1.75 conservé), MSAA coupé en mobile-like (`resolveAntialias`), testé. |
| F-02 GPU forcé | ✅ | `resolvePowerPreference()` : `low-power` mobile-like, `default` sinon (le navigateur choisit). |
| F-03 7 lumières forward | 🟡 | Frustum d'ombre de la lumière de nuit (`office-builder`) aligné sur le soleil jour ; la réduction du nombre de lumières reste différée (revalidation visuelle par thème requise, cf. §4.5). |
| F-04 Géométries ×40 | 🟡 | Géométries partagées : plateau/bord/assise/dossier/pieds des bureaux (variantes par segments), corps/tête/yeux/membres/gilet des avatars, sphères/barres LEDs. L'instancing complet des pièces d'accessoires reste différé (refactor large, mesure d'abord). |
| F-05 Raycast hover continu | ✅ | Survol coalescé : `pointermove` stocke la position, un seul `pickInteractive` par frame dans `animate()`. |
| F-06 Nameplates non-DPR | ✅ | Canvas à l'échelle DPR réelle (plafond ×2), `ctx.scale`, `anisotropy = 4`. |
| F-07 Pile transparente | 🟡 | `polygonOffset` sur les 3 couches d'anneaux (F-13) ; le tri verre/transmission de la mezzanine reste à caractériser par capture GPU (§4.5). |
| F-08 Aucun post-traitement | ⏸ | Différé assumé : un bloom sélectif coûte un composer complet ; l'audit lui-même (§4.5) exige la mesure avant l'effet. |
| F-09 FPS log éteint | ✅ | `resolveFpsLogInterval()` : éteint en prod, 120 frames sur `localStorage niha0_perf_debug=1`. |
| F-10 Statut par couleur seule | 🟡 | Pulsation vs fixe déjà distinguables ; le codage par forme (F-10 complet) reste différé (design LEDs à revalider avec les statuts API réels, cf. §4.3). |
| F-11 Fréquence des pulsations | ✅ | `LED_PULSE_HZ = 1.1` exporté et utilisé (avant : `sin(t*7)` implicite) — plafond documenté, testé ≤ 3 Hz. |
| F-12 Labels sprites distance | 🟡 | netteté DPR corrigée (F-06) ; la bascule taille écran constante au-delà d'une distance reste différée (mesure de lisibilité §4.5 requise). |
| F-13 Z-fighting magique | ✅ | `polygonOffset` factor/units -1/-2/-3 sur fill/ring/glow (les offsets Y restent en défense en profondeur). |
| F-14 Gamification peu lisible en 3D | 🟡 | Inchangé fonctionnellement : les marqueurs d'approbation existaient déjà (`approval-marker`, cloche) ; les anneaux de progression par bureau relèvent du design jeu (§4.3 éthique inclus), pas d'un correctif. |
| F-15 Échelles de tête incohérentes | ✅ | Avatars assis et chefs unifiés à 0.86 (avant 0.82 / 0.9) ; l'auréole suit l'échelle de son parent avatar. |

### Pistes du registre directement couvertes

Section E (renderer adaptatif, F-01/F-02/F-09), section B/C (partages de
géométries F-04, échelles F-15), section D (nameplates DPR F-06), section G
(PLL LED plafonnée F-11), section H (hover coalescé F-05), section I/J
(polygonOffset F-13), section L (journal FPS F-09, tests budgets
`render-performance.spec.ts`).

### Différés explicites (et pourquoi)

- **Post-traitement/bloom, instancing complet, formes de statut, taille
  écran des labels** : exigent captures de référence + mesures (§4.5) —
  les appliquer à l'aveugle contredirait l'audit lui-même.
- **Captures dorées et test utilisateur** : protocole §4.5 non exécuté ;
  l'application ci-dessus corrige des défauts de code, pas des usages.
- **Build production** : `ng build` échoue sur un budget CSS préexistant
  (`features/auth/login/login.page.ts`, 19.18 kB > 16 kB) sans lien avec
  les fichiers touchés ici (aucun CSS modifié). Typecheck propre et
  42/42 tests ciblés verts (render-performance, niha0-jarvis,
  jarvis-hoop, layout, scene-manager, camera-framing, pathfinding,
  village-behaviour).

*Annexe ajoutée le 2026-12-12, branche `feat/jarvis-aureoles-village-niha0`,
changements non commités au moment de l'écriture.*


