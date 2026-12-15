import React, { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";

type SceneTab = "scene" | "game";
type TransformMode = "translate" | "rotate" | "scale";

const panel: React.CSSProperties = { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, color: "#e2e8f0" };
const btn = (active = false): React.CSSProperties => ({ border: "1px solid #334155", borderRadius: 6, padding: "7px 10px", background: active ? "#075985" : "#172033", color: active ? "#e0f2fe" : "#cbd5e1", fontSize: 12, cursor: "pointer" });
const field: React.CSSProperties = { minWidth: 0, width: "100%", boxSizing: "border-box", border: "1px solid #334155", borderRadius: 5, padding: "6px", background: "#080f1e", color: "#e2e8f0", fontSize: 12 };

export default function ThreeSceneEditor() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const selectedRef = useRef<THREE.Object3D | null>(null);
  const [objects, setObjects] = useState<THREE.Object3D[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [mode, setMode] = useState<TransformMode>("translate");
  const [sceneTab, setSceneTab] = useState<SceneTab>("scene");
  const [notice, setNotice] = useState("Ready • Select an object or add a primitive");
  const [revision, setRevision] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const list: THREE.Object3D[] = [];
    scene.traverse((o) => { if (o.userData.editorObject) list.push(o); });
    setObjects(list);
    const selected = selectedRef.current;
    setSelectedId(selected?.uuid ?? "");
    setSelectedName(selected?.name ?? "");
    setRevision((v) => v + 1);
  }, []);

  const selectObject = useCallback((object: THREE.Object3D | null) => {
    selectedRef.current = object;
    transformRef.current?.attach(object ?? new THREE.Object3D());
    if (!object) transformRef.current?.detach();
    setSelectedId(object?.uuid ?? "");
    setSelectedName(object?.name ?? "");
    refresh();
  }, [refresh]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b1120");
    scene.fog = new THREE.Fog("#0b1120", 22, 90);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
    camera.position.set(7, 6, 9);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    host.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xb9dcff, 0x18243a, 2.1);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(5, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key);
    const grid = new THREE.GridHelper(40, 40, 0x1d9acb, 0x23344e);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.62;
    scene.add(grid);
    const axes = new THREE.AxesHelper(2);
    scene.add(axes);

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.07;
    orbit.screenSpacePanning = true;
    orbit.minDistance = 2;
    orbit.maxDistance = 70;
    orbit.maxPolarAngle = Math.PI * 0.495;
    const transform = new TransformControls(camera, renderer.domElement);
    transform.setMode("translate");
    transform.addEventListener("dragging-changed", (event) => { orbit.enabled = !event.value; });
    transform.addEventListener("objectChange", refresh);
    scene.add(transform.getHelper());

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x111c2e, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.025;
    floor.receiveShadow = true;
    floor.userData.editorFloor = true;
    scene.add(floor);

    const starter = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.12, roughness: 0.42 }));
    starter.name = "Cube";
    starter.position.y = 0.76;
    starter.castShadow = true;
    starter.receiveShadow = true;
    starter.userData.editorObject = true;
    scene.add(starter);
    selectedRef.current = starter;
    transform.attach(starter);

    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;
    orbitRef.current = orbit;
    transformRef.current = transform;

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (event: PointerEvent) => {
      if (transform.dragging) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const candidates: THREE.Object3D[] = [];
      scene.traverse((o) => { if (o.userData.editorObject) candidates.push(o); });
      const hit = raycaster.intersectObjects(candidates, true)[0];
      let target: THREE.Object3D | null = hit?.object ?? null;
      while (target && !target.userData.editorObject) target = target.parent;
      selectedRef.current = target;
      if (target) transform.attach(target); else transform.detach();
      setSelectedId(target?.uuid ?? "");
      setSelectedName(target?.name ?? "");
      refresh();
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      orbit.update();
      renderer.render(scene, camera);
    };
    animate();
    refresh();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      orbit.dispose();
      transform.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        materials.forEach((m) => m.dispose());
      });
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      orbitRef.current = null;
      transformRef.current = null;
    };
  }, [refresh]);

  const addPrimitive = (kind: "Cube" | "Sphere" | "Cylinder" | "Plane") => {
    const scene = sceneRef.current;
    if (!scene) return;
    let geometry: THREE.BufferGeometry;
    if (kind === "Sphere") geometry = new THREE.SphereGeometry(0.75, 32, 20);
    else if (kind === "Cylinder") geometry = new THREE.CylinderGeometry(0.6, 0.6, 1.4, 32);
    else if (kind === "Plane") geometry = new THREE.BoxGeometry(2, 0.08, 2);
    else geometry = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.48, metalness: 0.08 }));
    mesh.name = kind;
    mesh.position.set((objects.length % 4) * 1.8 - 2.7, kind === "Plane" ? 0.05 : 0.8, -1.5);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.editorObject = true;
    scene.add(mesh);
    selectObject(mesh);
    setNotice(kind + " added to scene");
  };

  const updateTransform = (axis: "x" | "y" | "z", group: "position" | "rotation" | "scale", value: number) => {
    const object = selectedRef.current;
    if (!object || !Number.isFinite(value)) return;
    object[group][axis] = group === "rotation" ? THREE.MathUtils.degToRad(value) : value;
    object.updateMatrixWorld();
    setRevision((v) => v + 1);
  };

  const setTool = (next: TransformMode) => {
    setMode(next);
    transformRef.current?.setMode(next);
  };

  const frameSelected = () => {
    const object = selectedRef.current;
    const camera = cameraRef.current;
    const orbit = orbitRef.current;
    if (!object || !camera || !orbit) return;
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const direction = new THREE.Vector3(1, 0.7, 1).normalize();
    camera.position.copy(center.clone().add(direction.multiplyScalar(Math.max(3, size * 2.4))));
    orbit.target.copy(center);
    orbit.update();
  };

  const exportScene = () => {
    const scene = sceneRef.current;
    if (!scene) return;
    const blob = new Blob([JSON.stringify(scene.toJSON(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "flow-scene.json";
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Scene exported as flow-scene.json");
  };

  const saveScene = () => {
    const scene = sceneRef.current;
    if (!scene) return;
    try {
      localStorage.setItem("flow-studio-scene", JSON.stringify(scene.toJSON()));
      setNotice("Scene saved on this device");
    } catch { setNotice("Could not save scene in this browser"); }
  };

  const loadScene = () => {
    try {
      const raw = localStorage.getItem("flow-studio-scene");
      if (!raw) { setNotice("No saved scene found on this device"); return; }
      const loader = new THREE.ObjectLoader();
      const loaded = loader.parse(JSON.parse(raw));
      const scene = sceneRef.current;
      if (!scene) return;
      const helper = transformRef.current?.getHelper();
      const keep = scene.children.filter((o) => !o.userData.editorObject);
      const incoming = loaded.children.filter((o: THREE.Object3D) => o.userData.editorObject);
      scene.clear();
      keep.forEach((o) => scene.add(o));
      if (helper && !scene.children.includes(helper)) scene.add(helper);
      incoming.forEach((o: THREE.Object3D) => scene.add(o));
      selectObject(incoming[0] ?? null);
      setNotice("Saved scene restored");
      refresh();
    } catch { setNotice("Saved scene could not be loaded"); }
  };

  const importAsset = async (file?: File) => {
    if (!file || !sceneRef.current) return;
    try {
      let object: THREE.Object3D;
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".glb") || lower.endsWith(".gltf")) {
        const url = URL.createObjectURL(file);
        try { object = (await new GLTFLoader().loadAsync(url)).scene; } finally { URL.revokeObjectURL(url); }
      } else if (lower.endsWith(".obj")) {
        object = new OBJLoader().parse(await file.text());
      } else {
        setNotice("Supported 3D formats: .glb, .gltf and .obj");
        return;
      }
      object.name = file.name.replace(/\.[^.]+$/, "");
      object.userData.editorObject = true;
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
      });
      sceneRef.current.add(object);
      selectObject(object);
      setNotice("Imported " + file.name);
      refresh();
    } catch { setNotice("Could not import this model. Check that the file is a valid GLTF/GLB or OBJ."); }
  };

  const selected = objects.find((o) => o.uuid === selectedId) ?? selectedRef.current;
  const axes = (group: "position" | "rotation" | "scale") => (["x", "y", "z"] as const).map((axis) => {
    const raw = selected?.[group][axis] ?? (group === "scale" ? 1 : 0);
    const value = group === "rotation" ? THREE.MathUtils.radToDeg(raw) : raw;
    return <label key={axis} style={{ display: "grid", gridTemplateColumns: "14px 1fr", alignItems: "center", gap: 5, fontSize: 11, color: "#94a3b8" }}>
      <span>{axis.toUpperCase()}</span>
      <input aria-label={group + " " + axis} type="number" step={group === "rotation" ? 5 : 0.1} value={Number(value.toFixed(3))} style={field} onChange={(e) => updateTransform(axis, group, Number(e.target.value))} />
    </label>;
  });

  return <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 8 }}>
    <div style={{ ...panel, overflow: "hidden" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 7, padding: 8, borderBottom: "1px solid #334155", background: "#111e33" }}>
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
          <button style={btn(sceneTab === "scene")} onClick={() => setSceneTab("scene")}>Scene</button>
          <button style={btn(sceneTab === "game")} onClick={() => setSceneTab("game")}>Game</button>
          <button style={btn(mode === "translate")} onClick={() => setTool("translate")}>Move</button>
          <button style={btn(mode === "rotate")} onClick={() => setTool("rotate")}>Rotate</button>
          <button style={btn(mode === "scale")} onClick={() => setTool("scale")}>Scale</button>
        </div>
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
          <button style={btn()} onClick={frameSelected}>Frame</button>
          <button style={btn()} onClick={saveScene}>Save</button>
          <button style={btn()} onClick={loadScene}>Load</button>
          <button style={btn()} onClick={exportScene}>Export</button>
        </div>
      </div>
      <div ref={hostRef} style={{ height: "clamp(280px, 52vw, 520px)", minHeight: 280, width: "100%", position: "relative", background: "#0b1120" }}>
        {sceneTab === "game" && <div style={{ position: "absolute", zIndex: 2, top: 10, left: 10, background: "#0b1120dd", border: "1px solid #38bdf8", color: "#bae6fd", padding: "5px 8px", borderRadius: 6, fontSize: 11 }}>Game preview • Editor camera</div>}
      </div>
      <div style={{ padding: "7px 10px", borderTop: "1px solid #334155", color: "#94a3b8", fontSize: 11 }}>{notice} · Drag to orbit · Pinch/scroll to zoom · Select objects to inspect</div>
    </div>

    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: 8 }}>
      <section style={{ ...panel, padding: 10, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 5, marginBottom: 8 }}>
          <strong style={{ fontSize: 13 }}>Hierarchy</strong>
          <button style={btn()} onClick={() => addPrimitive("Cube")}>＋ Add</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5, marginBottom: 8 }}>
          {(["Cube", "Sphere", "Cylinder", "Plane"] as const).map((kind) => <button key={kind} style={btn()} onClick={() => addPrimitive(kind)}>＋ {kind}</button>)}
        </div>
        <div style={{ display: "grid", gap: 3, maxHeight: 190, overflowY: "auto" }}>
          {objects.map((object) => <button key={object.uuid} onClick={() => selectObject(object)} style={{ ...btn(object.uuid === selectedId), display: "flex", gap: 7, alignItems: "center", textAlign: "left", width: "100%" }}><span style={{ color: "#38bdf8" }}>◇</span><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{object.name || "Object"}</span></button>)}
          {!objects.length && <span style={{ color: "#64748b", fontSize: 11 }}>No objects in this scene</span>}
        </div>
        <button style={{ ...btn(), width: "100%", marginTop: 8 }} onClick={() => fileRef.current?.click()}>Import 3D model (.glb / .gltf / .obj)</button>
        <input ref={fileRef} type="file" accept=".glb,.gltf,.obj,model/gltf-binary,model/gltf+json" hidden onChange={(e) => { void importAsset(e.target.files?.[0]); e.currentTarget.value = ""; }} />
      </section>

      <section style={{ ...panel, padding: 10, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Inspector</div>
        {selected ? <>
          <label style={{ display: "grid", gap: 4, fontSize: 11, color: "#94a3b8" }}>Name
            <input style={field} value={selectedName} onChange={(e) => { selected.name = e.target.value; setSelectedName(e.target.value); refresh(); }} />
          </label>
          {(["position", "rotation", "scale"] as const).map((group) => <div key={group} style={{ marginTop: 10 }}>
            <div style={{ fontSize: 11, color: "#38bdf8", fontWeight: 700, marginBottom: 5, textTransform: "uppercase" }}>{group}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 5 }}>{axes(group)}</div>
          </div>)}
          <button style={{ ...btn(), width: "100%", marginTop: 12, borderColor: "#7f1d1d", color: "#fca5a5" }} onClick={() => { const object = selectedRef.current; if (!object) return; object.parent?.remove(object); selectObject(null); refresh(); }}>Delete Object</button>
        </> : <div style={{ color: "#64748b", fontSize: 11 }}>Select an object in the scene or hierarchy.</div>}
      </section>
    </div>
    <div style={{ color: "#64748b", fontSize: 10, padding: "0 2px" }}>Flow 3D • Three.js viewport • Scene data is saved locally on this device.</div>
  </div>;
}
