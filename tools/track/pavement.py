"""Tileable, linear material masks. One tile represents four metres of pavement."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

N = 1024
rng = np.random.default_rng(5123)


def field(scale):
    noise = gaussian_filter(rng.standard_normal((N, N)), scale, mode="wrap")
    return (noise - noise.mean()) / noise.std()


def fragments(count, lengths, stretch):
    pad = int(lengths[1] * stretch) + 2
    im = Image.new("L", (N + 2 * pad, N + 2 * pad))
    draw = ImageDraw.Draw(im)
    for _ in range(count):
        x, y = rng.integers(0, N, size=2) + pad
        w = rng.uniform(*lengths)
        h = w * rng.uniform(0.7, stretch)
        angle = rng.normal(0, 0.42)
        c, s = np.cos(angle), np.sin(angle)
        corners = [(-0.6*w, -0.6*h), (0.2*w, -h), (0.6*w, 0.3*h), (-0.2*w, h)]
        draw.polygon([(x+a*c-b*s, y+b*c+a*s) for a, b in corners], int(rng.uniform(100, 256)))
    result = np.zeros((N, N))
    y, x = np.nonzero(im)
    np.maximum.at(result, ((y-pad) % N, (x-pad) % N), np.asarray(im)[y, x] / 255)
    return result


def generate():
    stone = field(0.85)
    aggregate = (0.51 + field(0)*0.075 + stone*0.12 + field(3)*0.062
                 + field(13)*0.034 - (stone < -1.45)*0.17 + (stone > 1.62)*0.12)
    pores = fragments(7500, (0.45, 2.5), 1.4)
    flakes = field(1.9)*0.51 + field(8)*0.25 + field(26)*0.24
    paint = (0.53 + field((21, 1.2))*0.053 + flakes*0.11
             - np.clip((flakes-1.05)*1.8, 0, 0.52) - pores*0.57)
    deposition = np.clip(0.53 + field(50)*0.34, 0.03, 1)
    rubber = fragments(2800, (0.5, 2.7), 2.4) + fragments(190, (1.6, 4), 3)
    marbles = np.minimum(1, rubber*1.7) * deposition
    trail = field((50, 5))*0.57 + field((12, 1))*0.15 + field((90, 19))*0.46
    scuffs = np.clip((trail-0.68)*0.28, 0, 0.56)
    masks = np.stack([aggregate, paint, marbles+scuffs], axis=-1)
    path = Path(__file__).resolve().parents[2] / "content/tracks/pavement.png"
    Image.fromarray((np.clip(masks, 0, 1)*255).astype("uint8")).save(path)


if __name__ == "__main__":
    generate()
