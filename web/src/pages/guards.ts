// Two guards on the Challenge page's buttons that keep a paid run from being lost by a slip (plan
// M5.31): Buy waits for a keyboard on a touchscreen, since Challenge has no touch input yet (M3.18
// is set aside), and "End the run early" asks for a second click, since a level the player leaves
// plays on without them and usually scores 0 (README §7.2).

/** Whether every pointer of the device is coarse, as on a phone or a tablet with no mouse or
 *  trackpad: a keyboard is then unlikely. `matches` answers a media query. */
export function touchOnly(matches: (query: string) => boolean): boolean {
  return matches("(pointer: coarse)") && !matches("(any-pointer: fine)");
}

/** On a touch-only device, Buy waits until the player says a keyboard is connected and presses a
 *  key bound to a control. */
export class KeyboardGate {
  private listening = false;

  constructor(private waiting: boolean) {}

  /** Whether Buy still waits for a keyboard. */
  get needed(): boolean {
    return this.waiting;
  }

  /** "I have a keyboard connected": the next bound key opens Buy. */
  listen(): void {
    this.listening = true;
  }

  /** A key went down, `bound` to a control or not; returns whether it opened Buy. */
  keyDown(bound: boolean): boolean {
    if (!this.waiting || !this.listening || !bound) return false;
    this.waiting = false;
    return true;
  }
}

/** A button that acts on a second click within `windowMs` of the first, on a clock in ms. */
export class SecondClick {
  private firstAt: number | undefined;

  constructor(private readonly windowMs: number) {}

  /** A click at `now`: true when it is the second click of the window, false when it opens one. */
  click(now: number): boolean {
    if (this.armed(now)) {
      this.firstAt = undefined;
      return true;
    }
    this.firstAt = now;
    return false;
  }

  /** Whether a first click still waits for its second at `now`. */
  armed(now: number): boolean {
    return this.firstAt !== undefined && now - this.firstAt < this.windowMs;
  }

  reset(): void {
    this.firstAt = undefined;
  }
}
