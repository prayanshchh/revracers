import * as THREE from "three/webgpu";
import { box, Builder, up } from "./training-layout.ts";

const vertical = new THREE.Vector3(0, 1, 0);
const iron = [0.044, 0.052, 0.064];
const enamel = [0.014, 0.016, 0.022];
const nickel = [0.25, 0.29, 0.34];

function frameAt(origin: THREE.Vector3, face: THREE.Vector3) {
  const right = vertical.clone().cross(face).normalize();
  const point = (x: number, y: number, z: number) =>
    origin
      .clone()
      .addScaledVector(right, x)
      .addScaledVector(vertical, y)
      .addScaledVector(face, z);
  const frame = new Builder(2);
  function block(
    x: number,
    y: number,
    z: number,
    half: number[],
    colour: number[],
  ) {
    box(
      frame,
      point(x, y, z).toArray(),
      half,
      [right.toArray(), up, face.toArray()],
      [colour, colour.slice(2)],
    );
  }
  function rim(
    x: number,
    y: number,
    r: number,
    depth: number,
    shade: number[],
    hood = false,
  ) {
    const first = frame.count;
    const segments = hood ? 14 : 24;
    for (let i = 0; i <= segments; i++) {
      const angle = hood
        ? Math.PI * ((1.16 * i) / segments - 0.08)
        : (Math.PI * 2 * i) / segments;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const radial = right
        .clone()
        .multiplyScalar(c)
        .addScaledVector(vertical, s);
      for (const outer of [0, 1]) {
        const radius = r + outer * (hood ? 0.004 : 0.019);
        const distance = hood
          ? 0.023 + outer * depth * (0.62 + 0.38 * s)
          : depth - outer * 0.018;
        const normal = hood ? radial : face.clone().add(radial).normalize();
        frame.vertex(
          point(x + c * radius, y + s * radius, distance).toArray(),
          normal.toArray(),
          [shade, shade.slice(2)],
        );
      }
    }
    frame.grid(segments + 1, 2, first);
  }
  return { point, frame, block, rim, right };
}

function hardware(
  grid: ReturnType<typeof frameAt>,
  dx: number,
  dy: number,
  r: number,
) {
  const { frame, block, rim } = grid;
  for (const y of [-dy, dy]) {
    block(0, y, -0.106, [dx * 2.43, 0.043, 0.08], nickel);
  }
  for (let pod = -2; pod <= 2; pod++) {
    const x = pod * dx;
    block(x, 0, -0.041, [dx * 0.38, dy * 2, 0.065], iron);
    block(x, 0, 0.024, [dx * 0.34, dy * 1.97, 0.008], enamel);
    for (const sign of [-1, 1]) {
      block(x + sign * dx * 0.329, 0, 0.035, [0.006, dy * 1.94, 0.006], nickel);
      for (const edge of [-1, 1])
        block(
          x + sign * dx * 0.29,
          edge * dy * 1.88,
          0.041,
          [0.012, 0.012, 0.009],
          nickel,
        );
    }
    for (let row = 0; row < 4; row++) {
      const y = (1.5 - row) * dy;
      rim(x, y, r, 0.059, nickel);
      rim(x, y, r + 0.014, 0.145, iron, true);
    }
  }
  return enclosure(frame);
}

function enclosure(frame: Builder) {
  const geom = new THREE.BufferGeometry();
  const rgb = new Float32Array(frame.count * 3);
  for (let i = 0; i < frame.count; i++) {
    rgb[i * 3] = frame.uvs[0]?.[i * 2] ?? 0;
    rgb[i * 3 + 1] = frame.uvs[0]?.[i * 2 + 1] ?? 0;
    rgb[i * 3 + 2] = frame.uvs[1]?.[i * 2] ?? 0;
  }
  geom.setIndex(frame.index);
  geom.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(frame.position, 3),
  );
  geom.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(frame.normal, 3),
  );
  geom.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshStandardNodeMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      metalness: 0.32,
      roughness: 0.38,
    }),
  );
  mesh.name = "signal_housings";
  mesh.receiveShadow = true;
  return mesh;
}

export function fitStartGrid(root: THREE.Object3D): void {
  const lamps = root.getObjectByName("start_lamps");
  if (!(lamps instanceof THREE.Mesh)) return;
  const geom = lamps.geometry as THREE.BufferGeometry;
  const p = geom.getAttribute("position");
  const codes = geom.getAttribute("uv");
  if (p.count !== 80 || geom.hasAttribute("uv1")) return;
  const face = new THREE.Vector3().fromBufferAttribute(
    geom.getAttribute("normal"),
    0,
  );
  face.y = 0;
  face.normalize();
  const centre = new THREE.Vector3();
  const axis = new THREE.Vector3().fromBufferAttribute(p, 0);
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    centre.add(v);
    if (codes.getX(i) > 4) axis.copy(v);
  }
  centre.divideScalar(p.count);
  if (vertical.clone().cross(face).dot(axis.sub(centre)) < 0) face.negate();
  const grid = frameAt(centre, face);
  const offsets = Array.from({ length: p.count }, (_, i) => {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).sub(centre);
    return new THREE.Vector2(v.dot(grid.right), v.y);
  });
  const ys = offsets.map((o) => o.y).sort((a, b) => a - b);
  const dy = ((ys[60] ?? 0) - (ys[0] ?? 0)) / 3;
  const dx =
    offsets.reduce((sum, o, i) => sum + (codes.getX(i) - 2.5) * o.x, 0) / 160;
  const radius = Math.min(0.132, dy * 0.366);
  const lens = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  offsets.forEach(({ x, y }, i) => {
    const column = codes.getX(i) - 2.5;
    const row = Math.round(1.5 - y / dy);
    const cx = column * dx,
      cy = (1.5 - row) * dy;
    const u = Math.sign(x - cx),
      v = Math.sign(y - cy);
    const vertex = grid.point(cx + u * radius, cy + v * radius, 0.052);
    p.setXYZ(i, vertex.x, vertex.y, vertex.z);
    codes.setY(i, 0.5 - row);
    lens.setXY(i, u, v);
  });
  geom.setAttribute("uv1", lens);
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  lamps.add(hardware(grid, dx, dy, radius));
}
