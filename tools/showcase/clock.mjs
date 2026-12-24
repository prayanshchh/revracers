export function virtualClock() {
  const realNow = performance.now.bind(performance);
  const realFrame = window.requestAnimationFrame.bind(window);
  const realCancel = window.cancelAnimationFrame.bind(window);
  const create = document.createElement.bind(document);
  const queue = new Map();
  const videos = [];
  let virtual = null;
  let next = 1e7;
  performance.now = () => virtual ?? realNow();
  window.requestAnimationFrame = (callback) => {
    if (virtual === null) return realFrame((time) => callback(time));
    queue.set(++next, callback);
    return next;
  };
  window.cancelAnimationFrame = (id) => {
    if (!queue.delete(id)) realCancel(id);
  };
  document.createElement = (name, options) => {
    const element = create(name, options);
    if (name === "video") videos.push(element);
    return element;
  };
  window.showClock = {
    videos,
    freeze() {
      virtual ??= realNow();
      let state = 2026;
      Math.random = () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), state | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
      };
    },
    skip(ms) {
      virtual += ms;
    },
    step(ms) {
      virtual += ms;
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(virtual);
    },
  };
}
