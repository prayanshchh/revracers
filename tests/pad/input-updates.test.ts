import { describe, expect, test } from "vitest";
import { InputUpdates } from "../../apps/client/src/pad-updates.ts";

describe("direct controller input", () => {
  test("a steady phone stays well inside the game timeout with fewer packets", () => {
    const updates = new InputUpdates();
    const times: number[] = [];
    for (let frame = 0; frame < 600; frame++) {
      const now = (frame * 1000) / 60;
      const packet = updates.take(now);
      if (!packet) continue;
      expect(packet[8]).toBe(times.length + 1);
      expect(now - (times.at(-1) ?? 0)).toBeLessThanOrEqual(100);
      times.push(now);
    }
    expect(times.length).toBeLessThan(135);
    expect(times[0]).toBe(0);
  });

  test("every changed field is immediate and releases are repeated in case a packet is lost", () => {
    const updates = new InputUpdates();
    const fields = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10];
    updates.take(0);
    for (const [step, field] of fields.entries()) {
      const now = 500 * (step + 1);
      expect(updates.take(now)).not.toBeNull();
      expect(updates.take(now + 1)).toBeNull();
      updates.packet[field] = 1;
      expect(updates.take(now + 2)?.[field]).toBe(1);
      updates.packet[field] = 0;
      expect(updates.take(now + 3)?.[field]).toBe(0);
      for (const delta of [16, 32, 48, 64, 80, 96, 112])
        expect(updates.take(now + delta)?.[field]).toBe(0);
    }
  });

  test("even subpixel steering changes retain the original float precision", () => {
    const updates = new InputUpdates();
    for (let i = 0; i < 300; i++) {
      const value = Math.fround(Math.sin(i * 0.001) * 0.0001);
      updates.packet[0] = value;
      const packet = updates.take(i * 2);
      expect(packet?.byteLength).toBe(44);
      expect(packet?.[0]).toBe(value);
    }
  });
});
