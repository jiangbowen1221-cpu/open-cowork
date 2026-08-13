#!/usr/bin/env python3
"""Generate fictional, non-tactical safety observation records for bulk indexing."""
from __future__ import annotations

import argparse
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="生成虚构突发事件证据批量演练资料")
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--count", type=int, default=80)
    args = parser.parse_args()
    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    labels = ["已证实", "单源待核", "未知", "待确认"]
    for i in range(1, args.count + 1):
        state = labels[(i - 1) % len(labels)]
        text = "\n".join([
            "资料性质：虚构批量演练资料，不代表真实事件",
            f"记录编号：SAFE-{i:04d}",
            f"记录时间：2026-07-22 {i % 24:02d}:{i % 60:02d}",
            f"状态：{state}",
            "内容：社区公共安全观察记录；仅用于验证证据索引、状态分类和缺口提示。",
            "限制：不得据此推定任何目标身份、意图、轨迹或处置结果。",
        ])
        (output / f"safety_observation_{i:04d}.txt").write_text(text + "\n", encoding="utf-8")
    print(f"已生成 {args.count} 份虚构安全观察记录：{output}")


if __name__ == "__main__":
    main()
