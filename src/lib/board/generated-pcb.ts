import {isCopperPad,padBounds,compactPadMarkers,compactMarkerDiameter} from "./pads.ts";
import {separatedPadLayouts} from "./pad-display.ts";
import type {Board,BoardPoint,BoardSegment,Side} from "./types.ts";
import {componentEnvelope,type ComponentClass} from "./component-style.ts";
import {layerRole,segmentRole,copperColor,type LayerAssignments,type CopperRole} from "./layers.ts";

export type GeneratedLayer={id:string;label:string;role:CopperRole|"unknown";y:number;thickness:number;verified:boolean;sourceId?:string;referenceSide?:Side};
export type GeneratedKind="trace"|"pin"|"nail"|"part"|"zone";
export type GeneratedSelection={kind:GeneratedKind;index:number};
export type Primitive={kind:Exclude<GeneratedKind,"zone">;index:number;net:string;layerIds:string[];color:string;shape:"box"|"cylinder"|"rounded"|"polygon";contours?:BoardPoint[][];markerDiameterMm?:number;partSide?:Side;componentClass?:ComponentClass;finish?:"metal"|"body";center:[number,number,number];size:[number,number,number];angle:number};
export type GeneratedZone={kind:"zone";index:number;layerId:string;net:string;points:[number,number,number][]};
export type GeneratedPlan={
  name:string;format:string;origin:BoardPoint;unitsPerMm:number;outline:BoardPoint[];holes:BoardPoint[][];outlineKind:"source"|"stitched"|"bounds";gapMm:number;
  thickness:number;exactStack:boolean;declaredThickness:boolean;bottom:number;top:number;layers:GeneratedLayer[];primitives:Primitive[];zones:GeneratedZone[];
  stats:{traces:number;unplacedTraces:number;unknownWidths:number;padMarkers:number;separatedPads:number;parts:number;omittedParts:number;omittedPads:number;unplacedZones:number;viaSpans:number};
  notes:string[];
};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const positive=(v:unknown):v is number=>finite(v)&&v>0;
const good=(p?:BoardPoint):p is BoardPoint=>!!p&&finite(p.x)&&finite(p.y);
const area=(ps:BoardPoint[])=>Math.abs(ps.reduce((a,p,i)=>{const q=ps[(i+1)%ps.length];return a+p.x*q.y-p.y*q.x;},0)/2);
function inside(p:BoardPoint,poly:BoardPoint[]){
  let result=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)result=!result;
  }return result;
}
/** Stitch only degree-two boundary loops. Microscopic gaps <= .02 mm
 * are closed explicitly and reported; open or branched routes are not turned into outlines. */
export function recoverOutlineLoops(edges:BoardSegment[],units:number){
  const points:BoardPoint[]=[],adj:number[][]=[],links:{a:number;b:number}[]=[],keys=new Map<string,number>(),unique=new Set<string>();
  const epsilon=units*.00001;
  const node=(p:BoardPoint)=>{
    const k=Math.round(p.x/epsilon)+","+Math.round(p.y/epsilon);
    let i=keys.get(k);if(i===undefined){i=points.length;points.push(p);adj.push([]);keys.set(k,i);}return i;
  };
  const link=(a:number,b:number)=>{if(a===b)return;const k=Math.min(a,b)+":"+Math.max(a,b);if(unique.has(k))return;unique.add(k);const i=links.length;links.push({a,b});adj[a].push(i);adj[b].push(i);};
  for(const e of edges)if([e.x1,e.y1,e.x2,e.y2].every(finite))link(node({x:e.x1,y:e.y1}),node({x:e.x2,y:e.y2}));
  const ends=adj.map((a,i)=>a.length===1?i:-1).filter(i=>i>=0),near:{a:number;b:number;d:number}[]=[];
  // Grid keeps large XZZ outlines from becoming a quadratic operation.
  const step=units*.02,grid=new Map<string,number[]>();
  const cell=(p:BoardPoint)=>[Math.floor(p.x/step),Math.floor(p.y/step)];
  for(const a of ends){const [x,y]=cell(points[a]);for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const b of grid.get((x+dx)+","+(y+dy))??[]){
    const d=Math.hypot(points[a].x-points[b].x,points[a].y-points[b].y);if(d<=step)near.push({a,b,d});
  }const k=x+","+y;const bucket=grid.get(k)??[];bucket.push(a);grid.set(k,bucket);}
  let gapMm=0;for(const {a,b,d} of near.sort((p,q)=>p.d-q.d)){if(adj[a].length===1&&adj[b].length===1){link(a,b);gapMm=Math.max(gapMm,d/units);}}
  const visited=new Set<number>(),loops:BoardPoint[][]=[];
  for(let start=0;start<points.length;start++){
    if(visited.has(start))continue;
    const cluster:number[]=[],queue=[start];visited.add(start);
    for(let i=0;i<queue.length;i++){const a=queue[i];cluster.push(a);for(const k of adj[a]){const e=links[k],b=e.a===a?e.b:e.a;if(!visited.has(b)){visited.add(b);queue.push(b);}}}
    if(cluster.length<3||cluster.some(i=>adj[i].length!==2))continue;
    const path:BoardPoint[]=[];let current=start,previous=-1;
    do{path.push(points[current]);const k=adj[current].find(i=>i!==previous)!;const e=links[k];previous=k;current=e.a===current?e.b:e.a;}while(current!==start&&path.length<=cluster.length);
    if(current===start&&path.length===cluster.length&&area(path)>units*units*.0001)loops.push(path);
  }
  return {loops:loops.sort((a,b)=>area(b)-area(a)),gapMm};
}
function dims(points:BoardPoint[]){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const p of points)if(good(p)){minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);}
  return {minX,minY,maxX,maxY};
}
export type GeneratedFace="top"|"bottom"|"inner"|"all"|"exterior"|"unknown";
export function generatedFaceLayerIds(plan:GeneratedPlan,face:GeneratedFace):Set<string>{
  return new Set(plan.layers.filter(l=>{
    const drawing=l.role==="unknown"?(l.referenceSide==="top"||l.referenceSide==="bottom"?l.referenceSide:"unknown"):l.role;
    return face==="all"||face==="exterior"&&(drawing==="top"||drawing==="bottom")||face===drawing;
  }).map(l=>l.id));
}

export function generatePcbPlan(board:Board,assignments:LayerAssignments={},unitsOverride?:number):GeneratedPlan{
  const units=positive(unitsOverride)?unitsOverride:positive(board.unitsPerMm)?board.unitsPerMm:39.37007874;
  const mm=(v:number)=>v/units;
  const source=board.outline.filter(good);
  const boundary=board.outlineSegments?.length?board.outlineSegments:board.segments.filter(s=>s.layer==="Edge.Cuts");
  const recovered=recoverOutlineLoops(boundary??[],units);
  let outline=source.length>=3&&area(source)>0?source:recovered.loops[0]??[];
  let outlineKind:GeneratedPlan["outlineKind"]=source.length>=3&&area(source)>0?"source":outline.length?"stitched":"bounds";
  const all=outline.length?outline:[...boundary.flatMap(e=>[{x:e.x1,y:e.y1},{x:e.x2,y:e.y2}]),...board.pins,...board.nails,...board.parts.flatMap(p=>good(p.center)?[p.center]:[])];
  if(!all.length)for(const s of board.segments)all.push({x:s.x1,y:s.y1},{x:s.x2,y:s.y2});
  const d=dims(all);
  if(!finite(d.minX))throw Error("No hay coordenadas válidas para generar un modelo 3D.");
  if(outlineKind==="bounds"){
    const margin=units*.5;const a=d.minX-margin,b=d.maxX+margin,c=d.minY-margin,e=d.maxY+margin;
    outline=[{x:a,y:c},{x:b,y:c},{x:b,y:e},{x:a,y:e}];
  }
  const extent=dims(outline),origin={x:(extent.minX+extent.maxX)/2,y:(extent.minY+extent.maxY)/2};
  const local=(p:BoardPoint):BoardPoint=>({x:mm(p.x-origin.x),y:mm(p.y-origin.y)});
  const holes=outlineKind==="bounds"?[]:recovered.loops.filter(loop=>area(loop)<area(outline)*.999&&loop.every(p=>inside(p,outline))).filter((loop,_,all)=>!all.some(other=>other!==loop&&area(other)>area(loop)&&inside(loop[0],other)));
  const roles=new Map<string,CopperRole>();
  const references=new Map<string,{sourceId:string;side:Side}>();
  const referenceLayer=(sourceId:string|undefined,side:Side|undefined)=>{
    const raw=sourceId||"Sin ID",face=side==="top"||side==="bottom"?side:"both";
    const id="@ref:"+face+":"+raw;
    references.set(id,{sourceId:raw,side:face});return id;
  };
  const addLayer=(id?:string)=>{if(!id)return;const role=layerRole(board,id,assignments);if(role==="top"||role==="bottom"||role==="inner")roles.set(id,role);};
  for(const l of [...(board.copperStack??[]),...(board.availableLayers??[])])addLayer(l);
  for(const s of board.segments)addLayer(s.layer);
  for(const z of board.copperZones??[])addLayer(z.layer);
  for(const p of [...board.pins,...board.nails])for(const l of p.layers??[])addLayer(l);
  const surface=(role:"top"|"bottom")=>{
    const list=[...roles].filter(([,r])=>r===role).map(([id])=>id);
    if(list.length===1)return list[0];
    const id=role==="top"?"@top":"@bottom";roles.set(id,role);return id;
  };
  const sideLayers=(side:Side)=>side==="both"?[surface("top"),surface("bottom")]:[surface(side)];
  const trackLayers=board.segments.map(s=>{
    const role=segmentRole(board,s,assignments);
    if(role==="graphic")return null;
    if(s.layer&&roles.has(s.layer))return s.layer;
    if(!s.layer&&(role==="top"||role==="bottom"))return surface(role);
    // Do not discard a stored route just because its physical depth is unknown.
    return referenceLayer(s.layer,s.side);
  });
  const locatePointLayers=(item:{layers?:string[];side:Side})=>item.layers!==undefined?
    [...new Set(item.layers.filter(l=>layerRole(board,l,assignments)!=="graphic").map(l=>roles.has(l)?l:referenceLayer(l,item.side)))]:sideLayers(item.side);
  const pinsLayers=board.pins.map(locatePointLayers);
  const viaLayers=board.nails.map(locatePointLayers);
  const zoneLayers=(board.copperZones??[]).map(z=>roles.has(z.layer)?z.layer:layerRole(board,z.layer,assignments)==="graphic"?null:referenceLayer(z.layer,undefined));
  // Even a component-only boardview needs two exterior surfaces.
  const topId=[...roles].find(([,r])=>r==="top")?.[0]??surface("top");
  const bottomId=[...roles].find(([,r])=>r==="bottom")?.[0]??surface("bottom");
  const recorded=board.copperHeightsMm??{};
  const exactStack=finite(recorded[topId])&&finite(recorded[bottomId])&&recorded[topId]>recorded[bottomId];
  const thick=(id:string)=>positive(board.copperThicknessMm?.[id])?board.copperThicknessMm![id]:.035;
  const declaredThickness=positive(board.thicknessMm);
  const bottom=exactStack?recorded[bottomId]+thick(bottomId)/2:0;
  const top=exactStack?recorded[topId]-thick(topId)/2:declaredThickness?board.thicknessMm!:1.6;
  const thickness=top-bottom;
  const stack=board.format==="XZZ"?[]:board.copperStack??[];
  const layers:GeneratedLayer[]=[...roles].map(([id,role])=>{
    const idx=stack.indexOf(id),record=exactStack&&finite(recorded[id]);
    const y=record?recorded[id]:role==="top"?top+thick(id)/2:role==="bottom"?bottom-thick(id)/2:idx>0&&idx<stack.length-1?top-thickness*idx/(stack.length-1):(top+bottom)/2;
    return {id,role,y,thickness:thick(id),verified:record,label:id==="@top"?"Frontal · sin ID":id==="@bottom"?"Trasera · sin ID":id};
  });
  // Unconfirmed source layers are projected just outside the corresponding
  // drawing face. These offsets are purely visual, never a claimed stackup.
  // If the file lacks a side, use a separate projection above the laminate.
  let above=0,below=0;
  for(const [id,ref] of [...references].sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}))){
    const rear=ref.side==="bottom";
    const y=rear?bottom-.09-(++below)*.055:top+.09+(++above)*.055;
    const source=board.format==="XZZ"&&ref.sourceId==="F.SilkS"?"ID 16":ref.sourceId.replace(/^XZZ\.(?:Cu\.)?/,"ID ");
    layers.push({id,role:"unknown",y,thickness:.025,verified:false,sourceId:ref.sourceId,referenceSide:ref.side,label:source+" · ref. "+(rear?"trasera":ref.side==="top"?"frontal":"sin cara")});
  }
  layers.sort((a,b)=>b.y-a.y);
  const layerMap=new Map(layers.map(l=>[l.id,l]));
  const primitives:Primitive[]=[],zones:GeneratedZone[]=[];
  const stats={traces:0,unplacedTraces:0,unknownWidths:0,padMarkers:0,separatedPads:0,parts:0,omittedParts:0,omittedPads:0,unplacedZones:0,viaSpans:0};
  board.segments.forEach((s,index)=>{
    if(segmentRole(board,s,assignments)==="graphic")return;
    const id=trackLayers[index];if(!id)return;
    const l=layerMap.get(id)!;const a=local({x:s.x1,y:s.y1}),b=local({x:s.x2,y:s.y2}),len=Math.hypot(b.x-a.x,b.y-a.y);
    if(!finite(len)||len<=0)return;
    const width=positive(s.width)?mm(s.width):.08;if(!positive(s.width))stats.unknownWidths++;
    primitives.push({kind:"trace",index,net:s.net??"",layerIds:[id],color:copperColor(l.role),shape:"box",center:[(a.x+b.x)/2,l.y,-(a.y+b.y)/2],size:[len,Math.max(l.thickness,.015),width],angle:Math.atan2(b.y-a.y,b.x-a.x)});stats.traces++;if(l.role==="unknown")stats.unplacedTraces++;
  });
  const pinsByPart=board.parts.map(()=>[] as number[]);
  const compactPads=compactPadMarkers(board);
  const padLayouts=separatedPadLayouts(board,units,pinsLayers);
  board.pins.forEach((p,i)=>{
    if(isCopperPad(p)&&p.part>=0&&p.part<pinsByPart.length)pinsByPart[p.part].push(i);
    if(!good(p))return;
    if(!pinsLayers[i].length){if(p.layers?.length!==0)stats.omittedPads++;return;}
    const a=local(p),known=positive(p.size?.x)&&positive(p.size?.y);
    const layout=padLayouts.get(i);
    const visual=layout&&(layout.exact||layout.adjusted)?layout.loops:undefined;
    const bounds=visual?padBounds(visual):undefined;
    const contours=visual&&bounds&&bounds.width>0&&bounds.height>0?visual.map(loop=>loop.map(pt=>({x:pt.x/bounds.width,y:pt.y/bounds.height}))):undefined;
    if(layout?.adjusted)stats.separatedPads++;
    if(!known)stats.padMarkers++;
    for(const id of pinsLayers[i]){const l=layerMap.get(id)!;
      primitives.push({kind:"pin",index:i,net:p.net,layerIds:[id],color:"#d7b66b",shape:contours?"polygon":known?"box":"cylinder",contours,markerDiameterMm:Math.min(.18,mm(compactPads.get(p)??0)),center:[a.x,l.y,-a.y],size:[contours?mm(bounds!.width):known?mm(p.size!.x):.24,Math.max(l.thickness,.04),contours?mm(bounds!.height):known?mm(p.size!.y):.24],angle:0});
    }
  });
  board.nails.forEach((v,i)=>{
    if(!good(v))return;const ids=viaLayers[i];if(!ids.length)return;
    const a=local(v),di=positive(v.diameter)?mm(v.diameter):.24;
    // A vertical connection is rendered only with two explicit, distinct endpoints.
    if(v.layers?.length===2&&ids.length===2&&ids[0]!==ids[1]&&ids.every(id=>layerMap.get(id)?.role!=="unknown")){
      const l=layerMap.get(ids[0])!,r=layerMap.get(ids[1])!,span=Math.abs(l.y-r.y);
      if(span>.001){primitives.push({kind:"nail",index:i,net:v.net,layerIds:ids,color:"#bfcbd4",shape:"cylinder",markerDiameterMm:compactMarkerDiameter(di,1),center:[a.x,(l.y+r.y)/2,-a.y],size:[di,span+l.thickness,di],angle:0});stats.viaSpans++;}
    }
    for(const id of ids){const l=layerMap.get(id)!;primitives.push({kind:"nail",index:i,net:v.net,layerIds:[id],color:"#cabb89",shape:"cylinder",markerDiameterMm:compactMarkerDiameter(di,1),center:[a.x,l.y,-a.y],size:[di,Math.max(l.thickness,.055),di],angle:0});}
  });
  (board.copperZones??[]).forEach((z,i)=>{
    const id=zoneLayers[i],l=id?layerMap.get(id):undefined;if(!l)return;
    if(l.role==="unknown")stats.unplacedZones++;
    const points=z.points.filter(good).map(p=>{const a=local(p);return [a.x,l.y,-a.y] as [number,number,number];});
    if(points.length>=3)zones.push({kind:"zone",index:i,layerId:l.id,net:z.net??"",points});
  });
  board.parts.forEach((part,i)=>{
    if(part.side==="both"||/^(?:via|vía)(?:\s*\d+)?$/i.test(part.name.trim())){stats.omittedParts++;return;}
    const pins=pinsByPart[i].map(j=>board.pins[j]).filter(good);
    if(!pins.length&&!good(part.center)){stats.omittedParts++;return;}
    const body=componentEnvelope(part,pins,units);
    // A one-pad testpoint is represented by its pad, not a fictitious chip.
    if(body.style.kind==="point"){stats.omittedParts++;return;}
    const c=local(body.center),{w,h,height,angle,style}=body;
    const face=part.side==="bottom"?-1:1;
    const y=face===-1?bottom-.065-height/2:top+.065+height/2;
    const make=(color:string,shape:Primitive["shape"],center:Primitive["center"],size:Primitive["size"],finish:Primitive["finish"])=>primitives.push({kind:"part",index:i,net:"",layerIds:[],color,shape,center,size,angle,partSide:part.side,componentClass:style.kind,finish});
    if(style.endCaps&&pins.length===2){
      const end=Math.max(.055,Math.min(w*.23,h*.42)),main=Math.max(.08,w-2*end);
      make(style.color,"rounded",[c.x,y,c.y*-1],[main,height,h*.93],"body");
      for(const sign of [-1,1]){
        const d=sign*(w-end)/2;
        make("#c4c9c9","rounded",[c.x+Math.cos(angle)*d,y,-c.y-Math.sin(angle)*d],[end,height*1.035,h],"metal");
      }
    }else{
      make(style.color,"rounded",[c.x,y,-c.y],[w,height,h],style.metal?"metal":"body");
    }
    stats.parts++;
  });
  const notes=[
    outlineKind==="bounds"?"Contorno no cerrado: envolvente aproximada, no forma física certificada.":outlineKind==="stitched"?`Contorno reconstruido a partir de bordes registrados${recovered.gapMm?` (microuniones hasta ${recovered.gapMm.toFixed(3)} mm)`:""}.`:"Contorno registrado en el archivo.",
    exactStack?(layers.some(l=>!l.verified)?"Alturas de cobre registradas; capas sin altura explícita aproximadas.":"Alturas de cobre explícitas del archivo."):declaredThickness?"Espesor declarado; profundidades de cobre aproximadas.":"Espesor ilustrativo de 1.6 mm; profundidad de capas aproximada.",
    "Componentes diferenciados por referencia: cuerpos y terminales aproximados según los pads y la huella disponibles; no modelos de fabricante.",
    "Zonas de cobre: límites registrados. No se inventan pistas, conexiones ni capas internas.",
  ];
  if(references.size)notes.push(`${stats.unplacedTraces} tramos y ${stats.unplacedZones} zonas sin profundidad confirmada se conservan en planos de referencia identificados. En azul muestran la red registrada, no una ubicación física verificada. Confirma las capas desde el boardview 2D. No se inventan vías entre los planos.`);
  if(stats.separatedPads)notes.push(`${stats.separatedPads} pads de geometría aproximada ajustados visualmente para dejar separación entre terminales; centros y redes originales intactos.`);
  if(stats.omittedPads)notes.push(`${stats.omittedPads} pads sin capa de cobre utilizable.`);
  if(stats.omittedParts)notes.push(`${stats.omittedParts} referencias de puntos/vías o sin cuerpo utilizable se representan mediante sus pads, si existen.`);
  if(stats.unknownWidths||stats.padMarkers)notes.push(`${stats.unknownWidths} pistas sin ancho y ${stats.padMarkers} pads sin tamaño usan marcadores visuales.`);
  return {name:board.name,format:board.format,origin,unitsPerMm:units,outline:outline.map(local),holes:holes.map(loop=>loop.map(local)),outlineKind,gapMm:recovered.gapMm,thickness,exactStack,declaredThickness,bottom,top,layers,primitives,zones,stats,notes};
}
