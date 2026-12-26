import { useEffect, useRef, useState } from "react";
import { Box, Crosshair, FolderOpen, RotateCcw, ZoomIn, ZoomOut, Layers, ArrowUp, ArrowDown, Search, Maximize2 } from "lucide-react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Button } from "@/components/ui/button";
import { parseKicad } from "@/lib/board/kicad";
import type { Board } from "@/lib/board/types";

const ROOT = import.meta.env.BASE_URL + "models/xbox1914/";
export const PCB_1914 = [
  { id: "mcu", label: "MCU Board", file: "MCU_Board", pdf: "MCU_Schematic.pdf" },
  { id: "soc", label: "SOC Board", file: "SOC_Board", pdf: "SOC_Schematic.pdf" },
  { id: "power", label: "Power Button", file: "POWER-BUTTON_Board", pdf: "POWER-BUTTON_Schematic.pdf" },
] as const;
export type Pcb1914 = typeof PCB_1914[number];
const referencePattern = /^[A-Za-z]+\??[0-9]+[A-Za-z0-9_.-]*$/;
type Actions = { view: (v: "top" | "bottom" | "iso") => void; zoom: (v:number) => void; select: (ref:string, focus?:boolean) => void; components: (show:boolean)=>void; };
function releaseModel(scene: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  scene.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(mat);
      for (const item of Object.values(mat)) if (item instanceof THREE.Texture) textures.add(item);
    }
  });
  geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose());
}
// KiCad emits thousands of tiny static copper faces. Batch them by material without
// changing vertex positions or the named component nodes used for diagnosis.
function batchStatic(root: THREE.Object3D, components: Set<THREE.Object3D>) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const buckets = new Map<string, THREE.Mesh[]>();
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    let parent: THREE.Object3D|null=o;
    while(parent&&parent!==root){if(components.has(parent))return;parent=parent.parent;}
    const g=o.geometry;
    const sig=Object.keys(g.attributes).map(k=>{const a=g.getAttribute(k);return k+":"+a.itemSize+":"+a.normalized;}).sort().join(",");
    const id=o.material.uuid+"|"+!!g.index+"|"+sig;
    const found=buckets.get(id)??[];found.push(o);buckets.set(id,found);
  });
  for(const group of buckets.values()){
    if(group.length<2)continue;
    const temp=group.map(m=>m.geometry.clone().applyMatrix4(inverse.clone().multiply(m.matrixWorld)));
    const geometry=mergeGeometries(temp,false);temp.forEach(g=>g.dispose());
    if(!geometry)continue;
    const mesh=new THREE.Mesh(geometry,group[0].material);
    mesh.name="PCB static geometry";root.add(mesh);
    for(const m of group)m.removeFromParent();
  }
}
export default function Pcb3D({ onBoard }: {onBoard: (entry:Pcb1914, reference:string) => Promise<void>}) {
  const [entry,setEntry] = useState<Pcb1914>(PCB_1914[0]);
  const [local,setLocal] = useState<File|null>(null);
  const [board,setBoard] = useState<Board|null>(null);
  const [refs,setRefs] = useState<string[]>([]);
  const [selected,setSelected] = useState("");
  const [query,setQuery] = useState("");
  const [showComponents,setShowComponents] = useState(true);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const picker=useRef<HTMLInputElement>(null);
  const actions=useRef<Actions|null>(null);
  useEffect(()=>{
    setBoard(null);
    if (local) return;
    const abort=new AbortController();
    fetch(ROOT+entry.file+".kicad_pcb",{signal:abort.signal}).then(r=>{if(!r.ok)throw Error("No se pudo cargar el boardview");return r.text();}).then(t=>{if(!abort.signal.aborted)setBoard(parseKicad(entry.file,t));}).catch(()=>{if(!abort.signal.aborted)setBoard(null);});
    return ()=>abort.abort();
  },[entry,local]);
  useEffect(()=>{
    const el=host.current;if(!el)return;
    setLoading(true);setError("");setRefs([]);setSelected("");setShowComponents(true);setQuery("");setStatus("");
    let renderer:THREE.WebGLRenderer;
    try { renderer=new THREE.WebGLRenderer({antialias:true,alpha:false}); } catch {setLoading(false);setError("WebGL no está disponible. Activa la aceleración gráfica del navegador.");return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));renderer.setClearColor(0x101820);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.95;
    renderer.domElement.style.cssText="width:100%;height:100%;display:block;touch-action:none";
    renderer.domElement.setAttribute("aria-label","Modelo 3D PCB interactivo");
    el.appendChild(renderer.domElement);
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(42,1,.001,1000);
    const light=new THREE.HemisphereLight(0xffffff,0x67788c,1.15);scene.add(light);
    const key=new THREE.DirectionalLight(0xffffff,1.6);key.position.set(2,5,3);scene.add(key);
    const fill=new THREE.DirectionalLight(0xc5e3ff,.85);fill.position.set(-3,-4,-2);scene.add(fill);
    const pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();const env=pmrem.fromScene(room,.04);scene.environment=env.texture;scene.environmentIntensity=.65;room.dispose();pmrem.dispose();
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.1;
    let dirty=true;
    let stopped=false,frame=0,model:THREE.Object3D|null=null,bounds:THREE.Box3|null=null,radius=1, highlight:THREE.BoxHelper|null=null;
    const componentMap=new Map<string,THREE.Object3D>();
    const resize=()=>{const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true;};
    controls.addEventListener("change",()=>{dirty=true;});
    const observer=new ResizeObserver(resize);observer.observe(el);resize();
    const fit=(v:"top"|"bottom"|"iso")=>{
      if(!bounds)return;
      dirty=true;controls.target.copy(bounds.getCenter(new THREE.Vector3()));
      const distance=radius*2.2/Math.min(1,camera.aspect||1);
      const direction=v==="top"?new THREE.Vector3(0,1,.0001):v==="bottom"?new THREE.Vector3(0,-1,.0001):new THREE.Vector3(.65,.85,1).normalize();
      camera.position.copy(controls.target).addScaledVector(direction,distance);camera.near=Math.max(radius*.0001,.000001);camera.far=radius*100;camera.updateProjectionMatrix();
      controls.minDistance=radius*.02;controls.maxDistance=radius*30;controls.update();
    };
    const pick=(ref:string,focus=false)=>{
      dirty=true;
      if(highlight){scene.remove(highlight);highlight.geometry.dispose();(highlight.material as THREE.Material).dispose();highlight=null;}
      const object=componentMap.get(ref);
      setSelected(object&&object.visible?ref:"");
      if(!object||!object.visible)return;
      highlight=new THREE.BoxHelper(object,0x55f6ff);highlight.material.depthTest=false;highlight.renderOrder=999;scene.add(highlight);
      if(focus){const b=new THREE.Box3().setFromObject(object);const center=b.getCenter(new THREE.Vector3());const size=b.getSize(new THREE.Vector3()).length();const dir=camera.position.clone().sub(controls.target).normalize();controls.target.copy(center);camera.position.copy(center).addScaledVector(dir,Math.max(size*3,radius*.12));controls.update();}
    };
    actions.current={view:fit,zoom:f=>{dirty=true;camera.position.sub(controls.target).multiplyScalar(f).add(controls.target);controls.update();},select:pick,components:show=>{dirty=true;for(const o of componentMap.values())o.visible=show;if(!show)pick("");}};
    const pointer=new THREE.Vector2(),ray=new THREE.Raycaster();let start=[0,0];
    const down=(e:PointerEvent)=>{start=[e.clientX,e.clientY];};
    const up=(e:PointerEvent)=>{
      if(!model||e.button!==0||Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return;
      const rect=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);ray.setFromCamera(pointer,camera);
      // Ignore hidden components, and do not select anonymous copper or board geometry.
      for(const hit of ray.intersectObject(model,true)){
        let o:THREE.Object3D|null=hit.object; let ref=""; let visible=true;
        while(o&&o!==model){if(!o.visible)visible=false;if(componentMap.get(o.name)===o)ref=o.name;o=o.parent;}
        if(!visible)continue;
        if(ref){pick(ref);return;}
        break;
      }
      pick("");
    };
    renderer.domElement.addEventListener("pointerdown",down);renderer.domElement.addEventListener("pointerup",up);
    const url=local?URL.createObjectURL(local):ROOT+entry.file+".glb";
    new GLTFLoader().load(url,g=>{
      if(stopped){releaseModel(g.scene);return;}
      model=g.scene;scene.add(model);
      model.traverse(o=>{if(referencePattern.test(o.name)&&!componentMap.has(o.name))componentMap.set(o.name,o);});
      if(!local){
        batchStatic(model,new Set(componentMap.values()));
        // Match the supplied KiCad green soldermask view. Appearance only;
        // all component positions, pads and PCB geometry remain as exported.
        const maskMaterials=new Set<THREE.Material>();
        const silkMaterials=new Set<THREE.Material>();
        model.traverse(o=>{
          if(!(o instanceof THREE.Mesh)||Array.isArray(o.material)||!(o.material instanceof THREE.MeshStandardMaterial))return;
          const m=o.material,c=m.color;
          if(m.transparent&&Math.abs(m.opacity-.83)<.02&&c.g>c.r&&c.g>c.b)maskMaterials.add(m);
          if(m.transparent&&Math.abs(m.opacity-.9)<.02&&c.r>.95&&c.g>.95&&c.b>.95)silkMaterials.add(m);
        });
        for(const m of maskMaterials){const a=m as THREE.MeshStandardMaterial;a.color.setHex(0x315429);a.opacity=.95;a.depthWrite=true;}
        model.traverse(o=>{
          if(o instanceof THREE.Mesh&&!Array.isArray(o.material)){
            if(maskMaterials.has(o.material))o.renderOrder=1;
            if(silkMaterials.has(o.material))o.renderOrder=2;
          }
        });
      }
      bounds=new THREE.Box3().setFromObject(model);
      if(bounds.isEmpty()){setError("El archivo no contiene geometría 3D visible.");setLoading(false);return;}
      radius=Math.max(bounds.getSize(new THREE.Vector3()).length()/2,.00001);
      setRefs([...componentMap.keys()].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})));
      fit("iso");dirty=true;setLoading(false);
    },p=>{if(!stopped&&p.total)setStatus(Math.round(p.loaded/p.total*100)+"%");},e=>{if(!stopped){setError("No se pudo abrir el modelo GLB. "+(e instanceof Error?e.message:"Comprueba el archivo y vuelve a intentar."));setLoading(false);}});
    const animate=()=>{if(stopped)return;frame=requestAnimationFrame(animate);const moved=controls.update();if(moved||dirty){renderer.render(scene,camera);dirty=false;}};animate();
    return ()=>{stopped=true;cancelAnimationFrame(frame);observer.disconnect();controls.dispose();renderer.domElement.removeEventListener("pointerdown",down);renderer.domElement.removeEventListener("pointerup",up);if(highlight){highlight.geometry.dispose();(highlight.material as THREE.Material).dispose();}if(model)releaseModel(model);env.dispose();renderer.dispose();renderer.domElement.remove();if(local)URL.revokeObjectURL(url);actions.current=null;};
  },[entry,local]);
  const component=board?.parts.find(p=>p.name===selected);
  const pins=component&&board?board.pins.filter(p=>p.part===board.parts.indexOf(component)):[];
  const openBoard=async()=>{setBusy(true);try{await onBoard(entry,selected);}catch(e){setError(e instanceof Error?e.message:"No se pudo abrir el boardview.");}finally{setBusy(false);}};
  return <section className="flex min-h-0 flex-1 flex-col bg-bg" aria-label="XE PCB VIEWER 3D PRO">
    <header className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-elevated px-3 py-2">
      <div className="mr-2"><h2 className="flex items-center gap-2 text-base font-semibold"><Box className="size-5 text-cyan-300"/> XE PCB VIEWER 3D PRO</h2><p className="text-xs text-muted">Xbox Series · 1914 / modelos GLB</p></div>
      {PCB_1914.map(b=><Button key={b.id} size="sm" variant={!local&&entry.id===b.id?"primary":"quiet"} onClick={()=>{setLocal(null);setEntry(b);}}>{b.label}</Button>)}
      <input type="file" accept=".glb,model/gltf-binary" ref={picker} className="sr-only" aria-label="Abrir GLB" onChange={e=>{const f=e.target.files?.[0];if(f)setLocal(f);e.target.value="";}}/>
      <Button variant="quiet" size="sm" onClick={()=>picker.current?.click()}><FolderOpen className="size-4"/> Abrir GLB</Button>
      {!local&&<Button variant="quiet" size="sm" disabled={busy} onClick={()=>void openBoard()}><Layers className="size-4"/> {busy?"Abriendo…":"Boardview 2D"}</Button>}
    </header>
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="relative flex min-h-[250px] flex-1 flex-col overflow-hidden">
        <div className="z-10 flex flex-wrap gap-1 border-b border-border bg-bg-elevated px-2 py-1">
          <Button size="sm" variant="quiet" disabled={loading||!!error} onClick={()=>actions.current?.view("top")}><ArrowUp className="size-4"/> Superior</Button>
          <Button size="sm" variant="quiet" disabled={loading||!!error} onClick={()=>actions.current?.view("bottom")}><ArrowDown className="size-4"/> Inferior</Button>
          <Button size="sm" variant="quiet" disabled={loading||!!error} onClick={()=>actions.current?.view("iso")}><RotateCcw className="size-4"/> Isométrica</Button>
          <Button size="sm" variant="quiet" aria-label="Acercar" disabled={loading||!!error} onClick={()=>actions.current?.zoom(.75)}><ZoomIn className="size-4"/></Button>
          <Button size="sm" variant="quiet" aria-label="Alejar" disabled={loading||!!error} onClick={()=>actions.current?.zoom(1.33)}><ZoomOut className="size-4"/></Button>
          <Button size="sm" variant="quiet" disabled={loading||!refs.length} aria-pressed={showComponents} onClick={()=>{actions.current?.components(!showComponents);setShowComponents(!showComponents);}}>{showComponents?"Ocultar componentes":"Mostrar componentes"}</Button>
          <Button size="sm" variant="quiet" aria-label="Pantalla completa" onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void host.current?.parentElement?.requestFullscreen();}}><Maximize2 className="size-4"/></Button>
        </div>
        <div ref={host} className="min-h-0 flex-1 bg-[#101820]"/>
        {(loading||error)&&<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"><div className="max-w-md rounded-xl border border-border bg-bg-elevated p-5 text-center shadow-xl" role={error?"alert":"status"}>{error||"Cargando geometría 3D… "+status}</div></div>}
        <footer className="border-t border-border bg-bg-elevated px-3 py-2 text-xs text-muted">Arrastrar: rotar · Rueda: zoom · Botón derecho: desplazar · Clic: seleccionar componente</footer>
      </div>
      <aside className="flex max-h-[40vh] w-full shrink-0 flex-col overflow-y-auto border-t border-border bg-bg-elevated md:max-h-none md:w-[300px] md:border-l md:border-t-0">
        <div className="border-b border-border p-3">
          <h3 className="font-semibold">{local?local.name:entry.label}</h3><p className="text-xs text-muted">{loading?"Cargando…":refs.length+" referencias con modelo 3D"}</p>
          {!local&&<a href={ROOT+entry.pdf} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-cyan-300 underline">Abrir esquemático PDF</a>}
          {!local&&board&&<p className="mt-1 text-xs text-muted">{board.parts.length} huellas en PCB · las huellas sin modelo 3D no se reconstruyen. <a className="text-cyan-300 underline" href={ROOT+"COBERTURA.md"} target="_blank" rel="noreferrer">Cobertura</a></p>}
        </div>
        <div className="border-b border-border p-3"><label className="flex items-center gap-2 rounded-md border border-border bg-bg px-2 py-2"><Search className="size-4 text-muted"/><input className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar referencia…" aria-label="Buscar componente 3D"/></label>
          <div className="mt-2 flex max-h-36 flex-wrap gap-1 overflow-auto">{refs.filter(r=>r.toLowerCase().includes(query.toLowerCase())).map(r=><button key={r} type="button" disabled={!showComponents} className={"rounded border px-2 py-1 font-mono text-xs "+(r===selected?"border-cyan-300 bg-cyan-400/20 text-cyan-100":"border-border bg-bg hover:border-cyan-400")} onClick={()=>actions.current?.select(r,true)}>{r}</button>)}</div>
        </div>
        <div className="p-3"><h3 className="mb-2 flex items-center gap-2 font-semibold"><Crosshair className="size-4 text-cyan-300"/> {selected||"Componente"}</h3>
          {selected?<><p className="mb-2 text-sm text-muted">{component?.device||"Modelo GLB"}</p>{component&&<p className="mb-2 text-xs text-muted">{component.side==="bottom"?"Cara inferior":"Cara superior"} · {pins.length} terminales</p>}
            {pins.length>0&&<div className="max-h-60 overflow-auto"><table className="w-full text-left text-xs"><thead><tr className="text-muted"><th className="py-1">Pin</th><th>Net</th></tr></thead><tbody>{pins.map((p,i)=><tr key={i} className="border-t border-border"><td className="py-1 pr-2 font-mono">{p.name}</td><td className="break-all">{p.net||"—"}</td></tr>)}</tbody></table></div>}
            {!local&&<Button size="sm" variant="quiet" className="mt-3" disabled={busy} onClick={()=>void openBoard()}>Localizar en 2D</Button>}</>:<p className="text-sm text-muted">Selecciona una referencia de la lista o un componente en la placa.</p>}
        </div>
      </aside>
    </div>
  </section>;
}
