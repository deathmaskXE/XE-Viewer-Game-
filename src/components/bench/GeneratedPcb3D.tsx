import {useEffect,useMemo,useRef,useState} from "react";
import * as THREE from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {ArrowDown,ArrowUp,Box,Download,Layers,RotateCcw,ZoomIn,ZoomOut,ArrowLeft,Eye,Maximize2,PanelRight,Search,X,Columns2,FolderOpen,LockKeyhole} from "lucide-react";
import {Button} from "@/components/ui/button";
import {DiagnosticControls,PointRouteStatus,SmartNetInspector} from "./DiagnosticControls";
import {buildFlowSpans,findPointRoute,type CopperPoint} from "@/lib/board/diagnostic-route";
import {CopperAppearanceControl} from "./CopperAppearanceControl";
import {generatedViewLayerIds,generatedOpeningLayerIds,generatedXrayLayerIds,generatedPaneLayerIds,generatedViewRects,opaqueFaceLayerIds,type ViewRect} from "@/lib/board/generated-view";
import type {Board,Side} from "@/lib/board/types";
import {generatePcbPlan,generatedFaceLayerIds,type GeneratedFace,type GeneratedPlan,type GeneratedSelection} from "@/lib/board/generated-pcb";
import {copperColor,TRACE_SELECTED_FILL,segmentRole,layerRole,type CopperAppearance,type LayerAssignments} from "@/lib/board/layers";
import {applyModelVisibility,createGeneratedHighlight,createGeneratedFlow,createGeneratedModel,disposeGenerated,exportGenerated,pickGenerated,type Model3D,type PickedPrimitive,type GeneratedFlow} from "./generated-pcb-mesh";

export type Props={board:Board;assignments:LayerAssignments;unitsPerMm:number;initialNet:string;initialSelection:GeneratedSelection|null;onSelectionChange:(net:string,selected:GeneratedSelection|null)=>void;onReturn:(net:string,selected:GeneratedSelection|null)=>void;onOpenBoard:()=>void;onLock:()=>void};
type SceneActions={view:(mode:"top"|"bottom"|"both"|"iso")=>void;zoom:(v:number)=>void;focus:(selection:GeneratedSelection)=>void;update:()=>void};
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

function GeneratedWorkspace({board,assignments,unitsPerMm,plan,initialNet,initialSelection,onReturn,onSelectionChange,onOpenBoard,onLock}:Props&{plan:GeneratedPlan}){
  const [net,setNet]=useState(initialNet),[selection,setSelection]=useState<GeneratedSelection|null>(initialSelection);
  const [xray,setXray]=useState(false),[completeRoute,setCompleteRoute]=useState(true),[components,setComponents]=useState(true),[filters,setFilters]=useState(()=>generatedOpeningLayerIds(plan));
  const [face,setFace]=useState<Side>("top"),[dual,setDual]=useState(false),[appearance,setAppearance]=useState<CopperAppearance>("mask");
  const [clean,setClean]=useState(false),[illuminate,setIlluminate]=useState(true),[flow,setFlow]=useState(true),[pathMode,setPathMode]=useState(false);
  const [origin,setOrigin]=useState<CopperPoint|null>(null),[dest,setDest]=useState<CopperPoint|null>(null);
  const pointRoute=useMemo(()=>origin&&dest?findPointRoute(board,origin,dest,assignments):null,[board,origin,dest,assignments]);
  const flowSpans=useMemo(()=>pathMode&&pointRoute?pointRoute.spans:buildFlowSpans(board,net,selection&&["trace","pin","nail"].includes(selection.kind)?selection as CopperPoint:null,assignments),[board,net,selection,assignments,pathMode,pointRoute]);
  const routeFilter=useMemo(()=>pathMode&&pointRoute?{segments:new Set(pointRoute.segments),vias:new Set(pointRoute.vias),points:[origin!,dest!]}:undefined,[pathMode,pointRoute,origin,dest]);
  const selectFace=(mode:GeneratedFace,orient=false)=>{
    const explicitInner=mode==="inner"||mode==="all";
    if(explicitInner)setXray(true);
    setFilters(explicitInner?generatedViewLayerIds(plan,mode,true):xray?generatedViewLayerIds(plan,mode,true):generatedOpeningLayerIds(plan));
    if(mode==="top"||mode==="bottom")setDual(false);
    else if(mode==="exterior")setDual(true);
    setCompleteRoute(mode==="all");
    setFace(mode==="top"||mode==="bottom"?mode:"both");
    if(orient&&(mode==="top"||mode==="bottom"||mode==="exterior"))actions.current?.view(mode==="exterior"?"both":mode);
  };
  const [inspector,setInspector]=useState(true),[netQuery,setNetQuery]=useState(""),[refQuery,setRefQuery]=useState("");
  const [ready,setReady]=useState(false),[error,setError]=useState(""),[exporting,setExporting]=useState(false),[exportNotice,setExportNotice]=useState("");
  const host=useRef<HTMLDivElement>(null),modelRef=useRef<Model3D|null>(null),actions=useRef<SceneActions|null>(null);
  const latest=useRef({net,selection,xray,completeRoute,components,filters,face,dual,appearance,clean,illuminate,flow,flowSpans,routeFilter,pathMode});latest.current={net,selection,xray,completeRoute,components,filters,face,dual,appearance,clean,illuminate,flow,flowSpans,routeFilter,pathMode};
  const mounted=useRef(true);
  const networks=useMemo(()=>[...new Set([...board.pins.map(p=>p.net),...board.nails.map(p=>p.net),...board.segments.map(s=>s.net??""),...(board.copperZones??[]).map(z=>z.net??"")].filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),[board]);
  const pinsByPart=useMemo(()=>{const map=new Map<number,number[]>();board.pins.forEach((p,i)=>{const v=map.get(p.part)??[];v.push(i);map.set(p.part,v);});return map;},[board]);
  const selectedPart=selection?.kind==="part"?selection.index:selection?.kind==="pin"?board.pins[selection.index]?.part:-1;
  const choose=(hit:PickedPrimitive|null)=>{
    if(!hit){setSelection(null);setNet("");return;}
    if(pathMode&&!clean&&["trace","pin","nail"].includes(hit.selection.kind)){
      const p=hit.selection as CopperPoint;
      if(!origin||dest){setOrigin(p);setDest(null);}else setDest(p);
    }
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
    renderer.domElement.style.cssText="position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none";renderer.domElement.setAttribute("aria-label","PCB 3D generado interactivo");el.appendChild(renderer.domElement);
    const scene=new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xf8fcff,0x62738b,2.15));
    const key=new THREE.DirectionalLight(0xffffff,2.45);key.position.set(50,100,70);scene.add(key);
    const fill=new THREE.DirectionalLight(0xb2dbff,1.4);fill.position.set(-50,-70,-40);scene.add(fill);
    let frame=0,stopped=false,dirty=true,syncing=false;
    let model:Model3D;try{model=createGeneratedModel(plan);}catch(e){renderer.dispose();renderer.domElement.remove();setError(e instanceof Error?e.message:"Error al generar la geometría.");return;}
    modelRef.current=model;scene.add(model.root);model.root.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(model.root),radius=Math.max(.5,bounds.getSize(new THREE.Vector3()).length()/2),center=bounds.getCenter(new THREE.Vector3());
    type Pane={side:"top"|"bottom";camera:THREE.PerspectiveCamera;controls:OrbitControls;target:HTMLDivElement;caption:HTMLSpanElement;rect:ViewRect;highlight:THREE.Group|null;flow:GeneratedFlow|null;visibility:boolean[];cleanup:()=>void};
    const panes:Pane[]=[];
    let primary:"top"|"bottom"="top",active:"top"|"bottom"="top";
    const drawObjects=[...model.groups.map(g=>g.object),...model.outlines.map(g=>g.object)];
    const currentPanes=()=>latest.current.dual?panes:[panes.find(p=>p.side===(latest.current.face==="bottom"?"bottom":latest.current.face==="top"?"top":primary))!];
    const syncFrom=(pane:Pane)=>{
      if(!latest.current.dual||syncing)return;
      const other=panes.find(p=>p!==pane);if(!other)return;
      syncing=true;const delta=pane.camera.position.clone().sub(pane.controls.target);
      other.controls.target.copy(pane.controls.target);
      other.camera.position.copy(other.controls.target).add(new THREE.Vector3(delta.x,-delta.y,-delta.z));
      other.controls.update();syncing=false;dirty=true;
    };
    for(const side of ["top","bottom"] as const){
      const camera=new THREE.PerspectiveCamera(40,1,.01,10000);
      const target=document.createElement("div");target.style.cssText="position:absolute;touch-action:none;outline:none;cursor:crosshair";target.tabIndex=0;target.setAttribute("role","application");target.setAttribute("aria-label",side==="top"?"Vista superior PCB 3D":"Vista inferior PCB 3D");
      const caption=document.createElement("span");caption.textContent=side==="top"?"SUPERIOR":"INFERIOR";caption.style.cssText="pointer-events:none;position:absolute;top:10px;left:10px;border:1px solid #47606c;background:#14232ddd;color:#dcebe7;border-radius:5px;font-size:11px;font-weight:600;padding:5px 8px";target.appendChild(caption);el.appendChild(target);
      const controls=new OrbitControls(camera,target);controls.enableDamping=true;controls.dampingFactor=.10;
      controls.minDistance=radius*.008;controls.maxDistance=radius*36;
      camera.near=Math.max(.001,radius*.0005);camera.far=radius*80;camera.updateProjectionMatrix();
      const pane:Pane={side,camera,controls,target,caption,rect:{x:0,y:0,width:1,height:1},highlight:null,flow:null,visibility:[],cleanup:()=>{}};
      const change=()=>{dirty=true;if(active===side)syncFrom(pane);};
      const activate=()=>{active=side;};
      controls.addEventListener("change",change);
      target.addEventListener("pointerdown",activate,{capture:true});
      target.addEventListener("wheel",activate,{capture:true,passive:true});
      const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let start=[0,0];
      const down=(e:PointerEvent)=>{start=[e.clientX,e.clientY];};
      const up=(e:PointerEvent)=>{
        if(e.button!==0||Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return;
        const rect=target.getBoundingClientRect();if(!rect.width||!rect.height)return;
        pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);ray.setFromCamera(pointer,camera);
        ray.params.Line={threshold:Math.min(.15,radius*.003)};
        applyPane(pane);chooseRef.current(pickGenerated(model,ray,pane.highlight));dirty=true;
      };
      target.addEventListener("pointerdown",down);target.addEventListener("pointerup",up);
      pane.cleanup=()=>{controls.dispose();target.removeEventListener("pointerdown",activate,true);target.removeEventListener("wheel",activate,true);target.removeEventListener("pointerdown",down);target.removeEventListener("pointerup",up);target.remove();};
      panes.push(pane);
    }
    let width=0,height=0;
    function resize(){
      const w=el!.clientWidth,h=el!.clientHeight;if(!w||!h)return;
      if(w!==width||h!==height){width=w;height=h;renderer.setSize(w,h,false);}
      const visible=currentPanes(),rects=generatedViewRects(w,h,latest.current.dual);
      for(const p of panes){
        const i=visible.indexOf(p);p.target.style.display=i<0?"none":"block";if(i<0)continue;
        const rect=rects[i];p.rect=rect;p.target.style.left=rect.x+"px";p.target.style.top=h-rect.y-rect.height+"px";p.target.style.width=rect.width+"px";p.target.style.height=rect.height+"px";
        p.target.style.borderLeft=latest.current.dual&&i===1&&w>=h?"1px solid #52636e":"none";p.target.style.borderTop=latest.current.dual&&i===1&&w<h?"1px solid #52636e":"none";
        p.caption.style.display=latest.current.dual?"block":"none";p.controls.enableDamping=!latest.current.dual;p.camera.aspect=rect.width/rect.height;p.camera.updateProjectionMatrix();
      }
      dirty=true;
    }
    function fit(mode:"top"|"bottom"|"both"|"iso"){
      if(mode==="top"||mode==="bottom"){primary=mode;active=mode;}
      const split=mode==="both"||mode==="iso"&&latest.current.dual;
      const targets=split?panes:[panes.find(p=>p.side===primary)!];
      syncing=true;
      for(const p of targets){
        p.controls.target.copy(center);
        const aspect=Math.min(1,(split&&width>=height?width/2:width)/Math.max(1,split&&width<height?height/2:height));
        const distance=radius/Math.sin(p.camera.fov*Math.PI/360)/Math.max(.1,aspect)*1.12;
        const sign=p.side==="top"?1:-1;
        const dir=mode==="iso"?new THREE.Vector3(.33,sign,sign*.8).normalize():new THREE.Vector3(0,sign,sign*.001);
        p.camera.position.copy(p.controls.target).addScaledVector(dir,distance);p.controls.update();
      }
      syncing=false;dirty=true;
    }
    const observer=new ResizeObserver(resize);observer.observe(el);resize();fit("both");fit("iso");
    function applyPane(pane:Pane){
      drawObjects.forEach((o,i)=>{o.visible=pane.visibility[i]??false;});
      for(const p of panes){if(p.highlight)p.highlight.visible=p===pane;if(p.flow)p.flow.root.visible=p===pane;}
    }
    const refresh=()=>{
      const s=latest.current;resize();
      const xr=s.xray&&!s.clean,style=s.clean?"technical":s.appearance;
      renderer.setClearColor(style==="technical"?0xdce5e6:0x111b25);
      for(const pane of currentPanes()){
        const face=pane.side;
        const selectedFilters=s.clean?generatedOpeningLayerIds(plan):s.filters;
        const filters=generatedPaneLayerIds(plan,selectedFilters,face);
        const visible=applyModelVisibility(model,plan,filters,xr,s.clean||s.components,face,style);
        pane.visibility=drawObjects.map(o=>o.visible);
        if(pane.highlight){scene.remove(pane.highlight);disposeGenerated(pane.highlight);pane.highlight=null;}
        if(pane.flow){scene.remove(pane.flow.root);disposeGenerated(pane.flow.root);pane.flow=null;}
        const all=generatedPaneLayerIds(plan,generatedFaceLayerIds(plan,"all"),face),scope=xr?all:opaqueFaceLayerIds(plan,new Set([...generatedOpeningLayerIds(plan),...selectedFilters]),face);
        if(s.illuminate&&!s.clean){pane.highlight=createGeneratedHighlight(plan,s.net,s.selection,visible,xr,s.components,s.completeRoute,face,scope,s.routeFilter);scene.add(pane.highlight);}
        if(s.flow&&!s.clean&&(s.flowSpans.length||s.net||s.selection||s.routeFilter)){
          pane.flow=createGeneratedFlow(plan,s.flowSpans,s.completeRoute?scope:visible,face,xr,{net:s.net,selection:s.selection,route:s.routeFilter});scene.add(pane.flow.root);
        }
      }
      for(const p of panes)if(!currentPanes().includes(p)){if(p.highlight){scene.remove(p.highlight);disposeGenerated(p.highlight);p.highlight=null;}if(p.flow){scene.remove(p.flow.root);disposeGenerated(p.flow.root);p.flow=null;}}
      dirty=true;
    };
    actions.current={view:fit,zoom:f=>{
      const pane=currentPanes().find(p=>p.side===active)??currentPanes()[0];
      pane.camera.position.sub(pane.controls.target).multiplyScalar(f).add(pane.controls.target);pane.controls.update();syncFrom(pane);dirty=true;
    },focus:sel=>{
      const item=plan.primitives.find(p=>p.kind===sel.kind&&p.index===sel.index);if(!item)return;
      const pane=panes.find(p=>p.side===primary)??currentPanes()[0];
      const target=new THREE.Vector3(...item.center),dir=pane.camera.position.clone().sub(pane.controls.target).normalize();
      pane.controls.target.copy(target);pane.camera.position.copy(target).addScaledVector(dir,Math.max(radius*.08,Math.max(...item.size)*4));pane.controls.update();syncFrom(pane);dirty=true;
    },update:refresh};
    refresh();setReady(true);
    let lastFlow=0;
    const draw=()=>{
      if(stopped)return;frame=requestAnimationFrame(draw);
      for(const p of currentPanes())if(p.controls.update())dirty=true;
      const now=performance.now();if(now-lastFlow>32&&currentPanes().some(p=>p.flow)){for(const p of currentPanes())p.flow?.tick(now/1000);lastFlow=now;dirty=true;}
      if(!dirty)return;renderer.setScissorTest(true);
      for(const pane of currentPanes()){
        applyPane(pane);const r=pane.rect;renderer.setViewport(r.x,r.y,r.width,r.height);renderer.setScissor(r.x,r.y,r.width,r.height);renderer.render(scene,pane.camera);
      }
      renderer.setScissorTest(false);dirty=false;
    };draw();
    return()=>{mounted.current=false;stopped=true;cancelAnimationFrame(frame);observer.disconnect();for(const pane of panes){pane.cleanup();if(pane.highlight)disposeGenerated(pane.highlight);if(pane.flow)disposeGenerated(pane.flow.root);}disposeGenerated(model.root);renderer.dispose();renderer.domElement.remove();modelRef.current=null;actions.current=null;};
  },[plan]);
  useEffect(()=>actions.current?.update(),[net,selection,xray,completeRoute,components,filters,face,dual,appearance,ready,clean,illuminate,flow,flowSpans,routeFilter,pathMode]);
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
      <Button variant="quiet" onClick={onOpenBoard}><FolderOpen className="size-4"/>Abrir otra PCB</Button>
      <Button variant="quiet" onClick={onLock}><LockKeyhole className="size-4"/>Bloquear 3D</Button>
      <Button variant="primary" disabled={!ready||exporting} onClick={()=>void exportFile()}><Download className="size-4"/>{exporting?"Generando GLB…":"Exportar GLB"}</Button>
      <Button variant={inspector?"primary":"quiet"} aria-pressed={inspector} onClick={()=>setInspector(v=>!v)}><PanelRight className="size-4"/>Inspector 3D</Button>
    </header>
    <div className="flex flex-wrap items-center gap-1 border-b border-border bg-bg-elevated p-2">
      <Button size="sm" variant={face==="top"?"primary":"quiet"} aria-pressed={face==="top"} disabled={!ready} onClick={()=>selectFace("top",true)}><ArrowUp className="size-4"/>Superior</Button>
      <Button size="sm" variant={face==="bottom"?"primary":"quiet"} aria-pressed={face==="bottom"} disabled={!ready} onClick={()=>selectFace("bottom",true)}><ArrowDown className="size-4"/>Inferior</Button>
      <Button size="sm" variant={dual?"primary":"quiet"} aria-pressed={dual} disabled={!ready} onClick={()=>selectFace("exterior",true)}><Columns2 className="size-4"/>Ambas caras</Button>
      <Button size="sm" variant="quiet" disabled={!ready} onClick={()=>actions.current?.view("iso")}><RotateCcw className="size-4"/>Isométrica</Button>
      <Button size="sm" variant="quiet" aria-label="Acercar PCB 3D" disabled={!ready} onClick={()=>actions.current?.zoom(.75)}><ZoomIn className="size-4"/></Button>
      <Button size="sm" variant="quiet" aria-label="Alejar PCB 3D" disabled={!ready} onClick={()=>actions.current?.zoom(1.33)}><ZoomOut className="size-4"/></Button>
      <CopperAppearanceControl value={clean?"technical":appearance} onChange={v=>{setClean(false);setAppearance(v);}}/>
      <DiagnosticControls clean={clean} onClean={()=>setClean(v=>!v)} highlight={illuminate} onHighlight={()=>setIlluminate(v=>!v)} flow={flow} onFlow={()=>setFlow(v=>!v)} pathMode={pathMode} onPathMode={()=>{setPathMode(v=>!v);setOrigin(null);setDest(null);}}/>
      <Button size="sm" variant={xray&&!clean?"primary":"quiet"} aria-pressed={xray&&!clean} disabled={clean} onClick={()=>{const next=!xray;setXray(next);setFilters(prev=>generatedXrayLayerIds(plan,prev,next));}}>Rayos X</Button>
      <Button size="sm" variant={completeRoute&&!clean?"primary":"quiet"} aria-pressed={completeRoute&&!clean} disabled={clean} onClick={()=>setCompleteRoute(v=>!v)} title="Mostrar la red seleccionada incluso en capas ocultas, sin cambiar Rayos X"><Layers className="size-4"/>Red completa</Button>
      <Button size="sm" variant="quiet" aria-pressed={components} onClick={()=>setComponents(v=>!v)}><Eye className="size-4"/>{components?"Ocultar componentes":"Mostrar componentes"}</Button>
      <Button size="sm" variant="quiet" aria-label="Pantalla completa PCB 3D" onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void host.current?.parentElement?.requestFullscreen();}}><Maximize2 className="size-4"/></Button>
      {net&&<span role="status" className="ml-2 max-w-[30ch] truncate rounded border border-blue-500/50 bg-blue-500/15 px-2 py-1 font-mono text-xs text-blue-300">Red {net}</span>}
      {exportNotice&&<span role="status" className="text-xs text-muted">{exportNotice}</span>}
    </div>
    <PointRouteStatus board={board} enabled={pathMode&&!clean} origin={origin} dest={dest} route={pointRoute} onClear={()=>{setOrigin(null);setDest(null);}}/>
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
        {net&&<div className="mt-2 rounded border border-blue-500/30 bg-blue-500/10 p-2"><p className="break-all font-mono text-xs text-blue-300">{net}</p><p className="text-xs text-muted">{routeStats.traces} tramos · {routeStats.pins} pads · {routeStats.vias} vías/puntos · {routeStats.zones} zonas</p><p className="text-xs text-muted">{represented} de {total} elementos registrados representados.</p>{routeStats.reference>0&&<p className="mt-1 text-xs text-amber-200">{routeStats.reference} tramos en planos de referencia (posición física sin confirmar).</p>}<p className="mt-1 text-xs text-blue-200">{completeRoute?"Red completa en la cara actual. Las capas internas requieren Rayos X; Ambas caras distribuye la red.":"Selección limitada a las capas activas. Pulsa Red completa para mostrar toda la red."}</p><button className="mt-1 text-xs text-blue-300 underline" onClick={()=>chooseNetwork("")}>Limpiar selección</button></div>}
        {net&&<SmartNetInspector board={board} net={net} onPin={index=>choose({selection:{kind:"pin",index},net:board.pins[index].net})}/>}
        {selection&&!net&&<p className="mt-2 text-xs text-blue-300">Elemento seleccionado {selection.index+1} · sin red identificada.</p>}
        <div className="mt-3 border-t border-border pt-3"><h3 className="flex items-center gap-1 font-semibold"><Layers className="size-4"/>Capas del archivo</h3>
          <div className="mt-2 flex flex-wrap gap-1">{(["top","bottom","exterior","inner","all"] as const).map(mode=><Button key={mode} size="sm" variant="quiet" onClick={()=>selectFace(mode,mode==="top"||mode==="bottom"||mode==="exterior")}>{({top:"Frontal",bottom:"Trasera",exterior:"Ambas caras",inner:"Internas",all:"Todas"})[mode]}</Button>)}</div>
          <div className="mt-2 grid grid-cols-2 gap-1">{plan.layers.map(l=><button key={l.id} aria-pressed={filters.has(l.id)} className={"flex min-w-0 items-center gap-1 rounded border px-2 py-1 text-left text-xs "+(filters.has(l.id)?"border-border bg-bg":"border-transparent opacity-50")} onClick={()=>setFilters(prev=>{const next=new Set(prev);if(next.has(l.id))next.delete(l.id);else next.add(l.id);return next;})}><span className="size-2.5 shrink-0 rounded-full" style={{background:copperColor(l.role,appearance)}}/><span className="truncate" title={l.label}>{l.label}</span></button>)}</div>
          <p className="mt-2 flex items-center gap-1 text-xs text-muted"><span className="size-2.5 rounded-full" style={{background:TRACE_SELECTED_FILL}}/>Azul: red seleccionada.</p><p className="mt-1 text-xs text-muted">Al abrir: frontal y trasera, sin capas internas. Activa Rayos X para ver el interior desde ambas caras. Las capas sin confirmar se activan manualmente. Las capas no confirmadas conservan su referencia.</p>{plan.layers.some(l=>l.role==="unknown")&&<p className="mt-1 text-xs text-amber-200">Ref.: ubicación por cara del dibujo, no profundidad física confirmada. Activa Rayos X para ver capas internas en Superior, Inferior o Ambas caras.</p>}
        </div>
        <div className="mt-3 border-t border-border pt-3"><h3 className="font-semibold">Componentes</h3><input aria-label="Buscar componente generado" className="mt-2 w-full rounded border border-border bg-bg p-2 text-sm" placeholder="Referencia" value={refQuery} onChange={e=>setRefQuery(e.target.value)}/>
          <div className="mt-1 flex max-h-28 flex-wrap gap-1 overflow-auto">{board.parts.map((p,i)=>({p,i})).filter(({p})=>p.name.toLowerCase().includes(refQuery.toLowerCase())).slice(0,100).map(({p,i})=><button key={i} className={"rounded border px-2 py-1 text-xs "+(selectedPart===i?"border-blue-400 text-blue-300":"border-border")} onClick={()=>{const sel={kind:"part" as const,index:i};choose({selection:sel,net:""});if(!dual&&p.side!=="both"&&face!==p.side){selectFace(p.side,true);}actions.current?.focus(sel);}}>{p.name}</button>)}</div>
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
