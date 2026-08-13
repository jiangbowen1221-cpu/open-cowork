"""把演示包拆分为现场运行区和只读参考完成态。

执行一次即可。之后演示前双击演示包内的“重置运行工作区.cmd”。
"""

from __future__ import annotations

import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1] / "售前解决方案材料工作台-演示包"
CASE_NAMES = [
    "01-主案例-招标材料包",
    "02-短案例-客户会后闭环",
    "03-短案例-标书终检",
    "04-短案例-历史方案匹配与调研",
]


def assert_child(path: Path, parent: Path) -> None:
    if path.resolve().parent != parent.resolve():
        raise RuntimeError(f"拒绝操作非预期目录：{path}")


def copy_inputs() -> None:
    reference = ROOT / "参考完成态"
    runtime = ROOT / "运行工作区"
    assert_child(reference, ROOT)
    assert_child(runtime, ROOT)

    if runtime.exists():
        shutil.rmtree(runtime)
    runtime.mkdir()

    for name in CASE_NAMES:
        source = reference / name / "input"
        target = runtime / name
        if not source.is_dir():
            raise FileNotFoundError(f"缺少案例输入材料：{source}")
        shutil.copytree(source, target / "input")
        (target / "output").mkdir()
        (target / "00-任务说明.md").write_text(
            "# 现场运行工作区\n\n只读取 `input`，只向 `output` 写入本次结果。\n"
            "不要读取或引用演示包中的其他目录。\n",
            encoding="utf-8",
        )


def main() -> None:
    reference = ROOT / "参考完成态"
    if not reference.exists():
        reference.mkdir()
        for name in CASE_NAMES:
            original = ROOT / name
            assert_child(original, ROOT)
            if not original.is_dir():
                raise FileNotFoundError(f"缺少原始案例：{original}")
            shutil.move(str(original), str(reference / name))
    copy_inputs()
    print(f"运行工作区已就绪：{ROOT / '运行工作区'}")


if __name__ == "__main__":
    main()
