#!/usr/bin/env python3
"""Index a folder of local regional-status files into a traceable fact sheet.

Uses only the Python standard library. It never calls a network API and never
claims that local examples are live data.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
from datetime import datetime, timezone
from pathlib import Path

TEXT_EXTENSIONS = {".txt", ".md", ".csv", ".json"}
TIME_RE = re.compile(r"\b20\d{2}[-/]\d{2}[-/]\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?")
TOPICS = {
    "气象": ("降雨", "风", "气温", "天气", "积水", "能见度"),
    "交通": ("道路", "通行", "拥堵", "封闭", "车辆", "交通"),
    "医疗": ("医疗", "医院", "床位", "药品", "救护", "伤员"),
    "物资": ("物资", "库存", "油料", "食品", "帐篷", "发电"),
    "公共安全": ("风险", "警戒", "事件", "应急", "隐患", "火情"),
}


def read_preview(path: Path) -> str:
    try:
        text = path.read_text(encoding="utf-8-sig", errors="replace")
    except OSError as exc:
        return f"读取失败：{exc}"
    if path.suffix.lower() == ".json":
        try:
            obj = json.loads(text)
            text = json.dumps(obj, ensure_ascii=False, indent=2)
        except json.JSONDecodeError:
            pass
    return " ".join(line.strip() for line in text.splitlines() if line.strip())[:360]


def classify(text: str) -> str:
    hits = [name for name, words in TOPICS.items() if any(word in text for word in words)]
    return "、".join(hits) if hits else "待人工归类"


def main() -> None:
    parser = argparse.ArgumentParser(description="批量整理区域态势本地资料")
    parser.add_argument("input_dir", type=Path, help="待遍历的资料目录")
    parser.add_argument("--output", type=Path, default=Path("regional_situation_fact_sheet.md"))
    args = parser.parse_args()
    root = args.input_dir.resolve()
    if not root.is_dir():
        raise SystemExit(f"资料目录不存在：{root}")
    files = sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in TEXT_EXTENSIONS)
    rows = []
    all_text = []
    for path in files:
        preview = read_preview(path)
        all_text.append(preview)
        times = TIME_RE.findall(preview)
        rows.append((path.relative_to(root).as_posix(), classify(preview), times[0] if times else "未标注", preview))
    merged = "\n".join(all_text)
    topic_summary = {name: sum(1 for _, topic, _, _ in rows if name in topic) for name in TOPICS}
    now = datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S %z")
    lines = [
        "# 本地区域态势资料索引",
        "",
        f"生成时间：{now}",
        f"资料根目录：`{root}`",
        f"已遍历文本/表格/JSON 文件：{len(rows)} 个",
        "",
        "## 覆盖概览",
        "| 主题 | 命中文件数 |",
        "|---|---:|",
    ]
    lines += [f"| {name} | {count} |" for name, count in topic_summary.items()]
    lines += ["", "## 文件事实索引", "| 文件 | 初步主题 | 首个时间标记 | 内容摘要 |", "|---|---|---|---|"]
    for rel, topic, stamp, preview in rows:
        lines.append(f"| `{rel}` | {topic} | {stamp} | {preview.replace('|', '／')} |")
    lines += [
        "",
        "## 机器可确认的边界",
        "- 本文只证明这些本地文件存在并被读取；内容真假、时效和授权仍需人工或 API 核验。",
        "- 任何库存、床位、人员、车辆结论，必须回到原始台账和最新报送核对。",
        "",
        "## 建议交给 Skill 的下一步",
        "1. 读取本索引与原始文件，标出相互冲突和缺失字段。",
        "2. 需要当前环境信息时，再调用已连接的 OpenMeteo_Weather 或 WebFetch。",
        "3. 按区域态势固定模板输出，并把本地文件名写入来源登记。",
    ]
    args.output.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"已生成：{args.output.resolve()}（索引 {len(rows)} 个文件）")


if __name__ == "__main__":
    main()
