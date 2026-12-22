/**
 * CartoonRibbon: the chain as it is drawn. A smooth ribbon through the Cα
 * positions: wide tape for helices, flat arrows for strands, thin tube for
 * loops; the helix / strand shape fades in as the fold forms.
 * Farrel: you do not need to open this folder.
 *
 * The arithmetic is in ribbonShape.ts (no Three.js there). This file hands its
 * arrays to Three.js and chooses the colours:
 *   open chain   --muted
 *   loops        --muted, a little towards --bg (they step back)
 *   helices      --text, a little towards --bg
 *   strands      --text, further towards --bg
 *   hovered or pulled residue   --accent
 * Matte surface, lit by the stage's lights. On a light page the chain is dark
 * ink, and darkening ink that is already dark shows no shape, so there the
 * side that faces the light is lifted a little towards the page colour
 * instead (SHEEN). On a dark page this does nothing. A thin see-through gap is cut
 * round every piece (a second copy of the same mesh, GAP_PIXELS larger all
 * round, drawn inside out: it erases what is behind it), so a part passing in front of
 * another stays readable in both themes without any outline colour.
 *
 * When the view is far out (a stretched open chain fills the canvas) the string
 * would be thinner than a pixel, so the whole surface is thickened just enough
 * to keep it MIN_RADIUS_PIXELS thick on screen. Close up this does nothing.
 *
 * Buffers are made in setModel() and rewritten in place; update() allocates nothing.
 */
import { BackSide, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Mesh, MeshLambertMaterial, NoBlending, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Camera, WebGLRenderer } from 'three';
import type { LoadedModel, Rgb, Ribbon, StageFrame, StageTheme } from '../contracts';
import { srgbToLinear } from '../theme';
import { RibbonShape, SIZES } from './ribbonShape';

/** Width of the gap cut round the ribbon, in CSS pixels. */
const GAP_PIXELS = 1.6;
/** The open string is never drawn thinner than this radius, in CSS pixels. */
const MIN_RADIUS_PIXELS = 1.6;
/** How far each tone is moved from its base colour towards the background (0 = not at all). */
const LOOP_TOWARDS_BG = 0.2;
const HELIX_TOWARDS_BG = 0.15;
const STRAND_TOWARDS_BG = 0.38;
/**
 * Light pages only: how far the side facing the light is lifted towards the page colour (in linear light,
 * so 0.1 is clearly visible), and where that light is, seen from the camera (x right, y up, z towards the eye).
 */
const SHEEN = 0.085;
const SHEEN_FROM: readonly [number, number, number] = [-0.5, 0.65, 0.57];

/**
 * The larger copy also sits this far further from the eye (Å, plus so many gap-widths), so that no sliver
 * of it can show on the piece it belongs to where the ribbon twists sharply.
 */
const GAP_BEHIND = 0.5;
const GAP_BEHIND_WIDTHS = 2.5;

const GAP_VERTEX = /* glsl */ `
uniform float grow;
uniform float behind;
void main() {
  vec4 eye = modelViewMatrix * vec4(position + normal * grow, 1.0);
  // Straight away from the eye: the point stays where it is on screen.
  eye.xyz += normalize(eye.xyz) * behind;
  gl_Position = projectionMatrix * eye;
}`;
const GAP_FRAGMENT = /* glsl */ `
void main() {
  gl_FragColor = vec4(0.0);
}`;

/** After the ordinary lighting: on a page lighter than the ink, lift the lit side towards the page. */
const SHEEN_FRAGMENT = /* glsl */ `
{
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  float lighterPage = smoothstep(0.0, 0.2, dot(paper, LUMA) - dot(diffuseColor.rgb, LUMA));
  float facing = clamp(0.5 + 0.5 * dot(normal, sheenFrom), 0.0, 1.0);
  outgoingLight = mix(outgoingLight, paper, ${SHEEN.toFixed(3)} * lighterPage * facing * facing * facing);
}`;

/** Mix two sRGB colours channel by channel and write the result in linear light. */
function mixInto(out: Float32Array, a: Rgb, b: Rgb, t: number): void {
  for (let k = 0; k < 3; k++) out[k] = srgbToLinear(a[k] + (b[k] - a[k]) * t);
}

export class CartoonRibbon implements Ribbon {
  readonly object = new Group();
  /** The numbers behind the mesh (read by tests and the developer page). */
  readonly shape = new RibbonShape();
  private readonly material = new MeshLambertMaterial({ vertexColors: true });
  /** Å added along the normal so the string is never thinner than MIN_RADIUS_PIXELS (0 close up). */
  private readonly thicken = { value: 0 };
  /** The same plus the width of the gap, for the larger copy. */
  private readonly grow = { value: 0 };
  private readonly behind = { value: 0 };
  /** The page colour in linear light, and the direction the sheen's light comes from. */
  private readonly paper = { value: new Vector3(1, 1, 1) };
  private readonly sheenFrom = { value: new Vector3(SHEEN_FROM[0], SHEEN_FROM[1], SHEEN_FROM[2]).normalize() };
  private readonly gapMaterial = new ShaderMaterial({
    uniforms: { grow: this.grow, behind: this.behind },
    vertexShader: GAP_VERTEX,
    fragmentShader: GAP_FRAGMENT,
    side: BackSide,
    blending: NoBlending,
    fog: false,
  });
  private geometry = new BufferGeometry();
  private readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly gapMesh: Mesh<BufferGeometry, ShaderMaterial>;
  private positionAttribute: BufferAttribute | null = null;
  private normalAttribute: BufferAttribute | null = null;
  private colourAttribute: BufferAttribute | null = null;
  private readonly viewport = new Vector2();
  // Palette in linear light.
  private readonly open = new Float32Array(3);
  private readonly loop = new Float32Array(3);
  private readonly helix = new Float32Array(3);
  private readonly strand = new Float32Array(3);
  private readonly accent = new Float32Array(3);

  get halfWidth(): Float32Array {
    return this.shape.drawnHalfWidth;
  }

  get drawn(): Float32Array {
    return this.shape.drawnCentre;
  }

  constructor(theme: StageTheme) {
    this.mesh = new Mesh(this.geometry, this.material);
    this.gapMesh = new Mesh(this.geometry, this.gapMaterial);
    // The shape changes every frame; computing a bounding sphere each time would cost more than drawing it.
    this.mesh.frustumCulled = false;
    this.gapMesh.frustumCulled = false;
    this.mesh.visible = false;
    this.gapMesh.visible = false;
    this.material.onBeforeCompile = (shader): void => {
      shader.uniforms.thicken = this.thicken;
      shader.uniforms.paper = this.paper;
      shader.uniforms.sheenFrom = this.sheenFrom;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float thicken;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += objectNormal * thicken;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 paper;\nuniform vec3 sheenFrom;')
        .replace('#include <opaque_fragment>', `${SHEEN_FRAGMENT}\n#include <opaque_fragment>`);
    };
    this.mesh.onBeforeRender = this.beforeRender;
    this.gapMesh.onBeforeRender = this.beforeRender;
    this.object.add(this.mesh, this.gapMesh);
    this.setTheme(theme);
  }

  /** Sizes that are fixed in pixels: worked out from the canvas and the camera just before drawing. */
  private readonly beforeRender = (renderer: WebGLRenderer, _scene: unknown, camera: Camera): void => {
    const height = Math.max(renderer.getSize(this.viewport).y, 1);
    // Pixels per Å at the middle of the scene (the camera looks at the origin, where the chain is kept).
    const distance = camera.position.length();
    const pixelsPerAngstrom = (0.5 * height * camera.projectionMatrix.elements[5]) / Math.max(distance, 1e-3);
    if (!(pixelsPerAngstrom > 0) || !Number.isFinite(pixelsPerAngstrom)) return;
    const wanted = MIN_RADIUS_PIXELS / pixelsPerAngstrom - SIZES.open;
    this.thicken.value = wanted > 0 ? wanted : 0;
    const gap = GAP_PIXELS / pixelsPerAngstrom;
    this.grow.value = this.thicken.value + gap;
    this.behind.value = GAP_BEHIND + GAP_BEHIND_WIDTHS * gap;
  };

  setTheme(theme: StageTheme): void {
    mixInto(this.open, theme.muted, theme.bg, 0);
    mixInto(this.loop, theme.muted, theme.bg, LOOP_TOWARDS_BG);
    mixInto(this.helix, theme.text, theme.bg, HELIX_TOWARDS_BG);
    mixInto(this.strand, theme.text, theme.bg, STRAND_TOWARDS_BG);
    mixInto(this.accent, theme.accent, theme.bg, 0);
    this.paper.value.set(srgbToLinear(theme.bg[0]), srgbToLinear(theme.bg[1]), srgbToLinear(theme.bg[2]));
    this.shape.setPalette(this.open, this.loop, this.helix, this.strand, this.accent);
  }

  setModel(model: LoadedModel): void {
    const shape = this.shape;
    shape.setModel(model.n, model.ss);
    this.geometry.dispose();
    const geometry = new BufferGeometry();
    this.positionAttribute = new BufferAttribute(shape.positions, 3).setUsage(DynamicDrawUsage);
    this.normalAttribute = new BufferAttribute(shape.normals, 3).setUsage(DynamicDrawUsage);
    this.colourAttribute = new BufferAttribute(shape.colours, 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', this.positionAttribute);
    geometry.setAttribute('normal', this.normalAttribute);
    geometry.setAttribute('color', this.colourAttribute);
    geometry.setIndex(new BufferAttribute(shape.index, 1));
    this.geometry = geometry;
    this.mesh.geometry = geometry;
    this.gapMesh.geometry = geometry;
    // Nothing to show until the first frame has been written.
    this.mesh.visible = false;
    this.gapMesh.visible = false;
  }

  update(frame: StageFrame): void {
    if (!this.positionAttribute || !this.normalAttribute || !this.colourAttribute) return;
    if (!this.shape.update(frame)) return;
    this.positionAttribute.needsUpdate = true;
    this.normalAttribute.needsUpdate = true;
    this.colourAttribute.needsUpdate = true;
    this.mesh.visible = true;
    this.gapMesh.visible = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.gapMaterial.dispose();
  }
}
