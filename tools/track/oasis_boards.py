import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from brands import NAME, font, rgb

PANEL = (2048, 256)
GUTTER = 8
ROW = PANEL[1] + 2 * GUTTER
STORED = 2048
SEED = 71


def blank(colour):
    return Image.new("RGB", PANEL, colour)


def rendered(text, face, fill, height, stretch=1.0, tracking=0, slant=0.0, room=900):
    layer = Image.new("RGBA", (PANEL[0] * 2, PANEL[1] * 2), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    x = 40
    for c in text:
        draw.text((x, 40), c, font=face, fill=fill)
        x += draw.textbbox((0, 0), c, font=face)[2] + tracking
    crop = layer.crop(layer.getbbox())
    if slant:
        shift = int(crop.height * slant)
        crop = crop.transform(
            (crop.width + shift, crop.height),
            Image.AFFINE,
            (1, slant, -shift, 0, 1, 0),
            Image.BICUBIC,
        )
    scale = height / crop.height
    width = crop.width * scale * stretch
    if width > room:
        scale *= room / width
        width = room
    return crop.resize((max(1, int(width)), max(1, int(crop.height * scale))), Image.LANCZOS)


def word(image, text, face, fill, centre, height, stretch=1.0, tracking=0, slant=0.0, room=900):
    crop = rendered(text, face, fill, height, stretch, tracking, slant, room)
    image.paste(crop, (int(centre[0] - crop.width / 2), int(centre[1] - crop.height / 2)), crop)
    return crop.width


def pearl(draw, centre, size, ink):
    x, y = centre
    draw.ellipse([x - size, y - size, x + size, y + size], outline=ink, width=max(3, size // 5))
    draw.ellipse([x - size * 0.42, y - size * 0.42, x + size * 0.42, y + size * 0.42], fill=ink)


def chevrons(draw, left, centre_y, size, ink, count=3):
    for k in range(count):
        x = left + k * size * 0.7
        draw.polygon(
            [(x, centre_y - size / 2), (x + size * 0.38, centre_y - size / 2), (x + size * 0.78, centre_y), (x + size * 0.38, centre_y + size / 2), (x, centre_y + size / 2), (x + size * 0.4, centre_y)],
            fill=ink,
        )


def tiled(ground, draw_one, count):
    image = blank(ground)
    width = PANEL[0] // count
    for k in range(count):
        draw_one(image, k * width, width)
    return image


def flag_navy(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        pearl(draw, (left + 120, 128), 54, "#d8d2e6")
        word(image, NAME, font(fonts, "montserrat", 240, 800), "#f4f2f8", (left + width / 2 + 60, 132), 112, 1.05, 10, 0.18, room=760)
    return tiled("#241c38", one, 2)


def courier_yellow(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        word(image, "TORQUA", font(fonts, "montserrat", 240, 900), "#d0101a", (left + width / 2 - 40, 132), 150, 1.18, 4, 0.24, room=640)
        chevrons(draw, left + width - 250, 132, 120, "#d0101a")
    return tiled("#ffcb05", one, 2)


def energy_blue(fonts):
    image = blank("#0e9bd8")
    draw = ImageDraw.Draw(image)
    draw.rectangle([1024, 0, 2048, 256], fill="#5fb336")
    for left, ink in ((0, "#ffffff"), (1024, "#ffffff")):
        word(image, "cordave", font(fonts, "montserrat", 240, 600), ink, (left + 560, 128), 120, 1.0, 6, room=720)
        draw.arc([left + 70, 58, left + 210, 198], 200, 520, fill=ink, width=16)
    return image


def device_red(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        draw.rectangle([left + 4, 0, left + width - 4, 256], fill="#e1251b")
        draw.rectangle([left, 0, left + 4, 256], fill="#7a1410")
        word(image, "Northwind", font(fonts, "montserrat", 240, 500), "#ffffff", (left + width / 2, 128), 108, 1.0, 2, room=420)
    return tiled("#e1251b", one, 4)


def cruise_navy(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        x = left + 150
        for k in range(8):
            a = k * np.pi / 4
            draw.line([(x, 128), (x + 62 * np.cos(a), 128 + 62 * np.sin(a))], fill="#e9e6dc", width=9)
        draw.ellipse([x - 26, 102, x + 26, 154], fill="#0d1b48", outline="#e9e6dc", width=7)
        word(image, "MARLOWE", font(fonts, "playfair", 240, 700), "#f2efe6", (left + width / 2 + 80, 112), 118, 1.0, 12, room=700)
        word(image, "VOYAGES", font(fonts, "montserrat", 120, 600), "#f2efe6", (left + width / 2 + 80, 206), 36, 1.0, 26)
    return tiled("#0d1b48", one, 2)


def watch_green(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        cx = left + width / 2
        draw.polygon([(cx, 44), (cx + 30, 76), (cx, 108), (cx - 30, 76)], outline="#c3a15a", width=7)
        draw.rectangle([cx - 120, 74, cx - 46, 79], fill="#c3a15a")
        draw.rectangle([cx + 46, 74, cx + 120, 79], fill="#c3a15a")
        word(image, "MAISON", font(fonts, "cinzel", 240, 700), "#c3a15a", (cx, 172), 84, 1.0, 14, room=430)
    return tiled("#00603a", one, 4)


def painted_blocks(fonts):
    image = blank("#e6d39a")
    draw = ImageDraw.Draw(image)
    for left in range(0, 2048, 512):
        draw.rectangle([left + 300, 0, left + 470, 256], fill="#3f86c6")
    return image


def hashtag_navy(fonts):
    def one(image, left, width):
        word(image, "#PEARLOASISGP", font(fonts, "montserrat", 240, 800), "#ffffff", (left + width / 2, 128), 104, 0.92, 2, 0.12, room=940)
    return tiled("#11183a", one, 2)


def crypto_navy(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        cx = left + 170
        draw.polygon([(cx, 60), (cx + 58, 94), (cx + 58, 162), (cx, 196), (cx - 58, 162), (cx - 58, 94)], outline="#ffffff", width=10)
        draw.polygon([(cx, 98), (cx + 28, 114), (cx + 28, 142), (cx, 158), (cx - 28, 142), (cx - 28, 114)], fill="#ffffff")
        word(image, "voltara.io", font(fonts, "montserrat", 240, 700), "#ffffff", (left + width / 2 + 70, 128), 100, 1.0, 2, room=700)
    return tiled("#0a2048", one, 2)


def white_name(fonts):
    def one(image, left, width):
        draw = ImageDraw.Draw(image)
        pearl(draw, (left + 110, 128), 50, "#c8102e")
        word(image, NAME, font(fonts, "anton", 240), "#141416", (left + width / 2 + 50, 130), 150, 1.0, 10, room=760)
    return tiled("#f5f5f2", one, 2)


def distance(fonts):
    image = blank("#141416")
    draw = ImageDraw.Draw(image)
    width = PANEL[0] // 4
    for k, label in enumerate(["200", "150", "100", "50"]):
        left = k * width
        draw.rectangle([left + 8, 8, left + width - 8, 248], outline="#f2f2f0", width=12)
        word(image, label, font(fonts, "montserrat", 240, 800), "#f6f6f4", (left + width / 2, 128), 150, 0.86, 4, room=400)
    return image


def banner_yellow(fonts):
    image = blank("#ffcb05")
    word(image, "TORQUA", font(fonts, "montserrat", 240, 900), "#d0101a", (520, 132), 170, 1.2, 4, 0.24)
    word(image, "TORQUA", font(fonts, "montserrat", 240, 900), "#d0101a", (1530, 132), 170, 1.2, 4, 0.24)
    return image


def banner_green(fonts):
    image = blank("#00603a")
    for cx in (512, 1536):
        word(image, "MAISON", font(fonts, "cinzel", 240, 700), "#c3a15a", (cx, 128), 120, 1.0, 20)
    return image


def banner_navy(fonts):
    image = blank("#241c38")
    draw = ImageDraw.Draw(image)
    for cx in (512, 1536):
        pearl(draw, (cx - 380, 128), 60, "#d8d2e6")
        word(image, NAME, font(fonts, "montserrat", 240, 800), "#f4f2f8", (cx + 60, 132), 132, 1.05, 12, 0.18, room=700)
    return image


def banner_purple(fonts):
    image = blank("#3b2a7a")
    for cx in (512, 1536):
        word(image, "voltara.io", font(fonts, "montserrat", 240, 700), "#ffffff", (cx, 128), 120, 1.0, 2)
    return image


def banner_energy(fonts):
    image = blank("#0e9bd8")
    draw = ImageDraw.Draw(image)
    draw.rectangle([1024, 0, 2048, 256], fill="#5fb336")
    for left in (0, 1024):
        word(image, "cordave", font(fonts, "montserrat", 240, 600), "#ffffff", (left + 560, 128), 150, 1.0, 6, room=760)
        draw.arc([left + 60, 48, left + 220, 208], 200, 520, fill="#ffffff", width=18)
    return image


def screen(fonts):
    image = np.zeros((PANEL[1], PANEL[0], 3), np.float32) + rgb("#07080b")
    y, x = np.mgrid[0 : PANEL[1], 0 : PANEL[0]].astype(np.float32)
    picture = 0.5 + 0.5 * np.sin(x / 180 + 1.2) * np.cos(y / 60)
    tone = np.stack([0.18 + 0.3 * picture, 0.22 + 0.25 * picture, 0.3 + 0.2 * (1 - picture)], -1)
    grid = ((x % 4) < 3) & ((y % 4) < 3)
    image = np.where(grid[..., None], tone, image)
    panel = Image.fromarray(np.uint8(np.clip(image, 0, 1) * 255), "RGB")
    word(panel, "PEARL OASIS GRAND PRIX", font(fonts, "montserrat", 240, 800), "#ffffff", (1024, 128), 80, 1.0, 8)
    return panel


DESIGNS = (
    ("flag navy", flag_navy),
    ("courier yellow", courier_yellow),
    ("energy blue", energy_blue),
    ("device red", device_red),
    ("cruise navy", cruise_navy),
    ("watch green", watch_green),
    ("painted blocks", painted_blocks),
    ("hashtag navy", hashtag_navy),
    ("crypto navy", crypto_navy),
    ("white name", white_name),
    ("distance", distance),
    ("banner yellow", banner_yellow),
    ("banner green", banner_green),
    ("banner navy", banner_navy),
    ("banner purple", banner_purple),
    ("banner energy", banner_energy),
    ("screen", screen),
)
PRINTED = {"distance", "screen", "painted blocks"}


def finish(panel, rng, printed):
    width, height = PANEL
    image = np.asarray(panel.filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255.0
    blotch = np.asarray(Image.fromarray(np.uint8(rng.random((height // 16 + 1, width // 16 + 1)) * 255)).resize((width, height), Image.BICUBIC), np.float32) / 255.0
    image = image * (0.97 + 0.06 * blotch)[..., None] + rng.normal(0, 0.008, (height, width))[..., None]
    ramp = np.clip((np.arange(height) / height - 0.8) / 0.2, 0, 1)[:, None, None]
    dust = np.array([0.55, 0.47, 0.36], np.float32)
    image = image * (1 - 0.3 * ramp) + dust * 0.3 * ramp
    if not printed:
        for x in range(0, width, 1024):
            image[:, max(0, x - 2) : x + 2] *= 0.35
        image[:6] = image[:6] * 0.4 + 0.33
        image[-6:] *= 0.45
    return np.clip(image, 0, 1)


def atlas(fonts):
    rng = np.random.default_rng(SEED)
    width, height = PANEL
    sheet = np.zeros((len(DESIGNS) * ROW, width, 3), np.float32)
    for index, (name, art) in enumerate(DESIGNS):
        image = finish(art(fonts), rng, name in PRINTED)
        top = index * ROW
        sheet[top : top + GUTTER] = image[:1]
        sheet[top + GUTTER : top + GUTTER + height] = image
        sheet[top + GUTTER + height : top + ROW] = image[-1:]
    stored = Image.fromarray(np.uint8(sheet * 255), "RGB")
    if STORED != width:
        stored = stored.resize((STORED, sheet.shape[0] * STORED // width), Image.LANCZOS)
    return stored


def main():
    fonts = Path(sys.argv[1])
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    atlas(fonts).save(out / "boards.webp", quality=88, method=6)
    layout = {"rows": [name for name, _ in DESIGNS], "row": ROW, "gutter": GUTTER, "panel": list(PANEL), "height": len(DESIGNS) * ROW}
    (out / "boards.json").write_text(json.dumps(layout, indent=2) + "\n")


if __name__ == "__main__":
    main()
