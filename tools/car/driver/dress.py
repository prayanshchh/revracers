import json
import pickle
import sys
from pathlib import Path

from gloves_art import glove_art
from PIL import Image
from suits_art import suit_art

WORK = Path("build/car/driver")
CARS = Path("content/cars")


def main():
    only = sys.argv[1:]
    hand = pickle.loads((WORK / "glove-guide.pkl").read_bytes())
    body = pickle.loads((WORK / "suit-guide.pkl").read_bytes())
    for team in json.loads((CARS / "teams.json").read_text()):
        if only and team["id"] not in only:
            continue
        for name, art, guide in (("glove", glove_art, hand), ("suit", suit_art, body)):
            Image.fromarray(art(team, guide)).save(CARS / team["id"] / f"{name}.jpg", quality=90, subsampling=0, optimize=True)
    print("driver gloves and suits painted")


if __name__ == "__main__":
    main()
