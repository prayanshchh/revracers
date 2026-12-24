export function installCamera() {
  const { engine, scene, renderer } = window.f1Debug;
  const clock = window.showClock;
  const layout = { player: 1, playerDistance: 53, stride: 71, distance: 48 };
  const tick = 0.002;
  const approach = 12;
  const raceLimit = 240;
  const justPassed = 300;
  const darkest = 4;
  const redraws = 30;
  const length = engine.trackLength();
  const jitter = [
    [0, 0],
    [-0.25, 0.17],
    [0.25, -0.33],
    [-0.38, -0.06],
    [0.12, 0.39],
    [-0.12, -0.28],
    [0.38, 0.06],
    [-0.02, 0.28],
  ];
  const wrap = (value) => ((value % length) + length) % length;
  const mix = (a, b, t) => a.map((value, k) => value + (b[k] - value) * t);
  const canvas = new OffscreenCanvas(16, 16);
  const context = canvas.getContext("2d", {
    colorType: "float16",
    alpha: false,
  });

  const car = (index) => {
    if (index === 0) {
      const frame = engine.frame();
      return {
        matrix: frame.slice(layout.player, layout.player + 16),
        distance: frame[layout.playerDistance],
      };
    }
    const cars = engine.cars();
    const base = index * layout.stride;
    return {
      matrix: cars.slice(base, base + 16),
      distance: cars[base + layout.distance],
    };
  };
  const inPlace = (place) =>
    engine.timing().find((row) => row.position === place)?.index ?? 0;
  const lane = ([distance, lateral, height]) => {
    const [x, y, z] = engine.trackPoint(wrap(distance), lateral);
    return [x, y, z + height];
  };
  const mounted = (m, [x, y, z]) =>
    [0, 1, 2].map((k) => m[12 + k] + m[k] * x + m[4 + k] * y + m[8 + k] * z);
  const advance = (seconds, slice = 0.1) => {
    for (let left = seconds; left > 1e-6; left -= slice) {
      clock.skip(Math.min(slice, left) * 1000);
      engine.update(performance.now() / 1000);
    }
  };

  const anchorAt = (anchor, cast) => {
    if (Array.isArray(anchor)) return lane(anchor);
    const { matrix, distance } = car(cast(anchor.car));
    if (anchor.off) return mounted(matrix, anchor.off);
    const [along, lateral, height] = anchor.lane;
    return lane([distance + along, lateral, height]);
  };
  const swayed = (point, sway, phase) => {
    if (!sway) return point;
    const swing = (1 - Math.cos(phase)) / 2;
    return [
      point[0] + sway[0] * Math.sin(phase),
      point[1] + sway[1] * Math.sin(phase),
      point[2] + sway[2] * swing,
    ];
  };
  const between = (from, to, cast, progress) => {
    const start = anchorAt(from, cast);
    return to ? mix(start, anchorAt(to, cast), progress) : start;
  };
  const nudge = (eye, target, fov, [right, up], height) => {
    const view = target.map((value, k) => value - eye[k]);
    const range = Math.hypot(...view);
    const flat = Math.hypot(view[0], view[1]) || 1;
    const pixel = (2 * Math.tan((fov * Math.PI) / 360) * range) / height;
    return [
      target[0] + (view[1] / flat) * right * pixel,
      target[1] - (view[0] / flat) * right * pixel,
      target[2] + up * pixel,
    ];
  };
  const poseOf = (shot, cast, progress, offset, height) => {
    const [fovFrom, fovTo = fovFrom] = [shot.fov].flat();
    const fov = fovFrom + (fovTo - fovFrom) * progress;
    const phase = 2 * Math.PI * progress;
    const eye = swayed(
      between(shot.eye, shot.eyeTo, cast, progress),
      shot.sway,
      phase,
    );
    const target = between(shot.look, shot.lookTo, cast, progress);
    return {
      eye,
      target: nudge(eye, target, fov, offset, height),
      fov,
      roll: shot.roll ?? 0,
    };
  };

  const settled = async () => {
    await renderer.backend.device.queue.onSubmittedWorkDone();
  };
  const encoded = async (type, quality) => {
    const blob = await canvas.convertToBlob({ type, quality });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let k = 0; k < bytes.length; k += 32768)
      binary += String.fromCharCode(...bytes.subarray(k, k + 32768));
    return btoa(binary);
  };

  const blank = () =>
    context
      .getImageData(0, canvas.height / 2, canvas.width, 1)
      .data.every((value, k) => k % 4 === 3 || value < darkest);

  const seek = async (video, seconds) => {
    video.pause();
    const wanted = (seconds + video.duration) % video.duration;
    if (Math.abs(video.currentTime - wanted) < 0.02) return;
    const shown = new Promise((resolve) => {
      video.requestVideoFrameCallback(resolve);
      setTimeout(resolve, 400);
    });
    video.currentTime = wanted;
    await shown;
  };
  const screensAt = (seconds) =>
    Promise.all(
      clock.videos
        .filter((video) => video.duration > 0)
        .map((video) => seek(video, seconds)),
    );

  const casts = new Map();
  window.showCamera = {
    async portrait(shot) {
      Object.assign(canvas, { width: 1920, height: 1080 });
      scene.atmosphere.detail = true;
      scene.car.root.visible = false;
      scene.setCinematic(poseOf(shot, inPlace, 0, jitter[0], 1080));
      for (let k = 0; k < 40; k++) {
        clock.step(33);
        await settled();
      }
      for (let k = 0; k < redraws; k++) {
        clock.step(33);
        context.drawImage(renderer.domElement, 0, 0);
        if (!blank()) return encoded("image/png");
        await settled();
      }
      throw new Error("the picture stayed black");
    },
    until(place, distance) {
      const gap = () =>
        wrap(car(inPlace(place)).distance - distance + length / 2) - length / 2;
      let before = gap();
      if (before >= 0 && before < justPassed) return null;
      for (let time = 0; time < raceLimit;) {
        const slice = before < 0 && before > -approach ? tick : 0.05;
        advance(slice, slice);
        time += slice;
        const now = gap();
        if (before < 0 && now >= 0 && now < 100) return engine.frame()[0];
        before = now;
      }
      throw new Error(`place ${place} never passed ${distance} m`);
    },
    advance,
    field() {
      let sum = 0;
      for (let index = 0; index < engine.carCount; index++)
        for (const value of car(index).matrix.slice(12, 15))
          sum = (Math.imul(sum, 31) + Math.round(value * 1000)) | 0;
      return (sum >>> 0).toString(16);
    },
    async take({ id, shot, frame, frames, seconds, samples, width, height }) {
      if (canvas.width !== width) Object.assign(canvas, { width, height });
      if (!casts.has(id)) casts.set(id, new Map());
      const cast = (place) => {
        const known = casts.get(id);
        if (!known.has(place)) known.set(place, inPlace(place));
        return known.get(place);
      };
      const played = (frame / frames) * shot.seconds * (shot.speed ?? 1);
      await screensAt((shot.screens ?? engine.frame()[0] - played) + played);
      const open = samples > 1 ? seconds * (shot.shutter ?? 0.5) : seconds;
      for (let k = 0; k < samples; k++) {
        clock.skip((open / samples) * 1000);
        engine.update(performance.now() / 1000);
        const progress = (frame + ((k / samples) * open) / seconds) / frames;
        const offset = jitter[k % jitter.length];
        scene.setCinematic(poseOf(shot, cast, progress, offset, height));
        scene.sunlight.redraw();
        clock.step(0);
        context.imageSmoothingQuality = "high";
        context.globalAlpha = 1 / (k + 1);
        context.drawImage(renderer.domElement, 0, 0, width, height);
        await settled();
      }
      if (samples > 1) clock.skip((seconds - open) * 1000);
      return encoded("image/jpeg", 0.96);
    },
  };
}
