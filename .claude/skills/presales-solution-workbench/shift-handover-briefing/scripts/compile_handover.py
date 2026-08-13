#!/usr/bin/env python3
"""Compile many local unit reports into an auditable handover fact sheet.

Accepted CSV headers: unit,report_time,event_time,area,status,item,impact,action,request,source.
Text and Markdown files are indexed as attachments instead of being invented into rows.
"""
from __future__ import annotations

import argparse
import csv
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

REQUIRED = ("unit", "report_time", "event_time", "area", "status", "item", "impact", "action", "request", "source")


def load_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = [field for field in REQUIRED if field not in (reader.fieldnames or [])]
        if missing:
            raise ValueError(f"{path.name} 缺少字段：{', '.join(missing)}")
        return [{key: (row.get(key) or "").strip() for key in REQUIRED} for row in reader]


def esc(value: str) -> str:
    return value.replace("|", "／").replace("\n", " ") or "未报"


def main() -> None:
    parser = argparse.ArgumentParser(description="批量汇总早交班/晚汇报本地报送")
    parser.add_argument("input_dir", type=Path)
    parser.add_argument("--output", type=Path, default=Path("handover_fact_sheet.md"))
    parser.add_argument("--expected-units", nargs="*", default=[])
    args = parser.parse_args()
    root = args.input_dir.resolve()
    if not root.is_dir():
        raise SystemExit(f"资料目录不存在：{root}")
    records: list[dict[str, str]] = []
    attachments: list[str] = []
    errors: list[str] = []
    for path in sorted(p for p in root.rglob("*") if p.is_file()):
        if path.suffix.lower() == ".csv":
            try:
                records.extend(load_csv(path))
            except ValueError as exc:
                errors.append(str(exc))
        elif path.suffix.lower() in {".txt", ".md", ".json"}:
            attachments.append(path.relative_to(root).as_posix())
    seen: dict[tuple[str, str, str], list[dict[str, str]]] = defaultdict(list)
    for row in records:
        seen[(row["area"], row["event_time"], row["item"])].append(row)
    conflicts = []
    for key, rows in seen.items():
        values = {row["status"] for row in rows if row["status"]}
        if len(values) > 1:
            conflicts.append((key, sorted(values), [row["unit"] for row in rows]))
    reported = {row["unit"] for row in records if row["unit"]}
    missing_units = [unit for unit in args.expected_units if unit not in reported]
    lines = [
        "# 交班本地事实底稿", "",
        f"生成时间：{datetime.now(timezone.utc).astimezone().isoformat(timespec='seconds')}",
        f"资料目录：`{root}`", f"结构化报送：{len(records)} 条", f"附件/自由文本：{len(attachments)} 个", "",
        "## 结构化事项", "| 单位 | 报送时间 | 事件时间 | 区域 | 状态 | 事项与影响 | 已采取措施 | 请求 | 来源 |", "|---|---|---|---|---|---|---|---|---|",
    ]
    for row in records:
        lines.append(
            "| "
            + " | ".join(
                [
                    esc(row["unit"]), esc(row["report_time"]), esc(row["event_time"]),
                    esc(row["area"]), esc(row["status"]),
                    esc(f"{row['item']}；{row['impact']}"), esc(row["action"]),
                    esc(row["request"]), esc(row["source"]),
                ]
            )
            + " |"
        )
    lines += ["", "## 冲突待核", "| 区域/时间/事项 | 冲突状态 | 涉及单位 |", "|---|---|---|"]
    if conflicts:
        for key, states, units in conflicts:
            lines.append(f"| {' / '.join(key)} | {'、'.join(states)} | {'、'.join(units)} |")
    else:
        lines.append("| 未发现结构化状态冲突 | - | - |")
    lines += ["", "## 未报单位", "- " + ("、".join(missing_units) if missing_units else "未指定应报单位或全部已报"), "", "## 附件索引"]
    lines += [f"- `{item}`" for item in attachments] or ["- 无"]
    lines += ["", "## 解析告警"]
    lines += [f"- {item}" for item in errors] or ["- 无"]
    lines += ["", "## 机器边界", "- 本底稿只归并文件中明确字段；自由文本附件需由 Skill 读取后提取，缺失字段必须写‘未报’。", "- 最终早交班/晚汇报必须保留冲突、未报、来源和信息截止时间。"]
    args.output.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"已生成：{args.output.resolve()}（{len(records)} 条结构化报送）")


if __name__ == "__main__":
    main()
