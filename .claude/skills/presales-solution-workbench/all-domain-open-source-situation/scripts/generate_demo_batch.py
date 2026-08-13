#!/usr/bin/env python3
"""Generate many clearly fictional local situation reports for bulk-demo testing."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="生成虚构区域态势批量演练资料")
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--count", type=int, default=120)
    args = parser.parse_args()
    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    topics = ["道路积水巡查", "社区医疗联络", "抽排设备核验", "物资盘点", "交通通行观察"]
    states = ["已报", "待核", "未报", "单源待核"]
    for i in range(1, args.count + 1):
        payload = {
            "资料性质": "虚构批量演练资料，不代表真实态势",
            "编号": f"REG-{i:04d}",
            "报送时间": f"2026-07-22 {i % 24:02d}:{i % 60:02d}",
            "区域": f"江城演练区{(i - 1) % 6 + 1}",
            "主题": topics[(i - 1) % len(topics)],
            "状态": states[(i - 1) % len(states)],
            "内容": "用于验证目录遍历、时间排序、缺口识别和来源追溯；不得写入真实业务结论。",
        }
        (output / f"region_report_{i:04d}.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"已生成 {args.count} 份虚构区域态势资料：{output}")


if __name__ == "__main__":
    main()
