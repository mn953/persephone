# Outil « Emploi du temps » : un agenda personnel que le modèle consulte et complète.
# Les événements sont gardés dans une base sqlite (agenda.db) dans le dossier de données de l'outil.
# L'aperçu de l'outil est un vrai calendrier (mois / semaine, navigation, détail du jour) ; le bouton « Agrandir » l'ouvre en grand.
import calendar
import json
import re
import sqlite3
import unicodedata
from contextlib import closing
from datetime import date, timedelta
from html import escape

NAME = "emploi_du_temps"
TITLE = "Emploi du temps"
DESCRIPTION = (
    "Agenda personnel de l'utilisateur : rendez-vous, tâches et événements datés. Permet de consulter un jour, une semaine, "
    "un mois ou les prochains jours, de chercher un événement par mot, d'ajouter, de modifier ou de supprimer un événement. "
    "À utiliser dès qu'on parle de planning, d'agenda, de rendez-vous, de « qu'est-ce que j'ai prévu… » ou de « ajoute / "
    "déplace / annule… ». Modifier et supprimer exigent le numéro (id) de l'événement : consulte d'abord pour le connaître."
)
EXAMPLE = "Ajoute demain à 14h : rendez-vous avec Marie"
TIMEOUT = 30
DEFAULT_ENABLED = True

PARAMETERS = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": ["consulter", "ajouter", "modifier", "supprimer"], "description": "Ce qu'il faut faire."},
        "date": {"type": "string", "description": "Jour concerné : JJ/MM/AAAA, AAAA-MM-JJ, « aujourd'hui », « demain »… Pour consulter : jour de référence (aujourd'hui par défaut). Pour modifier : la nouvelle date."},
        "heure": {"type": "string", "description": "Heure de début, HH:MM (ex. 14:30). Laisser vide pour une journée entière."},
        "titre": {"type": "string", "description": "Titre de l'événement (ajouter) ou nouveau titre (modifier)."},
        "description": {"type": "string", "description": "Détails facultatifs : lieu, personnes, remarque."},
        "periode": {"type": "string", "enum": ["jour", "semaine", "mois", "a_venir"], "description": "Pour consulter : étendue autour de la date. « a_venir » = les 30 prochains jours."},
        "recherche": {"type": "string", "description": "Pour consulter : un mot à chercher dans les titres et les détails (tous les jours confondus)."},
        "id": {"type": "integer", "description": "Numéro de l'événement à modifier ou à supprimer (affiché par « consulter » sous la forme #12)."},
    },
    "required": ["action"],
}

SETTINGS = [
    {"key": "vue", "label": "Vue du calendrier au départ", "type": "select", "default": "mois",
     "options": [{"value": "mois", "label": "Mois"}, {"value": "semaine", "label": "Semaine"}],
     "help": "Tu peux changer de vue dans le calendrier lui-même."},
    {"key": "max_resultats", "label": "Événements renvoyés au maximum au modèle", "type": "number", "min": 5, "max": 200, "step": 5, "default": 40,
     "help": "Au-delà, la liste est coupée et le modèle est prévenu."},
]

ACTIONS = [
    {"name": "nettoyer", "label": "Supprimer les événements passés",
     "confirm": "Supprimer définitivement tous les événements dont la date est passée ?"},
]

JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]


# ── base de données ──────────────────────────────────────────────────────────
def ouvrir(ctx):
    conn = sqlite3.connect(str(ctx.data_dir / "agenda.db"))
    conn.row_factory = sqlite3.Row
    conn.execute(
        "CREATE TABLE IF NOT EXISTS agenda ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, jour TEXT NOT NULL, heure TEXT NOT NULL DEFAULT '', "
        "titre TEXT NOT NULL, description TEXT NOT NULL DEFAULT '')"
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_agenda_jour ON agenda(jour, heure)")
    return conn


# ── dates et heures ──────────────────────────────────────────────────────────
def lire_jour(valeur, defaut=None):
    """JJ/MM/AAAA, AAAA-MM-JJ, JJ/MM, MM/AAAA (= le 1er du mois), aujourd'hui, demain… → date. Lève ValueError sinon."""
    s = str(valeur or "").strip().lower()
    if not s:
        if defaut is None:
            raise ValueError("Il manque la date : écris-la JJ/MM/AAAA, par exemple 05/12/2026.")
        return defaut
    aujourdhui = date.today()
    relatif = {"aujourd'hui": 0, "aujourd’hui": 0, "ce jour": 0, "demain": 1, "après-demain": 2, "apres-demain": 2, "hier": -1}
    if s in relatif:
        return aujourdhui + timedelta(days=relatif[s])
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:[t ].*)?", s)
    if m:
        a, mo, j = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = re.fullmatch(r"(\d{1,2})[/.-](\d{4})", s)  # MM/AAAA
        if m:
            mo, a, j = int(m.group(1)), int(m.group(2)), 1
        else:
            m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?", s)  # JJ/MM[/AAAA]
            if not m:
                raise ValueError(f"Date non comprise : « {valeur} ». Écris-la JJ/MM/AAAA, par exemple 05/12/2026.")
            j, mo = int(m.group(1)), int(m.group(2))
            a = int(m.group(3)) if m.group(3) else aujourdhui.year
            if a < 100:
                a += 2000
    try:
        return date(a, mo, j)
    except ValueError:
        raise ValueError(f"Date impossible : « {valeur} ».") from None


def lire_heure(valeur):
    """14h, 14h30, 14:30, 14 → « 14:30 ». Vide ou « toute la journée » → « » (journée entière)."""
    s = str(valeur or "").strip().lower().replace(" ", "")
    if s in ("", "journée", "toutelajournée", "toutelajournee", "journee"):
        return ""
    m = re.fullmatch(r"(\d{1,2})(?:[h:](\d{2})?)?", s)
    if not m or int(m.group(1)) > 23 or int(m.group(2) or 0) > 59:
        raise ValueError(f"Heure non comprise : « {valeur} ». Écris-la HH:MM, par exemple 14:30.")
    return f"{int(m.group(1)):02d}:{int(m.group(2) or 0):02d}"


def jour_fr(d, annee=True):
    return f"{JOURS[d.weekday()]} {d.day}{'er' if d.day == 1 else ''} {MOIS[d.month - 1]}" + (f" {d.year}" if annee else "")


def sans_accents(texte):
    s = unicodedata.normalize("NFKD", str(texte).casefold()).replace("œ", "oe").replace("æ", "ae")
    return "".join(c for c in s if not unicodedata.combining(c))


# ── mise en forme ────────────────────────────────────────────────────────────
def libelle(r):
    heure = r["heure"] or "journée"
    detail = f" ({r['description']})" if r["description"] else ""
    return f"#{r['id']}  {heure}  {r['titre']}{detail}"


def en_texte(rows):
    out, courant = [], None
    for r in rows:
        if r["jour"] != courant:
            courant = r["jour"]
            out.append(jour_fr(date.fromisoformat(courant)).capitalize())
        out.append("  " + libelle(r))
    return "\n".join(out)


STYLE = (
    "<style>.w{padding:12px 16px}.t{margin:0 0 4px;font-size:12.5px;color:var(--muted)}.j{margin:10px 0 3px;font-weight:650}"
    ".e{display:flex;gap:10px;padding:2px 0}.h{flex:none;width:62px;color:var(--muted);font-variant-numeric:tabular-nums}"
    ".n{color:var(--muted);font-size:12px}.v{color:var(--muted)}</style>"
)


def en_carte(titre, rows, vide):
    parts = [STYLE, f'<div class="w"><div class="t">{escape(titre)}</div>']
    if not rows:
        parts.append(f'<div class="v">{escape(vide)}</div>')
    courant = None
    for r in rows:
        if r["jour"] != courant:
            courant = r["jour"]
            parts.append(f'<div class="j">{escape(jour_fr(date.fromisoformat(courant)).capitalize())}</div>')
        detail = f' <span class="v">{escape(r["description"])}</span>' if r["description"] else ""
        parts.append(f'<div class="e"><span class="h">{escape(r["heure"] or "journée")}</span>'
                     f'<span>{escape(r["titre"])}{detail} <span class="n">#{r["id"]}</span></span></div>')
    parts.append("</div>")
    return "".join(parts)


# ── le calendrier visuel (HTML autonome : il reçoit ses données, sans accès à Atelier) ───────────
CALENDRIER = r"""<style>
*{box-sizing:border-box}
.cal{padding:12px 14px 16px;font:14px/1.4 system-ui,sans-serif;color:var(--fg)}
.cal.big{font-size:15px;padding:18px 22px 24px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 12px}
.ttl{flex:1 1 150px;margin:0;font-size:19px;font-weight:650;letter-spacing:-.02em}
.ttl::first-letter,.det h3::first-letter{text-transform:uppercase}
.big .ttl{font-size:24px}
.ctl{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.b{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:4px 11px;cursor:pointer}
.b:hover{border-color:var(--accent)}
.b:focus-visible,.cell:focus-visible,.col:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.seg{display:flex}.seg .b{border-radius:0}.seg .b:first-child{border-radius:8px 0 0 8px}.seg .b:last-child{border-radius:0 8px 8px 0;margin-left:-1px}
.seg .b[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--bg);font-weight:600}
.dow,.mg,.wk{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.dow div{padding:0 4px 4px;font-size:11.5px;color:var(--muted)}
.mg,.wk{border-top:1px solid var(--line);border-left:1px solid var(--line)}
.cell,.col{border:0;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.cell{position:relative;min-height:54px;padding:4px;text-align:left;font:inherit;color:inherit;background:transparent;cursor:pointer;display:flex;flex-direction:column;gap:3px;overflow:hidden}
.cell:hover,.col:hover{background:color-mix(in srgb,var(--accent) 7%,transparent)}
.cell.out{color:var(--muted);background:color-mix(in srgb,var(--surface) 70%,transparent)}
.cell.we:not(.out),.col.we{background:color-mix(in srgb,var(--surface) 55%,transparent)}
.cell.sel,.col.sel{box-shadow:inset 0 0 0 2px var(--accent)}
.cell.past .chips,.cell.past .dots,.col.past .ev{opacity:.55}
.num{align-self:flex-start;min-width:22px;height:22px;line-height:22px;text-align:center;border-radius:11px;font-size:12.5px;font-variant-numeric:tabular-nums}
.today .num{background:var(--accent);color:var(--bg);font-weight:650}
.chips{display:none;flex-direction:column;gap:2px;min-width:0}
.dots{display:flex;gap:3px;flex-wrap:wrap}.dots i{width:6px;height:6px;border-radius:50%;background:var(--accent)}
.ev{display:block;font-size:11.5px;line-height:1.3;padding:1px 5px;border-radius:4px;background:color-mix(in srgb,var(--accent) 15%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ev b{font-weight:600;font-variant-numeric:tabular-nums;margin-right:4px}
.ev.all{background:var(--accent);color:var(--bg)}
.more{font-size:11px;color:var(--muted);padding-left:2px}
.col{min-height:140px;padding:6px;text-align:left;font:inherit;color:inherit;background:transparent;cursor:pointer;min-width:0;display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start}
.big .col{min-height:340px}
.col h4{margin:0 0 6px;font-size:12px;font-weight:600;color:var(--muted)}
.col.today h4{color:var(--accent)}
.col .ev{white-space:normal;margin-bottom:4px;font-size:12px}
.det{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
.det h3{margin:0 0 6px;font-size:14.5px;font-weight:650}
.row{display:flex;gap:10px;padding:3px 0}
.row .t{flex:none;width:58px;color:var(--muted);font-variant-numeric:tabular-nums}
.row .d,.row .n,.none{color:var(--muted)}.row .n{font-size:12px;margin-left:4px}
@media (min-width:520px){.chips{display:flex}.dots{display:none}.cell{min-height:86px}.big .cell{min-height:118px}}
@media (min-width:860px){.cal.big{display:grid;grid-template-columns:minmax(0,1fr) 270px;column-gap:24px;align-content:start}.big .bar{grid-column:1/-1}.big .det{margin-top:0;padding:0 0 0 20px;border-top:0;border-left:1px solid var(--line)}}
@media (max-width:519px){.wk{grid-template-columns:minmax(0,1fr)}.col{min-height:0!important;flex-direction:row;gap:10px;padding:8px 6px}.col h4{flex:none;width:64px;margin:0}.col .evs{flex:1;min-width:0}}
</style>
<div class="cal" id="cal"></div>
<script>
(function(){
var D=__DATA__;
var MOIS=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
var JOURS=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
var COURTS=['lun.','mar.','mer.','jeu.','ven.','sam.','dim.'];
function p2(n){return (n<10?'0':'')+n}
function iso(d){return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())}
function parse(s){var a=s.split('-');return new Date(+a[0],+a[1]-1,+a[2])}
function add(d,n){return new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)}
function monday(d){return add(d,-((d.getDay()+6)%7))}
function first(d){return new Date(d.getFullYear(),d.getMonth(),1)}
function el(t,c,x){var n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n}
function longDay(d){return JOURS[d.getDay()]+' '+d.getDate()+(d.getDate()===1?'er':'')+' '+MOIS[d.getMonth()]+' '+d.getFullYear()}
var by={};D.events.forEach(function(e){(by[e.jour]=by[e.jour]||[]).push(e)});
var today=iso(new Date()),sel=D.initial||today,vue=D.vue==='semaine'?'semaine':'mois';
var cur=vue==='mois'?first(parse(sel)):monday(parse(sel));
var big=!!window.ATELIER_FILL,root=document.getElementById('cal');
if(big)root.className+=' big';
function inView(s){var d=parse(s);return vue==='mois'?(d.getMonth()===cur.getMonth()&&d.getFullYear()===cur.getFullYear()):(iso(d)>=iso(cur)&&iso(d)<=iso(add(cur,6)))}
function render(focus){
  root.textContent='';
  root.appendChild(bar());
  root.appendChild(vue==='mois'?month():week());
  root.appendChild(detail());
  if(focus){var t=root.querySelector('[data-k="'+focus+'"]');if(t)t.focus({preventScroll:true})}
}
function button(label,aria,key,fn,pressed){
  var b=el('button','b',label);b.type='button';b.setAttribute('aria-label',aria);b.setAttribute('data-k',key);
  if(pressed!=null)b.setAttribute('aria-pressed',pressed);
  b.addEventListener('click',fn);return b;
}
function title(){
  if(vue==='mois')return MOIS[cur.getMonth()]+' '+cur.getFullYear();
  var e=add(cur,6);
  return 'Semaine du '+cur.getDate()+(cur.getMonth()!==e.getMonth()?' '+MOIS[cur.getMonth()]:'')+' au '+e.getDate()+' '+MOIS[e.getMonth()]+' '+e.getFullYear();
}
function step(n){
  cur=vue==='mois'?new Date(cur.getFullYear(),cur.getMonth()+n,1):add(cur,7*n);
  if(!inView(sel))sel=inView(today)?today:iso(cur);
  render(n<0?'prev':'next');
}
function goToday(){var t=parse(today);sel=today;cur=vue==='mois'?first(t):monday(t);render('today')}
function setVue(v){if(v===vue)return;vue=v;var s=parse(sel);cur=v==='mois'?first(s):monday(s);render(v==='mois'?'m':'s')}
function pick(s){
  sel=s;var d=parse(s);
  if(vue==='mois'&&!inView(s))cur=first(d);
  if(vue==='semaine'&&!inView(s))cur=monday(d);
  render('d'+s);
}
function bar(){
  var b=el('div','bar'),h=el('h2','ttl',title());
  var c=el('div','ctl');
  c.appendChild(button('‹','Période précédente','prev',function(){step(-1)}));
  c.appendChild(button('Aujourd’hui','Revenir à aujourd’hui','today',goToday));
  c.appendChild(button('›','Période suivante','next',function(){step(1)}));
  var s=el('div','seg');
  s.appendChild(button('Mois','Vue par mois','m',function(){setVue('mois')},String(vue==='mois')));
  s.appendChild(button('Semaine','Vue par semaine','s',function(){setVue('semaine')},String(vue==='semaine')));
  c.appendChild(s);
  b.appendChild(h);b.appendChild(c);return b;
}
function chip(e){
  var x=el('span','ev'+(e.heure?'':' all'));
  if(e.heure)x.appendChild(el('b',null,e.heure));
  x.appendChild(document.createTextNode(e.titre));
  x.title=(e.heure||'journée')+' '+e.titre;return x;
}
function keys(c,d){
  c.addEventListener('keydown',function(ev){
    var n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[ev.key];
    if(n){ev.preventDefault();pick(iso(add(d,n)))}
  });
}
function cell(d){
  var k=iso(d),evs=by[k]||[],c=el('button','cell');c.type='button';c.setAttribute('data-k','d'+k);
  if(d.getMonth()!==cur.getMonth())c.className+=' out';
  if(d.getDay()===0||d.getDay()===6)c.className+=' we';
  if(k===today)c.className+=' today';
  if(k<today)c.className+=' past';
  if(k===sel)c.className+=' sel';
  c.setAttribute('aria-label',longDay(d)+', '+(evs.length?evs.length+' événement'+(evs.length>1?'s':''):'rien de prévu'));
  c.appendChild(el('span','num',d.getDate()));
  var max=big?5:3,chips=el('div','chips');
  evs.slice(0,max).forEach(function(e){chips.appendChild(chip(e))});
  if(evs.length>max)chips.appendChild(el('span','more','+'+(evs.length-max)+' autre'+(evs.length-max>1?'s':'')));
  c.appendChild(chips);
  var dots=el('div','dots');evs.slice(0,4).forEach(function(){dots.appendChild(el('i'))});
  c.appendChild(dots);
  c.addEventListener('click',function(){pick(k)});keys(c,d);return c;
}
function month(){
  var w=el('div'),dow=el('div','dow');
  COURTS.forEach(function(n){dow.appendChild(el('div',null,n))});
  w.appendChild(dow);
  var g=el('div','mg'),start=monday(cur),last=new Date(cur.getFullYear(),cur.getMonth()+1,0);
  for(var d=start;d<=last||d.getDay()!==1;d=add(d,1))g.appendChild(cell(d));
  w.appendChild(g);return w;
}
function week(){
  var g=el('div','wk');
  for(var i=0;i<7;i++){
    var d=add(cur,i),k=iso(d),evs=by[k]||[],c=el('button','col');c.type='button';c.setAttribute('data-k','d'+k);
    if(d.getDay()===0||d.getDay()===6)c.className+=' we';
    if(k===today)c.className+=' today';
    if(k<today)c.className+=' past';
    if(k===sel)c.className+=' sel';
    c.setAttribute('aria-label',longDay(d)+', '+(evs.length?evs.length+' événement'+(evs.length>1?'s':''):'rien de prévu'));
    c.appendChild(el('h4',null,COURTS[i]+' '+d.getDate()));
    var box=el('div','evs');evs.forEach(function(e){box.appendChild(chip(e))});c.appendChild(box);
    (function(k,d){c.addEventListener('click',function(){pick(k)});keys(c,d)})(k,d);
    g.appendChild(c);
  }
  return g;
}
function detail(){
  var d=parse(sel),evs=by[sel]||[],w=el('div','det'),h=el('h3',null,longDay(d));
  w.appendChild(h);
  if(!evs.length){w.appendChild(el('div','none','Rien de prévu ce jour-là.'));return w}
  evs.forEach(function(e){
    var r=el('div','row');r.appendChild(el('span','t',e.heure||'journée'));
    var m=el('span');m.appendChild(document.createTextNode(e.titre));
    if(e.description)m.appendChild(el('span','d',' · '+e.description));
    m.appendChild(el('span','n','#'+e.id));r.appendChild(m);w.appendChild(r);
  });
  return w;
}
render();
})();
</script>"""


def calendrier(rows, initial, vue):
    """Le calendrier visuel. Les données sont glissées dans le HTML ; le JS les affiche avec textContent (jamais de HTML brut)."""
    data = {
        "events": [{"id": r["id"], "jour": r["jour"], "heure": r["heure"], "titre": r["titre"], "description": r["description"]} for r in rows],
        "initial": initial.isoformat(), "vue": vue,
    }
    brut = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    return CALENDRIER.replace("__DATA__", brut)


def fenetre(conn, centre, avant=366, apres=731):
    """Les événements autour d'une date (de quoi naviguer dans le calendrier sans tout embarquer)."""
    return entre(conn, centre - timedelta(days=avant), centre + timedelta(days=apres))


# ── consulter ────────────────────────────────────────────────────────────────
def chercher(conn, mot):
    cle = sans_accents(mot)
    rows = conn.execute("SELECT * FROM agenda ORDER BY jour, heure, id").fetchall()
    return [r for r in rows if cle in sans_accents(r["titre"] + " " + r["description"])]


def entre(conn, debut, fin):
    return conn.execute("SELECT * FROM agenda WHERE jour BETWEEN ? AND ? ORDER BY jour, heure, id",
                        (debut.isoformat(), fin.isoformat())).fetchall()


def consulter(conn, args, settings):
    limite = max(1, int(settings.get("max_resultats") or 40))
    mot = str(args.get("recherche") or "").strip()
    periode = str(args.get("periode") or "").strip().lower().replace("à", "a").replace(" ", "_").replace("-", "_")
    if periode in ("avenir", "prochains", "prochain"):
        periode = "a_venir"
    if periode not in ("jour", "semaine", "mois", "a_venir"):
        periode = "jour" if str(args.get("date") or "").strip() else "a_venir"
    ref = lire_jour(args.get("date"), date.today())

    if mot:
        rows = chercher(conn, mot)
        titre, vide = f"Événements contenant « {mot} »", f"Aucun événement ne contient « {mot} »."
    elif periode == "jour":
        rows = entre(conn, ref, ref)
        titre, vide = jour_fr(ref).capitalize(), f"Rien de prévu le {jour_fr(ref)}."
    elif periode == "semaine":
        debut = ref - timedelta(days=ref.weekday())
        fin = debut + timedelta(days=6)
        rows = entre(conn, debut, fin)
        titre = f"Semaine du {jour_fr(debut, False)} au {jour_fr(fin)}"
        vide = f"Rien de prévu du {jour_fr(debut, False)} au {jour_fr(fin)}."
    elif periode == "mois":
        debut = ref.replace(day=1)
        fin = ref.replace(day=calendar.monthrange(ref.year, ref.month)[1])
        rows = entre(conn, debut, fin)
        titre, vide = f"{MOIS[ref.month - 1].capitalize()} {ref.year}", f"Rien de prévu en {MOIS[ref.month - 1]} {ref.year}."
    else:
        fin = ref + timedelta(days=30)
        rows = entre(conn, ref, fin)
        titre = f"Du {jour_fr(ref, False)} au {jour_fr(fin)}"
        vide = f"Rien de prévu du {jour_fr(ref, False)} au {jour_fr(fin)}."

    # semaine, mois et prochains jours s'affichent en calendrier ; un jour ou une recherche, en liste compacte
    if mot or periode == "jour":
        carte = en_carte(titre, rows, vide)
    else:
        vue = "semaine" if periode == "semaine" else "mois"
        carte = calendrier(fenetre(conn, ref, 92, 183), ref, vue)
    if not rows:
        return {"text": vide, "html": carte}
    coupe = len(rows) > limite
    rows = rows[:limite]
    texte = f"{titre} : {len(rows)} événement{'s' if len(rows) > 1 else ''}\n" + en_texte(rows)
    if coupe:
        texte += f"\n… liste coupée à {limite} événements : précise la période ou le mot cherché pour voir la suite."
    return {"text": texte, "html": carte}


# ── ajouter, modifier, supprimer ─────────────────────────────────────────────
def candidats(conn, args):
    """Quand l'id manque : événements qui pourraient correspondre, pour que le modèle redemande avec le bon numéro."""
    mot = str(args.get("recherche") or args.get("titre") or "").strip()
    if mot:
        rows = chercher(conn, mot)
    elif str(args.get("date") or "").strip():
        j = lire_jour(args.get("date"))
        rows = entre(conn, j, j)
    else:
        rows = []
    return rows[:15]


def sans_id(conn, args, verbe):
    rows = candidats(conn, args)
    msg = f"Il faut le numéro (id) de l'événement à {verbe}."
    if rows:
        return msg + " Voici les événements qui pourraient correspondre :\n" + en_texte(rows) + "\nRappelle l'outil avec l'id choisi."
    return msg + " Consulte d'abord l'agenda pour le trouver."


def ajouter(conn, args):
    titre = str(args.get("titre") or "").strip()
    if not titre:
        return "Il manque le titre de l'événement."
    jour = lire_jour(args.get("date")).isoformat()
    heure = lire_heure(args.get("heure"))
    detail = str(args.get("description") or "").strip()
    deja = conn.execute("SELECT id FROM agenda WHERE jour = ? AND heure = ? AND titre = ?", (jour, heure, titre)).fetchone()
    if deja:
        return f"Cet événement existe déjà (#{deja['id']}) : rien n'a été ajouté."
    autres = conn.execute("SELECT * FROM agenda WHERE jour = ? AND heure = ? AND heure != ''", (jour, heure)).fetchall()
    with conn:
        cur = conn.execute("INSERT INTO agenda (jour, heure, titre, description) VALUES (?, ?, ?, ?)", (jour, heure, titre, detail))
    d = date.fromisoformat(jour)
    texte = f"Ajouté (#{cur.lastrowid}) : {titre}, {jour_fr(d)}" + (f" à {heure}" if heure else ", toute la journée") + "."
    if autres:
        texte += " Attention, au même moment : " + " ; ".join(f"#{r['id']} {r['titre']}" for r in autres) + "."
    return texte


def modifier(conn, args):
    if args.get("id") in (None, ""):
        return sans_id(conn, args, "modifier")
    try:
        ident = int(args["id"])
    except (TypeError, ValueError):
        return "L'id doit être un nombre entier (le #numéro affiché par « consulter »)."
    r = conn.execute("SELECT * FROM agenda WHERE id = ?", (ident,)).fetchone()
    if r is None:
        return f"Aucun événement #{ident}. Consulte l'agenda pour voir les numéros existants."
    jour, heure, titre, detail = r["jour"], r["heure"], r["titre"], r["description"]
    # une valeur vide veut dire « ne pas changer » (les petits modèles remplissent tous les champs)
    if str(args.get("date") or "").strip():
        jour = lire_jour(args["date"]).isoformat()
    if str(args.get("heure") or "").strip():
        heure = lire_heure(args["heure"])
    if str(args.get("titre") or "").strip():
        titre = str(args["titre"]).strip()
    if str(args.get("description") or "").strip():
        detail = str(args["description"]).strip()
    with conn:
        conn.execute("UPDATE agenda SET jour = ?, heure = ?, titre = ?, description = ? WHERE id = ?", (jour, heure, titre, detail, ident))
    nouveau = {"id": ident, "jour": jour, "heure": heure, "titre": titre, "description": detail}
    return f"Modifié : {jour_fr(date.fromisoformat(jour))}\n  {libelle(nouveau)}"


def supprimer(conn, args):
    if args.get("id") in (None, ""):
        return sans_id(conn, args, "supprimer")
    try:
        ident = int(args["id"])
    except (TypeError, ValueError):
        return "L'id doit être un nombre entier (le #numéro affiché par « consulter »)."
    r = conn.execute("SELECT * FROM agenda WHERE id = ?", (ident,)).fetchone()
    if r is None:
        return f"Aucun événement #{ident} : rien n'a été supprimé."
    with conn:
        conn.execute("DELETE FROM agenda WHERE id = ?", (ident,))
    return f"Supprimé : {jour_fr(date.fromisoformat(r['jour']))}, {libelle(r)}"


# ── points d'entrée ──────────────────────────────────────────────────────────
def run(args, settings, ctx):
    action = str(args.get("action") or "").strip().lower()
    with closing(ouvrir(ctx)) as conn:
        try:
            if action == "consulter":
                return consulter(conn, args, settings)
            if action == "ajouter":
                return ajouter(conn, args)
            if action == "modifier":
                return modifier(conn, args)
            if action == "supprimer":
                return supprimer(conn, args)
        except ValueError as e:
            return str(e)
    return "Action inconnue : choisis consulter, ajouter, modifier ou supprimer."


def action(name, settings, ctx):
    if name != "nettoyer":
        return "Action inconnue."
    with closing(ouvrir(ctx)) as conn, conn:
        n = conn.execute("DELETE FROM agenda WHERE jour < ?", (date.today().isoformat(),)).rowcount
    return f"{n} événement{'s' if n > 1 else ''} passé{'s' if n > 1 else ''} supprimé{'s' if n > 1 else ''}." if n else "Aucun événement passé à supprimer."


def panel(settings, ctx):
    aujourdhui = date.today()
    vue = "semaine" if settings.get("vue") == "semaine" else "mois"
    with closing(ouvrir(ctx)) as conn:
        rows = fenetre(conn, aujourdhui)
    return calendrier(rows, aujourdhui, vue)
