// The field (README §4.1): 60 × 60 cells of 4 × 4 pixels on a 240 × 240 logical canvas, shown
// at an integer scale with pixelated rendering, or, in Training's play view on a phone, drawn in
// whole cells of c CSS px (docs/PHONE.md §4.1). Cells are redrawn only when they change, on a
// grid layer; the entities are drawn on top of a copy of it every frame.

import type { Snapshot } from "./core";
import type { CaptureEffects } from "./effects";
import { FIELD_CELLS } from "./level";

export const CELL_PX = 4;
export const FIELD_PX = CELL_PX * FIELD_CELLS;

/** The colors of the cell values 0 to 3; BOSS_ZONE exists only during a capture. */
export const CELL_COLORS = ["#000000", "#2850ff", "#ff2a2a", "#000000"] as const;
export const ENTITY_COLORS = {
  player: "#ffffff",
  invulnerablePlayer: "#9a9a9a",
  boss: "#ff3cf0",
  secondBoss: "#ffe03c",
  minion: "#3cff78",
} as const;

/** A rectangle to draw over the grid, in pixels. */
export interface Rect {
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rectangle of `width` × `height` cells whose top-left cell is (x, y). */
export function cellRect(x: number, y: number, width: number, height: number, color: string): Rect {
  return { color, x: x * CELL_PX, y: y * CELL_PX, width: width * CELL_PX, height: height * CELL_PX };
}

/** The color of boss 0, then of boss 1, which has its own so that the player can tell them apart. */
export const BOSS_COLORS = [ENTITY_COLORS.boss, ENTITY_COLORS.secondBoss] as const;

/** The entities to draw over the grid, back to front: bosses, minions, player. */
export function entityRects(snapshot: Snapshot): Rect[] {
  const cell = (x: number, y: number, cells: number, color: string) => cellRect(x, y, cells, cells, color);
  const { bosses, player } = snapshot;
  return [
    ...bosses.map((boss, i) => cell(boss.x, boss.y, boss.size, BOSS_COLORS[i] ?? ENTITY_COLORS.boss)),
    ...snapshot.minions
      .filter((minion) => minion.state === "live")
      .map((minion) => cell(minion.x, minion.y, 1, ENTITY_COLORS.minion)),
    cell(
      player.x,
      player.y,
      1,
      snapshot.invulnerable > 0 ? ENTITY_COLORS.invulnerablePlayer : ENTITY_COLORS.player,
    ),
  ];
}

/** The largest integer scale at which the field fits in `width` × `height` CSS pixels. */
export function integerScale(width: number, height: number): number {
  return Math.max(1, Math.floor(Math.min(width, height) / FIELD_PX));
}

/** docs/PHONE.md §4.2's reserves, in CSS px: the page's side gutters, the compact HUD's row and
 *  the twin-boss note's, the controls zone, the three gaps of the portrait play view, the
 *  landscape side zones and the bottom clearance. */
export const PLAY_VIEW = { gutters: 32, hud: 48, note: 16, controls: 176, gaps: 24, sides: 352, bottom: 16 } as const;

/** The CSS px per cell of Training's play view on a phone, c = floor(min(W_avail, H_avail) / 60),
 *  at least 1, in a `width` × `height` viewport with no safe-area insets (docs/PHONE.md §4.1,
 *  §4.2). A level with two bosses gives the compact HUD a row for its note. */
export function touchCell(width: number, height: number, twoBosses: boolean): number {
  const { gutters, hud, note, controls, gaps, sides, bottom } = PLAY_VIEW;
  const [widthAvail, heightAvail] =
    width > height
      ? [width - sides, height - bottom]
      : [width - gutters, height - bottom - hud - (twoBosses ? note : 0) - controls - gaps];
  return Math.max(1, Math.floor(Math.min(widthAvail, heightAvail) / FIELD_CELLS));
}

export class Renderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly gridLayer: HTMLCanvasElement;
  private readonly gridContext: CanvasRenderingContext2D;
  /** The rectangles last shown, drawn again when the canvas is resized. */
  private shown: Rect[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.width = FIELD_PX;
    canvas.height = FIELD_PX;
    canvas.style.imageRendering = "pixelated";
    this.context = context2d(canvas);
    this.gridLayer = document.createElement("canvas");
    this.gridLayer.width = FIELD_PX;
    this.gridLayer.height = FIELD_PX;
    this.gridContext = context2d(this.gridLayer);
  }

  /** Sizes the canvas to the largest integer scale that fits `width` × `height`. */
  fit(width: number, height: number): void {
    this.resize(FIELD_PX, FIELD_PX * integerScale(width, height));
  }

  /** Draws the field in whole cells of `cell` CSS px, as Training's play view on a phone does
   *  (docs/PHONE.md §4.1): every rectangle is whole cells, at multiples of 4 logical px, so a
   *  scale of cell / 4 lands every edge on a whole CSS px. */
  fitCells(cell: number): void {
    this.resize(FIELD_CELLS * cell, FIELD_CELLS * cell);
  }

  /** Gives the canvas `pixels` px a side, drawn at `cssPixels` CSS px, the field scaled to fit. */
  private resize(pixels: number, cssPixels: number): void {
    if (this.canvas.width !== pixels) {
      this.canvas.width = pixels;
      this.canvas.height = pixels;
      this.context.imageSmoothingEnabled = false;
      this.context.setTransform(pixels / FIELD_PX, 0, 0, pixels / FIELD_PX, 0, 0);
      this.show(this.shown);
    }
    this.canvas.style.width = `${cssPixels}px`;
    this.canvas.style.height = `${cssPixels}px`;
  }

  /** Redraws the cells at `indices` of `grid` on the grid layer. */
  drawCells(grid: Uint8Array, indices: Iterable<number>): void {
    for (const index of indices) {
      this.gridContext.fillStyle = CELL_COLORS[grid[index] ?? 0] ?? CELL_COLORS[0];
      this.gridContext.fillRect(
        (index % FIELD_CELLS) * CELL_PX,
        Math.floor(index / FIELD_CELLS) * CELL_PX,
        CELL_PX,
        CELL_PX,
      );
    }
  }

  /** Shows the grid layer with the entities of `snapshot` on top, then the capture effect. */
  frame(snapshot: Snapshot, effects?: CaptureEffects): void {
    this.show(entityRects(snapshot));
    effects?.draw(this.context);
  }

  /** Shows the grid layer with `rects` on top, back to front. */
  show(rects: Rect[]): void {
    this.shown = rects;
    this.context.drawImage(this.gridLayer, 0, 0);
    for (const rect of rects) {
      this.context.fillStyle = rect.color;
      this.context.fillRect(rect.x, rect.y, rect.width, rect.height);
    }
  }
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("this browser has no 2D canvas");
  context.imageSmoothingEnabled = false;
  return context;
}
