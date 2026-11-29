// Fingers on the touch controls: synthetic pointer events on a layout of the stick's pad, which
// reach TouchControls through listenTouch, as the page's events do: a pointer goes down on the
// controls' element, and moves and ends on the page.

import { type Box, listenTouch, type Point, TOUCH_DEFAULTS, TouchControls, type TouchParams } from "../src/touch";

/** The stick's 144-px pad, in client px. */
export const STICK_BOX: Box = { left: 0, top: 0, right: 144, bottom: 144 };

export const STICK_CENTER: Point = { x: (STICK_BOX.left + STICK_BOX.right) / 2, y: (STICK_BOX.top + STICK_BOX.bottom) / 2 };

/** TouchControls on STICK_BOX, with its page, its document, and pointer events to send it. */
export function fingers(params: TouchParams = TOUCH_DEFAULTS) {
  const controls = new TouchControls(() => STICK_BOX, params);
  const page = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const root = new EventTarget();
  listenTouch(controls, root, page, doc);
  const send = (type: string, pointerId: number, { x, y }: Point = { x: 0, y: 0 }) =>
    (type === "pointerdown" ? root : page).dispatchEvent(Object.assign(new Event(type), { pointerId, clientX: x, clientY: y }));
  return {
    controls,
    page,
    doc,
    send,
    down: (pointerId: number, at: Point) => send("pointerdown", pointerId, at),
    move: (pointerId: number, at: Point) => send("pointermove", pointerId, at),
    up: (pointerId: number) => send("pointerup", pointerId),
  };
}
