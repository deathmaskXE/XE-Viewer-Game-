import {useEffect,useMemo,useRef,useState} from "react";
import * as THREE from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {ArrowDown,ArrowUp,Box,Download,Layers,RotateCcw,ZoomIn,ZoomOut,ArrowLeft,Eye,Maximize2,PanelRight,Search,X} from "lucide-react";
import {Button} from "@/components/ui/button";
import type {Board,Side} from "@/lib/board/types";
import {generatePcbPlan,generatedFaceLayerIds,type GeneratedFace,type GeneratedPlan,type GeneratedSelection} from "@/lib/board/generated-pcb";
import {copperColor,TRACE_SELECTED_FILL,segmentRole,layerRole,type CopperAppearance,type LayerAssignments} from "@/lib/board/layers";
import {applyModelVisibility,createGeneratedHighlight,createGeneratedModel,disposeGenerated,exportGenerated,pickGenerated,type Model3D,type PickedPrimitive} from "./generated-pcb-mesh";

export type Props={board:Board;assignments:LayerAssignments;unitsPerMm:number;initialNet:string;initialSelection:GeneratedSelection|null;onSelectionChange:(net:string,selected:GeneratedSelection|null)=>void;onReturn:(net:string,selected:GeneratedSelection|null)=>void};
type SceneActions={view:(mode:"top"|"bottom"|"iso")=>void;zoom:(v:number)=>void;focus:(selection:GeneratedSelection)=>void;update:()=>void};
export default function GeneratedPcb3D(props:Props){
  const [plan,setPlan]=useState<GeneratedPlan|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let cancelled=false;setPlan(null);setError("");
    const timeout=setTimeout(()=>{try{const p=generatePcbPlan(props.board,props.assignments,props.unitsPerMm);if(!cancelled)setPlan(p);}catch(e){if(!cancelled)setError(e instanceof Error?e.message:"No se pudo generar la placa.");}},20);
    return()=>{cancelled=true;clearTimeout(timeout);};
  },[props.board,props.assignments,props.unitsPerMm]);
  if(!plan)return <section className="flex min-h-0 flex-1 flex-col bg-bg">
    <div className="border-b border-border p-2"><Button onClick={()=>props.onReturn(props.initialNet,props.initialSelection)}><ArrowLeft className="size-4"/>Volver al boardview</Button></div>
    <div role={error?"alert":"status"} className="m-auto max-w-md p-6 text-center">{error||"Generando PCB 3D a partir de la geometría del boardview…"}</div>
  </section>;
  return <GeneratedWorkspace key={plan.name+plan.format} {...props} plan={plan}/>;
}

function GeneratedWorkspace({board,assignments,unitsPerMm,plan,initialNet,initialSelection,onReturn,onSelectionChange}:Props&{plan:GeneratedPlan}){
  const [net,setNet]=useState(initialNet),[selection,setSelection]=useState<GeneratedSelection|null>(initialSelection);
  const [xray,setXray]=useState(true),[completeRoute,setCompleteRoute]=useState(true),[components,setComponents]=useState(true),[filters,setFilters]=useState(()=>generatedFaceLayerIds(plan,"top"));
  const [face,setFace]=useState<Side>("top"),[appearance,setAppearance]=useState<CopperAppearance>("mask");
  const selectFace=(mode:GeneratedFace,orient=false)=>{
    setFilters(generatedFaceLayerIds(plan,mode));
    setCompleteRoute(mode==="all");
    setFace(mode==="top"||mode==="bottom"?mode:"both");
    if(orient&&(mode==="top"||mode==="bottom"))actions.current?.view(mode);
  };
  const [inspector,setInspector]=useState(true),[netQuery,setNetQuery]=useState(""),[refQuery,setRefQuery]=useState("");
  const [ready,setReady]=useState(false),[error,setError]=useState(""),[exporting,setExporting]=useState(false),[exportNotice,setExportNotice]=useState("");
  const host=useRef<HTMLDivElement>(null),modelRef=useRef<Model3D|null>(null),actions=useRef<SceneActions|null>(null);
  const latest=useRef({net,selection,xray,completeRoute,components,filters,face,appearance});latest.current={net,selection,xray,completeRoute,components,filters,face,appearance};
  const mounted=useRef(true);
  const networks=useMemo(()=>[...new Set([...board.pins.map(p=>p.net),...board.nails.map(p=>p.net),...board.segments.map(s=>s.net??""),...(board.copperZones??[]).map(z=>z.net??"")].filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),[board]);
  const pinsByPart=useMemo(()=>{const map=new Map<number,number[]>();board.pins.forEach((p,i)=>{const v=map.get(p.part)??[];v.push(i);map.set(p.part,v);});return map;},[board]);
  const selectedPart=selection?.kind==="part"?selection.index:selection?.kind==="pin"?board.pins[selection.index]?.part:-1;
  const choose=(hit:PickedPrimitive|null)=>{
    if(!hit){setSelection(null);setNet("");return;}
    setSelection(hit.selection);
    if(hit.selection.kind==="part"){
      const names=[...new Set((pinsByPart.get(hit.selection.index)??[]).map(i=>board.pins[i].net).filter(Boolean))];
      setNet(names.length===1?names[0]:"");setInspector(true);
    }else setNet(hit.net);
  };
  const selectionChangeRef=useRef(onSelectionChange);selectionChangeRef.current=onSelectionChange;
  useEffect(()=>selectionChangeRef.current(net,selection),[net,selection]);
  const chooseRef=useRef(choose);chooseRef.current=choose;
  useEffect(()=>{
    const el=host.current;if(!el)return;mounted.current=true;setReady(false);setError("");
    let renderer:THREE.WebGLRenderer;
    try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});}catch{setError("WebGL no está disponible. Activa la aceleración gráfica.");return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.setClearColor(0x111b25);renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.domElement.style.cssText="width:100%;height:100%;display:block;touch-action:none";renderer.domElement.setAttribute("aria-label","PCB 3D generado interactivo");el.appendChild(renderer.domElement);
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(40,1,.01,10000);
    scene.add(new THREE.HemisphereLight(0xf8fcff,0x62738b,2.15));
    const key=new THREE.DirectionalLight(0xffffff,2.45);key.position.set(50,100,70);scene.add(key);
    const fill=new THREE.DirectionalLight(0xb2dbff,1.4);fill.position.set(-50,-70,-40);scene.add(fill);
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.10;
    let frame=0,stopped=false,dirty=true,highlight:THREE.Group|null=null;
    let model:Model3D;try{model=createGeneratedModel(plan);}catch(e){controls.dispose();renderer.dispose();renderer.domElement.remove();setError(e instanceof Error?e.message:"Error al generar la geometría.");return;}
    modelRef.current=model;scene.add(model.root);model.root.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(model.root);const radius=Math.max(.5,bounds.getSize(new THREE.Vector3()).length()/2);
    const fit=(view:"top"|"bottom"|"iso")=>{
      controls.target.copy(bounds.getCenter(new THREE.Vector3()));
      const aspect=Math.min(1,camera.aspect),distance=radius/Math.sin(camera.fov*Math.PI/360)/aspect*1.12;
      const dir=view==="top"?new THREE.Vector3(0,1,.001):view==="bottom"?new THREE.Vector3(0,-1,-.001):new THREE.Vector3(.33,latest.current.face==="bottom"?-1:1,.8).normalize();
      camera.position.copy(controls.target).addScaledVector(dir,distance);
      controls.minDistance=radius*.008;controls.maxDistance=radius*36;camera.near=Math.max(.001,radius*.0005);camera.far=radius*80;camera.updateProjectionMatrix();controls.update();dirty=true;
    };
    const resize=()=>{const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true;};
    const observer=new ResizeObserver(resize);observer.observe(el);resize();fit("iso");
    const refresh=()=>{
      const s=latest.current;
      const visible=applyModelVisibility(model,plan,s.filters,s.xray,s.components,s.face,s.appearance);
      if(highlight){scene.remove(highlight);disposeGenerated(highlight);}
      highlight=createGeneratedHighlight(plan,s.net,s.selection,visible,s.xray,s.components,s.completeRoute,s.face);scene.add(highlight);dirty=true;
    };
    actions.current={view:fit,zoom:f=>{camera.position.sub(controls.target).multiplyScalar(f).add(controls.target);controls.update();dirty=true;},focus:sel=>{
      const item=plan.primitives.find(p=>p.kind===sel.kind&&p.index===sel.index);if(!item)return;
      const target=new THREE.Vector3(...item.center),dir=camera.position.clone().sub(controls.target).normalize();
      controls.target.copy(target);camera.position.copy(target).addScaledVector(dir,Math.max(radius*.08,Math.max(...item.size)*4));controls.update();dirty=true;
    },update:refresh};
    const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let start=[0,0];
    const down=(e:PointerEvent)=>{start=[e.clientX,e.clientY];};
    const up=(e:PointerEvent)=>{
      if(e.button!==0||Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return;
      const rect=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);ray.setFromCamera(pointer,camera);
      ray.params.Line={threshold:Math.min(.15,radius*.003)};
      chooseRef.current(pickGenerated(model,ray,highlight));
    };
    renderer.domElement.addEventListener("pointerdown",down);renderer.domElement.addEventListener("pointerup",up);
    controls.addEventListener("change",()=>{dirty=true;});refresh();setReady(true);
    const draw=()=>{if(stopped)return;frame=requestAnimationFrame(draw);if(controls.update()||dirty){renderer.render(scene,camera);dirty=false;}};draw();
    return()=>{mounted.current=false;stopped=true;cancelAnimationFrame(frame);observer.disconnect();controls.dispose();renderer.domElement.removeEventListener("pointerdown",down);renderer.domElement.removeEventListener("pointerup",up);if(highlight)disposeGenerated(highlight);disposeGenerated(model.root);renderer.dispose();renderer.domElement.remove();modelRef.current=null;actions.current=null;};
  },[plan]);
  useEffect(()=>actions.current?.update(),[net,selection,xray,completeRoute,components,filters,face,appearance,ready]);
  const chooseNetwork=(name:string)=>{setNet(name);setSelection(null);};
  const exportFile=async()=>{
    const model=modelRef.current;if(!model||exporting)return;setExporting(true);setExportNotice("");
    try{
      const bytes=await exportGenerated(model,{version:1,board,assignments,unitsPerMm});
      if(!mounted.current)return;
      const url=URL.createObjectURL(new Blob([bytes],{type:"model/gltf-binary"})),a=document.createElement("a");
      a.href=url;a.download=(board.name.replace(/[^\p{L}\p{N}_. -]/gu,"_")||"XE_PCB")+"_generado.glb";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
      setExportNotice("GLB con redes guardado. Puedes reabrirlo en XE VIEWER.");
    }catch(e){if(mounted.current)setExportNotice(e instanceof Error?e.message:"No pude exportar el modelo.");}
    finally{if(mounted.current)setExporting(false);}
  };
  const routeStats=useMemo(()=>{
    const ids=new Set(plan.layers.filter(l=>l.role==="unknown").map(l=>l.id));
    const traces=net?plan.primitives.filter(p=>p.kind==="trace"&&p.net===net):[];
    const pins=new Set(net?plan.primitives.filter(p=>p.kind==="pin"&&p.net===net).map(p=>p.index):[]);
    const vias=new Set(net?plan.primitives.filter(p=>p.kind==="nail"&&p.net===net).map(p=>p.index):[]);
    const zones=net?plan.zones.filter(z=>z.net===net):[];
    return {traces:traces.length,reference:traces.filter(p=>p.layerIds.some(id=>ids.has(id))).length,pins:pins.size,vias:vias.size,zones:zones.length};
  },[net,plan]);
  const total=useMemo(()=>net?board.pins.filter(p=>p.net===net).length+board.nails.filter(p=>p.net===net).length+board.segments.filter(s=>s.net===net&&segmentRole(board,s,assignments)!=="graphic"&&Math.hypot(s.x2-s.x1,s.y2-s.y1)>0).length+(board.copperZones??[]).filter(z=>z.net===net&&layerRole(board,z.layer,assignments)!=="graphic").length:0,[net,board,assignments]);
  const represented=routeStats.traces+routeStats.pins+routeStats.vias+routeStats.zones;
  const currentPart=selectedPart>=0?board.parts[selectedPart]:null;
  return <section aria-label="Generador PCB 3D" className="flex min-h-0 flex-1 flex-col overflow-hidden bg-bg">
    <header className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-elevated px-3 py-2">
      <Button variant="quiet" onClick={()=>onReturn(net,selection)}><ArrowLeft className="size-4"/>Boardview 2D</Button>
      <div className="min-w-0 flex-1"><h2 className="flex items-center gap-2 font-semibold"><Box className="size-5 text-cyan-300"/> PCB 3D generado</h2><p className="truncate text-xs text-muted">{board.name} · {board.format} · modelo aproximado</p></div>
      <Button variant="primary" disabled={!ready||exporting} onClick={()=>void exportFile()}><Download className="size-4"/>{exporting?"Generando GLB…":"Exportar GLB"}</Button>
      <Button variant={inspector?"primary":"quiet"} aria-pressed={inspector} onClick={()=>setInspector(v=>!v)}><PanelRight className="size-4"/>Inspector 3D</Button>
    </header>
    <div className="flex flex-wrap items-center gap-1 border-b border-border bg-bg-elevated p-2">
      <Button size="sm" variant={face==="top"?"primary":"quiet"} aria-pressed={face==="top"} disabled={!ready} onClick={()=>selectFace("top",true)}><ArrowUp className="size-4"/>Superior</Button>
      <Button size="sm" variant={face==="bottom"?"primary":"quiet"} aria-pressed={face==="bottom"} disabled={!ready} onClick={()=>selectFace("bottom",true)}><ArrowDown className="size-4"/>Inferior</Button>
      <Button size="sm" variant="quiet" disabled={!ready} onClick={()=>actions.current?.view("iso")}><RotateCcw className="size-4"/>Isométrica</Button>
      <Button size="sm" variant="quiet" aria-label="Acercar PCB 3D" disabled={!ready} onClick={()=>actions.current?.zoom(.75)}><ZoomIn className="size-4"/></Button>
      <Button size="sm" variant="quiet" aria-label="Alejar PCB 3D" disabled={!ready} onClick={()=>actions.current?.zoom(1.33)}><ZoomOut className="size-4"/></Button>
      <Button size="sm" variant={appearance==="layers"?"primary":"quiet"} aria-pressed={appearance==="layers"} onClick={()=>setAppearance(v=>v==="mask"?"layers":"mask")}>{appearance==="mask"?"Máscara verde":"Colores por capa"}</Button>
      <Button size="sm" variant={xray?"primary":"quiet"} aria-pressed={xray} onClick={()=>setXray(v=>!v)}>Rayos X</Button>
      <Button size="sm" variant={completeRoute?"primary":"quiet"} aria-pressed={completeRoute} onClick={()=>setCompleteRoute(v=>!v)} title="Mostrar la red seleccionada incluso en capas ocultas, sin cambiar Rayos X"><Layers className="size-4"/>Red completa</Button>
      <Button size="sm" variant="quiet" aria-pressed={components} onClick={()=>setComponents(v=>!v)}><Eye className="size-4"/>{components?"Ocultar componentes":"Mostrar componentes"}</Button>
      <Button size="sm" variant="quiet" aria-label="Pantalla completa PCB 3D" onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void host.current?.parentElement?.requestFullscreen();}}><Maximize2 className="size-4"/></Button>
      {net&&<span role="status" className="ml-2 max-w-[30ch] truncate rounded border border-blue-500/50 bg-blue-500/15 px-2 py-1 font-mono text-xs text-blue-300">Red {net}</span>}
      {exportNotice&&<span role="status" className="text-xs text-muted">{exportNotice}</span>}
    </div>
    <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="relative min-h-[180px] min-w-0 flex-1 overflow-hidden bg-[#111b25]">
        <div ref={host} className="absolute inset-0"/>
        {!ready&&<div className="pointer-events-none absolute inset-0 grid place-items-center"><p role={error?"alert":"status"} className="max-w-sm rounded border border-border bg-bg-elevated p-4 text-center">{error||"Preparando modelo 3D…"}</p></div>}
        <div className="pointer-events-none absolute bottom-3 left-3 rounded border border-border bg-bg/90 px-3 py-2 text-xs text-muted">Rotar: arrastrar · Zoom: rueda · Desplazar: clic derecho<br/>Selecciona una pista, pad, vía o componente.</div>
      </div>
      {inspector&&<aside className="mesa-scroll flex max-h-[42vh] w-full shrink-0 flex-col overflow-y-auto border-t border-border bg-bg-elevated p-3 lg:max-h-none lg:w-[310px] lg:border-l lg:border-t-0">
        <div className="flex items-center gap-2"><h3 className="flex-1 font-semibold text-fg">Seguimiento de red</h3><button title="Cerrar inspector 3D" aria-label="Cerrar inspector 3D" onClick={()=>setInspector(false)}><X className="size-4"/></button></div>
        <div className="mt-2 flex items-center gap-2 rounded border border-border bg-bg px-2"><Search className="size-4 text-muted"/><input aria-label="Buscar red generada" className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" placeholder="Buscar señal…" value={netQuery} onChange={e=>setNetQuery(e.target.value)}/></div>
        <select aria-label="Seleccionar red generada" value={net} onChange={e=>chooseNetwork(e.target.value)} className="mt-2 w-full rounded border border-border bg-bg p-2 text-sm">
          <option value="">Seleccionar red</option>{net&&!net.toLowerCase().includes(netQuery.toLowerCase())&&<option value={net}>{net}</option>}
          {networks.filter(n=>n.toLowerCase().includes(netQuery.toLowerCase())).map(n=><option key={n} value={n}>{n}</option>)}
        </select>
        {net&&<div className="mt-2 rounded border border-blue-500/30 bg-blue-500/10 p-2"><p className="break-all font-mono text-xs text-blue-300">{net}</p><p className="text-xs text-muted">{routeStats.traces} tramos · {routeStats.pins} pads · {routeStats.vias} vías/puntos · {routeStats.zones} zonas</p><p className="text-xs text-muted">{represented} de {total} elementos registrados representados.</p>{routeStats.reference>0&&<p className="mt-1 text-xs text-amber-200">{routeStats.reference} tramos en planos de referencia (posición física sin confirmar).</p>}<p className="mt-1 text-xs text-blue-200">{completeRoute?"Selección azul global. Elige Superior o Inferior para aislar una cara.":"Selección limitada a las capas activas. Pulsa Red completa para mostrar toda la red."}</p><button className="mt-1 text-xs text-blue-300 underline" onClick={()=>chooseNetwork("")}>Limpiar selección</button></div>}
        {selection&&!net&&<p className="mt-2 text-xs text-blue-300">Elemento seleccionado {selection.index+1} · sin red identificada.</p>}
        <div className="mt-3 border-t border-border pt-3"><h3 className="flex items-center gap-1 font-semibold"><Layers className="size-4"/>Capas del archivo</h3>
          <div className="mt-2 flex flex-wrap gap-1">{(["top","bottom","exterior","inner","all"] as const).map(mode=><Button key={mode} size="sm" variant="quiet" onClick={()=>selectFace(mode,mode==="top"||mode==="bottom")}>{({top:"Frontal",bottom:"Trasera",exterior:"Ambas caras",inner:"Internas",all:"Todas"})[mode]}</Button>)}</div>
          <div className="mt-2 grid grid-cols-2 gap-1">{plan.layers.map(l=><button key={l.id} aria-pressed={filters.has(l.id)} className={"flex min-w-0 items-center gap-1 rounded border px-2 py-1 text-left text-xs "+(filters.has(l.id)?"border-border bg-bg":"border-transparent opacity-50")} onClick={()=>setFilters(prev=>{const next=new Set(prev);if(next.has(l.id))next.delete(l.id);else next.add(l.id);return next;})}><span className="size-2.5 shrink-0 rounded-full" style={{background:copperColor(l.role,appearance)}}/><span className="truncate" title={l.label}>{l.label}</span></button>)}</div>
          <p className="mt-2 flex items-center gap-1 text-xs text-muted"><span className="size-2.5 rounded-full" style={{background:TRACE_SELECTED_FILL}}/>Azul: red seleccionada.</p>{plan.layers.some(l=>l.role==="unknown")&&<p className="mt-1 text-xs text-amber-200">Ref.: ubicación por cara del dibujo, no profundidad física confirmada. Activa Rayos X para ver capas internas.</p>}
        </div>
        <div className="mt-3 border-t border-border pt-3"><h3 className="font-semibold">Componentes</h3><input aria-label="Buscar componente generado" className="mt-2 w-full rounded border border-border bg-bg p-2 text-sm" placeholder="Referencia" value={refQuery} onChange={e=>setRefQuery(e.target.value)}/>
          <div className="mt-1 flex max-h-28 flex-wrap gap-1 overflow-auto">{board.parts.map((p,i)=>({p,i})).filter(({p})=>p.name.toLowerCase().includes(refQuery.toLowerCase())).slice(0,100).map(({p,i})=><button key={i} className={"rounded border px-2 py-1 text-xs "+(selectedPart===i?"border-blue-400 text-blue-300":"border-border")} onClick={()=>{const sel={kind:"part" as const,index:i};choose({selection:sel,net:""});if(p.side!=="both"&&face!==p.side){selectFace(p.side,true);}actions.current?.focus(sel);}}>{p.name}</button>)}</div>
          {currentPart&&<div className="mt-2 rounded border border-border p-2"><p className="text-sm font-semibold">{currentPart.name}</p><p className="text-xs text-muted">{currentPart.device||"Huella"} · cuerpo aproximado</p><div className="mt-1 max-h-44 overflow-auto">{(pinsByPart.get(selectedPart)??[]).map(i=><button key={i} className="flex w-full gap-2 border-t border-border px-1 py-1 text-left text-xs hover:bg-bg-subtle" onClick={()=>choose({selection:{kind:"pin",index:i},net:board.pins[i].net})}><span className="shrink-0 font-mono">{board.pins[i].name||"—"}</span><span className="break-all">{board.pins[i].net||"sin red"}</span></button>)}</div></div>}
        </div>
        <details className="mt-3 border-t border-border pt-3 text-xs" open><summary className="cursor-pointer font-semibold text-amber-200">Precisión y cobertura</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-muted">{plan.notes.map(n=><li key={n}>{n}</li>)}</ul>
        </details>
      </aside>}
    </div>
    <footer className="border-t border-border bg-bg-elevated px-3 py-2 text-xs text-muted">{plan.stats.parts} componentes aproximados · {plan.stats.traces} tramos · {plan.layers.length} superficies/capas representadas · {plan.thickness.toFixed(2)} mm de laminado{plan.stats.unplacedTraces? ` · ${plan.stats.unplacedTraces} tramos en planos de referencia`:""}</footer>
  </section>;
}
