#!/usr/bin/env python3
"""Validate the repeatable output contract for a pre-sales material-pack run."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from docx import Document
from openpyxl import load_workbook


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: validate_presales_artifacts.py <workspace>")
        return 2
    root = Path(sys.argv[1]).resolve()
    output = root / "output"
    errors: list[str] = []
    summary_path = output / "售前演示验收摘要.json"
    if not summary_path.exists():
        errors.append("Missing output/售前演示验收摘要.json")
    else:
        try:
            summary = json.loads(summary_path.read_text(encoding="utf-8"))
            required = {"mode", "source_files", "deliverables", "evidence_count", "open_questions", "human_review_required"}
            missing = sorted(required - set(summary))
            if missing:
                errors.append(f"Summary missing fields: {', '.join(missing)}")
            if not summary.get("source_files"):
                errors.append("Summary must identify at least one source file")
            if not summary.get("deliverables"):
                errors.append("Summary must identify at least one deliverable")
            if int(summary.get("evidence_count", 0)) < 1:
                errors.append("Summary evidence_count must be at least 1")
        except Exception as exc:
            errors.append(f"Invalid summary JSON: {exc}")
    if output.exists():
        for file_path in output.rglob("*"):
            if not file_path.is_file():
                continue
            try:
                if file_path.suffix.lower() == ".docx":
                    text = "\n".join(p.text for p in Document(file_path).paragraphs).strip()
                    if len(text) < 30:
                        errors.append(f"DOCX appears empty: {file_path.name}")
                elif file_path.suffix.lower() == ".xlsx":
                    if not load_workbook(file_path, read_only=True, data_only=False).sheetnames:
                        errors.append(f"XLSX has no worksheets: {file_path.name}")
            except Exception as exc:
                errors.append(f"Cannot open {file_path.name}: {exc}")
    print(json.dumps({"workspace": str(root), "passed": not errors, "errors": errors}, ensure_ascii=False, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
