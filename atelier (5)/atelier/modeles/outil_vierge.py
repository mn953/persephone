# Modèle d'outil pour Atelier. Remplace tout ce qui est en MAJUSCULES et écris ta logique dans run().
# Mode d'emploi complet : FORMAT_OUTIL.md

NAME = "mon_outil"          # minuscules, chiffres et _ (devient le nom du fichier)
TITLE = "Mon outil"         # nom affiché dans l'interface
DESCRIPTION = "Explique ici, en une phrase, à quoi sert l'outil et quand le modèle doit l'utiliser."
EXAMPLE = "Une phrase que tu pourrais dire pour déclencher l'outil"
# REQUIRES = ["nom-du-paquet-pip"]   # seulement si l'outil a besoin d'un paquet hors bibliothèque standard

# Les arguments que le modèle remplit lui-même.
PARAMETERS = {
    "type": "object",
    "properties": {
        "texte": {"type": "string", "description": "Ce que le modèle doit fournir"},
    },
    "required": ["texte"],
}

# Les réglages que toi tu modifies dans l'interface (le formulaire est généré automatiquement).
SETTINGS = [
    {"key": "prefixe", "label": "Préfixe", "type": "text", "default": "Reçu :"},
    {"key": "majuscules", "label": "Tout en majuscules", "type": "bool", "default": False},
]


def run(args, settings, ctx):
    texte = args.get("texte", "")
    if settings["majuscules"]:
        texte = texte.upper()
    return f"{settings['prefixe']} {texte}"
