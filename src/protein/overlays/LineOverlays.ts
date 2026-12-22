/**
 * LineOverlays: the lines drawn over the chain.
 *  - the spring: one thin line in the text colour from the edge of the pulled
 *    residue (which is shown in the accent colour) to a small open ring at the
 *    point under the cursor: the ring is the end the visitor is holding. The
 *    longer the line, the harder the pull, up to a limit (see pulling.ts);
 *  - guide lines (challenge): dashed lines in the muted colour between pairs of
 *    residues that touch in the folded protein but do not touch yet, with a
 *    small ring on each of the two residues so it is clear what to grab.
 * Farrel: you do not need to open this folder.
 *
 * WebGL's own lines are one device pixel wide whatever the screen, which is a
 * hair on a phone. So each line is a long thin rectangle (two triangles) that
 * the vertex shader turns to face the screen and gives a width in CSS pixels;
 * dashes are cut in the fragment shader by distance along the line in pixels.
 * A ring is a small square turned to the screen, cut round in the fragment
 * shader: page colour inside, so it shows on the ribbon as well as beside it.
 *
 * Four meshes with fixed-size buffers, rewritten in place every frame.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, Mesh, NormalBlending, SRGBColorSpace, ShaderMaterial, Vector2 } from 'three';
import type { WebGLRenderer } from 'three';
import { MAX_GUIDES } from '../contracts';
import type { GuideList, LoadedModel, Overlays, PullState, StageFrame, StageTheme } from '../contracts';

/** Line widths, CSS pixels. */
const SPRING_WIDTH = 1.75;
const GUIDE_WIDTH = 1.75;
/** The ring at the spring's free end and the rings at a guide line's two residues: outer radius and line width, CSS pixels. */
const HANDLE_RADIUS = 6;
const HANDLE_STROKE = 1.75;
const GUIDE_END_RADIUS = 4;
const GUIDE_END_STROKE = 1.5;
/** The spring starts this far outside the ribbon's edge at the pulled residue, Å. */
const SPRING_CLEAR = 0.35;
/** Guide lines: length of a dash and of the space after it, CSS pixels. */
const GUIDE_DASH = 5;
const GUIDE_SPACE = 4;
const GUIDE_OPACITY = 0.85;

const LINE_VERTEX = /* glsl */ `
uniform vec2 resolution;
uniform float width;
attribute vec3 other;
attribute float side;
attribute float along;
varying float vAlong;
void main() {
  vec4 here = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 there = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
  vec2 a = here.xy / max(here.w, 1e-6) * resolution * 0.5;
  vec2 b = there.xy / max(there.w, 1e-6) * resolution * 0.5;
  vec2 dir = b - a;
  float len = length(dir);
  dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
  // 'side' already has its sign turned for the far end, where 'dir' points back.
  vec2 offset = vec2(-dir.y, dir.x) * side * width * 0.5;
  here.xy += offset / (resolution * 0.5) * here.w;
  vAlong = along * len;
  gl_Position = here;
}`;

const LINE_FRAGMENT = /* glsl */ `
uniform vec3 colour;
uniform float opacity;
uniform float dash;
uniform float space;
varying float vAlong;
void main() {
  if (dash > 0.0 && mod(vAlong, dash + space) > dash) discard;
  gl_FragColor = vec4(colour, opacity);
  #include <colorspace_fragment>
}`;

interface LineUniforms {
  [uniform: string]: { value: unknown };
  resolution: { value: Vector2 };
  width: { value: number };
  colour: { value: Color };
  opacity: { value: number };
  dash: { value: number };
  space: { value: number };
}

/** A fixed number of screen-facing line segments whose end points are rewritten in place. */
class LineSet {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly uniforms: LineUniforms;
  private readonly positions: Float32Array;
  private readonly others: Float32Array;
  private readonly positionAttribute: BufferAttribute;
  private readonly otherAttribute: BufferAttribute;
  private readonly geometry = new BufferGeometry();
  private readonly material: ShaderMaterial;

  constructor(
    capacity: number,
    private readonly cssWidth: number,
    private readonly cssDash: number,
    private readonly cssSpace: number,
    opacity: number,
    depthTest: boolean,
  ) {
    this.positions = new Float32Array(12 * capacity);
    this.others = new Float32Array(12 * capacity);
    const side = new Float32Array(4 * capacity);
    const along = new Float32Array(4 * capacity);
    const index = new Uint16Array(6 * capacity);
    for (let s = 0; s < capacity; s++) {
      // Vertices 0, 1 sit at the first end point, 2, 3 at the second.
      side.set([1, -1, -1, 1], 4 * s);
      along.set([0, 0, 1, 1], 4 * s);
      const v = 4 * s;
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], 6 * s);
    }
    this.positionAttribute = new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage);
    this.otherAttribute = new BufferAttribute(this.others, 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.positionAttribute);
    this.geometry.setAttribute('other', this.otherAttribute);
    this.geometry.setAttribute('side', new BufferAttribute(side, 1));
    this.geometry.setAttribute('along', new BufferAttribute(along, 1));
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.uniforms = {
      resolution: { value: new Vector2(1, 1) },
      width: { value: cssWidth },
      colour: { value: new Color() },
      opacity: { value: opacity },
      dash: { value: cssDash },
      space: { value: cssSpace },
    };
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: LINE_VERTEX,
      fragmentShader: LINE_FRAGMENT,
      transparent: true,
      blending: NormalBlending,
      side: DoubleSide,
      depthTest,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = this.beforeRender;
  }

  /** Pixel sizes follow the canvas: worked out just before drawing. */
  private readonly beforeRender = (renderer: WebGLRenderer): void => {
    const u = this.uniforms;
    renderer.getDrawingBufferSize(u.resolution.value);
    const ratio = renderer.getPixelRatio();
    u.width.value = this.cssWidth * ratio;
    u.dash.value = this.cssDash * ratio;
    u.space.value = this.cssSpace * ratio;
  };

  /** Write segment `s`: from the point (ax, ay, az) to the point (bx, by, bz). */
  set(s: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const p = this.positions;
    const o = this.others;
    const base = 12 * s;
    for (let v = 0; v < 2; v++) {
      const k = base + 3 * v;
      p[k] = ax;
      p[k + 1] = ay;
      p[k + 2] = az;
      o[k] = bx;
      o[k + 1] = by;
      o[k + 2] = bz;
    }
    for (let v = 2; v < 4; v++) {
      const k = base + 3 * v;
      p[k] = bx;
      p[k + 1] = by;
      p[k + 2] = bz;
      o[k] = ax;
      o[k + 1] = ay;
      o[k + 2] = az;
    }
  }

  /** Show the first `count` segments (0 hides the set). */
  show(count: number): void {
    this.mesh.visible = count > 0;
    if (count <= 0) return;
    this.geometry.setDrawRange(0, 6 * count);
    this.positionAttribute.needsUpdate = true;
    this.otherAttribute.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

const RING_VERTEX = /* glsl */ `
uniform vec2 resolution;
uniform float radius;
attribute vec2 corner;
varying vec2 vOffset;
void main() {
  vec4 centre = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // One pixel more than the ring, for its soft edge.
  vOffset = corner * (radius + 1.0);
  centre.xy += vOffset / (resolution * 0.5) * centre.w;
  gl_Position = centre;
}`;

const RING_FRAGMENT = /* glsl */ `
uniform vec3 colour;
uniform vec3 inside;
uniform float radius;
uniform float stroke;
varying vec2 vOffset;
void main() {
  float d = length(vOffset);
  float outer = 1.0 - smoothstep(radius - 0.75, radius + 0.75, d);
  if (outer <= 0.0) discard;
  float line = smoothstep(radius - stroke - 0.75, radius - stroke + 0.75, d);
  gl_FragColor = vec4(mix(inside, colour, line), outer);
  #include <colorspace_fragment>
}`;

interface RingUniforms {
  [uniform: string]: { value: unknown };
  resolution: { value: Vector2 };
  radius: { value: number };
  stroke: { value: number };
  colour: { value: Color };
  inside: { value: Color };
}

/** A fixed number of small rings that face the screen, with a size in CSS pixels; their centres are rewritten in place. */
class RingSet {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly uniforms: RingUniforms;
  private readonly positions: Float32Array;
  private readonly positionAttribute: BufferAttribute;
  private readonly geometry = new BufferGeometry();
  private readonly material: ShaderMaterial;

  constructor(
    capacity: number,
    private readonly cssRadius: number,
    private readonly cssStroke: number,
  ) {
    this.positions = new Float32Array(12 * capacity);
    const corner = new Float32Array(8 * capacity);
    const index = new Uint16Array(6 * capacity);
    for (let s = 0; s < capacity; s++) {
      corner.set([-1, -1, 1, -1, -1, 1, 1, 1], 8 * s);
      const v = 4 * s;
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], 6 * s);
    }
    this.positionAttribute = new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.positionAttribute);
    this.geometry.setAttribute('corner', new BufferAttribute(corner, 2));
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.uniforms = {
      resolution: { value: new Vector2(1, 1) },
      radius: { value: cssRadius },
      stroke: { value: cssStroke },
      colour: { value: new Color() },
      inside: { value: new Color() },
    };
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
      transparent: true,
      blending: NormalBlending,
      side: DoubleSide,
      // Always in full view: a ring marks something to take hold of.
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = this.beforeRender;
  }

  private readonly beforeRender = (renderer: WebGLRenderer): void => {
    const u = this.uniforms;
    renderer.getDrawingBufferSize(u.resolution.value);
    const ratio = renderer.getPixelRatio();
    u.radius.value = this.cssRadius * ratio;
    u.stroke.value = this.cssStroke * ratio;
  };

  /** Put ring `s` at the point (x, y, z). */
  set(s: number, x: number, y: number, z: number): void {
    const p = this.positions;
    for (let k = 12 * s; k < 12 * s + 12; k += 3) {
      p[k] = x;
      p[k + 1] = y;
      p[k + 2] = z;
    }
  }

  /** Show the first `count` rings (0 hides the set). */
  show(count: number): void {
    this.mesh.visible = count > 0;
    if (count <= 0) return;
    this.geometry.setDrawRange(0, 6 * count);
    this.positionAttribute.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class LineOverlays implements Overlays {
  readonly object = new Group();
  // The spring is always in full view: it is what the visitor is holding.
  private readonly spring = new LineSet(1, SPRING_WIDTH, 0, 0, 1, false);
  private readonly handle = new RingSet(1, HANDLE_RADIUS, HANDLE_STROKE);
  // Guide lines pass behind the chain where the chain is in front of them; the rings at their ends do not.
  private readonly guides = new LineSet(MAX_GUIDES, GUIDE_WIDTH, GUIDE_DASH, GUIDE_SPACE, GUIDE_OPACITY, true);
  private readonly guideEnds = new RingSet(2 * MAX_GUIDES, GUIDE_END_RADIUS, GUIDE_END_STROKE);
  private contacts: Uint16Array = new Uint16Array(0);
  private nContacts = 0;

  constructor(theme: StageTheme) {
    this.guides.mesh.renderOrder = 1;
    this.guideEnds.mesh.renderOrder = 2;
    this.spring.mesh.renderOrder = 3;
    this.handle.mesh.renderOrder = 4;
    this.object.add(this.guides.mesh, this.guideEnds.mesh, this.spring.mesh, this.handle.mesh);
    this.setTheme(theme);
  }

  setTheme(theme: StageTheme): void {
    this.spring.uniforms.colour.value.setRGB(theme.text[0], theme.text[1], theme.text[2], SRGBColorSpace);
    this.handle.uniforms.colour.value.setRGB(theme.text[0], theme.text[1], theme.text[2], SRGBColorSpace);
    this.handle.uniforms.inside.value.setRGB(theme.bg[0], theme.bg[1], theme.bg[2], SRGBColorSpace);
    this.guides.uniforms.colour.value.setRGB(theme.muted[0], theme.muted[1], theme.muted[2], SRGBColorSpace);
    this.guideEnds.uniforms.colour.value.setRGB(theme.muted[0], theme.muted[1], theme.muted[2], SRGBColorSpace);
    this.guideEnds.uniforms.inside.value.setRGB(theme.bg[0], theme.bg[1], theme.bg[2], SRGBColorSpace);
  }

  setModel(model: LoadedModel): void {
    this.contacts = model.contacts;
    this.nContacts = model.nContacts;
    this.spring.show(0);
    this.handle.show(0);
    this.guides.show(0);
    this.guideEnds.show(0);
  }

  update(frame: StageFrame, pull: Readonly<PullState>, guides: Readonly<GuideList>): void {
    const n = frame.n;
    // Where the ribbon is drawn (a strand's centre line is not on its beads); the beads until it has been drawn.
    const known = n > 0 && frame.drawn.length >= 3 * n && frame.halfWidth.length >= n && frame.halfWidth[0] > 0;
    const p = known ? frame.drawn : frame.positions;
    if (pull.index >= 0 && pull.index < n) {
      const i = 3 * pull.index;
      // To where the hand is. (The spring's free end in the simulation, pull.target, is on this line, nearer the residue.)
      const tx = pull.pointer[0];
      const ty = pull.pointer[1];
      const tz = pull.pointer[2];
      const dx = tx - p[i];
      const dy = ty - p[i + 1];
      const dz = tz - p[i + 2];
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      // From the edge of the highlighted residue, not from inside it.
      const clear = (known ? frame.halfWidth[pull.index] : 0) + SPRING_CLEAR;
      if (length > clear) {
        const k = clear / length;
        this.spring.set(0, p[i] + dx * k, p[i + 1] + dy * k, p[i + 2] + dz * k, tx, ty, tz);
        this.spring.show(1);
      } else {
        this.spring.show(0);
      }
      this.handle.set(0, tx, ty, tz);
      this.handle.show(1);
    } else {
      this.spring.show(0);
      this.handle.show(0);
    }

    let lines = 0;
    const count = guides.count < MAX_GUIDES ? guides.count : MAX_GUIDES;
    for (let k = 0; k < count; k++) {
      const contact = guides.contacts[k];
      if (contact >= this.nContacts) continue;
      const a = 3 * this.contacts[2 * contact];
      const b = 3 * this.contacts[2 * contact + 1];
      this.guides.set(lines, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2]);
      this.guideEnds.set(2 * lines, p[a], p[a + 1], p[a + 2]);
      this.guideEnds.set(2 * lines + 1, p[b], p[b + 1], p[b + 2]);
      lines++;
    }
    this.guides.show(lines);
    this.guideEnds.show(2 * lines);
  }

  dispose(): void {
    this.spring.dispose();
    this.handle.dispose();
    this.guides.dispose();
    this.guideEnds.dispose();
  }
}
