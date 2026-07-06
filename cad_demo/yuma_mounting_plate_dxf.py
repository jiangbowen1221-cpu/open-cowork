import ezdxf
from ezdxf import units


LENGTH = 100.0
WIDTH = 60.0
HOLE_DIAMETER = 6.0
HOLE_OFFSET_X = 15.0
HOLE_OFFSET_Y = 12.0
SLOT_LENGTH = 28.0
SLOT_WIDTH = 10.0


def gen_dxf():
    doc = ezdxf.new("R2010")
    doc.units = units.MM
    doc.layers.add("OUTLINE", color=7)
    doc.layers.add("HOLES", color=1)
    doc.layers.add("SLOT", color=3)
    msp = doc.modelspace()

    x0, x1 = -LENGTH / 2, LENGTH / 2
    y0, y1 = -WIDTH / 2, WIDTH / 2
    msp.add_lwpolyline(
        [(x0, y0), (x1, y0), (x1, y1), (x0, y1)],
        close=True,
        dxfattribs={"layer": "OUTLINE"},
    )

    for x in (-LENGTH / 2 + HOLE_OFFSET_X, LENGTH / 2 - HOLE_OFFSET_X):
        for y in (-WIDTH / 2 + HOLE_OFFSET_Y, WIDTH / 2 - HOLE_OFFSET_Y):
            msp.add_circle(
                (x, y),
                HOLE_DIAMETER / 2,
                dxfattribs={"layer": "HOLES"},
            )

    slot_x0, slot_x1 = -SLOT_LENGTH / 2, SLOT_LENGTH / 2
    slot_r = SLOT_WIDTH / 2
    msp.add_line((slot_x0, -slot_r), (slot_x1, -slot_r), dxfattribs={"layer": "SLOT"})
    msp.add_arc((slot_x1, 0), slot_r, -90, 90, dxfattribs={"layer": "SLOT"})
    msp.add_line((slot_x1, slot_r), (slot_x0, slot_r), dxfattribs={"layer": "SLOT"})
    msp.add_arc((slot_x0, 0), slot_r, 90, 270, dxfattribs={"layer": "SLOT"})
    return doc

