# Building the travel time table

HAOS gives students entries in the draw partly by how long it takes to reach the Akoka gate from their term address at the weekday morning peak. Nobody publishes those times for Lagos, so HAOS measures them. This folder does that once per session and writes the result into `backend/haos/data/akoka.json`, which both the backend and the browser demo read.

Until it is run, the table in `akoka.json` holds rough times judged by hand for each LGA, and every screen says so.

## What it does

1. Takes one point inside every Lagos ward (GRID3 boundaries) and every Ogun border LGA (Ado Odo Ota, Obafemi Owode, Ifo). It uses a point guaranteed to fall inside the shape, so no point lands in the lagoon.
2. Asks a local OSRM router for the driving time and road distance from each point to the Akoka gate, on OpenStreetMap roads at empty road speeds.
3. Turns those into peak times:
   - **With a Google Maps key:** it sends about 120 of the points to Google's traffic aware route matrix for 07:00 on the next weekday. It fits a peak factor for each LGA (the median of peak time over OSRM time), and keeps only those factors. Google's own figures are not stored or published. 120 points fit inside Google's free monthly allowance for traffic aware requests.
   - **Without one:** you state a single factor with `--peak-factor`. The table is then marked uncalibrated.
4. Writes one row per ward, with the minutes, road distance, the factor used, the point's coordinates and a note of the method and map date. HAOS bands the minutes into under 30, 30 to 60, 60 to 90, 90 to 120 and over 120.

## Steps

You need Docker, Python 3.10 or later, and about 4 GB of free memory. The steps below use the Lagos and Ogun part of Nigeria only, which keeps OSRM small.

**1. Get the map.** Download `nigeria-latest.osm.pbf` from https://download.geofabrik.de/africa/nigeria.html and cut out Lagos and Ogun with osmium (`brew install osmium-tool` or `apt install osmium-tool`):

```
osmium extract -b 2.6,6.3,4.4,7.9 nigeria-latest.osm.pbf -o lagos-ogun.osm.pbf
```

Note the date of the extract shown on the Geofabrik page. It goes into the table.

**2. Build and start OSRM** with the car profile:

```
docker run -t -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-extract -p /opt/car.lua /data/lagos-ogun.osm.pbf
docker run -t -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-partition /data/lagos-ogun.osrm
docker run -t -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-customize /data/lagos-ogun.osrm
docker run -t -p 5000:5000 -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-routed --algorithm mld /data/lagos-ogun.osrm
```

Leave the last one running.

**3. Get the boundaries** as GeoJSON:

- Wards: GRID3 NGA Operational Wards v4.0 (https://data.grid3.org, licence CC BY SA 4.0). Version 4 is the first to include Lagos. Download it filtered to Lagos State, or as a whole and let the script filter it.
- LGAs: GRID3 NGA Operational LGA Boundaries (CC BY 4.0), or the OCHA set on https://data.humdata.org/dataset/cod-ab-nga. Only the three Ogun border LGAs are used.

**4. Fix the gate point.** Open the Akoka main gate on https://www.openstreetmap.org and right click it to copy its coordinates. Put them in `destination` in `akoka.json`, or pass `--gate lat,lon`.

**5. Run the script:**

```
pip install requests shapely
python build_table.py --wards lagos_wards.geojson --ogun nga_lgas.geojson --osm-date 2026-12-20 --google-key YOUR_KEY --dry-run
```

`--dry-run` prints the table without writing it. Check a few places you know, then run it again without `--dry-run`. If the script can't find the ward or LGA name in the file, it says so: pass `--ward-field` or `--lga-field` with the property's name.

**6. Rebuild HAOS:** run `python -m haos.seed` in `backend` and `npm run build:demo` in `frontend`, then commit `akoka.json`. The new table goes into the public record, so students and the committee can see every time and how it was found.

## Known limits

- Times are by car. Students on the Red Line (Agbado to Yaba, about 50 minutes) can reach Akoka faster than by road at peak. A fair rule would take the faster of car and rail for that corridor, which is not built yet.
- One point stands for a whole ward. Wards are small in central Lagos and large on the edges, so the outer bands are coarser.
- OpenStreetMap's coverage of Lagos has not been measured. Check the dry run against journeys you know before using the table.
- The factor from Google describes one morning. Running the calibration on several weekday mornings and taking the median would be steadier.

## Licences

The table is built from OpenStreetMap data (© OpenStreetMap contributors, ODbL) and GRID3 boundaries (CC BY SA 4.0), so the published table needs that attribution and stays under the ODbL.
