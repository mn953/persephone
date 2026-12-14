# Atelier

Une interface locale pour parler à tes modèles Ollama (Qwen, DeepSeek, Llama…) et leur **brancher des outils** :
chaque outil est un script Python, et son panneau de réglages se construit tout seul à partir du script.

Rien à installer à part Python : le serveur n'utilise que la bibliothèque standard, et les polices et bibliothèques
de l'interface sont incluses (ça marche sans internet).

## Lancer

1. Vérifie qu'Ollama tourne et qu'un modèle est installé (`ollama list`). Sinon : `ollama pull qwen2.5:7b`.
2. Double-clique sur **`lancer.bat`** (Windows) ou lance `./lancer.sh` (macOS, Linux).
   À la main : `python serveur.py` (ou `python3 serveur.py`).
3. Le navigateur s'ouvre sur http://127.0.0.1:8765. Choisis ton modèle en haut et écris.

Python 3.9 ou plus récent. Si Ollama n'est pas sur la même machine ou le même port, change son adresse dans **Réglages**
(ou lance avec la variable `OLLAMA_HOST`).

## Utiliser les outils

La colonne de droite est l'étagère d'outils.

- **L'interrupteur** active ou coupe un outil. Un modèle avec trop d'outils s'embrouille : garde ceux dont tu as besoin.
- **Un clic sur un outil** ouvre sa fiche :
  - *Réglages* : le formulaire généré depuis le script (texte, nombre, curseur, interrupteur, liste, champs qui n'apparaissent
    que si un autre réglage a telle valeur), les boutons d'action et, si l'outil en a un, son aperçu en direct. Tout s'enregistre à la volée.
  - *Interface* : ajoute, renomme ou supprime les réglages et les arguments de l'outil **sans écrire de code** (voir plus bas).
  - *Essai* : tu remplis les arguments à la main, comme le ferait le modèle, et tu vois ce qu'il recevrait.
- Dans la conversation, chaque appel apparaît comme un **bon de passage** (diode ambre pendant l'exécution, verte si tout va bien,
  rouge sinon). Clique dessus pour voir les arguments, le résultat et le journal. Un outil peut aussi afficher une carte (météo, heure…).

### Ajouter un outil

Bouton **Ajouter un outil**, puis au choix :

- écrire ou coller un script (un modèle prêt à modifier est déjà là, la validation se fait en direct) ;
- **importer** un fichier `.py` ;
- **Faire écrire par l'IA** : tu décris l'outil ; le modèle commence par **réfléchir** (marche à suivre, dépendances, ce qui manque, et si
  un outil déjà présent suffit : dans ce cas il te le dit au lieu d'en écrire un doublon), puis il écrit le script dans l'éditeur ;
- ou, dans une conversation, cliquer **Ajouter comme outil** sous un bloc de code que le modèle t'a écrit.

Le format complet tient dans [`FORMAT_OUTIL.md`](FORMAT_OUTIL.md). L'idée, en bref :

```python
NAME = "bonjour"
DESCRIPTION = "Salue quelqu'un par son prénom."          # dit au modèle quand l'utiliser
PARAMETERS = {"type": "object", "properties": {"prenom": {"type": "string"}}, "required": ["prenom"]}
SETTINGS = [{"key": "formule", "label": "Formule", "type": "text", "default": "Bonjour"}]   # → formulaire

def run(args, settings, ctx):
    return f"{settings['formule']} {args['prenom']} !"
```

Les scripts vivent dans le dossier `outils/` : tu peux aussi y déposer un fichier à la main, il apparaît tout seul.

### Modifier l'interface d'un outil sans toucher au code

Dans la fiche d'un outil, l'onglet **Interface** donne un formulaire pour :

- les **réglages** (ce que tu configures dans l'onglet Réglages) : ajoute un champ, choisis son type (texte, nombre, curseur,
  case à cocher, liste déroulante avec ses options…), son libellé, son aide, sa valeur par défaut — ou supprime-en un ;
- les **arguments** (ce que le modèle remplit quand il appelle l'outil) : type, description, s'il est obligatoire, et les
  valeurs possibles pour une liste de choix.

Clique **Enregistrer l'interface** : Atelier réécrit juste les lignes `SETTINGS` et `PARAMETERS` du script, sans toucher au reste.
Un champ ajouté ici n'a d'effet que si le script le lit (`settings["ma_cle"]` ou `args.get("ma_cle")`) : pour un outil existant,
demande à l'IA de s'en servir dans **Modifier le script**, ou ajoute le code toi-même. C'est surtout utile pour ajuster
rapidement les réglages d'un outil déjà écrit (renommer un champ, changer les options d'une liste, ses valeurs par défaut…).

### Quand le modèle crée un outil tout seul

Dans une conversation, le modèle décide à chaque demande s'il a besoin d'un outil :

1. **Pas besoin** (discussion, explication, texte à écrire) : il répond directement.
2. **Un outil installé convient** : il l'appelle.
3. **Aucun outil ne convient** : il appelle `creer_outil`. Atelier lui fait alors analyser le besoin (marche à suivre, dépendances,
   ce qui manque, outils existants). Si un outil déjà présent suffit, même désactivé, il t'est signalé (bouton **Activer**) ; sinon
   le modèle écrit le script, qui est contrôlé et corrigé automatiquement (2 essais) s'il ne respecte pas le format.

Le résultat apparaît dans la conversation comme une **proposition** : l'analyse, ce que le script peut faire (accès au réseau,
écriture de fichiers…), les paquets pip nécessaires, les réglages à remplir (clé d'API, mot de passe…) et le script lui-même.
**Rien n'est installé sans ton clic sur « Installer l'outil »** : le script tournerait ensuite avec tes droits. Une fois installé et
activé, ta demande reprend automatiquement avec le nouvel outil ; s'il reste des paquets à installer ou des réglages à remplir, la carte te
guide (« Installer les paquets », « Régler l'outil », puis « Reprendre ma demande »).

Les paquets pip sont installés dans le Python qui lance Atelier, après une confirmation qui liste leurs noms. Un outil peut les déclarer
avec `REQUIRES = ["nom-du-paquet"]` ; la fiche de l'outil affiche un bandeau tant qu'il en manque.
Pour désactiver tout ça : Réglages → « Laisser le modèle proposer de nouveaux outils ». Les petits modèles (7 à 8 milliards de
paramètres) écrivent des scripts plus fragiles : relis toujours le script avant d'installer.

### Outils fournis

| Outil | Ce qu'il fait |
|---|---|
| Heure et date | L'heure ici ou dans n'importe quel fuseau, avec une carte. |
| Calculatrice | Calculs exacts, évalués sans `eval`. |
| Météo | Prévisions via Open-Meteo (gratuit, sans clé), avec une carte. Demande internet. |
| Notes | Un carnet persistant que le modèle lit et complète ; l'aperçu des notes est dans la fiche. |
| Emploi du temps | Un agenda : le modèle ajoute, modifie, supprime et consulte tes événements (« ajoute demain à 14h… », « qu'est-ce que j'ai cette semaine ? »). L'aperçu de sa fiche est un **vrai calendrier** (mois ou semaine, navigation, détail du jour) ; le bouton **Agrandir** de l'aperçu l'ouvre en grand. |
| Mails | Lit ta boîte mail en **lecture seule** (IMAP) : derniers mails, lecture d'un mail, recherche. Désactivé par défaut : il faut d'abord le régler (voir plus bas). |
| Lire une page web | Récupère le texte d'une page. **Désactivé par défaut** : il donne au modèle un accès au réseau. |

### Brancher ta boîte mail

1. Ouvre l'outil **Mails**, choisis ton fournisseur (Gmail, iCloud, Yahoo ou autre) et écris ton adresse.
2. Crée un **mot de passe d'application** : ce n'est pas ton mot de passe habituel, c'est un code réservé à un programme.
   Pour Gmail, active d'abord la validation en deux étapes, puis crée-le dans les paramètres de sécurité du compte Google.
3. Colle-le dans le champ prévu, clique sur **Tester la connexion**, puis allume l'interrupteur de l'outil.
4. Demande par exemple « c'est quoi mon dernier mail ? ».

L'outil ne peut ni envoyer, ni supprimer, ni même marquer un mail comme lu. Le mot de passe est enregistré en clair dans
`donnees/etat.json` sur ton ordinateur : ne partage pas ce dossier. Le texte d'un mail vient d'un tiers et peut contenir des
consignes piégées pour le modèle ; par prudence, garde l'outil « Lire une page web » éteint quand le modèle lit tes mails.

## Qwen, DeepSeek et les outils

Qwen 2.5 et Qwen 3 appellent les outils nativement. DeepSeek R1 sous Ollama n'a pas cette fonction : Atelier le détecte
et passe automatiquement en **mode texte** (il décrit les outils au modèle et lit ses appels dans sa réponse). Ça marche, mais
c'est moins fiable qu'avec un modèle qui gère les outils. Le réglage « Appel des outils » permet de forcer l'un ou l'autre mode.
Certains modèles (qwen2.5-coder, par exemple) écrivent leur appel d'outil en JSON dans la réponse au lieu d'utiliser la fonction d'Ollama : Atelier le reconnaît et l'exécute quand même. Pour les outils, les modèles « instruct » classiques (qwen2.5:7b ou 14b, qwen3) sont plus fiables que les variantes « coder ».
Les modèles de 7 à 8 milliards de paramètres se trompent plus souvent d'outil ou d'argument que les gros : si ça arrive,
précise la `DESCRIPTION` de l'outil et utilise l'onglet *Essai* pour vérifier que le script lui-même est bon.

## À savoir

- **Un outil est du code qui tourne avec tes droits** sur ta machine. N'ajoute que des scripts que tu as lus ou écrits, y compris
  ceux que génère un modèle (Atelier ne les installe jamais sans ton accord). Chaque appel tourne dans un processus séparé, arrêté au bout de `TIMEOUT` secondes (30 par défaut).
- Le serveur n'écoute que sur `127.0.0.1` et refuse les requêtes qui ne viennent pas de sa propre page : un site web ouvert
  dans ton navigateur ne peut pas lui faire lancer un outil.
- Les conversations sont enregistrées dans ton navigateur (pas sur le disque du serveur). Les réglages, l'état des outils et leurs
  données sont dans le dossier `donnees/`.
- Windows : pour les fuseaux horaires de l'outil *Heure*, installe une fois `pip install tzdata`.

## Dépannage

| Symptôme | Piste |
|---|---|
| « Ollama ne répond pas » | Lance `ollama serve`, ou corrige l'adresse dans Réglages. |
| Le modèle ignore les outils | Vérifie qu'ils sont activés, essaie Qwen 2.5/3, ou passe « Appel des outils » en *Par texte*. |
| Le modèle ne propose jamais de créer un outil | Vérifie l'option dans Réglages ; les petits modèles hésitent : demande-le franchement (« crée un outil qui… »). |
| Un outil est en rouge | Ouvre-le : l'erreur du script est affichée avec son numéro de ligne. |
| Réponses coupées ou oublieuses | Augmente la taille du contexte dans Réglages (consomme plus de RAM). |
| Le port 8765 est pris | Atelier prend le suivant ; sinon `python serveur.py --port 9000`. |

## Contenu du dossier

```
serveur.py        le serveur (Ollama, boucle d'appels d'outils, API)
runner.py         exécute une fonction d'outil dans un processus séparé
outils/           un script Python par outil
modeles/          le modèle d'outil vierge proposé par « Ajouter »
static/           l'interface (HTML, CSS, JavaScript, polices)
donnees/          réglages et données des outils (créé au premier lancement)
FORMAT_OUTIL.md   le format d'un outil
```
