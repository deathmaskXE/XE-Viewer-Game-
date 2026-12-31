import {useEffect,useMemo,useRef,useState} from "react";
import { ArrowDown,ArrowUp,Box,Link2,LockKeyhole,Maximize2,RotateCcw,Unplug,ZoomIn,ZoomOut } from "lucide-react";
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {Button} from "@/components/ui/button";
import {parseKicad} from "@/lib/board/kicad";
import {boardPointToWorld,pickSurfaceCopper,type SurfaceSelection} from "@/lib/board/route3d";
import {BOARD_LABELS,CONTACT_GROUPS,buildInterconnect,connectedNetworks,pinPoint,register1914,type Board1914Id,type Boards1914,type Contact1914,type Link1914,type ScopedNet} from "@/lib/board/interconnect1914";
import type {AssetResolver} from "@/lib/board/protected3d";
import {PCB_1914,batchStatic,releaseModel,type Pcb1914} from "./Pcb3D";
import {makeRoute,makeSignalFlow,prepareBoardSkin} from "./pcb3d-geometry";

const BASE=import.meta.env.BASE_URL+"models/xbox1914/";
type Model={id:Board1914Id;root:THREE.Group;model:THREE.Object3D;skin:Awaited<ReturnType<typeof prepareBoardSkin>>;components:Map<string,THREE.Object3D>};
type Selection=ScopedNet&{reference:string;pin?:string;surface?:SurfaceSelection;linkId?:string};
type Options={mode:"assembled"|"exploded";spacing:number;xray:boolean;flow:boolean;blue:boolean;inferred:boolean;components:boolean};
type Actions={fit:(v:"top"|"bottom"|"iso")=>void;zoom:(m:number)=>void;update:(options:Options,selection:Selection|null)=>void;focus:(contact:Contact1914)=>void};
type Props={resolveAsset:AssetResolver;onBoard:(entry:Pcb1914,reference:string,net:string,selection?:SurfaceSelection|null)=>Promise<void>;onLock:()=>void};
const statusLabel=(s:Link1914["status"])=>s==="matched"?"Coincide":s==="inferred"?"Inferida":"Revisar";
const statusColor=(s:Link1914["status"])=>s==="matched"?"text-emerald-300":s==="inferred"?"text-cyan-300":"text-amber-300";

export default function Interconnect3D({resolveAsset,onBoard,onLock}:Props){
  const [boards,setBoards]=useState<Boards1914|null>(null),[links,setLinks]=useState<Link1914[]>([]),[group,setGroup]=useState("P1");
  const [selection,setSelection]=useState<Selection|null>(null),[query,setQuery]=useState("");
  const [options,setOptions]=useState<Options>({mode:"exploded",spacing:32,xray:false,flow:true,blue:true,inferred:true,components:true});
  const [loading,setLoading]=useState("Preparando las tres placas…"),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [alignment,setAlignment]=useState<{soc:number;power:number}|null>(null);
  const host=useRef<HTMLDivElement>(null),actions=useRef<Actions|null>(null);
  const latest=useRef({options,selection});latest.current={options,selection};
  const graph=useMemo(()=>selection?connectedNetworks(links,selection,options.inferred):{networks:[],links:[]},[links,selection,options.inferred]);
  const linked=links.find(l=>l.id===selection?.linkId);
  const shown=links.filter(l=>l.group===group&&(!query||[l.a.pin,l.a.net,l.b.net,l.id].some(v=>v.toLowerCase().includes(query.toLowerCase()))));
  const choose=(l:Link1914,side:"a"|"b"="a",focus=false)=>{
    const c=l[side];setGroup(l.group);setSelection({board:c.board,net:c.net,reference:c.ref,pin:c.pin,surface:{kind:"pin",index:c.index},linkId:l.id});if(focus)actions.current?.focus(c);
  };
  useEffect(()=>{actions.current?.update(options,selection);},[options,selection,boards]);
  useEffect(()=>{
    const el=host.current;if(!el)return;
    let renderer:THREE.WebGLRenderer;
    try{renderer=new THREE.WebGLRenderer({antialias:true});}catch{setError("WebGL no está disponible. Activa la aceleración gráfica.");setLoading("");return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));renderer.setClearColor(0x101820);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.82;
    const canvas=renderer.domElement;canvas.style.cssText="width:100%;height:100%;display:block;touch-action:none;cursor:crosshair";canvas.setAttribute("aria-label","Ensamblaje interactivo de tres placas Xbox 1914");el.appendChild(canvas);
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(42,1,.00005,10),controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.dampingFactor=.1;
    const light=new THREE.HemisphereLight(0xffffff,0x67788c,1.15),key=new THREE.DirectionalLight(0xffffff,1.6),fill=new THREE.DirectionalLight(0xc5e3ff,.85);key.position.set(2,5,3);fill.position.set(-3,-4,-2);scene.add(light,key,fill);
    const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment(),env=pmrem.fromScene(room,.04);scene.environment=env.texture;scene.environmentIntensity=.8;room.dispose();pmrem.dispose();
    let stopped=false,frame=0,dirty=true,ready=false,localBoards:Boards1914|null=null,localLinks:Link1914[]=[],lastMode="",lastSpacing=-1,lastShape="",lastSelection="",lastFlow=0;
    const abort=new AbortController(),models=new Map<Board1914Id,Model>(),overlays:THREE.Object3D[]=[],flows:ReturnType<typeof makeSignalFlow>[]=[],bridges=new THREE.Group();scene.add(bridges);
    const pulses:{mesh:THREE.Mesh;from:THREE.Vector3;to:THREE.Vector3;phase:number}[]=[];
    const disposeOverlay=()=>{for(const o of overlays){o.removeFromParent();releaseModel(o);}overlays.length=0;flows.length=0;releaseModel(bridges);bridges.clear();pulses.length=0;};
    const resize=()=>{if(!el.clientWidth||!el.clientHeight)return;renderer.setSize(el.clientWidth,el.clientHeight,false);camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();dirty=true;};
    const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(el);resize();controls.addEventListener("change",()=>dirty=true);
    const fit=(v:"top"|"bottom"|"iso")=>{
      if(!ready)return;
      const bounds=new THREE.Box3();models.forEach(m=>{bounds.expandByObject(m.model);});
      const radius=Math.max(bounds.getSize(new THREE.Vector3()).length()/2,.005);
      controls.target.copy(bounds.getCenter(new THREE.Vector3()));
      const dir=v==="top"?new THREE.Vector3(0,1,.0001):v==="bottom"?new THREE.Vector3(0,-1,-.0001):new THREE.Vector3(.36,.77,1).normalize();
      camera.position.copy(controls.target).addScaledVector(dir,radius*2.45/Math.min(1,camera.aspect||1));controls.minDistance=.0007;controls.maxDistance=radius*30;camera.near=.00005;camera.far=radius*50;camera.updateProjectionMatrix();controls.update();dirty=true;
    };
    const contactWorld=(c:Contact1914)=>{const b=localBoards![c.board],p=pinPoint(localBoards!,c);const point=new THREE.Vector3(...boardPointToWorld(b,p,c.layer));point.y+=c.layer==="F.Cu"?.00013:-.00013;return models.get(c.board)!.root.localToWorld(point);};
    const focusContact=(c:Contact1914)=>{if(!ready)return;const p=contactWorld(c),dir=camera.position.clone().sub(controls.target).normalize();controls.target.copy(p);camera.position.copy(p).addScaledVector(dir,.018);controls.update();dirty=true;};
    const update=(o:Options,s:Selection|null)=>{
      if(!ready||!localBoards)return;
      const changedMode=lastMode!==o.mode;
      const changedPlacement=changedMode||lastSpacing!==o.spacing;
      if(changedPlacement){
        const extra=o.mode==="exploded"?o.spacing/1000:0;
        // The in-plane positions are fitted from pads; no mechanical stack-height is supplied.
        models.get("mcu")!.root.position.y=0;models.get("soc")!.root.position.y=-.003-extra;models.get("power")!.root.position.y=.010+extra;
        for(const m of models.values())m.root.updateMatrixWorld(true);
        lastMode=o.mode;lastSpacing=o.spacing;dirty=true;
      }
      for(const m of models.values()){m.skin.xray(o.xray);for(const component of m.components.values())component.visible=o.components;}
      const shape=[o.xray,o.blue,o.flow,o.inferred,o.components].join("|"),sel=s?JSON.stringify(s):"";
      if(!changedPlacement&&shape===lastShape&&sel===lastSelection){dirty=true;return;}lastShape=shape;lastSelection=sel;disposeOverlay();
      if(s){
        const network=connectedNetworks(localLinks,s,o.inferred);
        const targets=network.networks.length?network.networks:[s];
        for(const n of targets){
          const b=localBoards[n.board],m=models.get(n.board)!,layers=new Set(o.xray?b.copperStack??["F.Cu","B.Cu"]:["F.Cu","B.Cu"]);
          const sel=n.board===s.board&&n.net===s.net?s.surface??null:null;
          if(o.blue){const route=makeRoute(b,n.net,layers,o.xray,sel);m.root.add(route);overlays.push(route);}
          if(o.flow){const flow=makeSignalFlow(b,n.net,layers,o.xray,sel);m.root.add(flow.root);overlays.push(flow.root);flows.push(flow);}
        }
        // Inter-board links are diagrammatic guides between actual pad centers, not copper.
        for(const [i,l] of network.links.entries()){
          const from=contactWorld(l.a),to=contactWorld(l.b),vector=to.clone().sub(from),length=vector.length();
          if(length<.00001)continue;
          const mesh=new THREE.Mesh(new THREE.CylinderGeometry(.00015,.00015,length,8),new THREE.MeshBasicMaterial({color:l.status==="inferred"?0x21b9d7:0x278dff,transparent:true,opacity:.75,depthWrite:false}));mesh.position.copy(from).addScaledVector(vector,.5);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),vector.normalize());mesh.visible=o.blue;bridges.add(mesh);
          if(o.flow){const pulse=new THREE.Mesh(new THREE.SphereGeometry(.00035,10,8),new THREE.MeshBasicMaterial({color:0x46ff8b,toneMapped:false}));pulse.position.copy(from);bridges.add(pulse);pulses.push({mesh:pulse,from,to,phase:(i*.173)%1});}
        }
      }
      dirty=true;if(changedMode)fit("iso");
    };
    actions.current={fit,zoom:m=>{camera.position.sub(controls.target).multiplyScalar(m).add(controls.target);controls.update();dirty=true;},update,focus:focusContact};
    const mouse=new THREE.Vector2(),ray=new THREE.Raycaster();let down:[number,number]=[0,0];
    // The skin is a rectangular alpha-masked texture. Ignore its transparent
    // pixels so a PCB behind an empty cutout can be picked normally.
    const sampleCanvas=document.createElement("canvas");sampleCanvas.width=sampleCanvas.height=1;
    const sample=sampleCanvas.getContext("2d",{willReadFrequently:true});
    const visibleHit=(h:THREE.Intersection)=>{
      let p:THREE.Object3D|null=h.object;while(p){if(!p.visible)return false;p=p.parent;}
      if(h.uv&&h.object instanceof THREE.Mesh&&h.object.material instanceof THREE.MeshBasicMaterial&&h.object.material.map&&sample){
        const tex=h.object.material.map,image=tex.image as HTMLImageElement;
        if(image?.width&&image?.height){try{const uv=tex.transformUv(h.uv.clone()),x=Math.min(image.width-1,Math.max(0,Math.floor(uv.x*image.width))),y=Math.min(image.height-1,Math.max(0,Math.floor(uv.y*image.height)));sample.clearRect(0,0,1,1);sample.drawImage(image,x,y,1,1,0,0,1,1);if(sample.getImageData(0,0,1,1).data[3]<115)return false;}catch{/* same-origin supplied textures normally allow sampling */}}
      }
      return true;
    };
    const onDown=(e:PointerEvent)=>{down=[e.clientX,e.clientY];};
    const onUp=(e:PointerEvent)=>{
      if(!ready||!localBoards||e.button!==0||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;
      const rect=canvas.getBoundingClientRect();mouse.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);ray.setFromCamera(mouse,camera);
      // Pick the nearest exposed physical face, never the other board through solid laminate.
      const hits=ray.intersectObjects([...models.values()].flatMap(m=>[m.model,m.skin.skin]),true).filter(visibleHit);
      const hit=hits[0];if(!hit)return;
      let node:THREE.Object3D|null=hit.object,which:Model|undefined,ref="";
      while(node){for(const m of models.values()){if(m.components.get(node.name)===node)ref=node.name;if(m.root===node)which=m;}node=node.parent;}
      if(!which)return;
      const b=localBoards[which.id],localOrigin=which.root.worldToLocal(ray.ray.origin.clone()),localHit=which.root.worldToLocal(hit.point.clone()),dir=which.root.worldToLocal(ray.ray.origin.clone().add(ray.ray.direction)).sub(localOrigin).normalize();
      const layer=dir.y<0?"F.Cu":"B.Cu",y=layer==="F.Cu"?which.skin.bounds.max.y+.000051:which.skin.bounds.min.y-.000051;
      const point=new THREE.Ray(localOrigin,dir).intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-y),new THREE.Vector3());
      // On a connector body, reveal the pin list rather than guessing a hidden terminal.
      if(ref){const relevant=localLinks.filter(l=>[l.a,l.b].some(c=>c.board===which!.id&&c.ref===ref));if(relevant.length&&Math.abs(localHit.y-y)>.00025){setGroup(relevant[0].group);setQuery("");setSelection(null);return;}}
      if(point&&Math.abs(point.y-localHit.y)<.0015){
        const tolerance=Math.min(.32,Math.max(.045,camera.position.distanceTo(hit.point)*2*Math.tan(camera.fov*Math.PI/360)/rect.height*4*1000))*b.unitsPerMm;
        const result=pickSurfaceCopper(b,layer,point.x*1000*b.unitsPerMm,-point.z*1000*b.unitsPerMm,tolerance);
        if(result){const link=localLinks.find(l=>[l.a,l.b].some(c=>c.board===which!.id&&c.ref===result.reference&&c.pin===result.pin));if(link){setGroup(link.group);setQuery("");}
          setSelection({board:which.id,net:result.net,reference:result.reference,pin:result.pin,surface:{kind:result.kind,index:result.index},linkId:link?.id});return;}
      }
      if(ref){const part=b.parts.findIndex(p=>p.name===ref),pins=b.pins.filter(p=>p.part===part),nets=[...new Set(pins.map(p=>p.net).filter(Boolean))];if(nets.length===1){setSelection({board:which.id,net:nets[0],reference:ref});return;}}
      setSelection(null);
    };
    canvas.addEventListener("pointerdown",onDown);canvas.addEventListener("pointerup",onUp);
    const load=async()=>{
      try{
        const entries=await Promise.all(PCB_1914.map(async e=>{const response=await fetch(BASE+e.file+".kicad_pcb",{signal:abort.signal});if(!response.ok)throw Error("No se pudo abrir "+e.label);return [e.id,parseKicad(e.file,await response.text())] as const;}));
        if(stopped)return;localBoards=Object.fromEntries(entries) as Boards1914;localLinks=buildInterconnect(localBoards);const soc=register1914(localBoards,localLinks,"soc"),power=register1914(localBoards,localLinks,"power");
        if(soc.maxMm>1||power.maxMm>1)throw Error("Los contactos de las fuentes no permiten registrar las placas con precisión.");
        setAlignment({soc:soc.rmsMm,power:power.rmsMm});
        for(const e of PCB_1914){
          if(stopped)return;setLoading("Cargando "+e.label+"…");
          const asset=await resolveAsset(e.file+".glb",abort.signal);let model:THREE.Object3D;
          try{model=(await new GLTFLoader().loadAsync(asset.url)).scene;}finally{asset.release();}
          if(stopped){releaseModel(model);return;}
          const components=new Map<string,THREE.Object3D>(),b=localBoards[e.id],names=new Set(b.parts.map(p=>p.name));
          model.traverse(n=>{if(names.has(n.name)&&!components.has(n.name))components.set(n.name,n);});
          // Fail safely if source coordinate convention changes.
          let checked=0,matched=0;model.updateMatrixWorld(true);
          for(const part of b.parts){const n=components.get(part.name);if(!n||!part.center)continue;checked++;const p=n.getWorldPosition(new THREE.Vector3());if(Math.hypot(p.x-part.center.x/b.unitsPerMm/1000,p.z+part.center.y/b.unitsPerMm/1000)<.00012)matched++;}
          if(checked<3||matched/checked<.7){releaseModel(model);throw Error("El modelo y el boardview no están alineados: "+e.label);}
          batchStatic(model,new Set(components.values()));
          let skin:Model["skin"];try{skin=await prepareBoardSkin(model,new Set(components.values()),BASE,e.file,resolveAsset,abort.signal);}catch(err){releaseModel(model);throw err;}
          if(stopped){releaseModel(model);releaseModel(skin.skin);return;}
          const root=new THREE.Group();root.add(model,skin.skin);root.name=e.label;
          if(e.id!=="mcu"){const r=e.id==="soc"?soc:power;root.position.set(r.x/1000,0,r.z/1000);root.quaternion.setFromAxisAngle(new THREE.Vector3(0,1,0),r.yaw);if(r.flip)root.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI));}
          scene.add(root);models.set(e.id,{id:e.id,root,model,skin,components});dirty=true;
        }
        if(stopped)return;ready=true;setBoards(localBoards);setLinks(localLinks);setLoading("");update(latest.current.options,latest.current.selection);fit("iso");
      }catch(e){if(!stopped){setError(e instanceof Error?e.message:"No se pudieron cargar las placas.");setLoading("");}}
    };
    void load();
    const animate=()=>{if(stopped)return;frame=requestAnimationFrame(animate);const now=performance.now();if((flows.length||pulses.length)&&now-lastFlow>32){flows.forEach(f=>f.tick(now/1000));for(const p of pulses)p.mesh.position.lerpVectors(p.from,p.to,(now/1100+p.phase)%1);lastFlow=now;dirty=true;}if(controls.update()||dirty){renderer.render(scene,camera);dirty=false;}};animate();
    return()=>{stopped=true;abort.abort();cancelAnimationFrame(frame);resizeObserver.disconnect();controls.dispose();canvas.removeEventListener("pointerdown",onDown);canvas.removeEventListener("pointerup",onUp);disposeOverlay();models.forEach(m=>releaseModel(m.root));env.dispose();renderer.dispose();canvas.remove();actions.current=null;};
  },[resolveAsset]);
  const toggle=<K extends keyof Options,>(k:K,v:Options[K])=>setOptions(o=>({...o,[k]:v}));
  const openBoard=async()=>{if(!selection)return;setBusy(true);try{await onBoard(PCB_1914.find(x=>x.id===selection.board)!,selection.reference,selection.net,selection.surface);}catch(e){setError(e instanceof Error?e.message:"No se pudo abrir el boardview.");}finally{setBusy(false);}};
  const enabled=!!boards&&!error;
  return <section className="flex min-h-0 flex-1 flex-col bg-bg" aria-label="XE PCB Interconnect 3D">
    <header className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-elevated px-3 py-2">
      <div className="mr-2"><h2 className="flex items-center gap-2 font-semibold"><Link2 className="size-5 text-cyan-300"/> XE PCB INTERCONNECT 3D</h2><p className="text-xs text-muted">Xbox Series 1914 · MCU / SOC / Power Button</p></div>
      <Button size="sm" variant={options.mode==="assembled"?"primary":"quiet"} onClick={()=>toggle("mode","assembled")}><Box className="size-4"/> Ensamblada</Button>
      <Button size="sm" variant={options.mode==="exploded"?"primary":"quiet"} onClick={()=>toggle("mode","exploded")}><Unplug className="size-4"/> Explotada</Button>
      {options.mode==="exploded"&&<label className="flex items-center gap-2 text-xs text-muted">Separación <input type="range" min="4" max="70" value={options.spacing} onChange={e=>toggle("spacing",Number(e.target.value))} className="w-24 accent-cyan-400" aria-label="Separación de placas"/> {options.spacing} mm</label>}
      <Button size="sm" variant="quiet" onClick={onLock}><LockKeyhole className="size-4"/> Bloquear 3D</Button>
    </header>
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="relative flex min-h-[280px] flex-1 flex-col overflow-hidden">
        <div className="flex flex-wrap gap-1 border-b border-border bg-bg-elevated px-2 py-1">
          <Button size="sm" variant="quiet" disabled={!enabled} onClick={()=>actions.current?.fit("top")}><ArrowUp className="size-4"/> Superior</Button>
          <Button size="sm" variant="quiet" disabled={!enabled} onClick={()=>actions.current?.fit("bottom")}><ArrowDown className="size-4"/> Inferior</Button>
          <Button size="sm" variant="quiet" disabled={!enabled} onClick={()=>actions.current?.fit("iso")}><RotateCcw className="size-4"/> Ajustar</Button>
          <Button size="sm" variant="quiet" aria-label="Acercar" disabled={!enabled} onClick={()=>actions.current?.zoom(.75)}><ZoomIn className="size-4"/></Button>
          <Button size="sm" variant="quiet" aria-label="Alejar" disabled={!enabled} onClick={()=>actions.current?.zoom(1.33)}><ZoomOut className="size-4"/></Button>
          <Button size="sm" variant={options.xray?"primary":"quiet"} aria-pressed={options.xray} onClick={()=>toggle("xray",!options.xray)}>Rayos X</Button>
          <Button size="sm" variant={options.blue?"primary":"quiet"} aria-pressed={options.blue} onClick={()=>toggle("blue",!options.blue)}>Red azul</Button>
          <Button size="sm" variant={options.flow?"primary":"quiet"} aria-pressed={options.flow} onClick={()=>toggle("flow",!options.flow)}>Signal Flow</Button>
          <Button size="sm" variant="quiet" onClick={()=>toggle("components",!options.components)}>{options.components?"Ocultar componentes":"Mostrar componentes"}</Button>
          <Button size="sm" variant="quiet" onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void host.current?.parentElement?.requestFullscreen();}} aria-label="Pantalla completa"><Maximize2 className="size-4"/></Button>
        </div>
        <div ref={host} className="min-h-0 flex-1 bg-[#101820]"/>
        {(loading||error)&&<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"><div className="max-w-md rounded-xl border border-border bg-bg-elevated p-5 text-center shadow-xl" role={error?"alert":"status"}>{error||loading}</div></div>}
        <div className="pointer-events-none absolute bottom-3 left-3 max-w-[85%] rounded-lg border border-border bg-[#101820e8] px-3 py-2 text-xs text-muted">
          {options.mode==="assembled"?"Alineación por contactos · altura ilustrativa":"Separación ilustrativa · enlaces entre pads"}<br/> {selection?"Azul: red seleccionada · verde: flujo visual (no corriente medida)":"Selecciona un pad o conector; gira con el ratón."}
        </div>
      </div>
      <aside className="flex max-h-[45vh] w-full shrink-0 flex-col overflow-y-auto border-t border-border bg-bg-elevated p-3 md:max-h-none md:w-[340px] md:border-l md:border-t-0">
        <div className="mb-3"><h3 className="font-semibold">Conexiones entre placas</h3><p className="text-xs text-muted">{links.length?links.length+" contactos · "+links.filter(l=>l.status==="review").length+" discrepancias": "Leyendo los boardviews de origen…"}</p></div>
        <label className="mb-2 text-xs text-muted">Conector
          <select value={group} onChange={e=>{setGroup(e.target.value);setQuery("");}} className="mt-1 w-full rounded border border-border bg-bg px-2 py-2 text-sm text-fg">
            {CONTACT_GROUPS.map(g=><option key={g.id} value={g.id}>{g.id} · MCU ↔ {BOARD_LABELS[g.to]}</option>)}
          </select>
        </label>
        <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar pin o red" aria-label="Buscar pin o red" className="mb-2 w-full rounded border border-border bg-bg px-2 py-2 text-sm"/>
        <label className="mb-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={options.inferred} onChange={e=>toggle("inferred",e.target.checked)} className="accent-cyan-400"/> Incluir correspondencias inferidas</label>
        <div className="mb-2 grid grid-cols-[42px_minmax(0,1fr)_minmax(0,1fr)] gap-1 text-[11px] text-muted"><span>Pin</span><span>MCU</span><span>{group.startsWith("J")?"Power Button":"SOC"}</span></div>
        <div className="space-y-1">
          {shown.map(l=><div key={l.id} className={"rounded border p-1.5 "+(selection?.linkId===l.id?"border-cyan-400 bg-cyan-400/10":"border-border bg-bg")}>
            <div className="grid grid-cols-[42px_minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-1 text-xs">
              <button title="Seleccionar y enfocar contacto MCU" className="rounded px-1 py-1 text-left font-mono text-cyan-300 hover:bg-bg-elevated" onClick={()=>choose(l,"a",true)}>{l.a.pin}</button>
              <button title={l.a.net} className="break-all rounded py-1 text-left hover:bg-bg-elevated" onClick={()=>choose(l,"a")}>{l.a.net||"—"}</button>
              <button title={l.b.net} className="break-all rounded py-1 text-left hover:bg-bg-elevated" onClick={()=>choose(l,"b")}>{l.b.net||"—"}</button>
            </div><p className={"text-[10px] "+statusColor(l.status)} title={l.reason}>{statusLabel(l.status)}</p>
          </div>)}
        </div>
        {selection&&<div className="mt-3 space-y-2 rounded-lg border border-border bg-bg p-3 text-sm">
          <div className="flex items-center justify-between gap-2"><strong>{BOARD_LABELS[selection.board]} · {selection.reference||"Pista"} {selection.pin&&"· "+selection.pin}</strong><button className="text-xs text-muted hover:text-fg" onClick={()=>setSelection(null)}>Limpiar</button></div>
          <p className="break-all font-mono text-cyan-300">{selection.net||"Sin red asignada"}</p>
          {linked&&<p className={"text-xs "+statusColor(linked.status)}>{linked.reason}</p>}
          {graph.networks.map(n=><div key={n.board+":"+n.net} className="flex items-start justify-between gap-2 text-xs"><span>{BOARD_LABELS[n.board]}</span><span className="break-all text-right font-mono text-cyan-300">{n.net}</span></div>)}
          {graph.links.length>0&&<p className="text-xs text-muted">{graph.links.length} enlaces incluidos · {graph.links.filter(l=>l.status==="inferred").length} inferidos</p>}
          <Button size="sm" variant="quiet" disabled={busy} onClick={()=>void openBoard()}>{busy?"Abriendo…":"Abrir boardview 2D"}</Button>
        </div>}
        <p className="mt-3 text-[11px] leading-relaxed text-muted">Correspondencias por pin y red de tus fuentes KiCad. Los enlaces inferidos requieren verificar continuidad física. Las discrepancias no se unen automáticamente. {alignment&&"Error de registro plano: SOC "+alignment.soc.toFixed(2)+" mm; Power "+alignment.power.toFixed(2)+" mm."}</p>
      </aside>
    </div>
  </section>;
}
