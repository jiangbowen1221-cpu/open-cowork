#!/usr/bin/env python3
"""Read-only availability check for the no-key public sources used by this skill."""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SOURCES = {
    "open_meteo_forecast": "https://api.open-meteo.com/v1/forecast?latitude=30.5928&longitude=114.3055&current=temperature_2m,precipitation,wind_speed_10m&timezone=Asia%2FShanghai",
    "usgs_all_hour": "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson",
    "nasa_eonet": "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=5",
    "opensky_aggregate": "https://opensky-network.org/api/states/all?lamin=20&lomin=117&lamax=30&lomax=125",
    "overpass_hospitals": "https://overpass-api.de/api/interpreter?data=%5Bout%3Ajson%5D%5Btimeout%3A10%5D%3Bnwr%5B%22amenity%22%3D%22hospital%22%5D%28around%3A5000%2C30.5928%2C114.3055%29%3Bout%20center%205%3B",
    "gdelt_news_leads": "https://api.gdeltproject.org/api/v2/doc/doc?query=%22East%20China%20Sea%22&mode=ArtList&maxrecords=3&format=json&sort=DateDesc",
    "celestrak_stations": "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json",
}


def probe(name: str, url: str, timeout: int) -> dict:
    request = urllib.request.Request(url, headers={"User-Agent": "aladdin-skill-preflight/1.0"})
    record = {"name": name, "url": url}
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read(65536)
            record.update(status=int(response.status), content_type=response.headers.get_content_type(), bytes_sample=len(body), ok=200 <= response.status < 300)
            try:
                payload = json.loads(body.decode("utf-8"))
                record["top_level"] = sorted(payload.keys())[:12] if isinstance(payload, dict) else type(payload).__name__
            except Exception:
                record["top_level"] = "non-json-or-truncated"
    except urllib.error.HTTPError as exc:
        record.update(status=exc.code, ok=False, error=f"HTTP {exc.code}")
    except Exception as exc:
        # Some Windows proxy stacks complete TLS reliably through the bundled curl
        # while Python's OpenSSL handshake times out. Keep this read-only fallback
        # explicit in the record rather than pretending urllib succeeded.
        curl = shutil.which("curl.exe") or shutil.which("curl")
        if curl:
            try:
                completed = subprocess.run(
                    [curl, "-sS", "-L", "--max-time", str(timeout), "-A", "aladdin-skill-preflight/1.0", url],
                    capture_output=True, check=False, timeout=timeout + 5,
                )
                if completed.returncode == 0:
                    body = completed.stdout
                    payload = json.loads(body.decode("utf-8"))
                    record.update(status=200, content_type="application/json", bytes_sample=len(body), ok=True, transport="curl-fallback", top_level=sorted(payload.keys())[:12] if isinstance(payload, dict) else type(payload).__name__)
                    return record
                record.update(status=None, ok=False, error=f"{type(exc).__name__}: {exc}; curl: {completed.stderr.decode('utf-8', errors='replace').strip()}")
                return record
            except Exception as curl_exc:
                record.update(status=None, ok=False, error=f"{type(exc).__name__}: {exc}; curl fallback: {curl_exc}")
                return record
        record.update(status=None, ok=False, error=f"{type(exc).__name__}: {exc}")
    return record


def main() -> None:
    parser = argparse.ArgumentParser(description="公开态势 API 连通性预检（只读）")
    parser.add_argument("--output", type=Path, default=Path("api_preflight.json"))
    parser.add_argument("--timeout", type=int, default=20)
    args = parser.parse_args()
    results = [probe(name, url, args.timeout) for name, url in SOURCES.items()]
    report = {"checked_at": datetime.now(timezone.utc).isoformat(), "results": results}
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for result in results:
        print(f"{result['name']}: {'OK' if result['ok'] else 'FAIL'} status={result['status']}")
    print(f"详细记录：{args.output.resolve()}")


if __name__ == "__main__":
    main()
