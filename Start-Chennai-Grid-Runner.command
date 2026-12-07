#!/bin/zsh
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$ROOT/chennai-grid-runner"
VENV="$APP_DIR/.venv-py312"

if command -v python3.12 >/dev/null 2>&1; then
  PYTHON_BIN="$(command -v python3.12)"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="$(command -v python3)"
else
  PYTHON_BIN=""
fi

if [[ -z "$PYTHON_BIN" ]]; then
  echo "Python 3.12 is required. Install it, then run this file again."
  read -r
  exit 1
fi

PY_MINOR="$("$PYTHON_BIN" -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
if [[ "$PY_MINOR" != "3.12" ]]; then
  echo "This runner needs Python 3.12 (found $PY_MINOR). Install Python 3.12, then try again."
  read -r
  exit 1
fi

if command -v brew >/dev/null 2>&1; then
  JAVA25_HOME="$(brew --prefix openjdk@25 2>/dev/null || true)"
  if [[ -x "$JAVA25_HOME/bin/java" ]]; then
    export JAVA_HOME="$JAVA25_HOME"
    export PATH="$JAVA_HOME/bin:$PATH"
  fi
fi

if [[ ! -d "$VENV" ]]; then
  "$PYTHON_BIN" -m venv "$VENV"
fi

source "$VENV/bin/activate"
python -m pip install --upgrade pip
python -m pip install -r "$APP_DIR/requirements.txt"

(sleep 2; open "http://127.0.0.1:8765") >/dev/null 2>&1 &
cd "$APP_DIR"
python app.py
