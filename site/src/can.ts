import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const HEIGHT = 2.7;
const RADIUS = 1;
const CRUMBS = 70;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** A tin can in a press. The less memory the app gets, the lower the press goes. */
export class Can {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(28, 1, 0.1, 60);
  private can = new Group();
  private lid = new Group();
  private press = new Group();
  private side: Mesh<CylinderGeometry, MeshStandardMaterial>;
  private rest: Float32Array;
  private print: HTMLCanvasElement;
  private texture: CanvasTexture;
  private crumbs: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  private flying = Array.from({ length: CRUMBS }, () => ({ at: new Vector3(), speed: new Vector3(), spin: Math.random() * 6 }));
  private dummy = new Object3D();
  private frame = 0;
  private before = 0;
  /** How far the press is down, and where it is going. */
  private squeeze = 0;
  private goal = 0;
  private velocity = 0;
  private burst = 0;
  private broken = false;
  private turn = 0;
  private turnGoal = 0;
  private clock = 0;
  /** Off screen: draw nothing. */
  visible = true;

  constructor(
    private canvas: HTMLCanvasElement,
    /** The part of the page where the press has to stand. */
    private stage: HTMLElement,
    private calm: boolean,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    const light = new PMREMGenerator(this.renderer);
    this.scene.environment = light.fromScene(new RoomEnvironment(), 0.03).texture;
    this.scene.environmentIntensity = 0.75;
    light.dispose();
    const sun = new DirectionalLight("#fff6e8", 2.4);
    sun.position.set(3.5, 7, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 5;
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 5, bottom: -3 });
    this.scene.add(sun);

    const steel = new MeshStandardMaterial({ color: "#c9cfd3", metalness: 1, roughness: 0.28 });
    const dark = new MeshStandardMaterial({ color: "#15191c", metalness: 0.6, roughness: 0.42 });

    this.print = document.createElement("canvas");
    this.print.width = 2048;
    this.print.height = 1024;
    this.texture = new CanvasTexture(this.print);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.side = new Mesh(new CylinderGeometry(RADIUS, RADIUS, HEIGHT, 72, 44, true), new MeshStandardMaterial({ map: this.texture, metalness: 0.35, roughness: 0.38, side: 2 }));
    // The name is a quarter of the way around the print, so turn that to the front.
    this.side.rotation.y = -Math.PI / 2;
    this.side.castShadow = true;
    this.side.receiveShadow = true;
    this.rest = new Float32Array(this.side.geometry.attributes.position!.array);

    const disc = new CylinderGeometry(RADIUS * 0.97, RADIUS * 0.97, 0.05, 64);
    const rim = new TorusGeometry(RADIUS, 0.045, 12, 72);
    for (const [part, y] of [
      [this.can, 0.02],
      [this.lid, 0],
    ] as const) {
      const plate = new Mesh(disc, steel);
      const edge = new Mesh(rim, steel);
      edge.rotation.x = Math.PI / 2;
      plate.position.y = edge.position.y = y;
      plate.castShadow = edge.castShadow = true;
      part.add(plate, edge);
    }
    this.can.add(this.side, this.lid);

    const plate = new Mesh(new CylinderGeometry(1.42, 1.42, 0.26, 72), dark);
    const rod = new Mesh(new CylinderGeometry(0.3, 0.3, 7, 40), steel);
    const collar = new Mesh(new CylinderGeometry(0.52, 0.52, 0.24, 40), dark);
    plate.position.y = 0.13;
    collar.position.y = 0.38;
    rod.position.y = 3.9;
    this.press.add(plate, collar, rod);
    const bed = new Mesh(new CylinderGeometry(1.75, 1.75, 0.22, 80), dark);
    bed.position.y = -0.14;
    plate.castShadow = true;
    bed.receiveShadow = true;
    const floor = new Mesh(new PlaneGeometry(30, 30), new ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.26;
    floor.receiveShadow = true;

    this.crumbs = new InstancedMesh(new BoxGeometry(0.16, 0.16, 0.16), new MeshStandardMaterial({ color: "#ffffff", roughness: 0.5 }), CRUMBS);
    this.crumbs.castShadow = true;
    this.crumbs.visible = false;
    this.scene.add(this.can, this.press, bed, floor, this.crumbs);

    this.resize();
    const watch = new ResizeObserver(() => this.resize());
    watch.observe(canvas);
    watch.observe(stage);
    if (!calm) {
      // It starts with the press up, so the first thing you see is the press coming down on the can.
      this.squeeze = -0.35;
      addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse") return;
        this.turnGoal = (event.clientX / innerWidth - 0.5) * 0.9;
        this.wake();
      });
    }
    this.shape();
    this.wake();
  }

  /** The name and the amount are printed on the tin, like in a shop. */
  label(name: string, amount: string, colour: string) {
    const c = this.print.getContext("2d")!;
    const { width, height } = this.print;
    c.fillStyle = colour;
    c.fillRect(0, 0, width, height);
    c.fillStyle = "#fff";
    c.fillRect(0, height * 0.66, width, height * 0.2);
    c.fillRect(0, height * 0.07, width, 10);
    c.textBaseline = "alphabetic";
    // Twice around, so one is always in front.
    for (const middle of [width * 0.25, width * 0.75]) {
      c.textAlign = "center";
      c.fillStyle = "#fff";
      let size = 250;
      c.font = `900 ${size}px "Libre Franklin Variable", sans-serif`;
      size = Math.min(size, (size * width * 0.3) / c.measureText(name).width);
      c.font = `900 ${size}px "Libre Franklin Variable", sans-serif`;
      c.fillText(name, middle, height * 0.44 + size * 0.3);
      c.fillStyle = "#0c0c0c";
      c.font = `900 118px "Libre Franklin Variable", sans-serif`;
      c.fillText(amount, middle, height * 0.8);
    }
    this.texture.needsUpdate = true;
    this.crumbs.material.color = new Color(colour).lerp(new Color("#fff"), 0.55);
    this.wake();
  }

  /** @param depth 0 for plenty of memory, 1 for the least there is. */
  set(depth: number, broken: boolean) {
    this.goal = depth;
    if (broken && !this.broken) this.explode(depth);
    if (!broken) {
      this.burst = 0;
      this.crumbs.visible = false;
    }
    this.broken = broken;
    if (this.calm) {
      this.squeeze = depth;
      this.burst = broken ? 1 : 0;
      this.shape();
    }
    this.wake();
  }

  private explode(depth: number) {
    const top = this.top(depth);
    this.flying.forEach((crumb, i) => {
      const angle = (i / CRUMBS) * Math.PI * 2 + Math.random();
      crumb.at.set(Math.cos(angle) * 0.9, top * Math.random(), Math.sin(angle) * 0.9);
      const speed = 0.5 + Math.random() * 1.5;
      crumb.speed.set(Math.cos(angle) * speed, 1.5 + Math.random() * 4, Math.sin(angle) * speed);
      // With reduced motion they are simply lying there.
      if (this.calm) crumb.at.set(Math.cos(angle) * (1.2 + Math.random() * 1.2), 0.08, Math.sin(angle) * (1.2 + Math.random()));
    });
    this.crumbs.visible = true;
  }

  private top(squeeze: number) {
    return HEIGHT * (1 - 0.7 * Math.max(0, squeeze));
  }

  /** Folds the tin the way a real one buckles: rings that push out between dents that alternate around it. */
  private shape() {
    const squeeze = Math.max(0, this.squeeze);
    const top = this.top(this.squeeze);
    const position = this.side.geometry.attributes.position!;
    const dent = smooth(Math.min(1, squeeze * 1.15));
    for (let i = 0; i < position.count; i++) {
      const x = this.rest[i * 3]!;
      const v = this.rest[i * 3 + 1]! / HEIGHT + 0.5;
      const z = this.rest[i * 3 + 2]!;
      const angle = Math.atan2(z, x);
      const fold = v * 5;
      const ring = Math.abs(Math.sin(fold * Math.PI));
      const facet = 0.5 + 0.5 * Math.cos(angle * 5 + (Math.floor(fold) % 2) * Math.PI);
      const wobble = 0.03 * Math.sin(angle * 3 + v * 9) + 0.02 * Math.sin(angle * 7 - v * 23);
      const r = 1 + dent * (0.13 - ring * (0.12 + 0.26 * facet) + wobble) * (v < 0.02 || v > 0.98 ? 0 : 1);
      const lean = dent * 0.09 * Math.sin(v * Math.PI);
      position.setXYZ(i, x * r + lean, 0.02 + v * (top - 0.04), z * r - lean * 0.6);
    }
    position.needsUpdate = true;
    this.side.geometry.computeVertexNormals();
    const pop = this.burst;
    this.lid.position.set(pop * 0.55, top + pop * 0.34, pop * 0.6);
    this.lid.rotation.set(pop * 0.5, 0, -pop * 0.22);
    this.press.position.y = Math.max(top, 0.2) + 0.05 + pop * 0.95 + (this.squeeze < 0 ? -this.squeeze * 6 : 0);
    this.crumbs.visible = this.broken && this.burst > 0;
    if (!this.crumbs.visible) return;
    this.flying.forEach((crumb, i) => {
      this.dummy.position.copy(crumb.at);
      this.dummy.rotation.set(crumb.spin, crumb.spin * 1.7, 0);
      this.dummy.updateMatrix();
      this.crumbs.setMatrixAt(i, this.dummy.matrix);
    });
    this.crumbs.instanceMatrix.needsUpdate = true;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    const { clientWidth: stageW, clientHeight: stageH, offsetLeft, offsetTop } = this.stage;
    if (!stageW || !stageH) return;
    this.canvas.style.setProperty("--roof", `${offsetTop}px`);
    this.camera.aspect = stageW / stageH;
    // The bed (3.5 wide) and the whole press travel always fit.
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const far = Math.max(4.1 / 2 / tan, 3.9 / 2 / tan / this.camera.aspect);
    this.camera.position.set(0, 1.5 + far * 0.2, far * 0.98 + 1);
    this.camera.lookAt(0, 1.32, 0);
    // The camera is aimed at the stage, and the picture goes on past its edges.
    this.camera.setViewOffset(stageW, stageH, -offsetLeft, -offsetTop, w, h);
    this.wake();
  }

  wake() {
    if (this.frame) return;
    this.before = performance.now();
    this.frame = requestAnimationFrame(this.draw);
  }

  private draw = (now: number) => {
    this.frame = 0;
    if (!this.visible) return;
    const step = Math.min(0.033, Math.max(0.001, (now - this.before) / 1000));
    this.before = now;
    let moving = false;
    if (!this.calm) {
      this.clock += step;
      const old = this.squeeze;
      // A heavy spring: it lands with one small bounce.
      this.velocity += ((this.goal - this.squeeze) * 95 - this.velocity * 15) * step;
      this.squeeze += this.velocity * step;
      if (Math.abs(this.velocity) < 0.0005 && Math.abs(this.goal - this.squeeze) < 0.0005) this.squeeze = this.goal;
      moving = this.squeeze !== old;
      if (this.broken && Math.abs(this.goal - this.squeeze) < 0.12) {
        const burst = Math.min(1, this.burst + step * 5);
        moving ||= burst !== this.burst;
        this.burst = burst;
        for (const crumb of this.flying) {
          if (crumb.speed.lengthSq() < 0.01) continue;
          moving = true;
          crumb.speed.y -= 13 * step;
          crumb.at.addScaledVector(crumb.speed, step);
          crumb.spin += crumb.speed.length() * step * 1.5;
          const ground = Math.hypot(crumb.at.x, crumb.at.z) < 1.75 ? 0.06 : -0.17;
          if (crumb.at.y < ground) {
            crumb.at.y = ground;
            crumb.speed.set(crumb.speed.x * 0.55, Math.abs(crumb.speed.y) > 1 ? -crumb.speed.y * 0.3 : 0, crumb.speed.z * 0.55);
          }
        }
      }
      if (moving) this.shape();
      this.turn += (this.turnGoal - this.turn) * Math.min(1, step * 5);
      this.can.rotation.y = this.turn + Math.sin(this.clock * 0.5) * 0.1;
    }
    this.renderer.render(this.scene, this.camera);
    if (!this.calm) this.frame = requestAnimationFrame(this.draw);
  };
}
