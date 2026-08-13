#!/usr/bin/env python3
"""Create a traceable local-evidence index for a non-tactical incident exercise."""
from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path

EXTENSIONS = {".txt", ".md", ".csv", ".json"}
LABELS = ("已证实", "单源待核", "推测", "未知", "待确认")
TIME_RE = re.compile(r"\b20\d{2}-\d{2}-\d{2}[ T]\d{2}:\d{2}\b")


def preview(path: Path) -> str:
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    return " ".join(line.strip() for line in text.splitlines() if line.strip())[:420]


def status(text: str) -> str:
    for label in LABELS:
        if label in text:
            return label
    return "待人工标注"


def main() -> None:
    parser = argparse.ArgumentParser(description="批量建立突发事件本地证据索引")
    parser.add_argument("input_dir", type=Path)
    parser.add_argument("--output", type=Path, default=Path("incident_evidence_index.md"))
    args = parser.parse_args()
    root = args.input_dir.resolve()
    if not root.is_dir():
        raise SystemExit(f"资料目录不存在：{root}")
    rows = []
    for path in sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in EXTENSIONS):
        text = preview(path)
        times = TIME_RE.findall(text)
        rows.append((path.relative_to(root).as_posix(), status(text), times[0] if times else "未标注", text))
    counts = {label: sum(1 for _, state, _, _ in rows if state == label) for label in LABELS}
    lines = [
        "# 突发事件本地证据索引",
        "",
        f"生成时间：{datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')}",
        f"资料目录：`{root}`", "",
        "## 证据状态统计", "| 状态 | 文件数 |", "|---|---:|",
    ]
    lines += [f"| {state} | {count} |" for state, count in counts.items()]
    lines += ["", "## 证据清单", "| 文件 | 状态 | 首个时间 | 摘要 |", "|---|---|---|---|"]
    for rel, state, stamp, text in rows:
        lines.append(f"| `{rel}` | {state} | {stamp} | {text.replace('|', '／')} |")
    lines += [
        "", "## 使用限制",
        "- 本索引仅把本地资料按原文标签归集，不判定目标属性、意图或归属。",
        "- 缺少原始记录、可信时间或第二来源时，必须保留为‘单源待核’或‘未知’。",
        "- 后续 Skill 只能给出人员安全、报告、隔离、协调和依法授权的高层处置建议。",
    ]
    args.output.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"已生成：{args.output.resolve()}（{len(rows)} 个证据文件）")


if __name__ == "__main__":
    main()
