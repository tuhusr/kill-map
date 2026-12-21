// Draws a map's geometry with the graphics card.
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
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, PIXEL]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    this.at = Object.fromEntries(['view', 'rise', 'floorMap', 'heatMap', 'reliefMap', 'areaMap', 'area', 'heat', 'part'].map((name) => [name, gl.getUniformLocation(program, name)]));
    this.inputs = [['place', 3, 0], ['facing', 2, 12], ['kind', 1, 20]].map(([name, count, offset]) => {
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      return [at, count, offset];
    });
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
}
