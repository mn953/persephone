@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 serveur.py
  goto fin
)
where python >nul 2>nul
if %errorlevel%==0 (
  python serveur.py
  goto fin
)
echo Python est introuvable. Installe-le depuis https://www.python.org/downloads/ (coche "Add python.exe to PATH"), puis relance.
:fin
pause
