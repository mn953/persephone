# Outil « Notes » : une mémoire persistante que le modèle peut lire et compléter.
import json
from datetime import datetime
from html import escape

NAME = "notes"
TITLE = "Notes"
DESCRIPTION = (
    "Carnet de notes persistant. Permet d'ajouter une note, de lister toutes les notes, de chercher un mot dans les notes "
    "ou de supprimer une note par son numéro. À utiliser quand l'utilisateur dit « note que… », « rappelle-moi… », "
    "« qu'est-ce que j'ai noté sur… » ou veut retrouver une information qu'il t'a confiée."
)
EXAMPLE = "Note que mon mot de passe wifi invité est « tournesol42 »"

PARAMETERS = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": ["ajouter", "lister", "chercher", "supprimer"], "description": "Ce qu'il faut faire."},
        "texte": {"type": "string", "description": "Le contenu de la note (ajouter) ou le mot à chercher (chercher)."},
        "id": {"type": "integer", "description": "Numéro de la note à supprimer."},
    },
    "required": ["action"],
}

SETTINGS = [
    {"key": "max_notes", "label": "Nombre maximum de notes", "type": "number", "min": 10, "max": 5000, "step": 10, "default": 200},
    {"key": "tri", "label": "Ordre d'affichage", "type": "select", "default": "recentes",
     "options": [{"value": "recentes", "label": "Récentes d'abord"}, {"value": "anciennes", "label": "Anciennes d'abord"}]},
    {"key": "numeros", "label": "Montrer les numéros dans le panneau", "type": "bool", "default": True},
]

ACTIONS = [
    {"name": "exporter", "label": "Exporter en texte"},
    {"name": "vider", "label": "Tout effacer", "confirm": "Supprimer toutes les notes ? Cette action est définitive."},
]


def charger(ctx):
    try:
        return json.loads((ctx.data_dir / "notes.json").read_text("utf-8"))
    except (OSError, ValueError):
        return []


def sauver(ctx, notes):
    (ctx.data_dir / "notes.json").write_text(json.dumps(notes, ensure_ascii=False, indent=1), "utf-8")


def ligne(n):
    return f"#{n['id']} ({n['date'][:10]}) {n['texte']}"


def ordonner(notes, settings):
    return list(reversed(notes)) if settings["tri"] == "recentes" else list(notes)


def run(args, settings, ctx):
    notes = charger(ctx)
    action = args.get("action")
    if action == "ajouter":
        texte = str(args.get("texte", "")).strip()
        if not texte:
            return "Il manque le texte de la note."
        if len(notes) >= settings["max_notes"]:
            return f"Carnet plein ({settings['max_notes']} notes). Supprime des notes d'abord."
        nouveau = {"id": max([n["id"] for n in notes], default=0) + 1, "texte": texte, "date": datetime.now().isoformat(timespec="seconds")}
        notes.append(nouveau)
        sauver(ctx, notes)
        return f"Note #{nouveau['id']} enregistrée."
    if action == "lister":
        return "\n".join(ligne(n) for n in ordonner(notes, settings)) or "Le carnet est vide."
    if action == "chercher":
        mot = str(args.get("texte", "")).strip().lower()
        trouvees = [n for n in ordonner(notes, settings) if mot and mot in n["texte"].lower()]
        return "\n".join(ligne(n) for n in trouvees) or f"Aucune note ne contient « {mot} »."
    if action == "supprimer":
        cible = args.get("id")
        restantes = [n for n in notes if n["id"] != cible]
        if len(restantes) == len(notes):
            return f"Aucune note n'a le numéro {cible}."
        sauver(ctx, restantes)
        return f"Note #{cible} supprimée."
    return "Action inconnue. Utilise ajouter, lister, chercher ou supprimer."


def action(nom, settings, ctx):
    notes = charger(ctx)
    if nom == "exporter":
        return "\n".join(ligne(n) for n in ordonner(notes, settings)) or "Le carnet est vide."
    if nom == "vider":
        sauver(ctx, [])
        return f"{len(notes)} note(s) effacée(s)."


def panel(settings, ctx):
    notes = ordonner(charger(ctx), settings)
    if not notes:
        return '<p style="margin:12px;font:13px system-ui;color:var(--muted)">Aucune note pour l\'instant. Demande au modèle d\'en ajouter une.</p>'
    items = []
    for n in notes[:60]:
        num = f'<span style="color:var(--muted);margin-right:8px">#{n["id"]}</span>' if settings["numeros"] else ""
        items.append(f'<li style="padding:8px 12px;border-top:1px solid var(--line)">{num}{escape(n["texte"])}'
                     f'<div style="font-size:11px;color:var(--muted);margin-top:2px">{escape(n["date"][:16].replace("T", " "))}</div></li>')
    return f'<ul style="list-style:none;margin:0;padding:0;font:13px/1.45 system-ui;color:var(--fg)">{"".join(items)}</ul>'
