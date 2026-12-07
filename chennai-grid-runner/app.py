from __future__ import annotations

import fcntl
import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from flask import Flask, abort, jsonify, render_template, request

from config import (
    DATA_FILE, HOST, JAVA_BIN, LOG_FILE, PAPER_JAR, SERVER_DIR, SERVER_PORT, STATE_FILE,
    WEB_PORT, WORLD_DIR,
)
from generator import GRID, GenerationCancelled, generate_cell

app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False
state_lock = threading.RLock()
queue_condition = threading.Condition(state_lock)
cancel_event = threading.Event()
paper_process: subprocess.Popen | None = None
worker_thread: threading.Thread | None = None


def _initial_state():
    return {
        "tiles": {}, "queue": [], "current": None,
        "progress": {"phase": "Idle", "percent": 0, "row": 0, "total_rows": 0, "eta_seconds": None},
        "message": "Prepare the new Paper world to begin.", "world_initializing": False,
        "world_error": None, "updated": time.time(),
    }


def _read_state():
    if not STATE_FILE.exists():
        return _initial_state()
    try:
        current = json.loads(STATE_FILE.read_text())
        state = _initial_state()
        state.update(current)
        if state.get("current"):
            interrupted = state["current"]
            state["tiles"][interrupted] = "ready"
            state["current"] = None
            state["progress"] = _initial_state()["progress"]
            state["message"] = f"The previous run stopped during {interrupted}; select it again to resume."
        return state
    except (OSError, json.JSONDecodeError):
        return _initial_state()


state = _read_state()


def _save_state():
    state["updated"] = time.time()
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2))
    tmp.replace(STATE_FILE)


def _world_lock():
    """Check that Paper is not using the world and lock out a second generator."""
    WORLD_DIR.mkdir(parents=True, exist_ok=True)
    session_file = (WORLD_DIR / "session.lock").open("a+b")
    try:
        fcntl.lockf(session_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        session_file.close()
        raise RuntimeError("The Paper world is open. Stop the Chennai Grid Paper server before generating a cell.")

    # Amulet acquires session.lock itself when it opens the save. Holding that
    # lock here would deadlock the worker while Amulet waits for our lock.
    fcntl.lockf(session_file.fileno(), fcntl.LOCK_UN)
    session_file.close()

    lock_file = (SERVER_DIR / ".grid-runner.lock").open("a+b")
    try:
        fcntl.lockf(lock_file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        lock_file.close()
        raise RuntimeError("Another Chennai grid generation is already in progress.")
    return lock_file


def _paper_command() -> list[str]:
    candidates = []
    path_java = shutil.which(JAVA_BIN)
    if path_java:
        candidates.append(path_java)
    candidates.extend((
        "/opt/homebrew/opt/openjdk@25/bin/java",
        "/usr/local/opt/openjdk@25/bin/java",
    ))
    java = None
    versions = []
    for candidate in dict.fromkeys(candidates):
        if not Path(candidate).is_file():
            continue
        try:
            result = subprocess.run([candidate, "-version"], capture_output=True, text=True, timeout=10, check=False)
            version_text = result.stderr + result.stdout
        except (OSError, subprocess.TimeoutExpired):
            continue
        match = re.search(r'version "(?:1\.)?(\d+)', version_text)
        if match and int(match.group(1)) >= 25:
            java = candidate
            break
        first_line = next((line.strip() for line in version_text.splitlines() if line.strip()), "version could not be read")
        versions.append(f"{candidate}: {first_line}")
    if not java:
        found = "; ".join(versions) if versions else "no Java runtime was found"
        raise RuntimeError(
            "Paper 26.3 needs Java 25 or newer. "
            f"Found {found}. Install Homebrew OpenJDK 25 (`brew install openjdk@25`) and restart the runner."
        )
    if not PAPER_JAR.exists():
        raise RuntimeError(f"Paper jar not found: {PAPER_JAR}")
    return [java, "-Xms512M", "-Xmx2G", "-jar", str(PAPER_JAR), "nogui"]


def _write_paper_config():
    SERVER_DIR.mkdir(parents=True, exist_ok=True)
    (SERVER_DIR / "eula.txt").write_text("# Accepted for this separate local test server.\neula=true\n")
    props = {
        "server-ip": "127.0.0.1", "server-port": str(SERVER_PORT), "level-name": "world",
        "online-mode": "false", "max-players": "5", "gamemode": "creative",
        "force-gamemode": "true", "difficulty": "peaceful", "spawn-protection": "0",
        "allow-flight": "true", "view-distance": "8", "simulation-distance": "6",
        "enable-rcon": "false", "motd": "Chennai Grid Test World",
    }
    (SERVER_DIR / "server.properties").write_text("# Local Chennai grid world\n" + "\n".join(f"{k}={v}" for k, v in props.items()) + "\n")


def _read_log_tail() -> str:
    try:
        with LOG_FILE.open("rb") as f:
            f.seek(max(0, LOG_FILE.stat().st_size - 100_000))
            return f.read().decode("utf-8", "replace")
    except OSError:
        return ""


def _launch_paper() -> subprocess.Popen:
    _write_paper_config()
    command = _paper_command()
    log = LOG_FILE.open("a", encoding="utf-8")
    proc = subprocess.Popen(command, cwd=SERVER_DIR, stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT, text=True)
    # Keep the log handle alive for the subprocess lifetime.
    proc._chennai_log_handle = log  # type: ignore[attr-defined]
    return proc


def _stop_process(proc: subprocess.Popen, timeout: int = 60):
    if proc.poll() is None and proc.stdin:
        try:
            proc.stdin.write("stop\n")
            proc.stdin.flush()
        except (BrokenPipeError, OSError):
            pass
        try:
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
    handle = getattr(proc, "_chennai_log_handle", None)
    if handle:
        handle.close()


def _initialize_world_worker():
    global paper_process
    try:
        with _world_lock() as lock_file:
            if (WORLD_DIR / "level.dat").exists():
                with state_lock:
                    state["message"] = "Fresh Paper world is ready. Select a grid cell and generate it."
                    state["world_error"] = None
                    state["world_initializing"] = False
                    _save_state()
                return
        # The temporary Paper boot creates a completely new save in its own server folder.
        proc = _launch_paper()
        paper_process = proc
        deadline = time.monotonic() + 240
        done = False
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                raise RuntimeError("Paper exited during first world creation. See ChennaiGridServer/paper-console.log.")
            if "Done (" in _read_log_tail():
                done = True
                break
            time.sleep(1)
        if not done:
            raise RuntimeError("Paper did not finish world creation within four minutes. See ChennaiGridServer/paper-console.log.")
        _stop_process(proc)
        paper_process = None
        with state_lock:
            state["message"] = "Fresh Paper world created and stopped. Choose a grid cell to generate."
            state["world_error"] = None
            state["world_initializing"] = False
            _save_state()
    except Exception as exc:
        if paper_process:
            _stop_process(paper_process)
            paper_process = None
        with state_lock:
            state["world_error"] = str(exc)
            state["message"] = "Could not prepare the fresh Paper world."
            state["world_initializing"] = False
            _save_state()


def _report_progress(phase, percent, row, total_rows, eta_seconds):
    with state_lock:
        state["progress"] = {
            "phase": phase, "percent": round(percent * 100, 1), "row": row,
            "total_rows": total_rows, "eta_seconds": max(0, round(eta_seconds)) if eta_seconds is not None else None,
        }
        _save_state()


def _queue_worker():
    while True:
        with queue_condition:
            if not state["queue"]:
                state["current"] = None
                state["progress"] = {"phase": "Idle", "percent": 0, "row": 0, "total_rows": 0, "eta_seconds": None}
                _save_state()
                return
            cell_id = state["queue"].pop(0)
            state["current"] = cell_id
            state["tiles"][cell_id] = "running"
            state["message"] = f"Generating {cell_id}…"
            cancel_event.clear()
            _save_state()
        lock_file = None
        try:
            if paper_process and paper_process.poll() is None:
                raise RuntimeError("Stop the Chennai Grid Paper server before generating more cells.")
            lock_file = _world_lock()
            generate_cell(cell_id, _report_progress, cancel_event)
            with state_lock:
                state["tiles"][cell_id] = "done"
                state["message"] = f"{cell_id} is saved in the fresh Chennai Paper world."
                _save_state()
        except GenerationCancelled as exc:
            with state_lock:
                state["tiles"][cell_id] = "ready"
                state["message"] = str(exc)
                _save_state()
        except Exception as exc:
            with state_lock:
                state["tiles"][cell_id] = "failed"
                state["message"] = f"{cell_id} failed: {exc}"
                _save_state()
        finally:
            if lock_file:
                fcntl.lockf(lock_file.fileno(), fcntl.LOCK_UN)
                lock_file.close()
        with queue_condition:
            state["current"] = None
            state["progress"] = {"phase": "Idle", "percent": 0, "row": 0, "total_rows": 0, "eta_seconds": None}
            _save_state()


def _start_worker_if_needed():
    global worker_thread
    if worker_thread and worker_thread.is_alive():
        return
    worker_thread = threading.Thread(target=_queue_worker, name="chennai-grid-generator", daemon=True)
    worker_thread.start()


@app.before_request
def local_only_mutations():
    if request.method in ("POST", "PUT", "DELETE"):
        origin = request.headers.get("Origin")
        if origin and not origin.endswith(f"//{HOST}:{WEB_PORT}") and not origin.endswith(f"//localhost:{WEB_PORT}"):
            abort(403)


@app.get("/")
def index():
    return render_template("index.html", map_bounds=GRID["bounds"])


def public_state(include_grid=False):
    with state_lock:
        result = json.loads(json.dumps(state))
    if not result.get("tiles"):
        result["tiles"] = {}
    if include_grid:
        result["grid"] = list(GRID["cells"].values())
        result["grid_rows"] = GRID["rows"]
        result["grid_cols"] = GRID["cols"]
    result["world_ready"] = (WORLD_DIR / "level.dat").exists()
    result["paper_running"] = bool(paper_process and paper_process.poll() is None)
    result["server_port"] = SERVER_PORT
    result["paper_log"] = _read_log_tail()[-5000:]
    return result


@app.get("/api/state")
def api_state():
    return jsonify(public_state(include_grid=request.args.get("include_grid") == "1"))


@app.post("/api/world/initialize")
def initialize_world():
    body = request.get_json(silent=True) or {}
    with state_lock:
        if state["world_initializing"]:
            return jsonify({"error": "World initialization is already running."}), 409
        if (WORLD_DIR / "level.dat").exists():
            return jsonify({"message": "Fresh world already exists."})
        if body.get("eula_accepted") is not True:
            return jsonify({"error": "Read and accept the Minecraft EULA before creating the Paper world."}), 400
        if not PAPER_JAR.exists():
            return jsonify({"error": f"Paper jar not found at {PAPER_JAR}"}), 500
        state["world_initializing"] = True
        state["world_error"] = None
        state["message"] = "Starting Paper briefly to create a new empty Chennai world…"
        _save_state()
    threading.Thread(target=_initialize_world_worker, name="paper-world-bootstrap", daemon=True).start()
    return jsonify({"message": "Creating the fresh Paper world."}), 202


@app.post("/api/generate")
def queue_tile():
    body = request.get_json(silent=True) or {}
    cell_id = body.get("cell_id")
    if cell_id not in GRID["cells"]:
        return jsonify({"error": "Choose a valid map cell."}), 400
    if not (WORLD_DIR / "level.dat").exists():
        return jsonify({"error": "Create the new Paper world first."}), 409
    if paper_process and paper_process.poll() is None:
        return jsonify({"error": "Stop the Chennai Grid Paper server before generating cells."}), 409
    with queue_condition:
        if state["tiles"].get(cell_id) == "done":
            return jsonify({"error": "This cell is already generated."}), 409
        if cell_id == state["current"] or cell_id in state["queue"]:
            return jsonify({"error": "This cell is already queued or running."}), 409
        state["queue"].append(cell_id)
        state["tiles"][cell_id] = "queued"
        state["message"] = f"Queued {cell_id}."
        _save_state()
        _start_worker_if_needed()
    return jsonify({"message": f"Queued {cell_id}."}), 202


@app.post("/api/cancel")
def cancel_generation():
    cancel_event.set()
    with queue_condition:
        for cell_id in state["queue"]:
            state["tiles"][cell_id] = "ready"
        state["queue"].clear()
        _save_state()
    return jsonify({"message": "Will stop after the current map row and save the partial world."})


@app.post("/api/server/start")
def start_server():
    global paper_process
    if not (WORLD_DIR / "level.dat").exists():
        return jsonify({"error": "Create the new Paper world first."}), 409
    if worker_thread and worker_thread.is_alive():
        return jsonify({"error": "Wait for generation to finish before starting Paper."}), 409
    if paper_process and paper_process.poll() is None:
        return jsonify({"message": "Paper is already running."})
    try:
        lock_file = _world_lock()
    except RuntimeError as exc:
        return jsonify({"error": str(exc)}), 409
    fcntl.lockf(lock_file.fileno(), fcntl.LOCK_UN)
    lock_file.close()
    try:
        paper_process = _launch_paper()
        return jsonify({"message": f"Paper is starting. Join localhost:{SERVER_PORT}."}), 202
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@app.post("/api/server/stop")
def stop_server():
    global paper_process
    if not paper_process or paper_process.poll() is not None:
        paper_process = None
        return jsonify({"message": "Paper is not running from this runner."})
    proc = paper_process
    threading.Thread(target=_stop_process, args=(proc,), daemon=True).start()
    paper_process = None
    return jsonify({"message": "Stop command sent to Paper."}), 202


@app.post("/api/server/player")
def server_player_command():
    body = request.get_json(silent=True) or {}
    player = str(body.get("player", "")).strip()
    action = body.get("action")
    if not re.fullmatch(r"[A-Za-z0-9_]{1,16}", player):
        return jsonify({"error": "Enter a valid Minecraft Java username (1–16 letters, numbers, or underscores)."}), 400
    proc = paper_process
    if not proc or proc.poll() is not None or not proc.stdin:
        return jsonify({"error": "Start the Chennai Grid Paper server first."}), 409
    if action == "op":
        command = f"op {player}"
        message = f"Sent operator command for {player}."
    elif action == "tp":
        cell_id = body.get("cell_id")
        cell = GRID["cells"].get(cell_id)
        if not cell:
            return jsonify({"error": "Choose a valid grid cell first."}), 400
        if state["tiles"].get(cell_id) != "done":
            return jsonify({"error": "Generate this cell first, then teleport to it."}), 409
        x = cell["world_x"] + cell["width"] // 2
        z = cell["world_z"] + cell["height"] // 2
        command = f"tp {player} {x} 75 {z}"
        message = f"Sent teleport for {player} to {cell_id} at X {x}, Z {z}."
    else:
        return jsonify({"error": "Only operator and teleport actions are allowed."}), 400
    try:
        proc.stdin.write(command + "\n")
        proc.stdin.flush()
    except (BrokenPipeError, OSError):
        return jsonify({"error": "The Paper console is no longer available."}), 409
    return jsonify({"message": message}), 202


@app.get("/api/logs")
def server_logs():
    return jsonify({"log": _read_log_tail()[-12000:]})


if __name__ == "__main__":
    if not DATA_FILE.exists():
        raise SystemExit(f"Missing MBTiles file: {DATA_FILE}")
    if state["queue"]:
        _start_worker_if_needed()
    app.run(host=HOST, port=WEB_PORT, debug=False, threaded=True)
