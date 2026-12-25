import { settings } from './settings.js';

/**
 * The impossible thing that happens on a floor, once the visitor has had time to believe in it.
 *
 *   world.moment = new Moment(world, { after: 7, length: 30, again: 45, play: (t, dt, ctx) => { ... } });
 *
 * `play` runs every frame while the moment lasts, with the seconds since it began. Keep it a
 * function of `t`, so it can be entered at any second (`seek`, used by tests and scripts/look.mjs).
 * The clock only runs while the visitor is on the floor or looks at it through the open car doors.
 */
export class Moment {
  /**
   * after: seconds on the floor before it begins; length: seconds it lasts;
   * again: seconds of calm before it may repeat (0: once per visit to the page);
   * outside: it waits until the visitor has stepped out of the car, for something that can't be seen from in there
   * begin / end: called once when it starts and when it is over
   */
  constructor(world, { after = 7, length = 30, again = 60, outside = false, play, begin = null, end = null }) {
    Object.assign(this, { world, after, length, again, outside, play, begin, end });
    this.t = -1; // seconds into the moment, or -1 while nothing is happening
    this.wait = after;
    world.onUpdate((dt, _, ctx) => this._tick(dt, ctx));
  }

  get running() { return this.t >= 0; }

  /** Is the visitor on this floor, or in the car with its doors open here? */
  attended({ isCurrent, player, elevator }) {
    return isCurrent || (player.world === elevator.cabWorld && elevator.current.world === this.world && elevator.doorT > 0.6);
  }

  seek(t) { if (this.t < 0) this.begin?.(); this.t = t; }

  _tick(dt, ctx) {
    if (!this.attended(ctx)) return;
    if (this.t < 0) {
      if (this.outside && !ctx.isCurrent) return;
      if ((this.wait -= dt) > 0) return;
      this.t = 0;
      this.begin?.(ctx);
    } else this.t += dt;
    if (this.t < this.length) { this.play(this.t, dt, { ...ctx, calm: settings.calm }); return; }
    this.play(this.length, dt, { ...ctx, calm: settings.calm });
    this.t = -1;
    this.wait = this.again || Infinity;
    this.end?.(ctx);
  }
}

/** 0 before a, 1 after b, eased in between. */
export const ease = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * x * (x * (x * 6 - 15) + 10); };
