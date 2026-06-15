# GitHub PR Commit Picker

Extension Chrome (Manifest V3). Quand tu focus une zone de commentaire sur une PR GitHub
(onglet *Conversation* ou commentaire inline de *Files changed*), un panneau apparaît à
droite de l'input avec la liste scrollable des commits de la PR. **Un clic sur un commit
insère directement le lien markdown dans l'input** (à la position du curseur) :

```
[add optimization to getMyClaimsManagersAgents](https://github.com/Garantme/garantme-ledger-api/pull/13304/commits/<sha>)
```

(Si aucun input n'est ciblé, le lien retombe dans le presse-papier.)

## Clic droit sur une PR
Sur n'importe quelle page de PR, le menu contextuel ajoute deux entrées :
- **VOIR DIFF** — ouvre `…/pull/N.diff` dans un nouvel onglet.
- **COPY DIFF** — fetch la diff (`…/pull/N.diff`) et la copie dans le presse-papier.

> Note : Chrome regroupe les entrées d'extension dans un sous-menu (au nom de l'extension) ;
> leur position exacte dans le menu natif n'est pas contrôlable.

## Comment ça marche
- Les commits sont récupérés par un `fetch` same-origin de `…/pull/N/commits` avec tes
  cookies de session (aucun token, marche sur les repos privés tant que tu es loggé).
- Le menu contextuel est géré par le service worker `background.js` (API `chrome.contextMenus`).
  Pour COPY DIFF, le fetch de la diff est injecté dans l'onglet via `chrome.scripting`
  (cookies same-origin → repos privés OK, sans dépendre du content script préchargé), puis la
  copie se fait dans un *offscreen document* (`offscreen.html` / `offscreen.js`) — sinon
  `navigator.clipboard` échoue dès que l'onglet perd le focus.
- Le panneau réutilise les variables de thème GitHub → suit automatiquement le dark/light mode.

## Installation
1. Ouvrir `chrome://extensions`.
2. Activer le **Developer mode** (en haut à droite).
3. **Load unpacked** → sélectionner ce dossier (`github-pr-commit-picker`).
4. Ouvrir une PR, cliquer dans une zone de commentaire.

Après modification d'un fichier, recharger l'extension depuis `chrome://extensions`.
