from build123d import *


LENGTH = 100.0
WIDTH = 60.0
THICKNESS = 8.0
CORNER_RADIUS = 4.0
HOLE_DIAMETER = 6.0
HOLE_OFFSET_X = 15.0
HOLE_OFFSET_Y = 12.0
SLOT_LENGTH = 28.0
SLOT_WIDTH = 10.0


def gen_step():
    plate = Box(LENGTH, WIDTH, THICKNESS)
    plate = fillet(plate.edges().filter_by(Axis.Z), CORNER_RADIUS)

    holes = []
    for x in (-LENGTH / 2 + HOLE_OFFSET_X, LENGTH / 2 - HOLE_OFFSET_X):
        for y in (-WIDTH / 2 + HOLE_OFFSET_Y, WIDTH / 2 - HOLE_OFFSET_Y):
            holes.append(Cylinder(HOLE_DIAMETER / 2, THICKNESS + 2).locate(Location((x, y, 0))))

    slot = Box(SLOT_LENGTH, SLOT_WIDTH, THICKNESS + 2)
    slot = fillet(slot.edges().filter_by(Axis.Z), SLOT_WIDTH / 2 - 0.1)

    for cutter in holes + [slot]:
        plate = plate - cutter

    plate.label = "yuma_mounting_plate"
    return plate

