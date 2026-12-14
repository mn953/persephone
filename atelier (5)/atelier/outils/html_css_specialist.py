NAME = "html_css_specialist"
TITLE = "Spécialisation en HTML et CSS"
DESCRIPTION = "Obtenez des explications détaillées sur les balises HTML, des exemples de code CSS, des conseils de mise en page, des astuces pour l'accessibilité, et des ressources pour apprendre à créer des sites web réactifs."
EXAMPLE = "Explique la balise <div> et donne un exemple de code CSS pour une mise en page responsive."
TIMEOUT = 60
DEFAULT_ENABLED = True
REQUIRES = ["requests", "beautifulsoup4"]

PARAMETERS = {
    "type": "object",
    "properties": {
        "query": {"type": "string", "description": "La requête spécifique liée à HTML ou CSS"},
    },
    "required": ["query"],
}

SETTINGS = [
    {"key": "api_key", "label": "Clé API", "type": "password", "default": ""},
    {"key": "api_url", "label": "URL de l'API", "type": "text", "default": "https://api.example.com/html_css"},
]

ACTIONS = [
    {"name": "test", "label": "Tester l'API"},
]

def run(args, settings, ctx):
    import requests
    from bs4 import BeautifulSoup

    api_key = settings.get("api_key")
    api_url = settings.get("api_url")

    if not api_key or not api_url:
        return "Veuillez remplir la clé API et l'URL de l'API dans les paramètres."

    try:
        response = requests.get(api_url, params={"query": args["query"], "api_key": api_key}, timeout=30)
        response.raise_for_status()
        soup = BeautifulSoup(response.text, "html.parser")
        result = soup.find("div", class_="result")
        if result:
            return result.get_text()
        else:
            return "Aucune information trouvée pour votre requête."
    except requests.exceptions.RequestException as e:
        return f"Erreur lors de la requête à l'API : {e}"

def action(name, settings, ctx):
    import requests

    api_key = settings.get("api_key")
    api_url = settings.get("api_url")

    if not api_key or not api_url:
        return "Veuillez remplir la clé API et l'URL de l'API dans les paramètres."

    try:
        response = requests.get(api_url, params={"query": "test", "api_key": api_key}, timeout=30)
        response.raise_for_status()
        return "Test réussi !"
    except requests.exceptions.RequestException as e:
        return f"Erreur lors du test de l'API : {e}"

def panel(settings, ctx):
    return """
    <p>Assurez-vous de remplir correctement la clé API et l'URL de l'API pour accéder aux informations.</p>
    """
