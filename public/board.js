import { hold, isHidden, limit, makeCamera, matrix, MOST_ZOOM, project, unproject } from './camera.js';
import { Model } from './model.js';
import { HEIGHT } from './relief.js';
import { density, paint, peak, GRID } from './heat.js';

const SIZE = 1024;
const FLOOR = '#2f3b49';
// The 3D view everyone starts from, and how high the marks stand above the ground there.
const ANGLE = { turn: -0.5, tilt: 0.92 };
const HEAD = 0.034;
// The least height of a figure, counted in half heads.
const TALL = 5.6;
const CLOSER = 1.2;
// The map changes behind an edge that leans like the angled corner of the controls.
const WIPE = 520;
const LAND = 260;
const LEAN = 0.5;
const COLORS = { paper: '#f0ece2', kill: '#1fa3b5', death: '#e5533d', ring: '#161e28', text: '#e9eef3', site: 'rgba(233,238,243,.34)' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const easeOut = (t) => 1 - (1 - t) ** 3;
const clamp = (n) => Math.min(1, Math.max(0, n));

// The square around the playable area, so blank image margins are not shown.
function crop(floor) {
  const n = SIZE / 4;
  const small = document.createElement('canvas');
  small.width = small.height = n;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(floor, 0, 0, n, n);
  const { data } = ctx.getImageData(0, 0, n, n);
  let [left, top, right, bottom] = [n, n, 0, 0];
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (data[(y * n + x) * 4 + 3] < 60) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  const span = Math.max(right - left, bottom - top) + 10;
  return { x: (left + right - span) / 2 / n, y: (top + bottom - span) / 2 / n, zoom: n / span };
}

function layer(width, height = width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}

// A value that eases to its target and can be redirected midway without a jump.
class Tween {
  constructor(value, duration) { Object.assign(this, { value, from: value, to: value, start: 0, duration }); }
  go(to, now) {
    if (to === this.to) return;
    Object.assign(this, { from: this.value, to, start: now });
  }
  step(now) {
    const t = reduced.matches ? 1 : clamp((now - this.start) / this.duration);
    this.value = this.from + (this.to - this.from) * easeOut(t);
    return this.value !== this.to;
  }
}

export class Board {
  constructor(canvas, onHover) {
    this.canvas = canvas;
    this.model = Model.create();
    this.cam = makeCamera();
    this.goal = makeCamera();
    this.anchor = null;
    this.heatStamp = 0;
    this.solid = null;
    this.rise = new Tween(0, 520);
    this.last = 0;
    this.ctx = canvas.getContext('2d');
    this.onHover = onHover;
    this.points = new Map();
    this.floor = null;
    this.crop = { x: 0, y: 0, zoom: 1 };
    this.sites = [];
    this.images = new Map();
    // The heatmap is worked out once per change; the change itself is a blend of two finished pictures.
    [this.heatSmall, this.heatSmallCtx] = layer(GRID);
    this.pixels = this.heatSmallCtx.createImageData(GRID, GRID);
    this.heatOld = layer(SIZE);
    this.heatNew = layer(SIZE);
    this.heatShown = layer(SIZE);
    this.heatIn = new Tween(1, 380);
    this.heatStale = false;
    this.entered = -Infinity;
    this.mix = new Tween(0, 320);
    this.hoverIn = new Tween(0, 160);
    // The picked area: how strongly it shows, and a blend from the last one to this one.
    this.areaOn = new Tween(0, 260);
    this.areaIn = new Tween(1, 300);
    this.areaStamp = 0;
    this.outgoing = null;
    this.hovered = null;
    this.frame = 0;
    this.scale = 1;

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.listen();
    this.resize();
  }

  resize() {
    const box = this.canvas.parentElement;
    const stacked = innerWidth <= 940;
    const width = Math.floor(box.clientWidth);
    const height = Math.floor(stacked ? box.clientWidth : box.clientHeight);
    const [w, h] = [width, height].map((n) => Math.round(n * devicePixelRatio));
    if (width < 1 || height < 1 || (w === this.canvas.width && h === this.canvas.height)) return;
    this.css = Math.min(width, height);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.width = w;
    this.canvas.height = h;
    this.outgoing = null;
    this.scale = Math.min(w, h) / SIZE;
    this.markSize = Math.max(4.2, this.css / 1024 * 6.4) * devicePixelRatio;
    this.draw(performance.now());
  }

  async loadFloor(map) {
    if (!this.images.has(map.id)) {
      const image = new Image();
      image.src = map.image;
      this.images.set(map.id, image.decode().then(() => {
        const [canvas, ctx] = layer(SIZE);
        ctx.drawImage(image, 0, 0, SIZE, SIZE);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = FLOOR;
        ctx.fillRect(0, 0, SIZE, SIZE);
        return {
          canvas,
          crop: crop(canvas),
          pixels: () => {
            const [, plain] = layer(SIZE);
            plain.drawImage(image, 0, 0, SIZE, SIZE);
            return plain.getImageData(0, 0, SIZE, SIZE);
          },
        };
      }));
      this.images.get(map.id).catch(() => this.images.delete(map.id));
    }
    return this.images.get(map.id);
  }

  // Swaps the whole map: what is on screen fades away while the new one arrives.
  async setMap(map, sites, points) {
    this.wanted = map.id;
    // Fights that arrive while the picture loads replace the ones this began with.
    this.arriving = points;
    let floor;
    try {
      floor = await this.loadFloor(map);
    } catch (error) {
      if (this.wanted === map.id) this.arriving = null;
      throw error;
    }
    if (this.wanted !== map.id) return;
    const latest = this.arriving;
    this.arriving = null;
    const now = performance.now();
    if (this.floor && !reduced.matches) {
      const [copy, ctx] = layer(this.canvas.width, this.canvas.height);
      ctx.drawImage(this.canvas, 0, 0);
      this.outgoing = copy;
    }
    this.floor = floor.canvas;
    this.crop = floor.crop;
    this.solid = null;
    this.areaName = null;
    this.areaShown = null;
    this.areaOn = new Tween(0, 260);
    this.rise = new Tween(0, 520);
    this.prepare(map).then((solid) => {
      if (this.wanted !== map.id || !solid) return;
      this.solid = solid;
      this.rise.go(1, performance.now());
      this.wake();
    }).catch((error) => console.warn('This map stays flat.', error));
    // A new map keeps the angle, but starts whole.
    Object.assign(this.goal, this.whole());
    Object.assign(this.cam, this.whole());
    this.anchor = null;
    this.sites = sites;
    this.points.clear();
    this.entered = now;
    this.clearHover();
    this.setPoints(latest, true);
  }

  // points: [{ id, type, at, foe, level }] where level is 1 shown, 0 hidden.
  // duel is 1 when the line to the opponent is drawn.
  setPoints(points, instant = false) {
    if (this.arriving) { this.arriving = points; return; }
    const now = performance.now();
    for (const p of points) {
      const old = this.points.get(p.id);
      if (old) {
        // The fight itself may have been worked out again.
        Object.assign(old, { type: p.type, at: p.at, foe: p.foe, event: p.event });
        old.show.go(p.level, now);
        old.duel.go(p.duel, now);
      } else {
        const show = new Tween(instant ? p.level : 0, 260);
        show.go(p.level, now);
        const duel = new Tween(0, 420);
        duel.go(p.duel, now);
        this.points.set(p.id, { ...p, show, duel });
      }
    }
    const current = new Set(points.map((p) => p.id));
    for (const [id, p] of this.points) if (!current.has(id)) { p.show.go(0, now); p.duel.go(0, now); }
    this.heatPoints = points.filter((p) => p.level === 1);
    this.heatStale = true;
    this.heatInstant = instant || this.mix.to === 0;
    if (this.hovered && this.points.get(this.hovered.id)?.show.to !== 1) this.clearHover();
    this.wake();
  }

  // picture: which part of the map to light up (see areas.js), or null for none.
  setArea(name, picture) {
    if (name === this.areaName) return;
    const now = performance.now();
    this.areaName = name;
    this.areaOn.go(name ? 1 : 0, now);
    if (name) {
      const image = picture();
      const seen = this.areaOn.value > 0.02 && this.areaShown;
      const [shown, ctx] = layer(image.width);
      this.areaOld = seen ? this.areaShown[0] : null;
      const [fresh, freshCtx] = layer(image.width);
      freshCtx.putImageData(image, 0, 0);
      this.areaNew = fresh;
      this.areaShown = [shown, ctx];
      this.areaIn = new Tween(seen ? 0 : 1, 300);
      this.areaIn.go(1, now);
      this.areaBlended = false;
    }
    this.wake();
  }

  stepArea(now) {
    let moving = this.areaOn.step(now);
    if (!this.areaShown) return moving;
    const blending = this.areaIn.step(now);
    if (blending || !this.areaBlended) {
      const [, ctx] = this.areaShown;
      ctx.globalCompositeOperation = 'copy';
      ctx.globalAlpha = this.areaOld ? 1 - this.areaIn.value : 0;
      ctx.drawImage(this.areaOld ?? this.areaNew, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.areaOld ? this.areaIn.value : 1;
      ctx.drawImage(this.areaNew, 0, 0);
      this.areaStamp += 1;
      this.areaBlended = !blending;
    }
    moving = blending || moving;
    return moving;
  }

  setView(view) {
    this.mix.go(view === 'heat' ? 1 : 0, performance.now());
    this.clearHover();
    this.wake();
  }

  // The whole map, a little closer in 3D because tilting makes it shorter.
  whole(tilted = this.tilted) {
    const { x, y, zoom } = this.crop;
    return { x: x + 0.5 / zoom, y: y + 0.5 / zoom, zoom: tilted ? zoom * CLOSER : zoom };
  }

  // Gets a map ready before anyone opens it.
  async prepare(map) {
    const { canvas, pixels } = await this.loadFloor(map);
    return this.model?.prepare(canvas, pixels, Math.abs(map.transform[0]) * 100);
  }

  // Image position (0 to 1) to canvas pixels, plus how near it is and how large things there look.
  view([u, v], up = 0) {
    const { width, height } = this.canvas;
    const [x, y, depth, scale] = project(this.cam, Math.min(width, height), u, v, HEIGHT + up + this.groundAt(u, v));
    return [x + width / 2, y + height / 2, depth, scale];
  }

  // How far the map stands up: not at all from straight above, fully once tilted.
  get standing() { return this.solid ? this.rise.value * Math.min(1, this.cam.tilt / 0.6) : 0; }

  groundAt(u, v) {
    const up = this.standing;
    if (!up) return 0;
    const { ground, size } = this.solid;
    const [x, y] = [Math.floor(u * size), Math.floor(v * size)];
    return x < 0 || y < 0 || x >= size || y >= size ? 0 : ground[y * size + x] * up;
  }

  // ---- moving around ----

  get tilted() { return this.goal.tilt > 0.02; }
  get zoomed() { return this.goal.zoom / this.crop.zoom; }

  moved(instant = false) {
    limit(this.goal, this.crop);
    // Below the whole map there is nothing to see.
    this.goal.zoom = Math.max(this.goal.zoom, this.crop.zoom);
    if (instant || reduced.matches) Object.assign(this.cam, this.goal);
    this.canvas.style.touchAction = this.tilted || this.zoomed > 1.01 ? 'none' : 'pan-y';
    this.onView?.({ tilted: this.tilted, zoomed: this.zoomed, most: MOST_ZOOM });
    this.wake();
  }

  setAngle(tilted) {
    if (tilted && !this.model) return;
    // The shortest way round.
    this.cam.turn = Math.atan2(Math.sin(this.cam.turn), Math.cos(this.cam.turn));
    if (this.zoomed < CLOSER + 0.01) Object.assign(this.goal, this.whole(tilted));
    Object.assign(this.goal, tilted ? ANGLE : { turn: 0, tilt: 0 });
    this.anchor = null;
    this.clearHover();
    this.moved();
  }

  reset() {
    this.anchor = null;
    Object.assign(this.goal, this.whole());
    this.setAngle(this.tilted);
  }

  // Zooms towards a place on the canvas, which stays under the pointer the whole way.
  zoomBy(factor, x = this.canvas.width / 2, y = this.canvas.height / 2, instant = false) {
    const { width, height } = this.canvas;
    const size = Math.min(width, height);
    const [sx, sy] = [x - width / 2, y - height / 2];
    const place = unproject(this.cam, size, sx, sy, HEIGHT);
    this.goal.zoom *= factor;
    limit(this.goal, this.crop);
    this.goal.zoom = Math.max(this.goal.zoom, this.crop.zoom);
    hold(this.goal, size, place, sx, sy, HEIGHT);
    this.anchor = { place, sx, sy };
    this.onHover(null);
    this.moved(instant);
  }

  panBy(dx, dy, instant = false) {
    const size = Math.min(this.canvas.width, this.canvas.height);
    const from = unproject(this.goal, size, 0, 0, HEIGHT);
    const to = unproject(this.goal, size, dx, dy, HEIGHT);
    this.goal.x -= to[0] - from[0];
    this.goal.y -= to[1] - from[1];
    this.anchor = null;
    this.moved(instant);
  }

  turnBy(dx, dy, instant = false) {
    this.goal.turn -= dx;
    this.goal.tilt = Math.min(1.15, Math.max(0.25, this.goal.tilt - dy));
    this.anchor = null;
    this.moved(instant);
  }

  // The map position under a place on the canvas, allowing for the height of the ground there.
  placeUnder(x, y) {
    const { width, height } = this.canvas;
    let place;
    let up = 0;
    for (let n = 0; n < 4; n += 1) {
      place = unproject(this.cam, Math.min(width, height), x - width / 2, y - height / 2, HEIGHT + up);
      up = this.groundAt(...place);
    }
    return place;
  }

  // The camera follows its goal smoothly, whatever moved it.
  stepCamera(now) {
    const { cam, goal } = this;
    const elapsed = Math.min(50, now - this.last);
    this.last = now;
    const near = (key, by) => Math.abs(goal[key] - cam[key]) < by;
    if (near('x', 1e-5) && near('y', 1e-5) && near('zoom', 1e-4) && near('turn', 1e-4) && near('tilt', 1e-4)) {
      Object.assign(cam, goal);
      this.anchor = null;
      return false;
    }
    const k = reduced.matches ? 1 : 1 - Math.exp(-elapsed / 95);
    for (const key of ['x', 'y', 'turn', 'tilt']) cam[key] += (goal[key] - cam[key]) * k;
    cam.zoom *= (goal.zoom / cam.zoom) ** k;
    if (this.anchor) {
      const { place, sx, sy } = this.anchor;
      hold(cam, Math.min(this.canvas.width, this.canvas.height), place, sx, sy, HEIGHT);
      cam.x = Math.min(this.crop.x + 1 / this.crop.zoom, Math.max(this.crop.x, cam.x));
      cam.y = Math.min(this.crop.y + 1 / this.crop.zoom, Math.max(this.crop.y, cam.y));
    }
    return true;
  }

  listen() {
    const { canvas } = this;
    const fingers = new Map();
    let speed = [0, 0];
    let stamp = 0;
    let travelled = 0;
    let panning = false;
    let finger = false;
    const here = (e) => {
      const box = canvas.getBoundingClientRect();
      return [(e.clientX - box.left) * devicePixelRatio, (e.clientY - box.top) * devicePixelRatio];
    };
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return { gap: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
    };
    const drag = (dx, dy, instant) => {
      if (this.tilted && !panning) this.turnBy(dx / (260 * devicePixelRatio), dy / (320 * devicePixelRatio), instant);
      else this.panBy(dx, dy, instant);
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 1) return;
      finger = e.pointerType !== 'mouse';
      fingers.set(e.pointerId, here(e));
      travelled = 0;
      speed = [0, 0];
      stamp = e.timeStamp;
      panning = e.button === 2 || e.shiftKey;
      Object.assign(this.goal, this.cam);
      this.anchor = null;
      if (this.tilted || this.zoomed > 1.01 || fingers.size > 1) canvas.setPointerCapture(e.pointerId);
      if (e.pointerType !== 'mouse') this.point(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      const from = fingers.get(e.pointerId);
      if (!from) { if (e.pointerType === 'mouse') this.point(e); return; }
      const to = here(e);
      if (fingers.size === 2) {
        const before = spread();
        fingers.set(e.pointerId, to);
        const after = spread();
        this.panBy(after.x - before.x, after.y - before.y, true);
        this.zoomBy(after.gap / Math.max(1, before.gap), after.x, after.y, true);
        speed = [0, 0];
        travelled = 99;
        return;
      }
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      travelled += Math.hypot(dx, dy) / devicePixelRatio;
      if (travelled < 4) return;
      fingers.set(e.pointerId, to);
      canvas.classList.add('dragging');
      this.leave();
      const time = Math.max(1, e.timeStamp - stamp);
      stamp = e.timeStamp;
      speed = [speed[0] * 0.6 + (dx / time) * 0.4, speed[1] * 0.6 + (dy / time) * 0.4];
      drag(dx, dy, true);
    });
    const end = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      canvas.classList.remove('dragging');
      // Let go while moving and it glides to a stop.
      if (!fingers.size && travelled > 4 && e.timeStamp - stamp < 60 && !reduced.matches) drag(speed[0] * 130, speed[1] * 130, false);
      panning = false;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !fingers.size) this.leave(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // A click that did not move anything picks the area under it. A finger on a mark reads that mark instead.
    canvas.addEventListener('click', (e) => {
      if (e.detail > 1 || travelled >= 4 || (finger && this.hovered && this.hoverIn.to === 1)) return;
      this.onPick?.(this.placeUnder(...here(e)));
    });
    canvas.addEventListener('dblclick', (e) => this.zoomBy(2, ...here(e)));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 18 : 1;
      this.zoomBy(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * lines)) * (e.ctrlKey ? 0.01 : 0.0022)), ...here(e));
    }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      const by = 60 * devicePixelRatio;
      const arrows = { ArrowLeft: [by, 0], ArrowRight: [-by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
      if (arrows) { panning = e.shiftKey; drag(...arrows, false); panning = false; }
      else if (e.key === '+' || e.key === '=') this.zoomBy(1.5);
      else if (e.key === '-') this.zoomBy(1 / 1.5);
      else if (e.key === '0') this.reset();
      else return;
      e.preventDefault();
    });
  }

  wake() {
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  tick(now) {
    this.frame = 0;
    if (this.draw(now)) this.wake();
  }

  stepHeat(now) {
    if (this.heatStale) {
      this.heatStale = false;
      [this.heatOld, this.heatShown] = [this.heatShown, this.heatOld];
      const pick = (type) => this.heatPoints.filter((p) => p.type === type).map((p) => p.at);
      const [kills, deaths] = [density(pick('kill')), density(pick('death'))];
      paint(this.pixels.data, kills, deaths, peak(kills, deaths));
      this.heatSmallCtx.putImageData(this.pixels, 0, 0);
      const [, ctx] = this.heatNew;
      ctx.globalCompositeOperation = 'copy';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.heatSmall, 0, 0, SIZE, SIZE);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(this.floor, 0, 0);
      this.heatIn = new Tween(this.heatInstant ? 1 : 0, 380);
      this.heatIn.go(1, now);
      this.heatStamp += 1;
      this.heatBlended = false;
    }
    const moving = this.heatIn.step(now);
    if (moving || !this.heatBlended) {
      const [, ctx] = this.heatShown;
      const k = this.heatIn.value;
      this.heatStamp += 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(this.heatOld[0], 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = k;
      ctx.drawImage(this.heatNew[0], 0, 0);
      this.heatBlended = !moving;
    }
    return moving;
  }

  draw(now) {
    const { ctx, scale } = this;
    const { width, height } = this.canvas;
    const size = Math.min(width, height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    if (!this.floor) return false;
    const gliding = this.stepCamera(now);

    const time = reduced.matches ? Infinity : now - this.entered;
    const wiping = time < WIPE;
    const edge = easeOut(clamp(time / WIPE));
    let moving = time < WIPE + LAND || gliding;
    moving = this.mix.step(now) || moving;
    moving = this.hoverIn.step(now) || moving;
    moving = this.rise.step(now) || moving;
    const mix = this.mix.value;

    // Everything left of the edge is the new map, everything right of it the old one.
    const top = edge * (width + height * LEAN);
    const bottom = top - height * LEAN;
    if (wiping) {
      const half = (x) => {
        ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(top, 0); ctx.lineTo(bottom, height); ctx.lineTo(x, height);
        ctx.closePath();
        ctx.clip();
      };
      if (this.outgoing) {
        ctx.save();
        half(width * 2);
        ctx.drawImage(this.outgoing, 0, 0);
        ctx.restore();
      }
      ctx.save();
      half(-width);
    } else this.outgoing = null;

    ctx.imageSmoothingQuality = 'high';
    if (mix > 0) moving = this.stepHeat(now) || moving;
    moving = this.stepArea(now) || moving;
    const view = this.model && !this.model.lost ? matrix(this.cam, width / size / 2, height / size / 2) : null;
    if (view) {
      const drawn = this.model.draw({
        width, height, view,
        floor: this.floor, solid: this.solid, rise: this.standing, heat: mix, heatCanvas: this.heatShown[0], heatStamp: this.heatStamp,
        area: this.areaShown ? this.areaOn.value : 0, areaCanvas: this.areaShown?.[0], areaStamp: this.areaStamp,
      });
      ctx.drawImage(drawn, 0, 0);
    } else {
      const [x1, y1] = this.view([0, 0]);
      const [x2, y2] = this.view([1, 1]);
      ctx.drawImage(this.floor, x1, y1, x2 - x1, y2 - y1);
      ctx.globalAlpha = mix;
      if (mix > 0) ctx.drawImage(this.heatShown[0], x1, y1, x2 - x1, y2 - y1);
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.site;
        ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const s of this.sites) {
      const [x, y, , near] = this.view(s.at);
      ctx.font = `700 ${Math.round(56 * scale * near * Math.sqrt(this.cam.zoom / this.crop.zoom))}px Bahnschrift, "DIN Alternate", sans-serif`;
      ctx.fillText(s.label, x, y);
    }

    if (wiping) {
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(top, 0); ctx.lineTo(bottom, height);
      ctx.lineWidth = 2 * devicePixelRatio;
      ctx.strokeStyle = COLORS.paper;
      ctx.globalAlpha = 1 - edge ** 3;
      ctx.stroke();
    }

    const focus = this.hoverIn.value;
    // In 3D each mark is the head of a small figure, drawn from the far side to the near side.
    const grow = Math.min(1.5, (this.cam.zoom / this.crop.zoom) ** 0.3);
    this.grow = grow;
    // Heads never get too small to see, so on a small screen the bodies grow to match them.
    const least = TALL * this.markSize * grow / (this.cam.zoom * size);
    const lift = Math.max(least, HEAD / Math.sqrt(this.cam.zoom / this.crop.zoom)) * Math.min(1, this.cam.tilt / 0.6);
    this.lift = lift;
    for (const p of this.points.values()) {
      moving = p.duel.step(now) || moving;
      if (p.foe && p.duel.value > 0 && mix < 1) this.drawLine(p, p.duel.value, (1 - mix) * (1 - focus * 0.75));
    }
    if (this.hovered && focus > 0) this.drawDuel(this.hovered, focus);
    const drawn = [];
    for (const p of this.points.values()) {
      moving = p.show.step(now) || moving;
      const level = p.show.value;
      if (level * (1 - mix) < 0.005) continue;
      const [x, y, depth, near] = this.view(p.at, lift);
      // A mark lands just after the edge has passed over it.
      const passed = WIPE * (1 - Math.cbrt(1 - clamp((x + y * LEAN) / (width + height * LEAN))));
      const landed = easeOut(clamp((time - passed) / LAND));
      const pointed = p === this.hovered ? focus : 0;
      const alpha = level * landed * (1 - mix) * (1 - (focus - pointed) * 0.6);
      if (alpha < 0.005) continue;
      const large = (0.5 + 0.5 * Math.min(1, level * 5)) * (1.9 - 0.9 * landed) * (1 + 0.3 * pointed);
      drawn.push({ p, x, y, depth, alpha, large, radius: this.markSize * grow * near * large });
    }
    if (lift > 0) drawn.sort((a, b) => a.depth - b.depth);
    if (view) {
      const figures = drawn.map(({ p, alpha, large, radius }) => ({
        u: p.at[0], v: p.at[1], ground: HEIGHT + this.groundAt(...p.at), lift, radius, grow: large, kind: p.type === 'kill' ? 0 : 1, alpha,
      }));
      ctx.globalAlpha = 1;
      if (figures.length) ctx.drawImage(this.model.drawFigures(view, figures), 0, 0);
    } else for (const { p, x, y, alpha, radius } of drawn) { ctx.globalAlpha = alpha; this.drawMark(p.type, x, y, radius); }
    return moving;
  }

  // Without a graphics card the map is flat, and so are its marks.
  drawMark(type, x, y, r) {
    const { ctx } = this;
    const trace = (width, color) => {
      const a = r * 0.82;
      ctx.beginPath();
      if (type === 'kill') ctx.arc(x, y, width / 2, 0, Math.PI * 2);
      else { ctx.moveTo(x - a, y - a); ctx.lineTo(x + a, y + a); ctx.moveTo(x + a, y - a); ctx.lineTo(x - a, y + a); }
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      if (type === 'kill') ctx.fill(); else ctx.stroke();
      ctx.lineCap = 'butt';
    };
    if (type === 'kill') { trace(r * 2.34, COLORS.ring); trace(r * 1.66, COLORS.kill); } else { trace(r * 1.12, COLORS.ring); trace(r * 0.6, COLORS.death); }
  }

  drawLine(p, amount, alpha) {
    const { ctx } = this;
    const [x, y] = this.view(p.at, this.lift);
    const [tx, ty] = this.view(p.foe, this.lift);
    const [fx, fy] = [x + (tx - x) * amount, y + (ty - y) * amount];
    ctx.globalAlpha = alpha * Math.min(1, amount * 2) * 0.8;
    ctx.strokeStyle = ctx.fillStyle = COLORS[p.type];
    ctx.lineWidth = 1.5 * devicePixelRatio;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(fx, fy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(fx, fy, 2.6 * devicePixelRatio, 0, Math.PI * 2);
    ctx.fill();
  }

  drawDuel(p, amount) {
    const { ctx } = this;
    const [x, y] = this.view(p.at, this.lift);
    ctx.globalAlpha = amount;
    if (p.foe) {
      const [tx, ty] = this.view(p.foe, this.lift);
      const fx = x + (tx - x) * amount;
      const fy = y + (ty - y) * amount;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(fx, fy);
      ctx.lineWidth = 1.6 * devicePixelRatio;
      ctx.strokeStyle = COLORS.text;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(fx, fy, this.markSize * 0.85, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.ring;
      ctx.fill();
      ctx.stroke();
    }
  }

  // Whether something on the map hides this part of a figure. down: 0 at the head, 1 at the foot.
  isCovered(p, down) {
    const up = this.standing;
    if (!up) return false;
    const { mask, size, tallest, wallHeight } = this.solid;
    const heightAt = (u, v) => {
      const [x, y] = [Math.floor(u * size), Math.floor(v * size)];
      if (x < 0 || y < 0 || x >= size || y >= size) return 0;
      return HEIGHT + (mask[(y * size + x) * 4 + 1] > 127 ? wallHeight * up : this.groundAt(u, v));
    };
    const place = [...p.at, HEIGHT + this.groundAt(...p.at) + this.lift * (1 - down)];
    const front = (this.markSize * this.grow) / (Math.min(this.canvas.width, this.canvas.height) * this.cam.zoom);
    return isHidden(this.cam, place, heightAt, HEIGHT + tallest * up, 1 / size, front);
  }

  point(event) {
    const box = this.canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) * devicePixelRatio;
    const y = (event.clientY - box.top) * devicePixelRatio;
    let reach = 14 * devicePixelRatio;
    // How far the pointer is from a mark, or from anywhere on its figure in 3D.
    const from = (p) => {
      const [px, py] = this.view(p.at);
      if (this.mix.to === 1 || !this.lift) return Math.hypot(px - x, py - y);
      const [hx, hy] = this.view(p.at, this.lift);
      const [dx, dy] = [px - hx, py - hy];
      const along = clamp(((x - hx) * dx + (y - hy) * dy) / (dx * dx + dy * dy || 1));
      const far = Math.hypot(hx + dx * along - x, hy + dy * along - y);
      return far < reach && this.isCovered(p, along) ? Infinity : far;
    };
    if (this.mix.to === 1) {
      const near = { kill: 0, death: 0 };
      reach = 0.045 * Math.min(this.canvas.width, this.canvas.height);
      for (const p of this.points.values()) if (p.show.to === 1 && from(p) < reach) near[p.type] += 1;
      this.onHover(near.kill + near.death ? { near, x: x / devicePixelRatio, y: y / devicePixelRatio } : null);
      return;
    }
    let best = null;
    for (const p of this.points.values()) {
      if (p.show.to !== 1) continue;
      const d = from(p);
      if (d < reach) { best = p; reach = d; }
    }
    if (best === this.hovered && this.hoverIn.to === (best ? 1 : 0)) return;
    if (!best) { this.leave(); return; }
    this.hovered = best;
    this.hoverIn.go(1, performance.now());
    const [bx, by] = this.view(best.at, this.lift);
    this.onHover({ point: best, x: bx / devicePixelRatio, y: by / devicePixelRatio });
    this.wake();
  }

  leave() {
    this.hoverIn.go(0, performance.now());
    this.onHover(null);
    this.wake();
  }

  clearHover() {
    this.hovered = null;
    this.hoverIn = new Tween(0, 160);
    this.onHover(null);
  }
}
