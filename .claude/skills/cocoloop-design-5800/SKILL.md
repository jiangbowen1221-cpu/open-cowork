---
name: 'cocoloop-design-5800'
description: '基于 Python 标准库的制造业 CAD 图纸生成工具，可从 JSON 规范安全生成水刀/激光切割用的 DXF 文件及 SVG 预览，零依赖且通过严格安全验证。'
category: '设计'
---

# create-dxf

Deterministically generate a **manufacturing-friendly DXF** from a small JSON spec (center-origin, explicit units). Also emits an SVG preview.

## Quick start

1. Convert prompt → JSON (see `references/spec_schema.md`).
2. Validate:

```bash
python3 scripts/create_dxf.py validate spec.json
```

3. Render:

```bash
python3 scripts/create_dxf.py render spec.json --outdir out
```

Outputs:

- `out/<name>.dxf`
- `out/<name>.svg`

## Notes

- DXF uses simple entities for compatibility: closed `LWPOLYLINE` outer profile + `CIRCLE` holes.
- Default layers are manufacturing-oriented:
  - `CUT_OUTER` (outer perimeter)
  - `CUT_INNER` (holes/slots)
  - `NOTES` (optional)

## Resources

- `scripts/create_dxf.py`
- `references/spec_schema.md`
- `references/test_prompts.md`
