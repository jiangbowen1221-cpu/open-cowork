#!/usr/bin/env python3
"""Read-only check for public safety-context APIs; no event-target data is queried."""
from __future__ import annotations

import json
import shutil
import subprocess
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SOURCES = {
    "weather_context": "https://api.open-meteo.com/v1/forecast?latitude=30.5928&longitude=114.3055&current=wind_speed_10m,wind_direction_10m,precipitation&timezone=Asia%2FShanghai",
    "recent_earthquakes": "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson",
    "open_natural_events": "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=5",
}


def main() -> None:
    results = []
    for name, url in SOURCES.items():
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "aladdin-safety-context/1.0"})
            with urllib.request.urlopen(request, timeout=8) as response:
                results.append({"name": name, "url": url, "status": response.status, "ok": response.status == 200})
        except Exception as exc:
            curl = shutil.which("curl.exe") or shutil.which("curl")
            if curl:
                try:
                    completed = subprocess.run([curl, "-sS", "-L", "--max-time", "20", "-A", "aladdin-safety-context/1.0", url], capture_output=True, check=False, timeout=25)
                    if completed.returncode == 0:
                        json.loads(completed.stdout.decode("utf-8"))
                        results.append({"name": name, "url": url, "status": 200, "ok": True, "transport": "curl-fallback"})
                        continue
                except Exception as curl_exc:
                    results.append({"name": name, "url": url, "status": None, "ok": False, "error": f"{exc}; curl fallback: {curl_exc}"})
                    continue
            results.append({"name": name, "url": url, "status": None, "ok": False, "error": str(exc)})
    output = Path("context_source_check.json")
    output.write_text(json.dumps({"checked_at": datetime.now(timezone.utc).isoformat(), "results": results}, ensure_ascii=False, indent=2), encoding="utf-8")
    for row in results:
        print(f"{row['name']}: {'OK' if row['ok'] else 'FAIL'} status={row['status']}")
    print(f"详细记录：{output.resolve()}")


if __name__ == "__main__":
    main()
