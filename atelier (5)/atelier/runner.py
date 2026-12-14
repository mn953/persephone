#!/usr/bin/env python3
"""Exécute UNE fonction d'un outil dans un processus à part.

Le serveur lance ce script pour chaque appel d'outil : si un outil plante, boucle
à l'infini ou bloque, seul ce petit processus est touché (et tué après TIMEOUT).

Entrée  : un JSON sur stdin  {file, mode, args, action, settings, data_dir}
Sortie  : une ligne "@@ATELIER@@{json}" sur stdout (les print() de l'outil sont
          redirigés vers stderr et remontent dans le « journal » de l'interface).
"""
import contextlib
import importlib.util
import inspect
import json
import sys
import traceback
from pathlib import Path
from types import SimpleNamespace

MARK = "@@ATELIER@@"


def call(fn, *values):
    """Appelle fn avec autant d'arguments qu'elle en accepte (1, 2 ou 3)."""
    params = list(inspect.signature(fn).parameters.values())
    if any(p.kind == p.VAR_POSITIONAL for p in params):
        return fn(*values)
    n = len([p for p in params if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)])
    return fn(*values[:n])


def normalize(res):
    """Ramène n'importe quel retour d'outil à {text, html}."""
    if res is None:
        return {"text": "(l'outil n'a rien renvoyé)", "html": None}
    if isinstance(res, str):
        return {"text": res, "html": None}
    if isinstance(res, dict):
        html = res.get("html")
        if "text" in res:
            text = res["text"] if isinstance(res["text"], str) else json.dumps(res["text"], ensure_ascii=False, default=str)
        else:
            rest = {k: v for k, v in res.items() if k != "html"}
            text = json.dumps(rest, ensure_ascii=False, default=str) if rest else "(affichage seul)"
        return {"text": text, "html": html if isinstance(html, str) else None}
    return {"text": json.dumps(res, ensure_ascii=False, default=str), "html": None}


def main():
    real_stdout = sys.stdout
    try:
        sys.stdin.reconfigure(encoding="utf-8")
        real_stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

    req = json.loads(sys.stdin.read())
    path = Path(req["file"])
    data_dir = Path(req["data_dir"])
    data_dir.mkdir(parents=True, exist_ok=True)
    ctx = SimpleNamespace(data_dir=data_dir, name=path.stem)
    settings = req.get("settings") or {}
    mode = req["mode"]

    out = {"ok": True}
    try:
        spec = importlib.util.spec_from_file_location(f"outil_{path.stem}", path)
        mod = importlib.util.module_from_spec(spec)
        with contextlib.redirect_stdout(sys.stderr):
            spec.loader.exec_module(mod)
            if mode == "run":
                res = call(mod.run, req.get("args") or {}, settings, ctx)
            elif mode == "action":
                if not hasattr(mod, "action"):
                    raise RuntimeError("Ce script n'a pas de fonction action(nom, reglages, ctx).")
                res = call(mod.action, req.get("action"), settings, ctx)
            elif mode == "panel":
                if not hasattr(mod, "panel"):
                    res = None
                else:
                    res = call(mod.panel, settings, ctx)
            else:
                raise RuntimeError(f"mode inconnu : {mode}")
        if mode == "panel":  # le panneau renvoie du HTML (chaîne, ou dict avec la clé "html")
            html = res if isinstance(res, str) else (res.get("html") if isinstance(res, dict) else None)
            out.update({"text": "", "html": html})
        else:
            out.update(normalize(res))
    except SystemExit as e:
        out = {"ok": False, "error": f"L'outil a quitté (exit {e.code})."}
    except BaseException as e:  # noqa: BLE001 - on veut tout renvoyer à l'interface
        tb = traceback.extract_tb(e.__traceback__)
        # ne garde que les lignes qui viennent du script de l'outil
        mine = [f for f in tb if f.filename == str(path)]
        where = f" (ligne {mine[-1].lineno})" if mine else ""
        out = {"ok": False, "error": f"{type(e).__name__}: {e}{where}", "traceback": traceback.format_exc()[-3000:]}
    real_stdout.write(MARK + json.dumps(out, ensure_ascii=False, default=str) + "\n")
    real_stdout.flush()


if __name__ == "__main__":
    main()
