from __future__ import annotations

import json
import sys
from pathlib import Path


REQUIRED = [
    "01-指挥关注要点.md",
    "02-首长必读清单.md",
    "03-待办与处置建议.md",
    "04-证据索引.md",
    "指挥简报验收摘要.json",
]


def main() -> int:
    output = Path(sys.argv[1]) if len(sys.argv) == 2 else Path("output")
    missing = [name for name in REQUIRED if not (output / name).is_file()]
    if missing:
        print("FAIL missing: " + ", ".join(missing))
        return 1
    data = json.loads((output / "指挥简报验收摘要.json").read_text(encoding="utf-8"))
    if not isinstance(data.get("unresolved_items"), list):
        print("FAIL unresolved_items must be a list")
        return 1
    trace_text = (output / "04-证据索引.md").read_text(encoding="utf-8")
    if "｜" not in trace_text:
        print("FAIL evidence index has no source locators")
        return 1
    print("PASS command brief output contract")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
