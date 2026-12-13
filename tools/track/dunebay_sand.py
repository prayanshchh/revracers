"""Generate one seamless soil texture for Dune Bay at multiple ground scales."""

from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

SIZE = 1024
TARGET = Path(__file__).resolve().parents[2] / "content/tracks/dune-bay/textures/sand.png"


def generate():
    rng = np.random.default_rng(18651)
    y, x = np.indices((SIZE, SIZE), dtype=np.float32) / SIZE

    def noise(n, m=None):
        m = m or n
        grid = rng.normal(size=(m, n)).astype(np.float32)
        return map_coordinates(grid, [y * m, x * n], order=3, mode="grid-wrap")

    def layer(n, decay, levels):
        return sum(noise(n << k) * decay**k for k in range(levels))

    grain = rng.normal(size=x.shape)
    strata = layer(4, .66, 7)
    dust = layer(7, .72, 6)
    ground = .5 + .13 * strata + .055 * dust + .04 * grain
    drift = (y * 26 + x * 3 + .76 * noise(3, 5) + .19 * noise(9, 12)
             + .042 * noise(29, 33)) * 2 * np.pi
    ridges = np.sin(drift) + .32 * np.sin(2 * drift + 1.3)
    strength = np.clip(.55 + .32 * noise(4) - .17 * dust, .04, 1)
    relief = .5 + .23 * ridges * strength + .085 * grain + .056 * dust

    # Eroded patches of gravel, with a dark lip around each embedded stone.
    sparse = np.clip(.15 + .085 * strata + .052 * noise(24), .02, .42)
    stone = np.zeros_like(x)
    for size, rate in [(3.4, .14), (1.6, .64), (.72, 1.3)]:
        seeds = rng.uniform(size=x.shape) < sparse * rate / (size * size * 5)
        bed = gaussian_filter(seeds.astype(np.float32), size, mode="wrap")
        stone = np.maximum(stone, np.clip(bed * (7.2 * size * size) - .24, 0, 1))
    rim = gaussian_filter(stone, 2.4, mode="wrap")
    chips = .5 + .40 * stone - .42 * rim + .24 * (stone - np.roll(stone, 2, 1)) + .051 * grain
    relief += .24 * stone - .18 * rim

    # Compaction bands and pairs of wheel ruts in the service areas.
    packed = .5 + .12 * layer(3, .6, 7) + .046 * noise(4, 52)
    for i in range(5):
        arc = x * (i % 3 - 1) + y + rng.uniform() + .09 * np.sin(x * 2 * np.pi + i)
        centre = np.abs((arc + .5) % 1 - .5)
        wear = np.clip(.56 + .32 * noise(7, 4), 0, 1)
        packed += wear * (.13 * np.exp(-(centre / .013)**2)
                          + .31 * np.exp(-((centre - .006) / .0016)**2))
    image = np.stack([ground, relief, chips, packed], axis=-1)
    Image.fromarray(np.clip(image * 255 + .5, 0, 255).astype(np.uint8)).save(TARGET)


if __name__ == "__main__":
    generate()
