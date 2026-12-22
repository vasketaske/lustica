#!/usr/bin/env python3
"""
Build the terrain data used by the Luštica GIS platform from the
Copernicus GLO-30 Digital Surface Model (DSM).

Source tile (public, no key, AWS Open Data registry):
  https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N42_00_E018_00_DEM/Copernicus_DSM_COG_10_N42_00_E018_00_DEM.tif

Outputs (written under public/):
  data/lustica_cop30.tif   - Float32 GeoTIFF clip (EPSG:4326, 1 arc-second) used for
                             ALL analysis (route profiles, slope, inspection). Downloadable.
  data/lustica_cop30.json  - metadata (bounds, size, attribution)
  terrain/{z}/{x}/{y}.png  - Terrarium-encoded RGB tiles (z8..z12) for MapLibre 3D terrain,
                             hillshade and contours, derived from the SAME DEM.

Requirements: python3, numpy, rasterio, pillow
Usage:        python3 scripts/build_dem.py [path/to/Copernicus_tile.tif]
"""
import json
import math
import os
import sys
import urllib.request

import numpy as np
import rasterio
from rasterio.transform import from_origin
from PIL import Image

TILE_URL = ("https://copernicus-dem-30m.s3.amazonaws.com/"
            "Copernicus_DSM_COG_10_N42_00_E018_00_DEM/Copernicus_DSM_COG_10_N42_00_E018_00_DEM.tif")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public")

# Analysis extent: Luštica peninsula with surrounding Boka Kotorska context
# (Tivat, Herceg Novi approaches, Vrmac, Lovćen massif).
W, S, E, N = 18.45, 42.30, 18.90, 42.52
ZMIN, ZMAX = 8, 12
ATTRIBUTION = ("Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH "
               "2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved")


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "scripts", ".cache", "cop_N42_E018.tif")
    if not os.path.exists(src):
        os.makedirs(os.path.dirname(src), exist_ok=True)
        print("downloading", TILE_URL)
        urllib.request.urlretrieve(TILE_URL, src)

    with rasterio.open(src) as ds:
        a = ds.read(1).astype(np.float32)
        t = ds.transform
    res = t.a                      # 1/3600 deg
    lon0 = t.c + res / 2           # centre of column 0  (18.0)
    lat0 = t.f - res / 2           # centre of row 0     (43.0)
    H, Wd = a.shape

    # ---------- 1. analysis GeoTIFF clip ----------
    c0 = int(round((W - lon0) / res)); c1 = int(round((E - lon0) / res))
    r0 = int(round((lat0 - N) / res)); r1 = int(round((lat0 - S) / res))
    clip = a[r0:r1 + 1, c0:c1 + 1]
    os.makedirs(os.path.join(OUT, "data"), exist_ok=True)
    tr = from_origin(lon0 + c0 * res - res / 2, lat0 - r0 * res + res / 2, res, res)
    tif = os.path.join(OUT, "data", "lustica_cop30.tif")
    with rasterio.open(tif, "w", driver="GTiff", width=clip.shape[1], height=clip.shape[0], count=1,
                       dtype="float32", crs="EPSG:4326", transform=tr, compress="deflate",
                       predictor=3, tiled=False) as dst:
        dst.write(clip, 1)
        dst.update_tags(SOURCE="Copernicus DEM GLO-30 (DSM)", ATTRIBUTION=ATTRIBUTION,
                        VERTICAL_DATUM="EGM2008", UNITS="metre")
    meta = {
        "name": "Copernicus DEM GLO-30 — Luštica clip",
        "type": "DSM (digital surface model: includes buildings & vegetation canopy)",
        "resolution_arcsec": 1, "vertical_datum": "EGM2008 (geoid)", "units": "m",
        "crs": "EPSG:4326", "width": int(clip.shape[1]), "height": int(clip.shape[0]),
        # centre of first/last cells
        "west": lon0 + c0 * res, "north": lat0 - r0 * res,
        "east": lon0 + c1 * res, "south": lat0 - r1 * res,
        "min": float(clip.min()), "max": float(clip.max()),
        "attribution": ATTRIBUTION, "source_url": TILE_URL,
    }
    with open(os.path.join(OUT, "data", "lustica_cop30.json"), "w") as f:
        json.dump(meta, f, indent=2)
    print("clip", clip.shape, "min/max", clip.min(), clip.max(), os.path.getsize(tif) // 1024, "KB")

    # ---------- 2. terrarium tiles over the whole 1x1 degree source tile ----------
    def bilinear(lon, lat):
        x = (lon - lon0) / res; y = (lat0 - lat) / res
        inside = (x >= 0) & (x <= Wd - 1) & (y >= 0) & (y <= H - 1)
        x = np.clip(x, 0, Wd - 1.0001); y = np.clip(y, 0, H - 1.0001)
        x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
        fx = x - x0; fy = y - y0
        v = (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy)
             + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)
        return np.where(inside, v, 0.0)

    tw, ts, te, tn = 18.0, 42.0, 19.0, 43.0
    count = 0; total = 0
    for z in range(ZMIN, ZMAX + 1):
        n = 2 ** z
        x_min = int((tw + 180) / 360 * n); x_max = int((te + 180) / 360 * n)
        y_of = lambda lat: int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
        y_min = y_of(tn); y_max = y_of(ts)
        for tx in range(x_min, x_max + 1):
            for ty in range(y_min, y_max + 1):
                px = (tx * 256 + np.arange(256) + 0.5) / (256 * n)
                py = (ty * 256 + np.arange(256) + 0.5) / (256 * n)
                lon = px * 360 - 180
                lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * py))))
                LON, LAT = np.meshgrid(lon, lat)
                elev = bilinear(LON, LAT)
                v = elev + 32768.0
                r = np.floor(v / 256); g = np.floor(v) % 256; b = np.floor((v - np.floor(v)) * 256)
                img = np.stack([r, g, b], axis=-1).astype(np.uint8)
                d = os.path.join(OUT, "terrain", str(z), str(tx)); os.makedirs(d, exist_ok=True)
                p = os.path.join(d, f"{ty}.png")
                Image.fromarray(img, "RGB").save(p, optimize=True)
                count += 1; total += os.path.getsize(p)
    with open(os.path.join(OUT, "terrain", "tiles.json"), "w") as f:
        json.dump({"minzoom": ZMIN, "maxzoom": ZMAX, "bounds": [tw, ts, te, tn], "encoding": "terrarium",
                   "attribution": ATTRIBUTION}, f)
    print("tiles", count, total // 1024, "KB")


if __name__ == "__main__":
    main()
