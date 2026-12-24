import hashlib
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np

SOURCE = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data"
FILES = {
    "3dobjs/base.obj": "8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c",
    "rigs/default.mhskel": "99f179bce0aa850b45d4191a1d0d234c5851f881c057439470ded3bddf729a24",
    "rigs/default_weights.mhw": "0f3641d651ae3d00ad6b4ccee43142edb109d3bd909d27d9e4139ef1beed8625",
    "targets/macrodetails/caucasian-male-young.target": "70e228ba7164737dae664454394536fc5935fa48d333c1a97d77e2dc6eacc5f5",
    "targets/macrodetails/universal-male-young-maxmuscle-averageweight.target": "c171ff9cc95e96273beb3e3b1969a01988c2d4982ebc6fe04bf81cf72ee3b295",
}
SHARES = (1.0, 0.35)
SCALE = 0.1


def fetched(folder):
    folder.mkdir(parents=True, exist_ok=True)
    out = []
    for name, wanted in FILES.items():
        path = folder / Path(name).name
        if not path.exists():
            urllib.request.urlretrieve(f"{SOURCE}/{name}", path)
        if hashlib.sha256(path.read_bytes()).hexdigest() != wanted:
            raise SystemExit(f"{path} is not the expected file")
        out.append(path)
    return out


def body(path):
    spots, faces, group = [], [], None
    for line in path.read_text().splitlines():
        kind, *rest = line.split() or [""]
        if kind == "v":
            spots.append([float(x) for x in rest[:3]])
        elif kind == "g":
            group = rest[0]
        elif kind == "f" and group == "body":
            corners = [int(t.split("/")[0]) - 1 for t in rest]
            faces.append(corners if len(corners) == 4 else corners + corners[-1:])
    return np.array(spots), np.array(faces)


def shaped(spots, targets):
    for path, share in zip(targets, SHARES, strict=True):
        for line in path.read_text().splitlines():
            if line and not line.startswith("#"):
                index, *move = line.split()
                spots[int(index)] += share * np.array(move, float)
    return spots


def main():
    base, rig, painted, *targets = fetched(Path(sys.argv[1]))
    spots, faces = body(base)
    spots = shaped(spots, targets)
    skeleton = json.loads(rig.read_text())
    joints = {name: spots[np.array(ring)].mean(axis=0) for name, ring in skeleton["joints"].items()}
    names = list(skeleton["bones"])
    bones = [skeleton["bones"][name] for name in names]
    used, compact = np.unique(faces, return_inverse=True)
    weights = np.zeros((len(spots), len(names)), np.float32)
    for name, rows in json.loads(painted.read_text())["weights"].items():
        if name in names:
            index, share = zip(*rows, strict=True)
            weights[np.array(index), names.index(name)] = share
    np.savez_compressed(
        Path(__file__).with_name("human.npz"),
        v=spots[used] * SCALE,
        f=compact.reshape(faces.shape),
        w=weights[used],
        bones=np.array(names),
        head=np.array([joints[b["head"]] for b in bones]) * SCALE,
        tail=np.array([joints[b["tail"]] for b in bones]) * SCALE,
        parent=np.array([b["parent"] or "" for b in bones]),
    )


if __name__ == "__main__":
    main()
