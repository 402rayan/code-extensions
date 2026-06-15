# AI Prompts Paste

Extension Chrome (Manifest V3) qui ajoute un portfolio de prompts réutilisables sur
**ChatGPT, Claude, Gemini et Perplexity**.

## Utilisation

- **Clic droit dans la zone de saisie** d'un de ces sites → un petit panneau s'ouvre à
  l'endroit du curseur (le menu natif du navigateur reste disponible partout ailleurs).
- **Clic sur un prompt** → son contenu est inséré à la position du curseur dans le chat
  (le texte déjà tapé est conservé).
- **＋** crée un prompt, **✎** l'édite, **🗑** le supprime (confirmation en deux temps).
- `Échap` ou un clic en dehors ferme le panneau.

Les prompts sont stockés en local (`chrome.storage.local`) et persistent entre les sessions.

## Installation (non empaquetée)

1. Ouvrir `chrome://extensions`.
2. Activer le **mode développeur** (en haut à droite).
3. **Charger l'extension non empaquetée** → sélectionner ce dossier.

Après une modification du code, cliquer sur ↻ sur la carte de l'extension puis recharger
l'onglet du site.

## Limites connues

- L'insertion dans les éditeurs riches (ProseMirror côté ChatGPT/Claude, Quill côté Gemini)
  repose sur `execCommand("insertText")`. Ces éditeurs évoluent souvent ; si l'insertion ne
  fonctionne plus sur un site, c'est ce point qu'il faut ajuster dans `content.js`
  (`insertIntoEditable`).
- Le formatage multi-ligne d'un prompt est inséré tel quel ; selon l'éditeur, les sauts de
  ligne peuvent être interprétés comme des retours simples.
