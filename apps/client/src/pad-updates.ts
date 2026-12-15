export const activeRepeatMs = 12;
const idleRepeatMs = 80;
const repeatWindowMs = 120;
const sequence = 8;

export class InputUpdates {
  readonly packet = new Float32Array(11);
  private readonly sent = new Float32Array(this.packet.length);
  private sentAt = -Infinity;
  private activeUntil = -Infinity;

  private changed(): boolean {
    for (let i = 0; i < this.packet.length; i++)
      if (this.packet[i] !== this.sent[i]) return true;
    return false;
  }

  take(now: number): Float32Array<ArrayBuffer> | null {
    if (this.sentAt === -Infinity || this.changed())
      this.activeUntil = now + repeatWindowMs;
    else if (
      now - this.sentAt <
      (now < this.activeUntil ? activeRepeatMs : idleRepeatMs)
    )
      return null;
    this.sentAt = now;
    this.packet[sequence] = (this.sent[sequence] ?? 0) + 1;
    this.sent.set(this.packet);
    return this.packet;
  }
}
