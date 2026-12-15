import * as THREE from 'three';

/** Angled follow camera with aim lead, arena-size zoom and trauma-based shake. */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private readonly focus = new THREE.Vector3();
  private dist = 32;
  private trauma = 0;
  private readonly tiltDeg = 46;
  private time = 0;
  /** Debug/cinematic zoom multiplier (1 = gameplay framing). */
  zoom = 1;
  /** Slow cinematic orbit around the focus (shop / results backdrop). */
  orbit = false;
  private azimuth = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(36, aspect, 0.5, 400);
    this.place();
  }

  get focusX(): number {
    return this.focus.x;
  }

  get focusZ(): number {
    return this.focus.z;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Jump instantly (new round). */
  snap(x: number, z: number, groundRadius: number): void {
    this.focus.set(x, 0, z);
    this.azimuth = 0;
    this.dist = this.distFor(groundRadius);
    this.place();
  }

  private distFor(groundRadius: number): number {
    const aspectK = Math.min(1, this.camera.aspect / 1.6);
    return ((15 + groundRadius * 0.78) / Math.max(0.75, aspectK)) * this.zoom;
  }

  update(dt: number, targetX: number, targetZ: number, groundRadius: number): void {
    this.time += dt;
    // Keep the arena centre partly in frame: blend target toward origin as the arena shrinks.
    const k = 1 - Math.exp(-dt * 3.2);
    this.focus.x += (targetX - this.focus.x) * k;
    this.focus.z += (targetZ - this.focus.z) * k;
    const want = this.distFor(groundRadius);
    this.dist += (want - this.dist) * (1 - Math.exp(-dt * 1.2));
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (this.orbit) this.azimuth += dt * 0.12;
    else {
      // Ease back to the gameplay angle along the shortest arc.
      let a = this.azimuth % (Math.PI * 2);
      if (a > Math.PI) a -= Math.PI * 2;
      if (a < -Math.PI) a += Math.PI * 2;
      this.azimuth = a * Math.exp(-dt * 4);
    }
    this.place();
  }

  private place(): void {
    const tilt = THREE.MathUtils.degToRad(this.tiltDeg);
    const cam = this.camera;
    const h = Math.cos(tilt) * this.dist;
    cam.position.set(this.focus.x + Math.sin(this.azimuth) * h, Math.sin(tilt) * this.dist, this.focus.z + Math.cos(this.azimuth) * h);
    cam.lookAt(this.focus.x, 0, this.focus.z);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = this.time * 38;
      cam.position.x += (Math.sin(t * 1.1) + Math.sin(t * 2.3)) * 0.35 * s;
      cam.position.y += (Math.sin(t * 1.7 + 1) + Math.sin(t * 2.9)) * 0.3 * s;
      cam.rotation.z += Math.sin(t * 1.3 + 2) * 0.03 * s;
    }
  }

  /** Ray-cast a screen point (NDC) onto the y=0 plane. Returns world XZ or null. */
  screenToGround(ndcX: number, ndcY: number, out: { x: number; y: number }): boolean {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, hit)) return false;
    out.x = hit.x;
    out.y = hit.z;
    return true;
  }
}
