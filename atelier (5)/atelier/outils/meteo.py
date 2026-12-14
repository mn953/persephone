# Outil « Météo » : prévisions via Open-Meteo (gratuit, sans clé d'API).
import json
import urllib.parse
import urllib.request

NAME = "meteo"
TITLE = "Météo"
DESCRIPTION = (
    "Donne la météo actuelle et les prévisions des prochains jours pour une ville du monde. "
    "À utiliser pour toute question sur le temps, la température, la pluie ou le vent."
)
EXAMPLE = "Quel temps fait-il à Lyon demain ?"

PARAMETERS = {
    "type": "object",
    "properties": {
        "ville": {"type": "string", "description": "Nom de la ville, ex. Lyon ou Montréal. Vide = ville par défaut."},
    },
}

SETTINGS = [
    {"key": "ville", "label": "Ville par défaut", "type": "text", "default": "Paris"},
    {"key": "unite", "label": "Température", "type": "select", "default": "celsius",
     "options": [{"value": "celsius", "label": "Celsius (°C)"}, {"value": "fahrenheit", "label": "Fahrenheit (°F)"}]},
    {"key": "jours", "label": "Jours de prévision", "type": "range", "min": 1, "max": 7, "default": 3},
    {"key": "carte", "label": "Afficher une carte dans la conversation", "type": "bool", "default": True},
]

CODES = {
    0: "Ciel dégagé", 1: "Plutôt dégagé", 2: "Partiellement nuageux", 3: "Couvert", 45: "Brouillard", 48: "Brouillard givrant",
    51: "Bruine légère", 53: "Bruine", 55: "Bruine forte", 56: "Bruine verglaçante", 57: "Bruine verglaçante forte",
    61: "Pluie faible", 63: "Pluie", 65: "Pluie forte", 66: "Pluie verglaçante", 67: "Pluie verglaçante forte",
    71: "Neige faible", 73: "Neige", 75: "Neige forte", 77: "Grains de neige", 80: "Averses faibles", 81: "Averses",
    82: "Averses violentes", 85: "Averses de neige", 86: "Fortes averses de neige", 95: "Orage", 96: "Orage et grêle",
    99: "Orage et forte grêle",
}
JOURS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]


def appeler(url, params):
    req = urllib.request.Request(url + "?" + urllib.parse.urlencode(params), headers={"User-Agent": "Atelier/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.load(r)
    except Exception as e:
        raise RuntimeError(f"Open-Meteo est injoignable ({e}). Vérifie ta connexion internet.")


def run(args, settings):
    from datetime import date
    nom = (args.get("ville") or settings["ville"] or "").strip()
    if not nom:
        return "Aucune ville indiquée. Précise une ville ou règle la ville par défaut."
    geo = appeler("https://geocoding-api.open-meteo.com/v1/search", {"name": nom, "count": 1, "language": "fr", "format": "json"})
    if not geo.get("results"):
        return f"Je ne trouve pas de ville nommée « {nom} »."
    lieu = geo["results"][0]
    fahrenheit = settings["unite"] == "fahrenheit"
    unite = "°F" if fahrenheit else "°C"
    jours = int(settings["jours"])
    meteo = appeler("https://api.open-meteo.com/v1/forecast", {
        "latitude": lieu["latitude"], "longitude": lieu["longitude"], "timezone": "auto", "forecast_days": jours,
        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "temperature_unit": "fahrenheit" if fahrenheit else "celsius", "wind_speed_unit": "kmh",
    })
    cur, day = meteo["current"], meteo["daily"]
    endroit = ", ".join(x for x in (lieu["name"], lieu.get("admin1"), lieu.get("country")) if x)
    ciel = CODES.get(cur["weather_code"], "Conditions inconnues")

    lignes = [f"Météo à {endroit} : {ciel}, {cur['temperature_2m']:.0f}{unite} (ressenti {cur['apparent_temperature']:.0f}{unite}), "
              f"humidité {cur['relative_humidity_2m']} %, vent {cur['wind_speed_10m']:.0f} km/h.", "Prévisions :"]
    cartes = []
    for i, jour in enumerate(day["time"]):
        d = date.fromisoformat(jour)
        pluie = day["precipitation_probability_max"][i]
        desc = CODES.get(day["weather_code"][i], "?")
        mini, maxi = day["temperature_2m_min"][i], day["temperature_2m_max"][i]
        lignes.append(f"- {jour} ({JOURS[d.weekday()]}) : {desc}, min {mini:.0f}{unite}, max {maxi:.0f}{unite}"
                      + (f", pluie {pluie} %" if pluie is not None else ""))
        cartes.append(f"""<div style="flex:1;min-width:64px;padding:8px 6px;border-left:1px solid var(--line);text-align:center">
          <div style="font-size:12px;color:var(--muted)">{'Auj.' if i == 0 else JOURS[d.weekday()]}</div>
          <div style="font-size:15px;font-weight:600;margin-top:4px">{maxi:.0f}°</div>
          <div style="font-size:12px;color:var(--muted)">{mini:.0f}°</div>
          <div style="font-size:11px;color:var(--muted);margin-top:4px">{'' if pluie is None else f'{pluie} %'}</div></div>""")
    texte = "\n".join(lignes)
    if not settings["carte"]:
        return texte
    html = f"""<div style="font-family:system-ui,sans-serif;color:var(--fg)">
      <div style="padding:14px 16px">
        <div style="font-size:13px;color:var(--muted)">{endroit}</div>
        <div style="display:flex;align-items:baseline;gap:10px;margin-top:4px">
          <span style="font-size:38px;font-weight:600;letter-spacing:-.03em;line-height:1">{cur['temperature_2m']:.0f}{unite}</span>
          <span style="font-size:15px">{ciel}</span></div>
        <div style="font-size:12px;color:var(--muted);margin-top:6px">Ressenti {cur['apparent_temperature']:.0f}{unite}, humidité {cur['relative_humidity_2m']} %, vent {cur['wind_speed_10m']:.0f} km/h</div>
      </div>
      <div style="display:flex;border-top:1px solid var(--line)">{''.join(cartes)}</div></div>"""
    return {"text": texte, "html": html}
