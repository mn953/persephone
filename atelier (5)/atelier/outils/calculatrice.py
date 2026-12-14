# Outil « Calculatrice » : évalue une expression mathématique de façon sûre (sans eval).
import ast
import math
import operator
import re

NAME = "calculatrice"
TITLE = "Calculatrice"
DESCRIPTION = (
    "Calcule exactement une expression mathématique : + - * / ** % //, parenthèses, sqrt, sin, cos, tan, log (base 10), "
    "ln, exp, abs, round, min, max, factorial, et les constantes pi et e. À utiliser pour tout calcul, même simple, "
    "au lieu de calculer de tête. Un pourcentage s'écrit en multiplication : 17 % de 2480 = 0.17 * 2480."
)
EXAMPLE = "Combien font 17 % de 2480 plus 36 au carré ?"

PARAMETERS = {
    "type": "object",
    "properties": {
        "expression": {"type": "string", "description": "L'expression à calculer, ex. (12.5 + 3) * 4 ou sqrt(2) ** 3"},
    },
    "required": ["expression"],
}

SETTINGS = [
    {"key": "angles", "label": "Unité des angles", "type": "select", "default": "radians",
     "options": [{"value": "radians", "label": "Radians"}, {"value": "degres", "label": "Degrés"}],
     "help": "Pour sin, cos, tan et leurs réciproques."},
    {"key": "decimales", "label": "Décimales affichées", "type": "range", "min": 0, "max": 12, "default": 6},
]

BINAIRES = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow,
}
UNAIRES = {ast.UAdd: operator.pos, ast.USub: operator.neg}
CONSTANTES = {"pi": math.pi, "e": math.e, "tau": math.tau}


def fonctions(degres):
    rad = math.radians if degres else (lambda x: x)
    deg = math.degrees if degres else (lambda x: x)
    return {
        "sqrt": math.sqrt, "abs": abs, "round": round, "min": min, "max": max, "exp": math.exp,
        "ln": math.log, "log": lambda x, base=10: math.log(x, base), "log10": math.log10, "log2": math.log2,
        "sin": lambda x: math.sin(rad(x)), "cos": lambda x: math.cos(rad(x)), "tan": lambda x: math.tan(rad(x)),
        "asin": lambda x: deg(math.asin(x)), "acos": lambda x: deg(math.acos(x)), "atan": lambda x: deg(math.atan(x)),
        "factorial": lambda n: math.factorial(int(n)) if 0 <= n <= 3000 else (_ for _ in ()).throw(ValueError("factorial limité à 3000")),
    }


def evaluer(noeud, fn):
    if isinstance(noeud, ast.Expression):
        return evaluer(noeud.body, fn)
    if isinstance(noeud, ast.Constant) and isinstance(noeud.value, (int, float)) and not isinstance(noeud.value, bool):
        return noeud.value
    if isinstance(noeud, ast.BinOp) and type(noeud.op) in BINAIRES:
        a, b = evaluer(noeud.left, fn), evaluer(noeud.right, fn)
        if isinstance(noeud.op, ast.Pow) and abs(b) > 10000:
            raise ValueError("exposant trop grand")
        return BINAIRES[type(noeud.op)](a, b)
    if isinstance(noeud, ast.UnaryOp) and type(noeud.op) in UNAIRES:
        return UNAIRES[type(noeud.op)](evaluer(noeud.operand, fn))
    if isinstance(noeud, ast.Name) and noeud.id in CONSTANTES:
        return CONSTANTES[noeud.id]
    if isinstance(noeud, ast.Call) and isinstance(noeud.func, ast.Name) and noeud.func.id in fn and not noeud.keywords:
        return fn[noeud.func.id](*[evaluer(a, fn) for a in noeud.args])
    raise ValueError("expression non autorisée")


def run(args, settings):
    brut = str(args.get("expression", "")).strip()
    if not brut:
        return "Il manque l'expression à calculer."
    expr = brut.replace("×", "*").replace("÷", "/").replace("^", "**").replace("²", "**2").replace("³", "**3")
    expr = re.sub(r"(?<=\d)[   ](?=\d{3}\b)", "", expr)  # « 2 480 » → 2480
    try:
        valeur = evaluer(ast.parse(expr, mode="eval"), fonctions(settings["angles"] == "degres"))
    except ZeroDivisionError:
        return f"Calcul impossible : division par zéro dans « {brut} »."
    except (ValueError, TypeError, SyntaxError, OverflowError) as e:
        return f"Je n'ai pas pu calculer « {brut} » ({e}). Écris une expression avec des nombres, des opérateurs et des fonctions connues."
    if isinstance(valeur, float):
        valeur = round(valeur, int(settings["decimales"]))
        valeur = int(valeur) if valeur == int(valeur) else valeur
    return f"{brut} = {valeur}"
