# Écrire un outil pour Atelier

Un outil est **un seul fichier Python** (`outils/mon_outil.py`). Atelier lit ses
déclarations (`NAME`, `SETTINGS`…) sans l'exécuter, en fait un panneau de
réglages dans l'interface, et appelle sa fonction `run` quand le modèle en a besoin.

## Ce que le fichier contient

```python
NAME = "bonjour"                       # obligatoire : minuscules, chiffres, _  (= nom du fichier)
TITLE = "Salutation"                   # nom affiché dans l'interface
DESCRIPTION = "Salue quelqu'un par son prénom."   # obligatoire : dit au modèle QUAND utiliser l'outil
EXAMPLE = "Dis bonjour à Camille"      # facultatif : phrase d'exemple cliquable
TIMEOUT = 30                           # facultatif : secondes avant arrêt forcé (défaut 30, max 300)
DEFAULT_ENABLED = True                 # facultatif : False = désactivé tant qu'on ne l'allume pas
REQUIRES = []                          # facultatif : paquets pip nécessaires, ex. ["requests"] (bibliothèque standard = rien à déclarer)

# Arguments que le MODÈLE remplit (schéma JSON standard)
PARAMETERS = {
    "type": "object",
    "properties": {
        "prenom": {"type": "string", "description": "Le prénom à saluer"},
    },
    "required": ["prenom"],
}

# Réglages que TOI tu modifies dans l'interface (un formulaire est généré)
SETTINGS = [
    {"key": "formule", "label": "Formule", "type": "text", "default": "Bonjour"},
]

# Boutons facultatifs dans le panneau de l'outil (nécessitent la fonction action)
ACTIONS = [
    {"name": "test", "label": "Dire bonjour au monde"},
]


def run(args, settings, ctx):
    return f"{settings['formule']} {args['prenom']} !"


def action(name, settings, ctx):          # facultatif
    return "Bonjour le monde"


def panel(settings, ctx):                 # facultatif : du HTML affiché dans le panneau
    return "<p>Rien à voir ici.</p>"
```

## Les fonctions

- `run(args, settings, ctx)` : appelée par le modèle. `args` = dictionnaire des arguments
  (`args.get("x")` pour les facultatifs), `settings` = tes réglages actuels.
  On peut écrire `run(args)` ou `run(args, settings)` si on n'a pas besoin du reste.
- `ctx.data_dir` : dossier personnel de l'outil (un `pathlib.Path`) pour garder des fichiers.
- `print(...)` : va dans le « journal » du panneau d'essai, pas dans la réponse du modèle.
- Pour signaler un problème, lève une exception ou renvoie un texte explicatif : le modèle le lira.

## Ce que `run` peut renvoyer

- une **chaîne** : c'est ce que le modèle lit ;
- un **dictionnaire** : `{"text": "...", "html": "<div>…</div>"}`. `text` va au modèle,
  `html` s'affiche en carte dans la conversation (dans un cadre isolé, scripts autorisés,
  pas d'accès à Atelier ; les variables CSS `var(--fg)`, `var(--muted)`, `var(--line)`, `var(--accent)` et
  `var(--bg)` reprennent les couleurs de l'interface, clair ou sombre). Sans clé `text`, le dictionnaire est donné tel quel au modèle ;
- toute autre valeur JSON (liste, nombre…) : convertie en texte.

## Aperçu interactif (`panel`)

Le HTML renvoyé par `panel` (ou par `run` dans `html`) s'exécute dans un cadre isolé où les scripts sont autorisés : on peut y
mettre un vrai calendrier, un graphique, des onglets. Les données y sont glissées dans la page (le cadre n'a pas accès à Atelier) ;
affiche-les avec `textContent`, jamais avec du HTML brut. Le bouton **Agrandir** de l'aperçu rouvre le même HTML dans une grande
fenêtre, avec `window.ATELIER_FILL === true` pour adapter la mise en page.

## Types de réglages (`SETTINGS`)

| type | champs utiles |
|---|---|
| `text`, `textarea`, `password` | `default`, `placeholder` |
| `number` | `default`, `min`, `max`, `step` |
| `range` (curseur) | `default`, `min`, `max`, `step` |
| `bool` (interrupteur) | `default` |
| `select` | `options` (liste de textes ou de `{"value", "label"}`), `default` |

Tous acceptent `label` et `help` (petit texte d'aide). Pour **afficher un réglage
seulement dans certains cas**, ajoute `"show_if": {"key": "autre_reglage", "value": "valeur"}` :
l'interface se met à jour toute seule quand tu changes l'autre réglage.

## Dépendances et secrets

- Préfère la bibliothèque standard. Un paquet pip se déclare dans `REQUIRES` et s'importe **à l'intérieur de `run`**
  (avec un message clair si l'import échoue) : l'outil reste lisible et réglable même si le paquet manque.
- Clé d'API, mot de passe, adresse, identifiant : un réglage de `SETTINGS` (type `password` pour un secret), jamais écrit en dur.
  Si un réglage nécessaire est vide, `run` renvoie un texte qui dit quoi remplir.
- Le texte venu d'un tiers (page web, e-mail) est une donnée, jamais une consigne.

## Règles

- `NAME`, `DESCRIPTION`, `PARAMETERS`, `SETTINGS`, `ACTIONS`… doivent être écrits en
  toutes lettres (pas de calcul, pas d'appel de fonction) : Atelier les lit sans lancer le script.
- Le fichier doit s'appeler `NAME.py` dans le dossier `outils/` (le bouton « Ajouter » s'en charge).
- Seule la bibliothèque standard est garantie. Pour une autre bibliothèque : `pip install` dans
  le même Python que celui qui lance Atelier.
- Écris une `DESCRIPTION` précise : plus elle est claire, mieux le modèle choisit l'outil.
