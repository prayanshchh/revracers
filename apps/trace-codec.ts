const maxTraceLength = 400_000;
const base64Timing = /^[A-Za-z0-9+/]+={0,2}$/;

const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const maxSamples = Math.floor((maxTraceLength * 3) / 16);

export function validTrace(trace: unknown): trace is string {
  if (
    typeof trace !== "string" ||
    trace.length > maxTraceLength ||
    trace.length % 4 !== 0 ||
    !base64Timing.test(trace)
  )
    return false;
  const padding = trace.endsWith("==") ? 2 : trace.endsWith("=") ? 1 : 0;
  const bytes = (trace.length / 4) * 3 - padding;
  return bytes % Float32Array.BYTES_PER_ELEMENT === 0;
}

function signedDigits(delta: number): string {
  let n = ((delta << 1) ^ (delta >> 31)) >>> 0;
  let text = "";
  while (n >= 32) {
    text += alphabet.charAt(32 + (n & 31));
    n >>>= 5;
  }
  return text + alphabet.charAt(n);
}

export function compactTrace(base64: string): string | null {
  if (base64.length < 256 || base64.length > maxTraceLength) return null;
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return null;
  }
  if (!binary || binary.length % 4 !== 0) return null;
  const words = new DataView(
    Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer,
  );
  let previous = 0;
  let step = 0;
  let text = "";
  for (let i = 0; i < words.byteLength; i += 4) {
    const value = words.getUint32(i, true);
    const next = (value - previous) | 0;
    text += signedDigits((next - step) | 0);
    step = next;
    previous = value;
  }
  return text.length + 8 < base64.length ? text : null;
}

export function expandTrace(text: string): string | null {
  if (!text || text.length > maxTraceLength) return null;
  let word = 0;
  let step = 0;
  let number = 0;
  let shift = 0;
  let binary = "";
  for (const character of text) {
    const digit = alphabet.indexOf(character);
    if (digit < 0 || (shift === 30 && digit > 3)) return null;
    number |= (digit & 31) << shift;
    if (digit >= 32) {
      shift += 5;
      continue;
    }
    if (binary.length >= maxSamples * 4) return null;
    step = (step + ((number >>> 1) ^ -(number & 1))) | 0;
    word = (word + step) >>> 0;
    binary += String.fromCharCode(
      word & 255,
      (word >>> 8) & 255,
      (word >>> 16) & 255,
      word >>> 24,
    );
    number = 0;
    shift = 0;
  }
  return shift === 0 ? btoa(binary) : null;
}
