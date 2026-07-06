from __future__ import annotations

import math
from pathlib import Path
from xml.etree import ElementTree as ET


OUT = Path(__file__).resolve().parent / "output"
OUT.mkdir(parents=True, exist_ok=True)


def dxf_pair(code: int | str, value: object) -> str:
    return f"{code}\n{value}\n"


def write_mounting_plate_dxf(path: Path) -> None:
    # Minimal ASCII DXF R12: 120 x 80 mm plate outline with four 4 mm holes.
    length = 120.0
    width = 80.0
    hole_diameter = 4.0
    offset = 10.0
    lines: list[str] = []
    lines += [dxf_pair(0, "SECTION"), dxf_pair(2, "HEADER")]
    lines += [dxf_pair(9, "$INSUNITS"), dxf_pair(70, 4)]
    lines += [dxf_pair(0, "ENDSEC"), dxf_pair(0, "SECTION"), dxf_pair(2, "ENTITIES")]
    corners = [(0, 0), (length, 0), (length, width), (0, width)]
    for (x1, y1), (x2, y2) in zip(corners, corners[1:] + corners[:1]):
        lines += [
            dxf_pair(0, "LINE"),
            dxf_pair(8, "OUTLINE"),
            dxf_pair(10, x1),
            dxf_pair(20, y1),
            dxf_pair(30, 0),
            dxf_pair(11, x2),
            dxf_pair(21, y2),
            dxf_pair(31, 0),
        ]
    for x in (offset, length - offset):
        for y in (offset, width - offset):
            lines += [
                dxf_pair(0, "CIRCLE"),
                dxf_pair(8, "HOLES"),
                dxf_pair(10, x),
                dxf_pair(20, y),
                dxf_pair(30, 0),
                dxf_pair(40, hole_diameter / 2),
            ]
    lines += [dxf_pair(0, "ENDSEC"), dxf_pair(0, "EOF")]
    path.write_text("".join(lines), encoding="ascii")


def write_bracket_stl(path: Path) -> None:
    # Simple 40 x 20 x 6 mm rectangular solid as ASCII STL.
    lx, ly, lz = 40.0, 20.0, 6.0
    x0, x1 = -lx / 2, lx / 2
    y0, y1 = -ly / 2, ly / 2
    z0, z1 = 0.0, lz
    v = {
        "000": (x0, y0, z0),
        "100": (x1, y0, z0),
        "110": (x1, y1, z0),
        "010": (x0, y1, z0),
        "001": (x0, y0, z1),
        "101": (x1, y0, z1),
        "111": (x1, y1, z1),
        "011": (x0, y1, z1),
    }
    faces = [
        ("bottom", ("000", "110", "100"), ("000", "010", "110")),
        ("top", ("001", "101", "111"), ("001", "111", "011")),
        ("front", ("000", "100", "101"), ("000", "101", "001")),
        ("right", ("100", "110", "111"), ("100", "111", "101")),
        ("back", ("110", "010", "011"), ("110", "011", "111")),
        ("left", ("010", "000", "001"), ("010", "001", "011")),
    ]
    out = ["solid yuma_bracket_smoke\n"]
    for _, tri1, tri2 in faces:
        for tri in (tri1, tri2):
            p1, p2, p3 = [v[k] for k in tri]
            ux, uy, uz = (p2[i] - p1[i] for i in range(3))
            vx, vy, vz = (p3[i] - p1[i] for i in range(3))
            nx, ny, nz = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
            norm = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            out.append(f"  facet normal {nx / norm:.6g} {ny / norm:.6g} {nz / norm:.6g}\n")
            out.append("    outer loop\n")
            for x, y, z in (p1, p2, p3):
                out.append(f"      vertex {x:.6g} {y:.6g} {z:.6g}\n")
            out.append("    endloop\n  endfacet\n")
    out.append("endsolid yuma_bracket_smoke\n")
    path.write_text("".join(out), encoding="ascii")


def write_robot_urdf(path: Path) -> None:
    path.write_text(
        """<?xml version="1.0"?>
<robot name="yuma_smoke_robot">
  <link name="base">
    <visual><geometry><box size="0.20 0.20 0.05"/></geometry></visual>
  </link>
  <link name="arm">
    <visual><origin xyz="0 0 0.15"/><geometry><cylinder radius="0.025" length="0.30"/></geometry></visual>
  </link>
  <joint name="base_to_arm" type="revolute">
    <parent link="base"/>
    <child link="arm"/>
    <origin xyz="0 0 0.05"/>
    <axis xyz="0 0 1"/>
    <limit lower="-3.14" upper="3.14" effort="10" velocity="1"/>
  </joint>
</robot>
""",
        encoding="utf-8",
    )


def validate() -> None:
    dxf = OUT / "yuma_mounting_plate_2d.dxf"
    stl = OUT / "yuma_bracket_3d.stl"
    urdf = OUT / "yuma_robot_arm.urdf"
    write_mounting_plate_dxf(dxf)
    write_bracket_stl(stl)
    write_robot_urdf(urdf)

    dxf_text = dxf.read_text(encoding="ascii")
    circle_count = dxf_text.count("\nCIRCLE\n")
    line_count = dxf_text.count("\nLINE\n")
    if circle_count != 4 or line_count != 4 or "EOF" not in dxf_text:
        raise SystemExit(f"DXF validation failed: lines={line_count}, circles={circle_count}")

    stl_text = stl.read_text(encoding="ascii")
    facet_count = stl_text.count("facet normal")
    if facet_count != 12 or not stl_text.startswith("solid "):
        raise SystemExit(f"STL validation failed: facets={facet_count}")

    root = ET.parse(urdf).getroot()
    if root.tag != "robot" or len(root.findall("link")) != 2 or len(root.findall("joint")) != 1:
        raise SystemExit("URDF validation failed")

    print("DXF OK:", dxf, "lines=4 circles=4 units=mm")
    print("STL OK:", stl, "facets=12 bbox=40x20x6mm")
    print("URDF OK:", urdf, "links=2 joints=1")


if __name__ == "__main__":
    validate()
