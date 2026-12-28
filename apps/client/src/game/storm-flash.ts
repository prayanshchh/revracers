const spell = 13;
const stormRain = 0.85;
const strikeShare = 0.62;
const rise = 0.05;
const decay = 0.26;
const echoAfter = 0.38;
const echoShare = 0.45;

function pick(index: number, salt: number): number {
  const v = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function pulse(since: number): number {
  if (since <= 0) return 0;
  return since < rise ? since / rise : Math.exp((rise - since) / decay);
}

export function stormFlash(time: number, rain: number): number {
  if (rain < stormRain) return 0;
  const index = Math.floor(time / spell);
  if (pick(index, 1) > strikeShare) return 0;
  const since = time - (index + 0.1 + pick(index, 2) * 0.65) * spell;
  const power = 0.4 + 0.6 * pick(index, 3);
  return power * (pulse(since) + echoShare * pulse(since - echoAfter));
}
