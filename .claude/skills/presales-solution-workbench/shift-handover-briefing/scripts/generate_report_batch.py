#!/usr/bin/env python3
"""Generate fictional multi-unit CSV reports for bulk handover demonstrations."""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

FIELDS = ["unit", "report_time", "event_time", "area", "status", "item", "impact", "action", "request", "source"]


def main() -> None:
    parser = argparse.ArgumentParser(description="生成虚构交班批量 CSV 报送")
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--units", type=int, default=12)
    parser.add_argument("--records-per-unit", type=int, default=12)
    args = parser.parse_args()
    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    states = ["正常", "关注", "待核", "资料不足"]
    for unit_no in range(1, args.units + 1):
        path = output / f"演练席位{unit_no:02d}.csv"
        with path.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=FIELDS)
            writer.writeheader()
            for row_no in range(1, args.records_per_unit + 1):
                serial = (unit_no - 1) * args.records_per_unit + row_no
                writer.writerow({
                    "unit": f"演练席位{unit_no:02d}",
                    "report_time": f"2026-07-22 {serial % 24:02d}:{serial % 60:02d}",
                    "event_time": f"2026-07-22 {serial % 24:02d}:{(serial + 5) % 60:02d}",
                    "area": f"演练区域{serial % 5 + 1}",
                    "status": states[serial % len(states)],
                    "item": f"例行事项{row_no:02d}",
                    "impact": "仅用于批量解析演示",
                    "action": "登记并复核",
                    "request": "无",
                    "source": f"SIM-{unit_no:02d}-{row_no:02d}",
                })
    print(f"已生成 {args.units * args.records_per_unit} 条虚构交班报送：{output}")


if __name__ == "__main__":
    main()
