import { useEffect, useRef, useState } from "react";
import { Box, Crosshair, FolderOpen, RotateCcw, ZoomIn, ZoomOut, Layers, ArrowUp, ArrowDown, Search, Maximize2, LockKeyhole } from "lucide-react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Button } from "@/components/ui/button";
import { parseKicad } from "@/lib/board/kicad";
import type { Board } from "@/lib/board/types";
import { netGeometry, pickSurfaceCopper, type SurfaceSelection } from "@/lib/board/route3d";
import { layerRole, TRACE_COLORS } from "@/lib/board/layers";
import { prepareBoardSkin, makeRoute, makeSignalFlow } from "./pcb3d-geometry";
import type { AssetResolver,AssetHandle } from "@/lib/board/protected3d";

const ROOT = import.meta.env.BASE_URL + "models/xbox1914/";
export const PCB_1914 = [
  { id: "mcu", label: "MCU Board", file: "MCU_Board", pdf: "MCU_Schematic.pdf" },
  { id: "soc", label: "SOC Board", file: "SOC_Board", pdf: "SOC_Schematic.pdf" },
  { id: "power", label: "Power Button", file: "POWER-BUTTON_Board", pdf: "POWER-BUTTON_Schematic.pdf" },
] as const;
export type Pcb1914 = typeof PCB_1914[number];
const referencePattern = /^[A-Za-z]+\??[0-9]+[A-Za-z0-9_.-]*$/;
type Actions = { view: (v: "top" | "bottom" | "iso") => void; zoom: (v:number) => void; select: (ref:string, focus?:boolean) => void; components: (show:boolean)=>void; route:(board:Board|null,net:string,layers:Set<string>,xray:boolean,selection:SurfaceSelection|null,illuminate:boolean,flow:boolean)=>void; };
export function releaseModel(scene: THREE.Object3D) {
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
export function batchStatic(root: THREE.Object3D, components: Set<THREE.Object3D>) {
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
export default function Pcb3D({onBoard,resolveAsset,onLock,onGeneratedGlb}: {onGeneratedGlb?:(file:File)=>Promise<boolean>;onBoard:(entry:Pcb1914,reference:string,net:string,selection?:SurfaceSelection|null)=>Promise<void>;resolveAsset:AssetResolver;onLock?:()=>void}) {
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
  const [net,setNet]=useState("");
  const [activeCopper,setActiveCopper]=useState<SurfaceSelection|null>(null);
  const [netQuery,setNetQuery]=useState("");
  const [xray,setXray]=useState(false);
  const [illuminate,setIlluminate]=useState(true),[flow,setFlow]=useState(false);
  const [layerFilters,setLayerFilters]=useState<Set<string>>(new Set(["F.Cu","B.Cu"]));
  const [skinReady,setSkinReady]=useState(false);
  const boardRef=useRef(board);boardRef.current=board;
  const alignedRef=useRef(false);
  const [aligned,setAligned]=useState(false);
  const chooseNet=(value:string)=>{setActiveCopper(null);setNet(value);};
  const routeState=useRef({board,net,layerFilters,xray,activeCopper,illuminate,flow});routeState.current={board,net,layerFilters,xray,activeCopper,illuminate,flow};
  useEffect(()=>{if(!loading)actions.current?.route(board,net,layerFilters,xray,activeCopper,illuminate,flow);},[board,net,layerFilters,xray,activeCopper,loading,skinReady,illuminate,flow]);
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
    setLoading(true);setError("");setRefs([]);setSelected("");setShowComponents(true);setQuery("");setStatus("");setNet("");setActiveCopper(null);setNetQuery("");setSkinReady(false);alignedRef.current=false;setAligned(false);setLayerFilters(new Set(["F.Cu","B.Cu"]));setXray(false);
    let renderer:THREE.WebGLRenderer;
    try { renderer=new THREE.WebGLRenderer({antialias:true,alpha:false}); } catch {setLoading(false);setError("WebGL no está disponible. Activa la aceleración gráfica del navegador.");return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));renderer.setClearColor(0x101820);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.82;
    renderer.domElement.style.cssText="width:100%;height:100%;display:block;touch-action:none;cursor:crosshair";
    renderer.domElement.setAttribute("aria-label","Modelo 3D PCB interactivo");
    el.appendChild(renderer.domElement);
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(42,1,.001,1000);
    const light=new THREE.HemisphereLight(0xffffff,0x67788c,1.15);scene.add(light);
    const key=new THREE.DirectionalLight(0xffffff,1.6);key.position.set(2,5,3);scene.add(key);
    const fill=new THREE.DirectionalLight(0xc5e3ff,.85);fill.position.set(-3,-4,-2);scene.add(fill);
    const pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();const env=pmrem.fromScene(room,.04);scene.environment=env.texture;scene.environmentIntensity=.8;room.dispose();pmrem.dispose();
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.1;
    let dirty=true;
    const assetAbort=new AbortController();let modelAsset:AssetHandle|null=null;
    let stopped=false,frame=0,model:THREE.Object3D|null=null,bounds:THREE.Box3|null=null,radius=1, highlight:THREE.BoxHelper|null=null;
    const componentMap=new Map<string,THREE.Object3D>();
    let skin:Awaited<ReturnType<typeof prepareBoardSkin>>|null=null,route:THREE.Group|null=null,signalFlow:ReturnType<typeof makeSignalFlow>|null=null;
    const checkAlignment=(b:Board)=>{
      let matched=0,checked=0;
      for(const p of b.parts){const o=componentMap.get(p.name);if(!o||!p.center)continue;checked++;const pos=o.getWorldPosition(new THREE.Vector3());if(Math.hypot(pos.x-p.center.x/b.unitsPerMm/1000,pos.z+p.center.y/b.unitsPerMm/1000)<.00012)matched++;}
      return checked>=3&&matched/checked>=.7;
    };
    const updateRoute=(b:Board|null,net:string,layers:Set<string>,xray:boolean,selection:SurfaceSelection|null,illuminate:boolean,flow:boolean)=>{
      if(signalFlow){scene.remove(signalFlow.root);releaseModel(signalFlow.root);signalFlow=null;}
      if(route){scene.remove(route);releaseModel(route);route=null;}
      alignedRef.current=!!b&&!!model&&!local&&!!skin&&!!b.copperHeightsMm&&checkAlignment(b);
      setAligned(alignedRef.current);skin?.xray(alignedRef.current&&xray);
      if(alignedRef.current&&b&&(net||selection)){if(illuminate){route=makeRoute(b,net,layers,xray,selection);scene.add(route);}if(flow){signalFlow=makeSignalFlow(b,net,layers,xray,selection);scene.add(signalFlow.root);}}
      dirty=true;
    };
    const resize=()=>{const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true;};
    controls.addEventListener("change",()=>{dirty=true;});
    const observer=new ResizeObserver(resize);observer.observe(el);resize();
    const fit=(v:"top"|"bottom"|"iso")=>{
      if(!bounds)return;
      dirty=true;controls.target.copy(bounds.getCenter(new THREE.Vector3()));
      const distance=radius*1.95/Math.min(1,camera.aspect||1);
      const direction=v==="top"?new THREE.Vector3(0,1,.0001):v==="bottom"?new THREE.Vector3(0,-1,-.0001):new THREE.Vector3(.35,1,.72).normalize();
      camera.position.copy(controls.target).addScaledVector(direction,distance);camera.near=Math.max(radius*.005,.00001);camera.far=radius*40;camera.updateProjectionMatrix();
      controls.minDistance=radius*.02;controls.maxDistance=radius*30;controls.update();
    };
    const pick=(ref:string,focus=false)=>{
      dirty=true;
      if(highlight){scene.remove(highlight);highlight.geometry.dispose();(highlight.material as THREE.Material).dispose();highlight=null;}
      const object=componentMap.get(ref);
      setSelected(ref);
      if(ref){
        setActiveCopper(null);
        const b=boardRef.current,idx=b?.parts.findIndex(p=>p.name===ref)??-1;
        const networks=new Set(b?.pins.filter(p=>p.part===idx&&p.net).map(p=>p.net)??[]);
        setNet(networks.size===1?[...networks][0]:"");
      }
      if(!object||!object.visible)return;
      highlight=new THREE.BoxHelper(object,0x55f6ff);highlight.material.depthTest=false;highlight.renderOrder=999;scene.add(highlight);
      if(focus){const b=new THREE.Box3().setFromObject(object);const center=b.getCenter(new THREE.Vector3());const size=b.getSize(new THREE.Vector3()).length();const dir=camera.position.clone().sub(controls.target).normalize();controls.target.copy(center);camera.position.copy(center).addScaledVector(dir,Math.max(size*3,radius*.12));controls.update();}
    };
    actions.current={view:fit,zoom:f=>{dirty=true;camera.position.sub(controls.target).multiplyScalar(f).add(controls.target);controls.update();},select:pick,components:show=>{dirty=true;for(const o of componentMap.values())o.visible=show;if(!show)pick("");},route:updateRoute};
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
      const b=boardRef.current;
      if(b&&alignedRef.current&&skin){
        const layer=camera.position.y>skin.bounds.getCenter(new THREE.Vector3()).y?"F.Cu":"B.Cu";
        const planeY=layer==="F.Cu"?skin.bounds.max.y+.000051:skin.bounds.min.y-.000051;
        const p=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-planeY),new THREE.Vector3());
        if(p){
          const tolerance=Math.min(.32,Math.max(.045,camera.position.distanceTo(p)*2*Math.tan(camera.fov*Math.PI/360)/rect.height*4*1000))*b.unitsPerMm;
          const result=pickSurfaceCopper(b,layer,p.x*1000*b.unitsPerMm,-p.z*1000*b.unitsPerMm,tolerance);
          if(result){pick(result.reference);setNet(result.net);setActiveCopper({kind:result.kind,index:result.index});return;}
        }
      }
      pick("");setNet("");setActiveCopper(null);
    };
    renderer.domElement.addEventListener("pointerdown",down);renderer.domElement.addEventListener("pointerup",up);
    const assetPromise=local?Promise.resolve((()=>{const url=URL.createObjectURL(local);return {url,release:()=>URL.revokeObjectURL(url)};})()):resolveAsset(entry.file+".glb",assetAbort.signal);
    const loadError=(e:unknown)=>{if(!stopped){setError("No se pudo abrir el modelo GLB. "+(e instanceof Error?e.message:"Comprueba el archivo y vuelve a intentar."));setLoading(false);}};
    void assetPromise.then(asset=>{
      if(stopped){asset.release();return;}modelAsset=asset;
      new GLTFLoader().load(asset.url,g=>{
      asset.release();modelAsset=null;
      if(stopped){releaseModel(g.scene);return;}
      model=g.scene;scene.add(model);
      model.traverse(o=>{if(referencePattern.test(o.name)&&!componentMap.has(o.name))componentMap.set(o.name,o);});
      if(!local){
        batchStatic(model,new Set(componentMap.values()));
        void prepareBoardSkin(model,new Set(componentMap.values()),ROOT,entry.file,resolveAsset,assetAbort.signal).then(result=>{
          if(stopped){releaseModel(result.skin);return;}
          skin=result;scene.add(skin.skin);setSkinReady(true);
          const r=routeState.current;updateRoute(r.board,r.net,r.layerFilters,r.xray,r.activeCopper,r.illuminate,r.flow);
        }).catch(()=>{if(!stopped)setStatus("Superficies no disponibles");}).finally(()=>{if(!stopped)setLoading(false);});
      }
      bounds=new THREE.Box3().setFromObject(model);
      if(bounds.isEmpty()){setError("El archivo no contiene geometría 3D visible.");setLoading(false);return;}
      radius=Math.max(bounds.getSize(new THREE.Vector3()).length()/2,.00001);
      setRefs([...componentMap.keys()].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})));
      fit("iso");dirty=true;if(local)setLoading(false);
    },p=>{if(!stopped&&p.total)setStatus(Math.round(p.loaded/p.total*100)+"%");},e=>{asset.release();modelAsset=null;loadError(e);});
    }).catch(loadError);
    let lastFlow=0;const animate=()=>{if(stopped)return;frame=requestAnimationFrame(animate);const now=performance.now();if(signalFlow&&now-lastFlow>32){signalFlow.tick(now/1000);lastFlow=now;dirty=true;}const moved=controls.update();if(moved||dirty){renderer.render(scene,camera);dirty=false;}};animate();
    return ()=>{stopped=true;assetAbort.abort();modelAsset?.release();cancelAnimationFrame(frame);observer.disconnect();controls.dispose();renderer.domElement.removeEventListener("pointerdown",down);renderer.domElement.removeEventListener("pointerup",up);if(highlight){highlight.geometry.dispose();(highlight.material as THREE.Material).dispose();}if(route)releaseModel(route);if(signalFlow)releaseModel(signalFlow.root);if(skin)releaseModel(skin.skin);if(model)releaseModel(model);env.dispose();renderer.dispose();renderer.domElement.remove();actions.current=null;};
  },[entry,local,resolveAsset]);
  const component=board?.parts.find(p=>p.name===selected);
  const pins=component&&board?board.pins.filter(p=>p.part===board.parts.indexOf(component)):[];
  const networks=board?[...new Set([...board.pins.map(p=>p.net),...board.segments.map(s=>s.net??""),...(board.copperZones??[]).map(z=>z.net??"")].filter(Boolean))].sort():[];
  const geometry=board&&(net||activeCopper)?netGeometry(board,net,activeCopper):null;
  const diagnostic=!!board?.copperHeightsMm&&skinReady&&!local&&aligned;
  const openBoard=async()=>{setBusy(true);try{await onBoard(entry,selected,net,activeCopper);}catch(e){setError(e instanceof Error?e.message:"No se pudo abrir el boardview.");}finally{setBusy(false);}};
  return <section className="flex min-h-0 flex-1 flex-col bg-bg" aria-label="XE PCB VIEWER 3D PRO">
    <header className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-elevated px-3 py-2">
      <div className="mr-2"><h2 className="flex items-center gap-2 text-base font-semibold"><Box className="size-5 text-cyan-300"/> XE PCB VIEWER 3D PRO</h2><p className="text-xs text-muted">Xbox Series · 1914 / modelos GLB</p></div>
      {PCB_1914.map(b=><Button key={b.id} size="sm" variant={!local&&entry.id===b.id?"primary":"quiet"} onClick={()=>{setLocal(null);setEntry(b);}}>{b.label}</Button>)}
      <input type="file" accept=".glb,model/gltf-binary" ref={picker} className="sr-only" aria-label="Abrir GLB" onChange={e=>{const f=e.target.files?.[0];if(f)void (async()=>{try{if(!onGeneratedGlb||!await onGeneratedGlb(f))setLocal(f);}catch(error){setError(error instanceof Error?error.message:"No se pudo abrir el GLB.");}})();e.target.value="";}}/>
      <Button variant="quiet" size="sm" onClick={()=>picker.current?.click()}><FolderOpen className="size-4"/> Abrir GLB</Button>
      {onLock&&<Button variant="quiet" size="sm" onClick={onLock}><LockKeyhole className="size-4"/> Bloquear 3D</Button>}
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
          {!local&&<Button size="sm" variant={xray?"primary":"quiet"} disabled={!diagnostic} aria-pressed={xray} onClick={()=>{const next=!xray;setXray(next);setLayerFilters(next?new Set(board?.copperStack??["F.Cu","B.Cu"]):new Set(["F.Cu","B.Cu"]));}}>Rayos X</Button>}
          {!local&&<><Button size="sm" variant={illuminate?"primary":"quiet"} disabled={!diagnostic} aria-pressed={illuminate} onClick={()=>setIlluminate(v=>!v)}>Red azul</Button><Button size="sm" variant={flow?"primary":"quiet"} disabled={!diagnostic} aria-pressed={flow} onClick={()=>setFlow(v=>!v)}>Signal Flow</Button></>}
          <Button size="sm" variant="quiet" aria-label="Pantalla completa" onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void host.current?.parentElement?.requestFullscreen();}}><Maximize2 className="size-4"/></Button>
        </div>
        <div ref={host} className="min-h-0 flex-1 bg-[#101820]"/>
        {(loading||error)&&<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"><div className="max-w-md rounded-xl border border-border bg-bg-elevated p-5 text-center shadow-xl" role={error?"alert":"status"}>{error||"Cargando geometría 3D… "+status}</div></div>}
        <footer className="border-t border-border bg-bg-elevated px-3 py-2 text-xs text-muted">Arrastrar: rotar · Rueda: zoom · Botón derecho: desplazar · Clic: componente, pad o pista · Rayos X: control manual de capas ocultas</footer>
      </div>
      <aside className="flex max-h-[40vh] w-full shrink-0 flex-col overflow-y-auto border-t border-border bg-bg-elevated md:max-h-none md:w-[300px] md:border-l md:border-t-0">
        <div className="border-b border-border p-3">
          <h3 className="font-semibold">{local?local.name:entry.label}</h3><p className="text-xs text-muted">{loading?"Cargando…":refs.length+" referencias con modelo 3D"}</p>
          {!local&&<a href={ROOT+entry.pdf} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-cyan-300 underline">Abrir esquemático PDF</a>}
          {!local&&board&&<p className="mt-1 text-xs text-muted">{board.parts.length} huellas en PCB · las huellas sin modelo 3D no se reconstruyen. <a className="text-cyan-300 underline" href={ROOT+"COBERTURA.md"} target="_blank" rel="noreferrer">Cobertura</a></p>}
        </div>
        {!local&&<div className="border-b border-border p-3 space-y-2">
          <div className="flex items-center justify-between"><h3 className="font-semibold text-cyan-300">Seguimiento de red</h3>{(net||activeCopper)&&<button className="text-xs text-muted hover:text-white" onClick={()=>chooseNet("")}>Limpiar</button>}</div>
          <p className="text-xs text-muted">{diagnostic?"Coordenadas y capas del KiCad original":loading?"Validando modelo…":"Seguimiento no disponible: alineación o capas sin confirmar."}</p>
          <input className="w-full rounded border border-border bg-bg p-2 text-xs" aria-label="Buscar red" placeholder="Buscar señal, GND, VCC…" value={netQuery} onChange={e=>setNetQuery(e.target.value)} />
          <select aria-label="Seleccionar red" className="w-full rounded border border-border bg-bg p-2 text-xs" disabled={!diagnostic} value={net} onChange={e=>chooseNet(e.target.value)}><option value="">Selecciona una red</option>{net&&!net.toLowerCase().includes(netQuery.toLowerCase())&&<option value={net}>{net}</option>}{networks.filter(n=>n.toLowerCase().includes(netQuery.toLowerCase())).map(n=><option key={n} value={n}>{n}</option>)}</select>
          <div className="grid grid-cols-2 gap-1">{(board?.copperStack??[]).map(l=><button key={l} aria-pressed={layerFilters.has(l)} onClick={()=>setLayerFilters(prev=>{const next=new Set(prev);if(next.has(l))next.delete(l);else next.add(l);return next;})} className={"flex items-center gap-1 rounded border px-2 py-1 text-xs "+(layerFilters.has(l)?"border-border bg-bg":"border-transparent opacity-40")}><span className="size-2 rounded-full" style={{background:TRACE_COLORS[layerRole(board!,l)]}}/>{l} {board?.layerAliases?.[l]||({ "F.Cu":"TOP","B.Cu":"BOTTOM"} as Record<string,string>)[l]}</button>)}</div>
          {geometry&&<div className="rounded border border-cyan-400/25 bg-cyan-400/5 p-2"><p className="break-all font-mono text-xs text-blue-300">{net||"Elemento sin red identificada"}</p><p className="mt-1 text-xs text-muted">{geometry.segments.length} tramos · {geometry.vias.length} vías · {geometry.pins.length} pads · {geometry.zones.length} zonas</p><p className="mt-1 text-[11px] text-muted">Azul: selección. Zonas: contorno de cobre registrado. Rayos X muestra las capas ocultas. Signal Flow: animación de la geometría registrada, no corriente medida.</p></div>}
        </div>}
        <div className="border-b border-border p-3"><label className="flex items-center gap-2 rounded-md border border-border bg-bg px-2 py-2"><Search className="size-4 text-muted"/><input className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar referencia…" aria-label="Buscar componente 3D"/></label>
          <div className="mt-2 flex max-h-36 flex-wrap gap-1 overflow-auto">{(board?[...new Set([...refs,...board.parts.map(p=>p.name)])].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})):refs).filter(r=>r.toLowerCase().includes(query.toLowerCase())).map(r=><button key={r} type="button" className={"rounded border px-2 py-1 font-mono text-xs "+(r===selected?"border-cyan-300 bg-cyan-400/20 text-cyan-100":"border-border bg-bg hover:border-cyan-400")} onClick={()=>actions.current?.select(r,true)}>{r}</button>)}</div>
        </div>
        <div className="p-3"><h3 className="mb-2 flex items-center gap-2 font-semibold"><Crosshair className="size-4 text-cyan-300"/> {selected||"Componente"}</h3>
          {selected?<><p className="mb-2 text-sm text-muted">{component?.device||"Modelo GLB"}</p>{component&&<p className="mb-2 text-xs text-muted">{component.side==="bottom"?"Cara inferior":"Cara superior"} · {pins.length} terminales</p>}
            {pins.length>0&&<div className="max-h-60 overflow-auto"><table className="w-full text-left text-xs"><thead><tr className="text-muted"><th className="py-1">Pin</th><th>Net</th></tr></thead><tbody>{pins.map((p,i)=><tr key={i} className={"border-t border-border "+(p.net&&p.net===net?"bg-cyan-400/15":"")}><td className="py-1 pr-2 font-mono">{p.name}</td><td className="break-all"><button className="w-full text-left hover:text-cyan-300" disabled={!diagnostic} onClick={()=>{chooseNet(p.net);if(board)setActiveCopper({kind:"pin",index:board.pins.indexOf(p)});}}>{p.net||"—"}</button></td></tr>)}</tbody></table></div>}
            {!local&&<Button size="sm" variant="quiet" className="mt-3" disabled={busy} onClick={()=>void openBoard()}>Localizar en 2D</Button>}</>:<p className="text-sm text-muted">Toca una pista o pin visible. Si seleccionas un componente, elige su terminal para seguir la red exacta.</p>}
        </div>
      </aside>
    </div>
  </section>;
}
