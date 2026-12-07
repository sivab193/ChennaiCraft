"""Build one 1 km Chennai vector-map cell into a Java world with Amulet."""

from __future__ import annotations

import gzip
import math
import sqlite3
import threading
import time
from pathlib import Path
from typing import Callable

import mercantile
import numpy as np
from mapbox_vector_tile import decode
from PIL import Image, ImageDraw
from shapely.geometry import box, shape
from shapely.ops import transform

from amulet.api.block import Block
import amulet

from config import DATA_FILE, GRID_CELL_METRES, MINECRAFT_VERSION, SEA_LEVEL, WORLD_DIR

MAP_BOUNDS = (79.9, 12.7, 80.4, 13.3)  # west, south, east, north from MBTiles metadata
RADIUS = 6378137.0
SCALE = math.cos(math.radians((MAP_BOUNDS[1] + MAP_BOUNDS[3]) / 2))


def mercator(lon: float, lat: float) -> tuple[float, float]:
    lat = max(-85.05112878, min(85.05112878, lat))
    return RADIUS * math.radians(lon), RADIUS * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def make_grid() -> dict:
    west, south, east, north = MAP_BOUNDS
    x0, y_n = mercator(west, north)
    x1, y_s = mercator(east, south)
    x0, x1, y_n, y_s = x0 * SCALE, x1 * SCALE, y_n * SCALE, y_s * SCALE
    width, height = x1 - x0, y_n - y_s
    cols = math.ceil(width / GRID_CELL_METRES)
    rows = math.ceil(height / GRID_CELL_METRES)
    cells = {}
    for row in range(rows):
        for col in range(cols):
            ox = col * GRID_CELL_METRES
            oz = row * GRID_CELL_METRES
            cell_w = min(GRID_CELL_METRES, width - ox)
            cell_h = min(GRID_CELL_METRES, height - oz)
            wx = ox - width / 2  # put Chennai around the world origin
            wz = oz - height / 2
            lon_w, lat_n = inverse_mercator((x0 + ox) / SCALE, (y_n - oz) / SCALE)
            lon_e, lat_s = inverse_mercator((x0 + ox + cell_w) / SCALE, (y_n - oz - cell_h) / SCALE)
            cell_id = f"R{row:02d}-C{col:02d}"
            cells[cell_id] = {
                "id": cell_id, "row": row, "col": col,
                "west": lon_w, "south": lat_s, "east": lon_e, "north": lat_n,
                "width": round(cell_w), "height": round(cell_h),
                "world_x": round(wx), "world_z": round(wz),
            }
    return {"cells": cells, "rows": rows, "cols": cols, "bounds": MAP_BOUNDS}


def inverse_mercator(x: float, y: float) -> tuple[float, float]:
    lon = math.degrees(x / RADIUS)
    lat = math.degrees(2 * math.atan(math.exp(y / RADIUS)) - math.pi / 2)
    return lon, lat


GRID = make_grid()


class GenerationCancelled(Exception):
    pass


def _draw_geometry(draw: ImageDraw.ImageDraw, geom, fill: int, *, line_width: int | None = None) -> None:
    """Rasterize already-clipped geometries into the tile's metre grid."""
    if geom.is_empty:
        return
    kind = geom.geom_type
    if kind == "Polygon":
        exterior = [(round(x), round(y)) for x, y in geom.exterior.coords]
        if line_width is not None:
            draw.line(exterior, fill=fill, width=line_width, joint="curve")
        else:
            draw.polygon(exterior, fill=fill)
            for ring in geom.interiors:
                draw.polygon([(round(x), round(y)) for x, y in ring.coords], fill=0)
    elif kind in ("MultiPolygon", "GeometryCollection", "MultiLineString"):
        for part in geom.geoms:
            _draw_geometry(draw, part, fill, line_width=line_width)
    elif kind == "LineString":
        pts = [(round(x), round(y)) for x, y in geom.coords]
        if len(pts) > 1:
            if line_width is None:
                draw.line(pts, fill=fill, width=1)
            else:
                draw.line(pts, fill=fill, width=line_width, joint="curve")


def _rasterize(features: dict, width: int, height: int, report: Callable) -> tuple:
    size = (width, height)
    water_img = Image.new("L", size, 0)
    green_img = Image.new("L", size, 0)
    road_img = Image.new("L", size, 0)
    building_img = Image.new("L", size, 0)
    heights_img = Image.new("L", size, 0)
    water_draw, green_draw = ImageDraw.Draw(water_img), ImageDraw.Draw(green_img)
    road_draw, building_draw = ImageDraw.Draw(road_img), ImageDraw.Draw(building_img)
    heights_draw = ImageDraw.Draw(heights_img)

    for layer_name in ("water", "waterway"):
        for geom, _ in features[layer_name]:
            if geom.geom_type in ("LineString", "MultiLineString"):
                _draw_geometry(water_draw, geom, 255, line_width=5)
            else:
                _draw_geometry(water_draw, geom, 255)
    for layer_name in ("landcover", "landuse", "park"):
        for geom, _ in features[layer_name]:
            _draw_geometry(green_draw, geom, 255)
    for geom, props in features["transportation"]:
        road_class = str(props.get("class", ""))
        road_width = 12 if road_class in ("motorway", "trunk", "primary") else 8 if road_class in ("secondary", "tertiary") else 5
        _draw_geometry(road_draw, geom, 255, line_width=road_width)
    for geom, props in features["building"]:
        if geom.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        _draw_geometry(building_draw, geom, 255)
        try:
            block_height = float(props.get("render_height") or 0)
        except (TypeError, ValueError):
            block_height = 0
        if block_height <= 0:
            block_height = 12 if props.get("class") in ("apartments", "commercial", "office", "hotel") else 7
        _draw_geometry(heights_draw, geom, int(min(80, max(4, block_height))))

    report("rasterize", 0.12, 0, height, None)
    return tuple(np.asarray(img) > 0 for img in (water_img, green_img, road_img, building_img)), np.asarray(heights_img)


def load_cell_features(cell: dict, report: Callable) -> dict:
    if not DATA_FILE.exists():
        raise FileNotFoundError(f"Missing Chennai MBTiles: {DATA_FILE}")
    clip = box(0, 0, cell["width"], cell["height"])
    layers = {name: [] for name in ("building", "transportation", "water", "waterway", "landcover", "landuse", "park")}
    conn = sqlite3.connect(f"file:{DATA_FILE}?mode=ro", uri=True)
    try:
        for t in mercantile.tiles(cell["west"], cell["south"], cell["east"], cell["north"], 14):
            tms_y = (1 << t.z) - 1 - t.y
            found = conn.execute(
                "SELECT i.tile_data FROM map m JOIN images i USING(tile_id) "
                "WHERE m.zoom_level=? AND m.tile_column=? AND m.tile_row=? LIMIT 1",
                (t.z, t.x, tms_y),
            ).fetchone()
            if not found:
                continue
            blob = found[0]
            if blob[:2] == b"\x1f\x8b":
                blob = gzip.decompress(blob)
            tile = decode(blob, default_options={"y_coord_down": True})
            for layer_name, layer in tile.items():
                if layer_name not in layers:
                    continue
                extent = layer.get("extent", 4096)

                def local_xy(u, v, z=t.z, tx=t.x, ty=t.y, ext=extent):
                    gx, gy = tx + u / ext, ty + v / ext
                    mx = 2 * math.pi * RADIUS * (gx / (1 << z) - 0.5)
                    my = math.pi * RADIUS * (1 - 2 * gy / (1 << z))
                    return ((mx * SCALE - GRID_ORIGIN_X) - cell["col"] * GRID_CELL_METRES,
                            (GRID_ORIGIN_Z - my * SCALE) - cell["row"] * GRID_CELL_METRES)

                for feature in layer.get("features", []):
                    try:
                        geom = transform(local_xy, shape(feature["geometry"]))
                        if not geom.is_valid:
                            geom = geom.buffer(0)
                        if geom.intersects(clip):
                            layers[layer_name].append((geom.intersection(clip), feature.get("properties", {})))
                    except Exception:
                        continue
        report("decode", 0.08, 0, cell["height"], None)
    finally:
        conn.close()
    return layers


_west, _south, _east, _north = GRID["bounds"]
_ox, _oy = mercator(_west, _north)
GRID_ORIGIN_X = _ox * SCALE
GRID_ORIGIN_Z = _oy * SCALE


def generate_cell(cell_id: str, report: Callable, stop_event: threading.Event) -> None:
    cell = GRID["cells"][cell_id]
    width, height = cell["width"], cell["height"]
    report("Reading vector tiles", 0.02, 0, height, None)
    features = load_cell_features(cell, report)
    report("Rasterizing roads, water, parks, buildings", 0.10, 0, height, None)
    (water, green, roads, buildings), building_heights = _rasterize(features, width, height, report)

    level = amulet.load_level(str(WORLD_DIR))
    dimension = "minecraft:overworld"
    version = MINECRAFT_VERSION
    palette = {name: Block("minecraft", name) for name in (
        "stone", "dirt", "grass_block", "sand", "gray_concrete", "water", "bricks", "oak_planks"
    )}
    started = time.monotonic()
    recent_rows = []
    try:
        for z in range(height):
            if stop_event.is_set():
                raise GenerationCancelled("Paused by user; rerun the cell to finish it.")
            row_started = time.monotonic()
            wz = cell["world_z"] + z
            for x in range(width):
                wx = cell["world_x"] + x
                if water[z, x]:
                    top = SEA_LEVEL - 4
                    top_block = palette["sand"]
                else:
                    top = SEA_LEVEL + 1
                    top_block = palette["sand"]
                    if green[z, x]:
                        top_block = palette["grass_block"]
                    if roads[z, x]:
                        top_block = palette["gray_concrete"]
                    if buildings[z, x]:
                        top_block = palette["bricks"]
                for y in range(max(1, top - 5), top + 1):
                    if y == top:
                        block = top_block
                    elif y >= top - 2 and top_block == palette["sand"]:
                        block = palette["sand"]
                    else:
                        block = palette["dirt"] if y >= top - 3 else palette["stone"]
                    level.set_version_block(wx, y, wz, dimension, version, block)
                if water[z, x]:
                    for y in range(top + 1, SEA_LEVEL + 1):
                        level.set_version_block(wx, y, wz, dimension, version, palette["water"])
                if buildings[z, x]:
                    roof_y = top + int(max(4, building_heights[z, x]))
                    for y in range(top + 1, roof_y):
                        level.set_version_block(wx, y, wz, dimension, version, palette["bricks"])
                    level.set_version_block(wx, roof_y, wz, dimension, version, palette["oak_planks"])
            row_seconds = time.monotonic() - row_started
            recent_rows.append(row_seconds)
            if len(recent_rows) > 30:
                recent_rows.pop(0)
            if z % 5 == 0 or z == height - 1:
                eta = (height - z - 1) * (sum(recent_rows) / len(recent_rows))
                pct = 0.15 + 0.78 * (z + 1) / height
                report("Writing Minecraft blocks", pct, z + 1, height, eta)
        report("Saving world region files", 0.96, height, height, None)
        level.save()
    except GenerationCancelled:
        # Keep completed rows on disk; the cell can be rerun to fill the remainder.
        level.save()
        raise
    finally:
        level.close()
    report("Cell complete", 1.0, height, height, 0)
