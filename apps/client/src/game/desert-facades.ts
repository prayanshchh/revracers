import * as THREE from "three/webgpu";
import {
  float,
  floor,
  fract,
  fwidth,
  mix,
  normalize,
  normalView,
  positionLocal,
  smoothstep,
  step,
  uv,
  vec2,
  vec3,
} from "three/tsl";
import {
  depthBehind,
  lodger,
  panelled,
  quietFloor,
  rolls,
  weatherAt,
} from "./facade-life.ts";
import { SkyLitMaterial } from "./sky-ambient.ts";
import { cityGlow } from "./street-city.ts";

const storey = 3.6;
const bayWidth = 2.8;
const sill = 0.32;
const head = 0.74;
const reveal = 0.2;
const roomBack = 1.5;
const frameWidth = 0.055;
const washReach = 3.5;
const washGlow = 0.05;
const roomLevel = 1.5;
const litShare = 0.27;
const stairShare = 0.09;
const ventShare = 0.055;
const paneTilt = 0.035;
const sand = vec3(0.41, 0.33, 0.225);

export function renderedFacade(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial({ side: THREE.DoubleSide });
  material.name = "venue plaster";
  const u = uv().x;
  const h = uv().y;
  const seed = uv(1).x;
  const top = uv(1).y.sub(h);
  const wide = step(0.48, seed);
  const side = float(0.16).sub(wide.mul(0.12));
  const at = vec2(u.div(bayWidth), h.div(storey));
  const cell = floor(at);
  const within = fract(at);
  const spread = fwidth(at.x).max(fwidth(at.y));
  const near = smoothstep(0.8, 0.35, spread);
  const edge = spread.mul(0.6).add(0.006);
  const relief = depthBehind(u, h);
  const slide = relief.slide.toVar();
  const size = vec2(bayWidth, storey);
  const hole = (p: typeof within) =>
    smoothstep(edge.negate(), edge, p.x.sub(side))
      .mul(smoothstep(edge.negate(), edge, p.x.oneMinus().sub(side)))
      .mul(smoothstep(edge.negate(), edge, p.y.sub(sill)))
      .mul(smoothstep(edge.negate(), edge, float(head).sub(p.y)))
      .mul(step(1.2, h));
  const inner = within.add(slide.mul(reveal).div(size)).toVar();
  const open = hole(within).toVar();
  const seen = hole(inner).mul(open).toVar();
  const cloth = vec2(
    inner.x.sub(side).div(side.mul(2).oneMinus()),
    inner.y.sub(sill).div(head - sill),
  );
  const back = within.add(slide.mul(roomBack).div(size));
  const room = vec2(
    back.x.sub(side).div(side.mul(2).oneMinus()),
    back.y.sub(sill).div(head - sill),
  );
  const key = cell.add(vec2(seed.mul(173.3), seed.mul(41.7)));
  const own = rolls(vec2(seed.mul(911.3), 4.1)).toVar();
  const fitted = rolls(key.add(vec2(5.3, 17.9))).toVar();
  const stair = step(rolls(vec2(cell.x, seed.mul(83.9))).x, stairShare);
  const vent = step(fitted.x, ventShare).mul(stair.oneMinus());
  const tenant = lodger({
    key,
    cloth,
    room,
    share: quietFloor(cell.y, seed, 0.16).mul(litShare),
    warmth: seed.mul(0.5).add(0.3),
  });
  const handed = mix(cloth.x, cloth.x.oneMinus(), step(0.5, fitted.y));
  const split = mix(float(0.5), float(0.33), step(0.45, own.x));
  const transom = mix(float(0.69), float(0.34), step(0.72, own.w));
  const bars = handed
    .sub(split)
    .abs()
    .min(cloth.x.sub(0.5).abs().sub(0.5).abs())
    .mul(side.mul(2).oneMinus())
    .mul(bayWidth)
    .min(
      cloth.y
        .sub(transom)
        .abs()
        .min(cloth.y.sub(0.5).abs().sub(0.5).abs())
        .mul((head - sill) * storey),
    );
  const soft = fwidth(u).max(fwidth(h));
  const frame = smoothstep(soft.add(frameWidth), soft.mul(0.5).add(0.03), bars)
    .mul(seen)
    .mul(near);
  const pane = seen.mul(frame.oneMinus()).mul(vent.oneMinus()).toVar();
  const louvre = seen.mul(vent);
  const cheek = open.mul(seen.oneMinus()).mul(near);
  const cheekShade = mix(
    float(0.62),
    mix(float(1.25), float(0.35), step(head, inner.y)),
    step(inner.y, sill).max(step(head, inner.y)),
  );

  const face = panelled(vec2(u.add(seed.mul(31)), h), bayWidth, storey);
  const soil = weatherAt(
    vec2(u.mul(0.027).add(seed.mul(9.1)), h.mul(0.021).add(seed.mul(4.7))),
  ).toVar();
  const fine = weatherAt(vec2(u.mul(0.31), h.mul(0.33))).b;
  const corner = mix(side, side.oneMinus(), step(0.5, fitted.w));
  const jamb = within.x.sub(corner).abs().mul(bayWidth);
  const belowSill = fract(at.y.sub(sill)).oneMinus().mul(storey);
  const sillRun = belowSill
    .mul(fitted.y.mul(2.4).add(0.7).negate())
    .exp()
    .mul(smoothstep(fitted.x.mul(0.16).add(0.05), 0.01, jamb))
    .mul(smoothstep(0.52, 0.9, fitted.z))
    .mul(step(1.2, h.add(storey * sill)))
    .mul(near);
  const crest = top
    .mul(-0.8)
    .exp()
    .mul(smoothstep(0.4, 0.75, face.drip.add(soil.a.mul(0.6))));
  const base = mix(vec3(0.72, 0.66, 0.55), vec3(0.31, 0.37, 0.4), seed)
    .mul(own.y.mul(0.2).add(0.9))
    .mul(mix(vec3(1), vec3(1.07, 1, 0.9), own.z));
  const bleached = mix(
    base,
    vec3(base.dot(vec3(0.34, 0.5, 0.16))).mul(1.12),
    h.div(18).clamp(0, 1).mul(0.24).add(soil.r.mul(0.12)),
  );
  const blown = h
    .mul(-1.15)
    .exp()
    .mul(soil.a.mul(0.9).add(0.35))
    .add(crest.mul(0.3))
    .clamp(0, 0.8);
  const render = mix(bleached, sand, blown)
    .mul(face.tone)
    .mul(fine.sub(0.5).mul(0.14).mul(near).add(1))
    .mul(sillRun.mul(0.42).oneMinus())
    .mul(crest.mul(0.34).oneMinus())
    .mul(mix(float(1), cheekShade, cheek));
  const veil = tenant.covered.mul(near).mul(stair.oneMinus());
  const glazing = mix(
    vec3(0.02, 0.034, 0.044),
    tenant.fabric.mul(fitted.z.mul(fitted.z).mul(1.7).add(0.4)),
    veil,
  ).add(sand.mul(smoothstep(0.32, 0, cloth.y)).mul(0.12));
  const slats = mix(
    float(0.62),
    fract(h.mul(9)).mul(0.75).add(0.25),
    smoothstep(0.045, 0.015, fwidth(h)),
  );
  const metal = mix(vec3(0.075, 0.078, 0.08), vec3(0.4, 0.39, 0.36), own.y);
  material.colorNode = mix(
    mix(render, metal, frame),
    mix(glazing, metal.mul(slats).mul(0.8), louvre),
    pane.max(louvre),
  );
  material.roughnessNode = mix(float(0.88), soil.r.mul(0.16).add(0.07), pane);
  material.normalNode = normalize(
    normalView
      .add(relief.along.mul(tenant.tilt.x).mul(pane).mul(near).mul(paneTilt))
      .add(relief.up.mul(tenant.tilt.y).mul(pane).mul(near).mul(paneTilt)),
  );
  const mirrored = weatherAt(
    vec2(
      u.mul(0.047).add(tenant.tilt.x.mul(0.5)).add(slide.x.mul(0.12)),
      h.mul(0.061).add(tenant.tilt.y.mul(0.4)).add(slide.y.mul(0.12)),
    ),
  );
  const dusk = vec3(0.012, 0.016, 0.021)
    .mul(fitted.w.mul(fitted.w).mul(2.2).add(0.2))
    .add(
      vec3(0.21, 0.235, 0.26)
        .mul(smoothstep(0.6, 0.86, mirrored.r))
        .mul(fitted.x.mul(0.5).add(0.1)),
    )
    .add(
      tenant.fabric
        .mul(veil)
        .mul(fitted.z.mul(fitted.z).mul(0.12))
        .mul(tenant.on.oneMinus()),
    );
  const flight = vec3(0.62, 0.74, 0.7)
    .mul(cloth.y.mul(0.5).add(0.3))
    .mul(
      rolls(vec2(cell.y, seed.mul(19.7)))
        .x.mul(0.3)
        .add(0.12),
    );
  const wash = h.max(0).div(-washReach).exp().mul(soil.a.mul(1.1).add(0.45));
  material.emissiveNode = render
    .mul(vec3(1, 0.8, 0.56))
    .mul(wash.mul(washGlow * 1.8).add(seed.mul(0.05)))
    .mul(open.oneMinus())
    .add(mix(tenant.light.mul(roomLevel), flight, stair).add(dusk).mul(pane))
    .mul(cityGlow);
  return material;
}

export function farSkyline(): THREE.MeshStandardNodeMaterial {
  const material = new SkyLitMaterial();
  const colour = vec3(uv(1).x, uv(1).y, uv(2).x);
  const y = positionLocal.y;
  const x = positionLocal.x.sub(positionLocal.z);
  const at = vec2(x.div(5.2), y.div(4.4));
  const cell = floor(at);
  const who = rolls(cell.add(vec2(17.3, 5.9))).toVar();
  const block = rolls(floor(vec2(x.div(31), y.div(400)))).toVar();
  const spread = fwidth(at.y).max(fwidth(at.x));
  const width = who.w.mul(0.16).add(0.2);
  const pane = smoothstep(0.08, 0, fract(at.x).sub(0.5).abs().sub(width)).mul(
    smoothstep(0.1, 0, fract(at.y).sub(0.5).abs().sub(0.2)),
  );
  const awake = quietFloor(cell.y, block.x, 0.2);
  const lit = step(who.x, block.y.mul(0.24).add(0.1))
    .mul(who.y.mul(who.y).mul(1.1).add(0.16))
    .mul(awake);
  const tone = mix(
    vec3(0.62, 0.79, 1),
    vec3(1, 0.66, 0.34),
    smoothstep(0.2, 0.75, who.z),
  );
  const crown = step(0.86, block.z)
    .mul(smoothstep(0.42, 0.5, fract(y.div(37).add(block.w))))
    .mul(0.05);
  const haze = weatherAt(vec2(x.mul(0.0021), y.mul(0.004))).r;
  material.colorNode = colour
    .mul(block.x.mul(0.4).add(0.8))
    .mul(haze.mul(0.4).add(0.8));
  material.roughnessNode = float(0.6);
  material.emissiveNode = colour
    .mul(uv(2).y)
    .mul(haze.mul(0.9).add(0.55))
    .add(
      tone
        .mul(mix(pane.mul(lit), float(0.035), smoothstep(0.3, 1, spread)))
        .mul(0.72),
    )
    .add(crown)
    .mul(cityGlow);
  return material;
}
