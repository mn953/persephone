# Outil « Lire une page web » : télécharge une page et en renvoie le texte.
import ipaddress
import socket
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

NAME = "lire_page"
TITLE = "Lire une page web"
DESCRIPTION = (
    "Télécharge une page web à partir de son adresse (URL) et renvoie son texte. "
    "À utiliser quand l'utilisateur donne un lien ou demande de résumer ou de consulter une page précise."
)
EXAMPLE = "Résume https://fr.wikipedia.org/wiki/Python_(langage)"
DEFAULT_ENABLED = False  # accès réseau décidé par le modèle : à activer en connaissance de cause

PARAMETERS = {
    "type": "object",
    "properties": {"url": {"type": "string", "description": "Adresse complète, commençant par http:// ou https://"}},
    "required": ["url"],
}

SETTINGS = [
    {"key": "max_caracteres", "label": "Longueur maximale du texte", "type": "number", "min": 500, "max": 12000, "step": 500, "default": 4000,
     "help": "Plus c'est long, plus le modèle consomme de contexte."},
    {"key": "bloquer_local", "label": "Bloquer les adresses du réseau local", "type": "bool", "default": True,
     "help": "Empêche le modèle d'ouvrir ta box, ton NAS ou localhost."},
    {"key": "limiter", "label": "Limiter à certains sites", "type": "bool", "default": False},
    {"key": "domaines", "label": "Sites autorisés (un par ligne)", "type": "textarea", "default": "wikipedia.org",
     "show_if": {"key": "limiter", "value": True}},
]


class Texte(HTMLParser):
    IGNORER = {"script", "style", "noscript", "svg", "nav", "footer", "header", "form", "aside"}
    BLOCS = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr", "section", "article", "ul", "ol", "table"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.morceaux, self.titre, self._skip, self._in_title = [], "", 0, False

    def handle_starttag(self, tag, attrs):
        if tag in self.IGNORER:
            self._skip += 1
        if tag == "title":
            self._in_title = True
        if tag in self.BLOCS:
            self.morceaux.append("\n")

    def handle_endtag(self, tag):
        if tag in self.IGNORER and self._skip:
            self._skip -= 1
        if tag == "title":
            self._in_title = False
        if tag in self.BLOCS:
            self.morceaux.append("\n")

    def handle_data(self, data):
        if self._in_title:
            self.titre += data
        elif not self._skip:
            self.morceaux.append(data)


def verifier(url, settings):
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("l'adresse doit commencer par http:// ou https://")
    host = p.hostname.lower()
    if settings["limiter"]:
        ok = [d.strip().lower() for d in settings["domaines"].splitlines() if d.strip()]
        if not any(host == d or host.endswith("." + d) for d in ok):
            raise ValueError(f"{host} n'est pas dans la liste des sites autorisés")
    if settings["bloquer_local"]:
        for info in socket.getaddrinfo(host, p.port or 443):
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise ValueError("adresse du réseau local bloquée (réglage « Bloquer les adresses du réseau local »)")


def run(args, settings):
    url = str(args.get("url", "")).strip()

    class Redirection(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            verifier(newurl, settings)
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    try:
        verifier(url, settings)
        opener = urllib.request.build_opener(Redirection)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; Atelier/1.0)", "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5", "Accept-Language": "fr,en;q=0.8"})
        with opener.open(req, timeout=15) as r:
            brut = r.read(2_000_000)
            charset = r.headers.get_content_charset() or "utf-8"
            type_mime = r.headers.get_content_type()
    except ValueError as e:
        return f"Page refusée : {e}."
    except urllib.error.HTTPError as e:
        indice = (" Ce site refuse les programmes automatiques (protection anti-robot) : inutile de réessayer. "
                  "Dis à l'utilisateur que cette page ne peut pas être lue ainsi.") if e.code in (401, 403, 429) else ""
        return f"Le site a répondu {e.code} {e.reason}.{indice}"
    except Exception as e:
        return f"Impossible de lire la page ({e})."

    texte = brut.decode(charset, errors="replace")
    titre = ""
    if "html" in type_mime:
        p = Texte()
        p.feed(texte)
        titre, texte = p.titre.strip(), "".join(p.morceaux)
    lignes = [" ".join(l.split()) for l in texte.splitlines()]
    propre = "\n".join(l for l in lignes if l)
    limite = int(settings["max_caracteres"])
    coupe = len(propre) > limite
    return f"{titre}\n{url}\n\n{propre[:limite]}" + ("\n… (texte coupé)" if coupe else "")
