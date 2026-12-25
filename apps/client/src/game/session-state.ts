import * as THREE from "three/webgpu";

export type Restore = () => void;

interface SessionState {
  remember(): Restore;
}

interface Copied {
  clone(): object;
  copy(from: never): unknown;
}

const valueTypes = [
  THREE.Vector2,
  THREE.Vector3,
  THREE.Vector4,
  THREE.Color,
  THREE.Quaternion,
  THREE.Euler,
  THREE.Matrix3,
  THREE.Matrix4,
];

const together =
  (restores: Restore[]): Restore =>
  () => {
    for (const restore of restores) restore();
  };

function isSessionState(value: object): value is SessionState {
  return "remember" in value && typeof value.remember === "function";
}

function isPlain(value: object): boolean {
  const kind = Object.getPrototypeOf(value) as unknown;
  return kind === Object.prototype || kind === null;
}

function rememberNumbers(values: THREE.TypedArray): () => boolean {
  const was = values.slice();
  return () => {
    let moved = false;
    for (let i = 0; !moved && i < was.length; i++)
      moved = !Object.is(values[i], was[i]);
    if (moved) values.set(was);
    return moved;
  };
}

function rememberAttribute(
  attribute: THREE.BufferAttribute | THREE.InterleavedBuffer,
): Restore {
  const restore = rememberNumbers(attribute.array);
  return () => {
    attribute.clearUpdateRanges();
    if (restore()) attribute.needsUpdate = true;
  };
}

function rememberObject(object: THREE.Object3D): Restore {
  const { visible, castShadow } = object;
  const restores = [
    object.position,
    object.quaternion,
    object.scale,
    object.matrix,
    object.matrixWorld,
  ].map(rememberValue);
  if (object instanceof THREE.InstancedMesh) {
    const { count, instanceMatrix, instanceColor } = object;
    restores.push(rememberAttribute(instanceMatrix), () => {
      object.count = count;
    });
    if (instanceColor) restores.push(rememberAttribute(instanceColor));
  }
  return () => {
    Object.assign(object, { visible, castShadow });
    together(restores)();
    object.matrixWorldNeedsUpdate = true;
  };
}

function rememberValue(value: Copied): Restore {
  const was = value.clone();
  return () => {
    value.copy(was as never);
  };
}

function rememberList(list: unknown[]): Restore {
  const was = [...list];
  const restores = was.map(rememberContents);
  return () => {
    list.length = 0;
    list.push(...was);
    together(restores)();
  };
}

function rememberMap(map: Map<unknown, unknown>): Restore {
  const was = [...map];
  const restores = was.map(([, value]) => rememberContents(value));
  return () => {
    map.clear();
    for (const [key, value] of was) map.set(key, value);
    together(restores)();
  };
}

function rememberNode(node: { value: unknown }): Restore {
  return rememberFields(node, { value: node.value });
}

function rememberKnown(value: object): Restore | null {
  if (isSessionState(value)) return value.remember();
  if (ArrayBuffer.isView(value))
    return rememberNumbers(value as THREE.TypedArray);
  if (Array.isArray(value)) return rememberList(value);
  if (value instanceof Map) return rememberMap(value);
  if (value instanceof THREE.Object3D)
    return rememberObject(value as THREE.Object3D);
  if (value instanceof THREE.BufferAttribute) return rememberAttribute(value);
  if (value instanceof THREE.UniformNode) return rememberNode(value);
  return null;
}

function rememberContents(value: unknown): Restore {
  if (typeof value !== "object" || value === null) return () => undefined;
  const known = rememberKnown(value);
  if (known) return known;
  if (valueTypes.some((type) => value instanceof type))
    return rememberValue(value as Copied);
  if (isPlain(value)) return rememberFields(value, { ...value });
  throw new Error(`${value.constructor.name} cannot be put back`);
}

export function rememberFields(
  owner: object,
  fields: Record<string, unknown>,
): Restore {
  const restores = Object.values(fields).map(rememberContents);
  return () => {
    Object.assign(owner, fields);
    together(restores)();
  };
}
