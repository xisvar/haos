"""Build HAOS's travel time table from OpenStreetMap, and write it into akoka.json.

For each ward in Lagos (and each LGA in the Ogun border towns) this finds a point
inside the area, asks a local OSRM router how long the drive to the Akoka gate
takes on empty roads, turns that into a weekday morning peak time, and writes the
table HAOS bands students by. See README.md in this folder for the full steps.

    python build_table.py --wards lagos_wards.geojson --ogun ogun_lgas.geojson
    python build_table.py ... --google-key $GOOGLE_MAPS_API_KEY        # calibrate to traffic
    python build_table.py ... --peak-factor 1.8                         # or state a factor yourself

Needs: pip install requests shapely
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import statistics
import sys
from pathlib import Path

import requests
from shapely.geometry import shape

AKOKA_JSON = Path(__file__).resolve().parents[2] / "backend" / "haos" / "data" / "akoka.json"
OGUN_BORDER_LGAS = {"Ado Odo Ota": "Sango Ota", "Obafemi Owode": "Mowe, Ibafo, Arepo", "Ifo": "Ifo"}
NAME_FIELDS = {"ward": ("wardname", "ward_name", "ward", "adm3_en", "name"), "lga": ("lganame", "lga_name", "lga", "adm2_en")}


def clean(name: str) -> str:
    return " ".join(name.replace("-", " ").replace("/", " ").split()).title()


def pick(props: dict, kind: str) -> str:
    low = {k.lower(): v for k, v in props.items()}
    for f in NAME_FIELDS[kind]:
        if low.get(f):
            return clean(str(low[f]))
    raise KeyError(f"no {kind} name in {sorted(props)[:12]}; pass --{kind}-field")


def load_points(path: Path, kind: str, field: str | None, state_filter: str | None) -> list[dict]:
    """One routing point per area. representative_point always falls inside the shape,
    unlike a centroid, which can land in the lagoon."""
    gj = json.loads(path.read_text())
    out = []
    for f in gj["features"]:
        props = f.get("properties") or {}
        low = {k.lower(): v for k, v in props.items()}
        if state_filter and str(low.get("statename") or low.get("state") or low.get("adm1_en") or state_filter).lower() != state_filter.lower():
            continue
        lga = clean(str(low[field.lower()])) if (field and kind == "lga") else pick(props, "lga")
        name = clean(str(low[field.lower()])) if (field and kind == "ward") else (pick(props, "ward") if kind == "ward" else lga)
        p = shape(f["geometry"]).representative_point()
        out.append({"name": name, "lga": lga, "lat": round(p.y, 6), "lon": round(p.x, 6)})
    return out


def osrm_minutes(osrm: str, gate: tuple[float, float], pts: list[dict], batch: int = 90) -> None:
    """Driving time and distance from every point to the gate, on OSRM's empty road speeds."""
    glat, glon = gate
    for i in range(0, len(pts), batch):
        chunk = pts[i:i + batch]
        coords = ";".join([f"{glon},{glat}"] + [f"{p['lon']},{p['lat']}" for p in chunk])
        src = ";".join(str(k) for k in range(1, len(chunk) + 1))
        # Built by hand: OSRM wants the semicolons in the query string as they are, not encoded.
        r = requests.get(f"{osrm}/table/v1/driving/{coords}?sources={src}&destinations=0&annotations=duration,distance", timeout=120)
        r.raise_for_status()
        body = r.json()
        if body.get("code") != "Ok":
            raise RuntimeError(body)
        for p, dur, dist in zip(chunk, body["durations"], body["distances"]):
            p["free_flow_min"] = None if dur[0] is None else round(dur[0] / 60, 1)
            p["road_km"] = None if dist[0] is None else round(dist[0] / 1000, 1)


def next_weekday_7am_lagos() -> str:
    lagos = dt.timezone(dt.timedelta(hours=1))
    d = dt.datetime.now(lagos).date() + dt.timedelta(days=1)
    while d.weekday() >= 5:
        d += dt.timedelta(days=1)
    return dt.datetime(d.year, d.month, d.day, 7, 0, tzinfo=lagos).isoformat()


def google_peak_minutes(key: str, gate: tuple[float, float], pts: list[dict]) -> None:
    """Traffic aware times for a sample of points, at 07:00 on the next weekday. Only the ratio
    to OSRM is kept and published, never Google's own figures."""
    url = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix"
    when = next_weekday_7am_lagos()
    for i in range(0, len(pts), 25):
        chunk = pts[i:i + 25]
        body = {
            "origins": [{"waypoint": {"location": {"latLng": {"latitude": p["lat"], "longitude": p["lon"]}}}} for p in chunk],
            "destinations": [{"waypoint": {"location": {"latLng": {"latitude": gate[0], "longitude": gate[1]}}}}],
            "travelMode": "DRIVE", "routingPreference": "TRAFFIC_AWARE", "departureTime": when,
        }
        r = requests.post(url, json=body, timeout=120, headers={"X-Goog-Api-Key": key, "X-Goog-FieldMask": "originIndex,duration,condition"})
        r.raise_for_status()
        for row in r.json():
            if row.get("condition") == "ROUTE_EXISTS" and row.get("duration"):
                chunk[row["originIndex"]]["peak_sample_min"] = round(float(row["duration"].rstrip("s")) / 60, 1)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--wards", type=Path, required=True, help="GRID3 ward boundaries for Lagos, as GeoJSON")
    ap.add_argument("--ogun", type=Path, help="LGA boundaries that include Ogun State, as GeoJSON")
    ap.add_argument("--ward-field", help="property holding the ward name, if it is not detected")
    ap.add_argument("--lga-field", help="property holding the LGA name, if it is not detected")
    ap.add_argument("--osrm", default="http://localhost:5000", help="OSRM server, default http://localhost:5000")
    ap.add_argument("--gate", help="lat,lon of the Akoka gate; default is the point in akoka.json")
    ap.add_argument("--google-key", help="Google Maps key for the traffic calibration sample")
    ap.add_argument("--sample", type=int, default=120, help="points sent to Google for calibration (default 120)")
    ap.add_argument("--peak-factor", type=float, help="peak time as a multiple of free flow time, used when there is no Google key")
    ap.add_argument("--osm-date", required=True, help="date of the OpenStreetMap extract, for example 2026-12-20")
    ap.add_argument("--dry-run", action="store_true", help="print the table and leave akoka.json alone")
    a = ap.parse_args()
    if not a.google_key and not a.peak_factor:
        ap.error("give --google-key to calibrate to traffic, or --peak-factor to state a factor yourself")

    data = json.loads(AKOKA_JSON.read_text())
    gate = tuple(float(x) for x in a.gate.split(",")) if a.gate else (data["destination"]["lat"], data["destination"]["lon"])

    lagos = load_points(a.wards, "ward", a.ward_field, "Lagos")
    for p in lagos:
        p["state"] = "Lagos"
    ogun = []
    if a.ogun:
        for p in load_points(a.ogun, "lga", a.lga_field, "Ogun"):
            if p["lga"] in OGUN_BORDER_LGAS:
                p.update(state="Ogun", name=OGUN_BORDER_LGAS[p["lga"]])
                ogun.append(p)
    pts = lagos + ogun
    print(f"{len(lagos)} Lagos wards, {len(ogun)} Ogun border LGAs", file=sys.stderr)

    osrm_minutes(a.osrm, gate, pts)
    missing = [p["name"] for p in pts if p["free_flow_min"] is None]
    if missing:
        print(f"No road route for {len(missing)} areas, left out: {', '.join(missing[:10])}", file=sys.stderr)
    pts = [p for p in pts if p["free_flow_min"] is not None]

    # Peak factor: one per LGA where the calibration sample allows, otherwise the overall median.
    factors: dict[str, float] = {}
    if a.google_key:
        step = max(1, len(pts) // a.sample)
        sample = pts[::step][:a.sample]
        google_peak_minutes(a.google_key, gate, sample)
        by_lga: dict[str, list[float]] = {}
        for p in sample:
            if p.get("peak_sample_min") and p["free_flow_min"] > 1:
                by_lga.setdefault(p["lga"], []).append(p["peak_sample_min"] / p["free_flow_min"])
            p.pop("peak_sample_min", None)
        overall = statistics.median([r for rs in by_lga.values() for r in rs])
        factors = {lga: round(statistics.median(rs), 2) for lga, rs in by_lga.items() if len(rs) >= 3}
        method = f"OSRM car times on OpenStreetMap ({a.osm_date}), times a peak factor per LGA from a {len(sample)} point sample of Google traffic aware times at 07:00 on a weekday; overall factor {overall:.2f} where an LGA had fewer than 3 samples."
    else:
        overall = a.peak_factor
        method = f"OSRM car times on OpenStreetMap ({a.osm_date}), times a stated peak factor of {overall:.2f}. Not calibrated to traffic."

    old_weight = {t["lga"]: t.get("students_weight", 1) for t in data["travel_times"]}
    per_lga = {}
    for p in pts:
        per_lga[p["lga"]] = per_lga.get(p["lga"], 0) + 1
    rows = []
    for p in sorted(pts, key=lambda p: (p["state"] != "Lagos", p["lga"], p["name"])):
        f = factors.get(p["lga"], overall)
        area = p["name"] if p["state"] == "Ogun" else f"{p['name']}, {p['lga']}"
        rows.append({"area": area, "lga": p["lga"], "state": p["state"], "minutes": round(p["free_flow_min"] * f),
                     "free_flow_minutes": p["free_flow_min"], "road_km": p["road_km"], "peak_factor": f,
                     "lat": p["lat"], "lon": p["lon"],
                     # Synthetic students only: spread each LGA's old weight over its wards.
                     "students_weight": round(old_weight.get(p["lga"], 2) / per_lga[p["lga"]], 4)})

    meta = {"kind": "measured" if a.google_key else "uncalibrated", "bands_minutes": data["travel_meta"]["bands_minutes"], "method": method,
            "note": f"Weekday morning peak travel by car to the Akoka gate. {method}", "osm_date": a.osm_date,
            "gate": {"lat": gate[0], "lon": gate[1]}, "factors_by_lga": factors, "overall_factor": round(overall, 2),
            "built": dt.date.today().isoformat()}
    if a.dry_run:
        for r in rows:
            print(f"{r['minutes']:>4} min  {r['road_km']:>6} km  {r['area']}")
        print(json.dumps(meta, indent=2))
        return 0
    data["travel_meta"], data["travel_times"] = meta, rows
    AKOKA_JSON.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(f"Wrote {len(rows)} areas to {AKOKA_JSON}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
