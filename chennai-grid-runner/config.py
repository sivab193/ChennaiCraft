import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = Path(__file__).resolve().parent
DATA_FILE = Path(os.environ.get(
    "CHENNAI_MBTILES",
    ROOT / "chennaiData" / "osm-2020-02-10-v3.11_india_chennai.mbtiles",
)).expanduser()

# A separate Paper folder and world. The Marina save and current server are not used.
SERVER_DIR = Path(os.environ.get("CHENNAI_SERVER_DIR", ROOT / "ChennaiGridServer")).expanduser()
WORLD_DIR = SERVER_DIR / "world"
PAPER_JAR = Path(os.environ.get("CHENNAI_PAPER_JAR", ROOT / "paper-26.3-273.jar")).expanduser()
JAVA_BIN = "java"
SERVER_PORT = 25566

GRID_CELL_METRES = 1000
SEA_LEVEL = 62
MINECRAFT_VERSION = ("java", (26, 3))

STATE_FILE = APP_DIR / "runner_state.json"
LOG_FILE = SERVER_DIR / "paper-console.log"
HOST = "127.0.0.1"
WEB_PORT = 8765
