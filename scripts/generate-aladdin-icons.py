from pathlib import Path
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
NAVY = (23, 37, 84, 255)
ORANGE = (231, 101, 59, 255)
GOLD = (251, 191, 36, 255)


def make_icon(size: int) -> Image.Image:
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    radius = round(size * 0.22)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=NAVY)

    center = size / 2
    outer = size * 0.37
    inner = size * 0.105
    spark = [
        (center, center - outer),
        (center + inner, center - inner),
        (center + outer, center),
        (center + inner, center + inner),
        (center, center + outer),
        (center - inner, center + inner),
        (center - outer, center),
        (center - inner, center - inner),
    ]
    draw.polygon(spark, fill=ORANGE)

    dot_center = (size * 0.79, size * 0.21)
    dot_radius = size * 0.055
    draw.ellipse(
        (
            dot_center[0] - dot_radius,
            dot_center[1] - dot_radius,
            dot_center[0] + dot_radius,
            dot_center[1] + dot_radius,
        ),
        fill=GOLD,
    )
    return image


def main() -> None:
    icon = make_icon(1024)
    icon.save(ROOT / "resources" / "icon.png")
    icon.save(ROOT / "resources" / "logo.png")
    icon.save(ROOT / "public" / "logo.png")
    icon.resize((256, 256), Image.Resampling.LANCZOS).save(ROOT / "public" / "favicon.png")
    icon.save(
        ROOT / "resources" / "icon.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    icon.save(ROOT / "resources" / "icon.icns")
    for name in ("tray-icon.png", "tray-iconTemplate.png", "tray-iconTemplate@2x.png"):
        target_size = 64 if "@2x" in name else 32
        icon.resize((target_size, target_size), Image.Resampling.LANCZOS).save(
            ROOT / "resources" / name
        )


if __name__ == "__main__":
    main()
