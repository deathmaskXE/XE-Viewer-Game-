import * as THREE from "three";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {opaqueFaceLayerIds} from "../../lib/board/generated-view.ts";
import {pulseRanges,padPulseOpacity,type FlowSpan} from "../../lib/board/diagnostic-route.ts";
import type {Side} from "../../lib/board/types.ts";
import type {XeGlbSource} from "../../lib/board/generated-glb.ts";
import type {GeneratedPlan,GeneratedSelection,Primitive,GeneratedZone} from "../../lib/board/generated-pcb.ts";
import {TRACE_SELECTED_FILL,TRACE_SELECTION_OUTLINE,copperColor,MASK_BODY_COLOR,type CopperAppearance} from "../../lib/board/layers.ts";

type MeshGroup={object:THREE.Object3D;layerIds:string[];part:boolean;partSide?:Side;span:boolean;items?:Primitive[];zoneRefs?:GeneratedZone[]};
type OutlineGroup={object:THREE.LineSegments;kind:"part"|"pin"|"nail";layerIds:string[];partSide?:Side;span:boolean};
export type Model3D={root:THREE.Group;body:THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;groups:MeshGroup[];preview:THREE.Group;outlines:OutlineGroup[];appearance:CopperAppearance};
export type PickedPrimitive={selection:GeneratedSelection;net:string};
const box=()=>new THREE.BoxGeometry(1,1,1);
const cylinder=()=>new THREE.CylinderGeometry(.5,.5,1,18);
function padGeometry(p:Primitive){
  const shapes=(p.contours??[]).map(loop=>new THREE.Shape(loop.map(pt=>new THREE.Vector2(pt.x,pt.y))));
  const g=new THREE.ExtrudeGeometry(shapes,{depth:1,bevelEnabled:false,steps:1});g.rotateX(-Math.PI/2);g.translate(0,-.5,0);return g;
}
const black=new THREE.Color(TRACE_SELECTION_OUTLINE);
const highlightHits=new WeakMap<THREE.Group,MeshGroup[]>();

function createPrimitiveGroups(items:Primitive[],selected=false,xray=true,padContours=true){
  const result:MeshGroup[]=[],buckets=new Map<string,Primitive[]>();
  for(const p of items){
    const key=[p.kind,p.shape,p.layerIds.join("|"),p.partSide??"",p.finish??"",selected?TRACE_SELECTED_FILL:p.color,p.contours?JSON.stringify(p.contours.map(loop=>loop.map(pt=>[Math.round(pt.x*1e6),Math.round(pt.y*1e6)]))):""].join(";");
    const bucket=buckets.get(key)??[];bucket.push(p);buckets.set(key,bucket);
  }
  const dummy=new THREE.Object3D();
  for(const group of buckets.values()){
    const sample=group[0],geometry=sample.shape==="polygon"?padGeometry(sample):sample.shape==="rounded"?new RoundedBoxGeometry(1,1,1,2,.075):sample.shape==="box"?box():cylinder();
    const material=selected?new THREE.MeshBasicMaterial({color:TRACE_SELECTED_FILL,toneMapped:false,transparent:xray,depthTest:!xray,depthWrite:false}):
      sample.kind==="trace"?new THREE.MeshBasicMaterial({color:sample.color,toneMapped:false}):
      new THREE.MeshStandardMaterial({color:sample.color,metalness:sample.finish==="metal"?.63:sample.kind==="part"?.08:.42,roughness:sample.finish==="metal"?.3:sample.kind==="part"?.68:.42});
    const mesh=new THREE.InstancedMesh(geometry,material,group.length);
    mesh.name=(sample.kind==="part"?"Cuerpos aproximados":sample.kind==="pin"?"Pads":sample.kind==="nail"?"Vías/puntos": "Pistas")+" · "+sample.layerIds.join(", ");
    mesh.userData={kind:sample.kind,layerIds:sample.layerIds,componentClass:sample.componentClass,partSide:sample.partSide,fullPad: selected&&(sample.kind==="pin"||sample.kind==="nail")};
    const outline=selected&&sample.kind!=="part"&&sample.kind!=="pin"&&sample.kind!=="nail"?new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:black,toneMapped:false,transparent:xray,depthTest:!xray,depthWrite:false}),group.length):null;
    const joins=sample.kind==="trace"?new THREE.InstancedMesh(cylinder(),material,group.length*2):null;
    const joinOutline=joins&&outline?new THREE.InstancedMesh(joins.geometry,outline.material,group.length*2):null;
    group.forEach((p,i)=>{
      dummy.position.set(...p.center);dummy.rotation.set(0,p.angle,0);dummy.scale.set(...p.size);
      if(selected){
        // Preserve the actual planar footprint; only lift the highlight
        // slightly above the underlying copper to avoid z-fighting.
        dummy.scale.y+=.014;
      }
      dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
      const width=dummy.scale.z,height=dummy.scale.y,edge=Math.min(.035,Math.min(dummy.scale.x,dummy.scale.z)*.15);
      if(outline){dummy.scale.x+=edge*2;dummy.scale.z+=edge*2;dummy.updateMatrix();outline.setMatrixAt(i,dummy.matrix);}
      if(joins){
        const dx=Math.cos(p.angle)*p.size[0]/2,dz=-Math.sin(p.angle)*p.size[0]/2;
        for(let j=0;j<2;j++){
          const sign=j===0?-1:1;dummy.position.set(p.center[0]+sign*dx,p.center[1],p.center[2]+sign*dz);dummy.rotation.set(0,0,0);
          dummy.scale.set(width,height,width);dummy.updateMatrix();joins.setMatrixAt(i*2+j,dummy.matrix);
          if(joinOutline){dummy.scale.set(width+edge*2,height,width+edge*2);dummy.updateMatrix();joinOutline.setMatrixAt(i*2+j,dummy.matrix);}
        }
      }
    });
    mesh.computeBoundingSphere();mesh.renderOrder=selected?21:3;
    if(selected&&padContours&&(sample.kind==="pin"||sample.kind==="nail")){
      const vertices:number[]=[];
      for(const p of group){
        const [x,y,z]=p.center,[w,h,d]=p.size,cos=Math.cos(p.angle),sin=Math.sin(p.angle);
        const loops=p.contours??(p.shape==="cylinder"?[Array.from({length:18},(_,i)=>({x:Math.cos(i*Math.PI/9)/2,y:Math.sin(i*Math.PI/9)/2}))]:[[{x:-.5,y:-.5},{x:.5,y:-.5},{x:.5,y:.5},{x:-.5,y:.5}]]);
        const vertex=(pt:{x:number;y:number},yy:number)=>[x+pt.x*w*cos-pt.y*d*sin,yy,z-pt.x*w*sin-pt.y*d*cos];
        for(const loop of loops)for(const sign of [-1,1])for(let i=0;i<loop.length;i++){
          const a=loop[i],b=loop[(i+1)%loop.length],yy=y+sign*(h/2+.008);
          vertices.push(...vertex(a,yy),...vertex(b,yy));
        }
      }
      const contour=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(vertices,3)),new THREE.LineBasicMaterial({color:black,depthTest:!xray,depthWrite:false,toneMapped:false}));
      contour.name="Contorno preciso del pad";contour.renderOrder=22;result.push({object:contour,layerIds:sample.layerIds,part:false,span:false});
    }
    const span=sample.kind==="nail"&&sample.layerIds.length>1;
    if(outline){outline.computeBoundingSphere();outline.renderOrder=20;outline.name="Contorno selección";result.push({object:outline,layerIds:sample.layerIds,part:false,span});}
    result.push({object:mesh,layerIds:sample.layerIds,part:sample.kind==="part",partSide:sample.partSide,span,items:group});
    if(joinOutline){joinOutline.name="Contorno de unión";joinOutline.renderOrder=20;joinOutline.computeBoundingSphere();result.push({object:joinOutline,layerIds:sample.layerIds,part:false,span:false});}
    if(joins){joins.name="Uniones redondeadas · "+sample.layerIds.join(", ");joins.userData={kind:"trace",layerIds:sample.layerIds};joins.renderOrder=selected?21:3;joins.computeBoundingSphere();result.push({object:joins,layerIds:sample.layerIds,part:false,span:false,items:group.flatMap(p=>[p,p])});}
  }
  return result;
}

function createZoneGroups(plan:GeneratedPlan,zones:GeneratedZone[],selected=false,xray=true){
  const result:MeshGroup[]=[];
  for(const l of plan.layers){
    const data=zones.filter(z=>z.layerId===l.id);if(!data.length)continue;
    const vertices:number[]=[],refs:GeneratedZone[]=[];
    for(const zone of data)for(let i=0;i<zone.points.length;i++){
      const a=zone.points[i],b=zone.points[(i+1)%zone.points.length];vertices.push(...a,...b);refs.push(zone);
    }
    const geometry=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
    const mesh=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:selected?TRACE_SELECTED_FILL:copperColor(l.role),transparent:true,opacity:selected?1:.45,depthTest:selected?!xray:true,depthWrite:false,toneMapped:false}));
    mesh.name="Límites de zonas · "+l.id;mesh.userData={kind:"zone",layerIds:[l.id]};mesh.renderOrder=selected?22:2;
    result.push({object:mesh,layerIds:[l.id],part:false,span:false,zoneRefs:refs});
  }
  return result;
}

/** Outline-only presentation uses the same positions as the solid model.
 * No triangle wireframe and no invented electrical connections. */
function createBoardviewPreview(plan:GeneratedPlan){
  const preview=new THREE.Group();preview.name="__XE_BOARDVIEW_PREVIEW";preview.visible=false;
  const material=new THREE.LineBasicMaterial({color:"#b6c6c5",toneMapped:false,transparent:true,opacity:.92,depthWrite:false});
  const lineMesh=(vertices:number[],color:string)=>{
    const g=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
    const m=material.clone();m.color.set(color);
    const o=new THREE.LineSegments(g,m);o.renderOrder=5;preview.add(o);return o;
  };
  const border:number[]=[];
  for(const loop of [plan.outline,...plan.holes])for(let i=0;i<loop.length;i++){
    const a=loop[i],b=loop[(i+1)%loop.length];
    for(const y of [plan.top,plan.bottom])border.push(a.x,y,-a.y,b.x,y,-b.y);
    if(i%Math.max(1,Math.floor(loop.length/24))===0)border.push(a.x,plan.bottom,-a.y,a.x,plan.top,-a.y);
  }
  lineMesh(border,"#b3c8c7").name="Contorno del laminado";
  const layerById=new Map(plan.layers.map(l=>[l.id,l]));
  const buckets=new Map<string,{vertices:number[];kind:"part"|"pin"|"nail";layerIds:string[];partSide?:Side;span:boolean}>();
  for(const p of plan.primitives){
    if(p.kind==="trace")continue;
    const span=p.kind==="nail"&&p.layerIds.length>1,key=[p.kind,p.partSide??"",p.layerIds.join("|"),span].join(";");
    let b=buckets.get(key);if(!b){b={vertices:[],kind:p.kind,layerIds:p.layerIds,partSide:p.partSide,span};buckets.set(key,b);}
    const [x,y,z]=p.center,[w,h,d]=p.size,angle=p.angle;
    if(span){b.vertices.push(x,y-h/2,z,x,y+h/2,z);continue;}
    // Actual pad and estimated package perimeter on its outward surface.
    const rear=p.partSide==="bottom"||p.layerIds.some(id=>layerById.get(id)?.role==="bottom"||layerById.get(id)?.referenceSide==="bottom");
    const yy=y+(rear?-1:1)*h/2,cos=Math.cos(angle),sin=Math.sin(angle);
    if(p.contours){for(const loop of p.contours)for(let i=0;i<loop.length;i++){const a=loop[i],c=loop[(i+1)%loop.length];b.vertices.push(x+a.x*w,yy,z-a.y*d,x+c.x*w,yy,z-c.y*d);}continue;}
    const points=p.shape==="cylinder"?Array.from({length:12},(_,i)=>[Math.cos(2*Math.PI*i/12)*w/2,Math.sin(2*Math.PI*i/12)*d/2]):[[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]];
    for(let i=0;i<points.length;i++){const a=points[i],c=points[(i+1)%points.length];b.vertices.push(x+a[0]*cos+a[1]*sin,yy,z-a[0]*sin+a[1]*cos,x+c[0]*cos+c[1]*sin,yy,z-c[0]*sin+c[1]*cos);}
  }
  const outlines:OutlineGroup[]=[...buckets.values()].map(b=>({object:lineMesh(b.vertices,b.kind==="part"?"#bacbc8":"#cab67d"),kind:b.kind,layerIds:b.layerIds,partSide:b.partSide,span:b.span}));
  material.dispose();return {preview,outlines};
}

export function createGeneratedModel(plan:GeneratedPlan):Model3D{
  const root=new THREE.Group();root.name=plan.name+" · PCB 3D generado";
  root.userData={sourceFormat:plan.format,sourceName:plan.name,coordinateUnit:"mm",sourceOrigin:plan.origin,sourceUnitsPerMm:plan.unitsPerMm,outlineKind:plan.outlineKind,approximations:plan.notes,statistics:plan.stats,layerStack:plan.layers};
  const shape=new THREE.Shape(plan.outline.map(p=>new THREE.Vector2(p.x,p.y)));
  for(const h of plan.holes)shape.holes.push(new THREE.Path(h.map(p=>new THREE.Vector2(p.x,p.y))));
  const bodyGeometry=new THREE.ExtrudeGeometry(shape,{depth:Math.max(.035,plan.thickness),bevelEnabled:false,curveSegments:1,steps:1});
  bodyGeometry.rotateX(-Math.PI/2);bodyGeometry.translate(0,plan.bottom,0);
  const body=new THREE.Mesh(bodyGeometry,new THREE.MeshStandardMaterial({color:MASK_BODY_COLOR,metalness:.055,roughness:.58,side:THREE.DoubleSide}));
  body.name="Laminado · "+(plan.outlineKind==="bounds"?"envolvente estimada":"contorno de origen");root.add(body);
  const groups=[...createPrimitiveGroups(plan.primitives),...createZoneGroups(plan,plan.zones)];
  for(const g of groups)root.add(g.object);
  const {preview,outlines}=createBoardviewPreview(plan);root.add(preview);
  return {root,body,groups,preview,outlines,appearance:"mask"};
}
export function applyModelVisibility(model:Model3D,plan:GeneratedPlan,layers:Set<string>,xray:boolean,components:boolean,face:Side="both",appearance:CopperAppearance="mask"){
  const visibleIds=xray?new Set(layers):opaqueFaceLayerIds(plan,layers,face);
  const wire=appearance==="boardview",technical=appearance==="technical",noBody=wire||technical;
  model.appearance=appearance;model.preview.visible=noBody;model.body.visible=!noBody;
  const border=model.preview.children[0] as THREE.LineSegments<THREE.BufferGeometry,THREE.LineBasicMaterial>;border.material.color.set(technical?"#809399":"#b3c8c7");
  if(model.body.material.transparent!==(xray||noBody)){model.body.material.transparent=xray||noBody;model.body.material.needsUpdate=true;}
  model.body.material.opacity=xray?.46:1;model.body.material.depthWrite=!xray&&!noBody;
  model.body.renderOrder=xray?1:0;
  const roles=new Map(plan.layers.map(l=>[l.id,l.role]));
  for(const g of model.groups){
    g.object.visible=g.part?components&&(face==="both"||g.partSide===face||g.partSide==="both"):(!g.span||xray)&&g.layerIds.some(id=>visibleIds.has(id));
    if(g.object.userData.kind==="part"||g.object.userData.kind==="pin"||g.object.userData.kind==="nail"){
      // Keep the original meshes available for exact picking, but only draw
      // their independent perimeter lines in Boardview mode.
      const material=(g.object as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>).material;
      if(material.transparent!==wire){material.transparent=wire;material.needsUpdate=true;}
      material.opacity=wire?0:1;material.depthWrite=!wire;
      if(g.items?.length)material.color.set(technical?(g.part?(g.items[0].finish==="metal"?"#aab5b5":"#788a94"):"#bba677"):g.items[0].color);
    }
    if(g.object.userData.kind==="trace"||g.object.userData.kind==="zone"){
      const role=roles.get(g.layerIds[0]);if(role)(g.object as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.set(copperColor(role,appearance));
    }
  }
  for(const g of model.outlines)g.object.visible=wire&&(g.kind==="part"?components&&(face==="both"||g.partSide===face||g.partSide==="both"):(!g.span||xray)&&g.layerIds.some(id=>visibleIds.has(id)));
  return visibleIds;
}
export function createGeneratedHighlight(plan:GeneratedPlan,net:string,selection:GeneratedSelection|null,layers:Set<string>,xray:boolean,components:boolean,complete=true,face:Side="both",scope?:Set<string>,route?:{segments:Set<number>;vias:Set<number>;points:GeneratedSelection[]}){
  const root=new THREE.Group();root.name="Red seleccionada · azul";
  const include=(p:Primitive|GeneratedZone)=>route?(p.kind==="trace"?route.segments.has(p.index):p.kind==="nail"?route.vias.has(p.index)||route.points.some(q=>q.kind===p.kind&&q.index===p.index):route.points.some(q=>q.kind===p.kind&&q.index===p.index)):Boolean((net&&p.net===net)||(selection&&p.kind===selection.kind&&p.index===selection.index));
  if(!xray)scope=opaqueFaceLayerIds(plan,scope??new Set(plan.layers.map(l=>l.id)),face);
  // Complete selection ignores normal same-face layer filters but never bypasses
  // the opaque face/X-ray boundary.
  const diagnostic=xray;
  const items=plan.primitives.filter(p=>include(p)&&(p.kind==="part"?components&&((complete&&!scope)||face==="both"||p.partSide===face||p.partSide==="both"):((!scope||p.layerIds.some(id=>scope.has(id)))&&(complete||p.layerIds.some(id=>layers.has(id)))))&&(!(p.kind==="nail"&&p.layerIds.length>1)||diagnostic));
  const groups=[...createPrimitiveGroups(items,true,diagnostic),...createZoneGroups(plan,plan.zones.filter(z=>include(z)&&(!scope||scope.has(z.layerId))&&(complete||layers.has(z.layerId))),true,diagnostic)];
  for(const g of groups)root.add(g.object);
  // Keep only original selectable primitives in the overlay hit map.
  highlightHits.set(root,groups.filter(g=>g.items||g.zoneRefs));
  root.userData.complete=complete;
  root.updateMatrixWorld(true);
  return root;
}

export function pickGenerated(model:Model3D,ray:THREE.Raycaster,highlight?:THREE.Group|null):PickedPrimitive|null{
  const candidates=model.groups.filter(g=>g.object.visible);
  const byObject=new Map(candidates.map(g=>[g.object,g]));
  const baseHits=ray.intersectObjects(candidates.map(g=>g.object),false);
  if(model.appearance==="boardview"||model.appearance==="technical")baseHits.sort((a,b)=>Number(byObject.get(a.object)?.part??false)-Number(byObject.get(b.object)?.part??false)||a.distance-b.distance);
  const bodyDistance=model.body.material.transparent||!model.body.visible?Infinity:ray.intersectObject(model.body,false)[0]?.distance??Infinity;
  const hits=baseHits.filter(hit=>hit.distance<=bodyDistance+.045);
  const itemAt=(hit:THREE.Intersection,group:MeshGroup|undefined)=>hit.instanceId!==undefined?group?.items?.[hit.instanceId]:hit.index!==undefined?group?.zoneRefs?.[Math.floor(hit.index/2)]:undefined;
  const result=(item:Primitive|GeneratedZone):PickedPrimitive=>({selection:{kind:item.kind,index:item.index},net:item.net});
  // The selected overlay must not change the clickable physical pad. If the ray
  // intersects exposed actual copper, select that pad even when a trace's
  // highlighted overlay is touching it. Do not select through an opaque part
  // or through the opposite face.
  const first=hits[0],firstGroup=first?byObject.get(first.object):undefined,firstItem=first?itemAt(first,firstGroup):undefined;
  if(firstItem?.kind==="pin")return result(firstItem);
  if(first&&firstGroup&&!firstGroup.part){
    for(const hit of hits){
      const group=byObject.get(hit.object),item=itemAt(hit,group);
      if(item?.kind==="pin"&&hit.distance<=first.distance+.085&&group?.layerIds.some(id=>firstGroup.layerIds.includes(id)))return result(item);
    }
  }
  // Hidden-layer highlights remain pickable as before, but never steal a real
  // pad hit. Base pads are still full-size and retain exact source geometry.
  if(highlight?.userData.complete){
    const groups=highlightHits.get(highlight)??[],overlayHits=ray.intersectObjects(groups.map(g=>g.object),false);
    const hit=overlayHits[0],group=hit?groups.find(g=>g.object===hit.object):undefined;
    const item=hit?itemAt(hit,group):undefined;
    if(item)return result(item);
  }
  for(const hit of hits){const item=itemAt(hit,byObject.get(hit.object));if(item)return result(item);}
  return null;
}

export function disposeGenerated(root:THREE.Object3D){
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
  root.traverse(o=>{const mesh=o as THREE.Mesh;if(mesh.geometry)geometries.add(mesh.geometry);if(mesh.material)for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])materials.add(m);if(o instanceof THREE.InstancedMesh)o.dispose();});
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
}

export async function exportGenerated(model:Model3D,source?:XeGlbSource):Promise<ArrayBuffer>{
  const {GLTFExporter}=await import("three/addons/exporters/GLTFExporter.js");
  // Clone the render hierarchy, not the live viewer's selection or camera.
  // glTF units are meters. All confirmed layers are included even when the
  // viewer has them hidden. Body export is opaque, matching solid PCB view.
  const exported=model.root.clone(true);
  exported.getObjectByName("__XE_BOARDVIEW_PREVIEW")?.removeFromParent();
  exported.scale.setScalar(.001);exported.userData.coordinateUnit="m";
  if(source)exported.userData.xeBoardview=source;
  exported.traverse(o=>{o.visible=true;});
  const restored:THREE.Material[]=[];
  if(model.appearance==="boardview"||model.appearance==="technical"){
    const layers=model.root.userData.layerStack as GeneratedPlan["layers"];
    const roles=new Map(layers.map(l=>[l.id,l.role]));
    exported.traverse(o=>{
      if(!(o instanceof THREE.Mesh||o instanceof THREE.LineSegments)||Array.isArray(o.material))return;
      if(["part","pin","nail"].includes(o.userData.kind)){
        o.material=o.material.clone();o.material.transparent=false;o.material.opacity=1;o.material.depthWrite=true;const original=model.groups.find(g=>g.object.name===o.name&&g.object.userData.kind===o.userData.kind&&g.items?.length)?.items?.[0]?.color;if(original&&(o.material as THREE.MeshStandardMaterial).color)(o.material as THREE.MeshStandardMaterial).color.set(original);restored.push(o.material);
      }else if(o.userData.kind==="trace"||o.userData.kind==="zone"){
        const role=roles.get(o.userData.layerIds?.[0]);if(!role)return;
        const mat=(o.material as THREE.MeshBasicMaterial).clone();mat.color.set(copperColor(role,"mask"));o.material=mat;restored.push(mat);
      }
    });
  }
  const body=exported.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  body.material=body.material.clone();body.material.transparent=false;body.material.opacity=1;body.material.depthWrite=true;
  try{
    const result=await new GLTFExporter().parseAsync(exported,{binary:true,onlyVisible:false,trs:false});
    if(!(result instanceof ArrayBuffer))throw Error("No se pudo generar el archivo GLB.");
    return result;
  }finally{restored.forEach(m=>m.dispose());body.material.dispose();exported.traverse(o=>{if(o instanceof THREE.InstancedMesh)o.dispose();});}
}


export type GeneratedFlow={root:THREE.Group;tick:(seconds:number)=>void};
export type GeneratedPadFlowSelection={net:string;selection:GeneratedSelection|null;route?:{segments:Set<number>;vias:Set<number>;points:GeneratedSelection[]}};
export function createGeneratedFlow(plan:GeneratedPlan,spans:FlowSpan[],visible:Set<string>,face:Side,xray:boolean,pads?:GeneratedPadFlowSelection):GeneratedFlow{
  const byIndex=new Map(spans.map(s=>[s.index,s]));
  const records=plan.primitives.flatMap(p=>p.kind==="trace"&&p.layerIds.some(id=>visible.has(id))&&byIndex.has(p.index)?[{p,span:byIndex.get(p.index)!}]:[]);
  const root=new THREE.Group();root.name="XE Signal Flow · animación visual";
  const cap=Math.max(1,records.reduce((n,{span})=>n+Math.ceil(span.length/14)+2,0));
  const geometry=new THREE.BoxGeometry(1,1,1),glow=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:"#39ff82",transparent:true,opacity:.32,depthWrite:false,depthTest:!xray,toneMapped:false}),cap),core=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:"#58ff69",depthTest:!xray,depthWrite:false,toneMapped:false}),cap);
  core.frustumCulled=glow.frustumCulled=false;core.renderOrder=33;glow.renderOrder=32;root.add(glow,core);
  const padItems=plan.primitives.filter(p=>(p.kind==="pin"||p.kind==="nail")&&p.layerIds.length===1&&p.layerIds.some(id=>visible.has(id))&&pads&&(pads.route?(p.kind==="nail"&&pads.route.vias.has(p.index)||pads.route.points.some(q=>q.kind===p.kind&&q.index===p.index)):Boolean(pads.net&&p.net===pads.net||pads.selection?.kind===p.kind&&pads.selection.index===p.index))).map(p=>({...p,size:[p.size[0],p.size[1]+.045,p.size[2]] as Primitive["size"]}));
  const padMeshes=createPrimitiveGroups(padItems,true,xray,true).flatMap(g=>{
    if(!(g.object instanceof THREE.InstancedMesh)){g.object.renderOrder=35;root.add(g.object);return [];}
    const material=g.object.material as THREE.MeshBasicMaterial;
    material.color.set("#52ff6b");material.transparent=true;material.depthWrite=false;material.opacity=.8;material.needsUpdate=true;
    g.object.renderOrder=34;g.object.name="Pulso de pad completo · "+g.layerIds.join(", ");root.add(g.object);return [g.object];
  });
  const obj=new THREE.Object3D(),rear=face==="bottom";
  const tick=(seconds:number)=>{let count=0;
    for(const mesh of padMeshes)(mesh.material as THREE.MeshBasicMaterial).opacity=padPulseOpacity(seconds);for(const {p,span} of records){for(const [a,b] of pulseRanges(span,seconds)){const t=(a+b)/2-.5;obj.position.set(p.center[0]+Math.cos(p.angle)*p.size[0]*t,p.center[1]+(rear?-1:1)*(.04+p.size[1]/2),p.center[2]-Math.sin(p.angle)*p.size[0]*t);obj.rotation.set(0,p.angle,0);const w=Math.max(.001,p.size[2]);obj.scale.set(Math.max(.001,p.size[0]*(b-a)),.025,w);obj.updateMatrix();glow.setMatrixAt(count,obj.matrix);obj.scale.z=w*.72;obj.updateMatrix();core.setMatrixAt(count++,obj.matrix);}}
    core.count=glow.count=count;core.instanceMatrix.needsUpdate=glow.instanceMatrix.needsUpdate=true;};
  tick(0);return {root,tick};
}
