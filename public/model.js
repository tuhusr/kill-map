// Draws a map's geometry with the graphics card.
import { FAR, LENS, NEAR } from './camera.js';
import { HEIGHT } from './relief.js';

const VERTEX = `
attribute vec3 place; attribute vec2 facing; attribute float kind;
uniform mat4 view; uniform float rise;
varying vec2 spot; varying vec2 side; varying float sort; varying float level;
void main() {
  float up = max(0.0, place.z - ${HEIGHT}) * rise;
  gl_Position = view * vec4(place.xy, min(place.z, ${HEIGHT}) + up, 1.0);
  spot = place.xy; side = facing; sort = kind; level = place.z;
}`;
// part 0: sides, 1: the floor, 2: raised areas, 3: tops of objects, 4: tops of walls.
const PIXEL = `
precision highp float;
uniform sampler2D floorMap; uniform sampler2D heatMap; uniform sampler2D reliefMap;
uniform sampler2D areaMap; uniform float area;
uniform float heat; uniform float part; uniform float rise;
varying vec2 spot; varying vec2 side; varying float sort; varying float level;
vec4 warmed(vec4 ground) {
  vec4 warm = texture2D(heatMap, spot) * heat;
  return ground * (1.0 - warm.a) + warm * step(0.01, ground.a);
}
// The picked area is lit up and outlined; the rest of the floor steps back.
vec3 lit(vec4 color) {
  float cover = texture2D(areaMap, spot).r;
  float inside = smoothstep(0.44, 0.56, cover);
  float edge = inside * (1.0 - smoothstep(0.66, 0.84, cover));
  vec3 quiet = color.rgb * (1.0 - 0.35 * area * (1.0 - inside));
  // The gold of --area.
  return mix(quiet, vec3(0.914, 0.733, 0.29) * color.a, area * max(inside * 0.4, edge * 0.95));
}
void main() {
  vec3 relief = texture2D(reliefMap, spot).rgb;
  float shade = 1.0 - 0.42 * relief.b * rise;
  if (part < 0.5) {
    float light = 0.5 + 0.5 * dot(normalize(side), normalize(vec2(-0.55, 0.83)));
    vec3 dark = vec3(0.075, 0.102, 0.137);
    vec3 bright = vec3(0.205, 0.262, 0.33);
    if (sort > 2.5) { dark = vec3(0.115, 0.15, 0.195); bright = vec3(0.25, 0.31, 0.385); }
    else if (sort > 1.5) { dark = vec3(0.2, 0.235, 0.275); bright = vec3(0.4, 0.45, 0.505); }
    else if (sort > 0.5) { dark = vec3(0.13, 0.165, 0.21); bright = vec3(0.265, 0.325, 0.395); }
    float foot = sort < 0.5 ? 0.62 + 0.38 * level / ${HEIGHT} : 0.86 + 0.14 * smoothstep(0.0, 0.012, level - ${HEIGHT});
    gl_FragColor = vec4(mix(dark, bright, light) * foot, 1.0);
  } else if (part < 1.5) {
    gl_FragColor = warmed(texture2D(floorMap, spot));
    if (gl_FragColor.a < 0.02) discard;
    gl_FragColor.rgb = lit(gl_FragColor) * shade;
  } else if (part < 2.5) {
    if (relief.r < 0.5) discard;
    vec4 ground = texture2D(floorMap, spot);
    gl_FragColor = warmed(vec4(ground.rgb * (1.0 + 0.16 * rise), max(ground.a, 0.9)));
    gl_FragColor.rgb = lit(gl_FragColor) * shade;
  } else if (part < 3.5) {
    vec4 ground = texture2D(floorMap, spot);
    gl_FragColor = warmed(vec4(mix(ground.rgb, vec3(0.45, 0.5, 0.555), 0.8 * rise), 1.0));
    gl_FragColor.rgb = lit(gl_FragColor);
  } else {
    if (relief.g < 0.5) discard;
    gl_FragColor = vec4(0.36, 0.425, 0.5, 1.0);
  }
}`;
const STRIDE = 6;

// The marks. In 3D each is a small figure standing on the map: the mark is its head, above a pill for a body.
// Every one is a flat piece facing the viewer whose shape is worked out per pixel, so it is sharp at any size.
const f = (n) => n.toFixed(6);
const FIGURE_VERTEX = `
precision highp float;
attribute vec4 place; attribute vec2 corner; attribute vec4 look;
uniform mat4 view; uniform vec2 screen;
varying vec2 at; varying float radius; varying float tall; varying float kind; varying float alpha;
float deep(float w) { return ${f((FAR + NEAR) / (FAR - NEAR))} - ${f((2 * FAR * NEAR) / (FAR - NEAR))} / w; }
void main() {
  vec4 foot = view * vec4(place.xyz, 1.0);
  vec4 head = view * vec4(place.xy, place.z + place.w, 1.0);
  vec2 low = foot.xy / foot.w * screen * 0.5;
  vec2 high = head.xy / head.w * screen * 0.5;
  tall = distance(low, high);
  vec2 up = tall > 0.01 ? (high - low) / tall : vec2(0.0, 1.0);
  radius = max(look.x, 0.165 * tall * look.y);
  float room = radius * 1.7 + 2.0;
  at = vec2(corner.x * room, corner.y > 0.0 ? room : -max(tall + 2.0, room));
  // A round body reaches towards the viewer by its own radius.
  float front = radius / min(screen.x, screen.y) / ${f(LENS)};
  float far = deep(foot.w * (1.0 - front));
  float near = deep(head.w * (1.0 - front));
  float depth = corner.y > 0.0 ? near + (near - far) * min(1.0, room / max(tall, 1.0)) : far;
  gl_Position = vec4((high + up * at.y + vec2(up.y, -up.x) * at.x) / (screen * 0.5), depth, 1.0);
  if (min(foot.w, head.w) < 0.08) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  kind = look.z; alpha = look.w;
}`;
const FIGURE_PIXEL = `
precision highp float;
varying vec2 at; varying float radius; varying float tall; varying float kind; varying float alpha;
vec4 over(vec4 under, vec3 color, float distance) {
  float cover = clamp(0.5 - distance, 0.0, 1.0);
  return vec4(color, 1.0) * cover + under * (1.0 - cover);
}
void main() {
  // --kill, --death and --ground.
  vec3 color = kind < 0.5 ? vec3(0.122, 0.639, 0.71) : vec3(0.898, 0.325, 0.239);
  vec3 ring = vec3(0.086, 0.118, 0.157);
  vec4 result = vec4(0.0);
  float top = radius * 1.25;
  float body = tall - top;
  if (body > 0.0) {
    float wide = min(radius * 1.2, body * 0.5);
    float line = wide * 0.27;
    float d = length(vec2(at.x, at.y - clamp(at.y, wide - tall, -top - wide))) - wide;
    // The far side from the light is a little darker, like the objects on the map.
    vec3 round = color * (1.0 - 0.24 * smoothstep(-0.1, 1.0, at.x / wide));
    result = over(over(result, ring, d), round, d + line);
  }
  if (kind < 0.5) {
    float d = length(at);
    result = over(over(result, ring, d - radius * 1.17), color, d - radius * 0.83);
  } else {
    vec2 arm = abs(vec2(at.x + at.y, at.x - at.y)) * 0.70711;
    if (arm.x < arm.y) arm = arm.yx;
    float d = length(vec2(max(0.0, arm.x - radius * 1.16), arm.y));
    result = over(over(result, ring, d - radius * 0.56), color, d - radius * 0.3);
  }
  gl_FragColor = result * alpha;
}`;
const FIGURE_STRIDE = 10;
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];

function link(gl, vertex, pixel) {
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, pixel]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return program;
}

function readInputs(gl, program, inputs) {
  return inputs.map(([name, count, offset]) => {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    return [at, count, offset];
  });
}

export class Model {
  // Returns null when the browser has no graphics support; the flat map still works then.
  static create() {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
      return gl ? new Model(canvas, gl) : null;
    } catch (error) { console.warn(error); return null; }
  }

  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    this.solids = new Map();
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.setUp(); this.lost = false; });
    this.setUp();
  }

  setUp() {
    const { gl } = this;
    this.figures = link(gl, FIGURE_VERTEX, FIGURE_PIXEL);
    this.figureAt = Object.fromEntries(['view', 'screen'].map((name) => [name, gl.getUniformLocation(this.figures, name)]));
    this.figureInputs = readInputs(gl, this.figures, [['place', 4, 0], ['corner', 2, 16], ['look', 4, 24]]);
    this.figureBuffer = gl.createBuffer();
    const program = link(gl, VERTEX, PIXEL);
    this.program = program;
    gl.useProgram(program);
    this.at = Object.fromEntries(['view', 'rise', 'floorMap', 'heatMap', 'reliefMap', 'areaMap', 'area', 'heat', 'part'].map((name) => [name, gl.getUniformLocation(program, name)]));
    this.inputs = readInputs(gl, program, [['place', 3, 0], ['facing', 2, 12], ['kind', 1, 20]]);
    ['floorMap', 'heatMap', 'reliefMap', 'areaMap'].forEach((name, unit) => {
      gl.uniform1i(this.at[name], unit);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const smaller = unit === 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR;
      for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, smaller]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    });
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const sheet = (z) => [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]].flatMap(([u, v]) => [u, v, z, 0, 0, 0]);
    this.sheet = sheet;
    this.buffers = Object.fromEntries(['floor', 'walls', 'sides', 'tops', 'slopes'].map((name) => [name, { buffer: gl.createBuffer(), count: 0 }]));
    this.fill('floor', new Float32Array(sheet(HEIGHT)));
    this.floor = this.solid = this.heatStamp = this.areaStamp = null;
  }

  fill(name, data) {
    const { gl } = this;
    const target = this.buffers[name];
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    target.count = data.length / STRIDE;
  }

  // Asks for a map's geometry once; it arrives later, on its own.
  prepare(floor, pixels, metre) {
    if (!this.solids.has(floor)) {
      this.solids.set(floor, new Promise((resolve, reject) => {
        this.worker ??= new Worker(new URL('./relief-worker.js', import.meta.url), { type: 'module' });
        this.waiting ??= new Map();
        this.worker.onmessage = ({ data }) => { this.waiting.get(data.id)?.[0](data); this.waiting.delete(data.id); };
        this.worker.onerror = (error) => { for (const [, fail] of this.waiting.values()) fail(error); this.waiting.clear(); };
        const id = this.solids.size + 1;
        const { data, width } = pixels();
        this.waiting.set(id, [resolve, reject]);
        this.worker.postMessage({ id, pixels: data.buffer, size: width, metre }, [data.buffer]);
      }));
    }
    return this.solids.get(floor);
  }

  draw({ width, height, view, floor, solid, rise, heat, heatCanvas, heatStamp, area, areaCanvas, areaStamp }) {
    const { gl, canvas } = this;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    if (this.floor !== floor) {
      this.floor = floor;
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, floor);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    if (solid && this.solid !== solid) {
      this.solid = solid;
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.activeTexture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, solid.size, solid.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, solid.mask);
      for (const name of ['sides', 'tops', 'slopes']) this.fill(name, solid[name]);
      this.fill('walls', new Float32Array(this.sheet(HEIGHT + solid.wallHeight)));
    }
    if (heat > 0 && this.heatStamp !== heatStamp) {
      this.heatStamp = heatStamp;
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, heatCanvas);
    }
    if (area > 0 && this.areaStamp !== areaStamp) {
      this.areaStamp = areaStamp;
      gl.activeTexture(gl.TEXTURE3);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, areaCanvas);
    }
    gl.useProgram(this.program);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.at.view, false, view);
    gl.uniform1f(this.at.heat, heat);
    gl.uniform1f(this.at.area, area);
    gl.uniform1f(this.at.rise, solid ? rise : 0);
    const part = (number, name) => {
      const { buffer, count } = this.buffers[name];
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (const [at, size, offset] of this.inputs) gl.vertexAttribPointer(at, size, gl.FLOAT, false, STRIDE * 4, offset);
      gl.uniform1f(this.at.part, number);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };
    // Nothing solid shows from straight above, so the flat map is exactly the minimap.
    const standing = solid && rise > 0.004;
    if (standing) part(0, 'sides');
    part(1, 'floor');
    if (standing) { part(2, 'slopes'); part(3, 'tops'); part(4, 'walls'); }
    return canvas;
  }

  // Call right after draw(): the map just drawn hides whatever stands behind it.
  // figures: [{ u, v, ground, lift, radius, grow, kind, alpha }] from far to near.
  drawFigures(view, figures) {
    const { gl, canvas } = this;
    const data = new Float32Array(figures.length * 6 * FIGURE_STRIDE);
    let n = 0;
    for (const { u, v, ground, lift, radius, grow, kind, alpha } of figures) {
      for (const [x, y] of CORNERS) {
        for (const value of [u, v, ground, lift, x, y, radius, grow, kind, alpha]) { data[n] = value; n += 1; }
      }
    }
    gl.useProgram(this.figures);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.figureBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    for (const [at, size, offset] of this.figureInputs) gl.vertexAttribPointer(at, size, gl.FLOAT, false, FIGURE_STRIDE * 4, offset);
    gl.uniformMatrix4fv(this.figureAt.view, false, view);
    gl.uniform2f(this.figureAt.screen, canvas.width, canvas.height);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, figures.length * 6);
    gl.depthMask(true);
    return canvas;
  }
}
