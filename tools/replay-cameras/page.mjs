const eyeHeight = 0.7;
const step = 10;
const probe = 512;
const lookWidth = 960;
const lookHeight = 540;
const sectors = 24;
const skyReach = 95;
const farAway = -1e4;
const onWall = 1.2;
const wallTall = 0.8;
const behindWall = [onWall, 2.2, 4.5, 8, 13, 20, 30, 42];
const steepest = 0.34;
const sides = [0, 2, 5, 10, 18];
const widest = 0.7;
const boxHalf = 5.5;
const boxAcross = 3;
const boxMargin = 1.2;
const heights = [0.55, 1.7, 4, 8, 14];
const overRoad = 5;
const onGantry = [0.55, 1.7];
const gantryEdge = 0.4;
const gantryRank = 4;
const wheels = 0.2;
const carsAside = 4.5;
const wallRoom = 0.6;
const wheelsSeen = 0.8;
const inTheWay = 0.6;
const postWide = 0.06;
const postJump = 1.5;
const mostPosts = 0.004;
const upright = 0.8;
const glowReach = 30;
const glowCore = 0.75;
const shaftNeck = 0.2;
const { engine, scene, renderer } = window.f1Debug;
const three = performance
  .getEntriesByType("resource")
  .map(({ name }) => name)
  .find((name) => name.includes("three_webgpu"));
const THREE = await import(three);
const device = renderer.backend.device;
const length = engine.trackLength();
const count = Math.round(length / step);
const frame = new Float64Array(engine.frame());
const cars = new Float64Array(engine.cars());
const away = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -500, 1];
frame.set(away, 1);
for (let car = 0; car < engine.carCount; car++)
  cars.set(away, (cars.length / engine.carCount) * car);
const road = Array.from({ length: count }, (_, i) => {
  const [x, y, z] = engine.trackPoint((i * length) / count, 0);
  return [x, y, z + eyeHeight];
});
const v = new THREE.Vector3();

function solidFences() {
  scene.scene.traverse(({ material }) => {
    for (const each of [material].flat())
      if (each?.alphaTest > 0) each.alphaTest = 0.02;
  });
}

function targetOf(width, height) {
  const depthTexture = new THREE.DepthTexture(width, height, THREE.FloatType);
  depthTexture.isRenderTargetTexture = true;
  return new THREE.RenderTarget(width, height, {
    depthTexture,
    samples: 1,
    type: THREE.HalfFloatType,
  });
}

class Picture {
  constructor(depth, row, { width, height }) {
    this.depth = depth;
    this.row = row;
    this.width = width;
    this.height = height;
    this.view = scene.camera.matrixWorldInverse.clone();
    this.back = this.view.clone().invert();
    this.lens = scene.camera.projectionMatrix.elements.slice();
  }

  deep(x, y) {
    return this.lens[14] / (this.depth[y * this.row + x] + this.lens[10]);
  }

  pixel(point) {
    v.set(...point).applyMatrix4(this.view);
    if (v.z > -0.5) return null;
    const x = ((v.x * this.lens[0]) / -v.z + 1) / 2;
    const y = (1 - (v.y * this.lens[5]) / -v.z) / 2;
    if (x < 0.002 || y < 0.005 || x > 0.998 || y > 0.995) return null;
    return {
      x: Math.floor(x * this.width),
      y: Math.floor(y * this.height),
      deep: -v.z,
    };
  }

  world(x, y, deep) {
    return v
      .set(
        (((2 * (x + 0.5)) / this.width - 1) * deep) / this.lens[0],
        ((1 - (2 * (y + 0.5)) / this.height) * deep) / this.lens[5],
        -deep,
      )
      .applyMatrix4(this.back);
  }
}

async function shoot(target, eye, at, fov) {
  const { width, height } = target;
  scene.camera.aspect = width / height;
  scene.setCinematic({ eye, target: at, fov });
  scene.camera.fov = 0;
  scene.update(frame);
  scene.updateField(cars);
  scene.commitMoves();
  renderer.setRenderTarget(target);
  renderer.render(scene.scene, scene.camera);
  renderer.setRenderTarget(null);
  const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer(
    {
      texture: renderer.backend.get(target.depthTexture).texture,
      aspect: "depth-only",
    },
    { buffer, bytesPerRow },
    [width, height],
  );
  device.queue.submit([encoder.finish()]);
  const picture = new Picture(null, bytesPerRow / 4, target);
  await buffer.mapAsync(GPUMapMode.READ);
  picture.depth = new Float32Array(buffer.getMappedRange().slice(0));
  buffer.destroy();
  return picture;
}

class Roofs {
  constructor() {
    const xs = road.map(([x]) => x);
    const ys = road.map(([, y]) => y);
    this.x = Math.min(...xs) - 120;
    this.y = Math.min(...ys) - 120;
    this.across = Math.ceil(Math.max(...xs) + 120 - this.x);
    this.along = Math.ceil(Math.max(...ys) + 120 - this.y);
    this.tops = new Float32Array(this.across * this.along).fill(farAway);
  }

  at(x, y) {
    const column = Math.floor(x - this.x);
    const row = Math.floor(y - this.y);
    const outside =
      column < 0 || row < 0 || column >= this.across || row >= this.along;
    return outside ? -1 : row * this.across + column;
  }

  add(point) {
    const k = this.at(point.x, point.y);
    if (k >= 0) this.tops[k] = Math.max(this.tops[k], point.z);
  }

  near(x, y, reach) {
    let top = farAway;
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++)
        top = Math.max(top, this.tops[this.at(x + dx, y + dy)] ?? farAway);
    return top;
  }
}

function eachPixel(width, height, visit) {
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) visit(x, y);
}

async function mapRoofs(target) {
  const roofs = new Roofs();
  for (let i = 0; i < count; i += 3) {
    const [x, y, z] = road[i];
    const seen = await shoot(target, [x, y, z + 130], [x + 0.01, y, z], 78);
    eachPixel(probe, probe, (px, py) => {
      const deep = seen.deep(px, py);
      if (deep < 400) roofs.add(seen.world(px, py, deep));
    });
  }
  return roofs;
}

function inPitLane(pit, distance, lateral) {
  if (!pit) return false;
  const { entry, exit, side, pitWall, boxLateral, shift } = pit;
  const on =
    entry > exit
      ? distance >= entry || distance <= exit
      : distance >= entry && distance <= exit;
  const out = side * (lateral + shift);
  return on && out > pitWall - 3 && out < boxLateral + 6;
}

function fromRoad(x, y) {
  return Math.min(...road.map(([rx, ry]) => Math.hypot(rx - x, ry - y)));
}

function* spots(half) {
  for (let distance = 0; distance < length; distance += 14)
    for (const side of [1, -1])
      for (const out of behindWall)
        yield { distance, out, lateral: side * (half + out) };
}

function* gantries(roofs) {
  let from = null;
  for (let distance = 0; distance <= length; distance++) {
    const [x, y, z] = engine.trackPoint(distance % length, 0);
    const over = roofs.near(x, y, 0) > z + overRoad;
    if (over) from ??= distance;
    if (over || from === null) continue;
    yield from + gantryEdge;
    yield distance - 1 - gantryEdge;
    from = null;
  }
}

function placesOverhead(roofs) {
  const places = [];
  for (const distance of gantries(roofs))
    for (const lateral of [0, 3, -3]) {
      const [x, y] = engine.trackPoint(distance, lateral);
      const top = roofs.near(x, y, 1);
      if (top === farAway) continue;
      for (const height of onGantry)
        places.push({
          height: gantryRank,
          eye: [x, y, top + height],
          sees: [],
        });
    }
  return places;
}

function placesAround(roofs, half, pit) {
  const places = [];
  for (const { distance, out, lateral } of spots(half)) {
    const [x, y, z] = engine.trackPoint(distance, lateral);
    const top = roofs.near(x, y, 1);
    const around = roofs.near(x, y, 2);
    if (top === farAway || fromRoad(x, y) < half + 1) continue;
    if (out === onWall && top < z + wallTall) continue;
    if (inPitLane(pit, distance, lateral)) continue;
    for (const height of heights)
      if (top + height >= around + 0.35)
        places.push({ height, eye: [x, y, top + height], sees: [] });
  }
  return places;
}

function visible(picture, eye) {
  const at = picture.pixel(eye);
  if (!at) return false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const x = Math.max(0, Math.min(probe - 1, at.x + dx));
      const y = Math.max(0, Math.min(probe - 1, at.y + dy));
      if (picture.deep(x, y) < at.deep - 0.6) return false;
    }
  return true;
}

function raiseSky(sky, picture, face) {
  for (let px = 2; px < probe; px += 4)
    for (let py = 0; py < probe / 2 + 6; py += 2) {
      const across = (2 * (px + 0.5)) / probe - 1;
      const up = 1 - (2 * (py + 0.5)) / probe;
      const flat = Math.hypot(1, across);
      if (picture.deep(px, py) * flat > skyReach) continue;
      const turn = (face - Math.atan(across)) / (2 * Math.PI);
      const k = Math.floor((turn - Math.floor(turn)) * sectors) % sectors;
      const rise = (Math.atan2(up, flat) * 180) / Math.PI;
      sky[k] = Math.max(sky[k], Math.round(rise));
    }
}

async function lookAround(target, places) {
  const sky = [];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = road[i];
    const near = places.filter(({ eye }) => {
      const range = Math.hypot(eye[0] - x, eye[1] - y);
      return range > 6 && range < 340;
    });
    sky[i] = new Array(sectors).fill(-20);
    for (let k = 0; k < 4; k++) {
      const face = (k * Math.PI) / 2;
      const at = [x + Math.cos(face) * 10, y + Math.sin(face) * 10, z];
      const picture = await shoot(target, road[i], at, 90);
      for (const place of near)
        if (visible(picture, place.eye)) place.sees.push(i);
      raiseSky(sky[i], picture, face);
    }
  }
  return sky;
}

function courseAt(i) {
  const a = road[(i + count - 1) % count];
  const b = road[(i + 1) % count];
  const size = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return [(b[0] - a[0]) / size, (b[1] - a[1]) / size, (b[2] - a[2]) / size];
}

function halfWidth(eye, i, range) {
  const course = courseAt(i);
  const at = road[i];
  const across =
    Math.abs(course[0] * (eye[1] - at[1]) - course[1] * (eye[0] - at[0])) /
    range;
  return (boxHalf + boxAcross * across) * boxMargin;
}

function widthAt(i) {
  const { pit } = window.tvSurvey;
  const distance = (i * length) / count;
  const { wallStart, wallEnd, side = 1, pitWall, shift } = pit ?? {};
  const on =
    wallStart > wallEnd
      ? distance >= wallStart || distance <= wallEnd
      : distance >= wallStart && distance <= wallEnd;
  const wall = on ? side * (side * pitWall - shift) - wallRoom : carsAside;
  const near = Math.min(carsAside, wall);
  return side > 0 ? [-carsAside, near] : [-near, carsAside];
}

function carBox(i) {
  const [x, y, z] = road[i];
  const course = courseAt(i);
  const [right, left] = widthAt(i);
  const across = [0, 0.25, 0.5, 0.75, 1].map((t) => right + (left - right) * t);
  return [-2.6, -1.3, 0, 1.3, 2.6].flatMap((along) =>
    across.flatMap((aside) =>
      [-0.35, 0.25].map((up) => [
        x + course[0] * along - course[1] * aside,
        y + course[1] * along + course[0] * aside,
        z + course[2] * along + up,
      ]),
    ),
  );
}

function wheelsOf(i) {
  const [x, y, z] = road[i];
  const course = courseAt(i);
  return [-1.8, 0, 1.8].flatMap((along) =>
    [-0.9, 0, 0.9].map((aside) => [
      x + course[0] * along - course[1] * aside,
      y + course[1] * along + course[0] * aside,
      z + course[2] * along - eyeHeight + wheels,
    ]),
  );
}

function shareSeen(picture, points) {
  const spots = points
    .map((point) => picture.pixel(point))
    .filter((at) => at !== null);
  const clear = spots.filter(
    ({ x, y, deep }) => picture.deep(x, y) > deep - 2.5,
  );
  return spots.length > 0 ? clear.length / spots.length : 0;
}

function* grid({ x, y, wide, high }, step) {
  for (let py = Math.ceil(y - high); py < y + high; py += step)
    for (let px = Math.ceil(x - wide); px < x + wide; px += step)
      if (px >= 0 && py >= 0 && px < lookWidth && py < lookHeight)
        yield [px, py];
}

function shareOf(pixels, test) {
  let looks = 0;
  let found = 0;
  for (const [x, y] of pixels) {
    looks++;
    if (test(x, y)) found++;
  }
  return found / looks;
}

function shrunk({ x, y, wide, high }, across, up = across) {
  return { x, y, wide: wide * across, high: high * up };
}

function clutterIn(picture, i, range, area) {
  const step = Math.max(2, Math.round(area.wide / 40));
  return shareOf(grid(area, step), (x, y) => {
    const deep = picture.deep(x, y);
    if (deep > range - 6) return false;
    return picture.world(x, y, deep).z > road[i][2] + 0.05;
  });
}

function isPost(picture, range, reach, x, y) {
  const deep = picture.deep(x, y);
  if (deep > range * inTheWay) return false;
  const beyond = Math.max(
    picture.deep(Math.max(0, x - reach), y),
    picture.deep(Math.min(lookWidth - 1, x + reach), y),
  );
  return beyond > deep * postJump;
}

function hasPosts(picture, range, area) {
  const step = Math.max(1, Math.round(area.wide / 120));
  const reach = Math.round(area.wide * postWide);
  const post = (x, y) => isPost(picture, range, reach, x, y);
  const middle = shrunk(area, 0.7, 0.5);
  if (shareOf(grid(middle, step), post) > mostPosts) return true;
  let columns = 0;
  for (let x = area.x - area.wide; x < area.x + area.wide; x += step) {
    const column = { x, y: area.y, wide: 0.5, high: area.high * 0.5 };
    if (shareOf(grid(column, step), post) > upright) columns++;
  }
  return columns > 1;
}

function tidy(picture, i, range, area) {
  if (hasPosts(picture, range, area)) return false;
  return (
    clutterIn(picture, i, range, area) < 0.13 &&
    clutterIn(picture, i, range, shrunk(area, 0.6)) < 0.035
  );
}

function findShafts() {
  const shafts = [];
  scene.scene.updateMatrixWorld(true);
  scene.scene.traverse((mesh) => {
    if (mesh.name !== "lamp shafts") return;
    const { count: lamps, matrixWorld } = mesh;
    for (let k = 0; k < lamps; k++) {
      const place = new THREE.Matrix4();
      mesh.getMatrixAt(k, place);
      place.premultiply(matrixWorld);
      const head = new THREE.Vector3().setFromMatrixPosition(place);
      const wide = place.getMaxScaleOnAxis();
      const radius = new THREE.Vector3().setFromMatrixColumn(place, 0).length();
      shafts.push({ head, wide, radius, inside: place.invert() });
    }
  });
  return shafts;
}

function throughGlow(eye, i, range, half) {
  const toRoad = road[i].map((v, k) => (v - eye[k]) / range);
  const spread = half / range;
  const near = shafts.filter(
    ({ head, wide }) =>
      Math.hypot(head.x - eye[0], head.y - eye[1]) < glowReach + wide,
  );
  for (let along = 1; along < Math.min(glowReach, range); along++)
    for (const { inside, radius } of near) {
      v.set(...eye.map((e, k) => e + toRoad[k] * along)).applyMatrix4(inside);
      if (v.y > 0 || v.y < -1) continue;
      const wide = shaftNeck - v.y * (1 - shaftNeck);
      if (Math.hypot(v.x, v.z) > wide * glowCore) continue;
      if (wide * radius > spread * along) return true;
    }
  return false;
}

function rangeTo(eye, i) {
  const [x, y, z] = road[i];
  return Math.hypot(eye[0] - x, eye[1] - y, eye[2] - z);
}

async function windowsFrom(target, eye, i) {
  const [x, y, z] = road[i];
  const range = rangeTo(eye, i);
  if (range < 8 || (eye[2] - z) / range > steepest) return [];
  const half = halfWidth(eye, i, range);
  if (throughGlow(eye, i, range, half)) return [];
  const angle = Math.min(widest, Math.atan((half + sides.at(-1)) / range));
  const fov = (2 * Math.atan(Math.tan(angle) / (16 / 9)) * 180) / Math.PI;
  const picture = await shoot(target, eye, [x, y, z - 0.2], fov);
  if (shareSeen(picture, carBox(i)) < 0.93) return [];
  if (shareSeen(picture, wheelsOf(i)) < wheelsSeen) return [];
  const metre = lookWidth / 2 / (Math.tan(angle) * range);
  const fits = (side) => (half + side) * metre <= lookWidth / 2 + 1;
  return sides.flatMap((left) =>
    sides
      .filter((right) => fits(left) && fits(right))
      .filter((right) => {
        const wide = (half + (left + right) / 2) * metre;
        const x = lookWidth / 2 + ((right - left) / 2) * metre;
        const area = { x, y: lookHeight / 2, wide, high: (wide * 9) / 16 };
        return tidy(picture, i, range, area);
      })
      .map((right) => [left, right]),
  );
}

async function buried(target, [x, y, z]) {
  const down = await shoot(target, [x, y, z + 60], [x + 0.01, y, z], 4);
  return down.deep(probe / 2, probe / 2) < 60 - 0.2;
}

solidFences();
const shafts = findShafts();
const square = targetOf(probe, probe);
const wide = targetOf(lookWidth, lookHeight);

window.tvSurvey = {
  length,
  count,
  road,
  pit: null,
  async survey(half) {
    const { pit } = this;
    const roofs = await mapRoofs(square);
    const places = [
      ...placesAround(roofs, half, pit),
      ...placesOverhead(roofs),
    ];
    const sky = await lookAround(square, places);
    const seeing = places.filter(({ sees }) => sees.length >= 6);
    return { places: seeing, sky, length, count, road };
  },
  async look(cameras) {
    const seen = [];
    for (const { eye, spans } of cameras) {
      const views = [];
      for (const [from, size] of spans)
        for (let k = 0; k < size; k++) {
          const i = (from + k) % count;
          views.push([i, await windowsFrom(wide, eye, i)]);
        }
      seen.push({ views, buried: await buried(square, eye) });
    }
    return seen;
  },
};
