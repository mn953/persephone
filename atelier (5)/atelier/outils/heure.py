# Outil « Heure et date » : donne l'heure ici ou dans n'importe quel fuseau horaire.
from datetime import datetime

NAME = "heure"
TITLE = "Heure et date"
DESCRIPTION = (
    "Donne la date et l'heure actuelles, sur l'ordinateur de l'utilisateur ou dans un fuseau horaire précis "
    "(ex. Europe/Paris, Asia/Tokyo, America/New_York). À utiliser pour toute question sur l'heure, la date ou le jour."
)
EXAMPLE = "Quelle heure est-il à Tokyo ?"

PARAMETERS = {
    "type": "object",
    "properties": {
        "fuseau": {
            "type": "string",
            "description": "Nom IANA du fuseau, ex. Asia/Tokyo. Laisser vide pour l'heure locale de l'utilisateur.",
        }
    },
}

SETTINGS = [
    {"key": "fuseau_defaut", "label": "Fuseau par défaut", "type": "text", "default": "",
     "placeholder": "vide = heure de l'ordinateur", "help": "Par exemple Europe/Paris."},
    {"key": "format_24h", "label": "Format 24 heures", "type": "bool", "default": True},
    {"key": "carte", "label": "Afficher une carte dans la conversation", "type": "bool", "default": True},
]

JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]


def run(args, settings):
    nom = (args.get("fuseau") or settings.get("fuseau_defaut") or "").strip()
    if nom:
        try:
            from zoneinfo import ZoneInfo
            maintenant = datetime.now(ZoneInfo(nom))
        except Exception:
            return (f"Fuseau inconnu : « {nom} ». Utilise un nom IANA comme Europe/Paris ou Asia/Tokyo "
                    "(sous Windows, il faut peut-être : pip install tzdata).")
    else:
        maintenant = datetime.now().astimezone()
        nom = "heure locale"

    decalage = maintenant.strftime("%z")
    decalage = f"UTC{decalage[:3]}:{decalage[3:]}"
    heure = maintenant.strftime("%H:%M") if settings["format_24h"] else maintenant.strftime("%I:%M %p").lstrip("0")
    date = f"{JOURS[maintenant.weekday()]} {maintenant.day} {MOIS[maintenant.month - 1]} {maintenant.year}"
    texte = f"{date.capitalize()}, {heure} ({nom}, {decalage})."

    if not settings["carte"]:
        return texte
    html = f"""
    <div style="padding:14px 16px;font-family:system-ui,sans-serif;color:var(--fg)">
      <div style="font-size:34px;font-weight:600;letter-spacing:-.02em;line-height:1">{heure}</div>
      <div style="margin-top:6px;color:var(--muted);font-size:13px">{date.capitalize()}</div>
      <div style="margin-top:2px;color:var(--muted);font-size:12px">{nom}, {decalage}</div>
    </div>"""
    return {"text": texte, "html": html}
