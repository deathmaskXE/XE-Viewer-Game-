import * as THREE from "three";
import type {GeneratedPlan,GeneratedSelection,Primitive,GeneratedZone} from "../../lib/board/generated-pcb.ts";
import {TRACE_SELECTED_FILL,TRACE_SELECTION_OUTLINE,TRACE_COLORS} from "../../lib/board/layers.ts";

type MeshGroup={object:THREE.Object3D;layerIds:string[];part:boolean;span:boolean;items?:Primitive[];zoneRefs?:GeneratedZone[]};
export type Model3D={root:THREE.Group;body:THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;groups:MeshGroup[]};
export type PickedPrimitive={selection:GeneratedSelection;net:string};
const box=()=>new THREE.BoxGeometry(1,1,1);
const cylinder=()=>new THREE.CylinderGeometry(.5,.5,1,18);
const black=new THREE.Color(TRACE_SELECTION_OUTLINE);

function createPrimitiveGroups(items:Primitive[],selected=false,xray=true){
  const result:MeshGroup[]=[],buckets=new Map<string,Primitive[]>();
  for(const p of items){
    const key=[p.kind,p.shape,p.layerIds.join("|"),selected?TRACE_SELECTED_FILL:p.color].join(";");
    const bucket=buckets.get(key)??[];bucket.push(p);buckets.set(key,bucket);
  }
  const dummy=new THREE.Object3D();
  for(const group of buckets.values()){
    const sample=group[0],geometry=sample.shape==="box"?box():cylinder();
    const material=selected?new THREE.MeshBasicMaterial({color:TRACE_SELECTED_FILL,toneMapped:false,transparent:xray,depthTest:!xray,depthWrite:false}):
      sample.kind==="trace"?new THREE.MeshBasicMaterial({color:sample.color,toneMapped:false}):
      new THREE.MeshStandardMaterial({color:sample.color,metalness:sample.kind==="part"?.05:.55,roughness:sample.kind==="part"?.76:.45});
    const mesh=new THREE.InstancedMesh(geometry,material,group.length);
    mesh.name=(sample.kind==="part"?"Cuerpos aproximados":sample.kind==="pin"?"Pads":sample.kind==="nail"?"Vías/puntos": "Pistas")+" · "+sample.layerIds.join(", ");
    mesh.userData={kind:sample.kind,layerIds:sample.layerIds};
    const outline=selected&&sample.kind!=="part"?new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:black,toneMapped:false,transparent:xray,depthTest:!xray,depthWrite:false}),group.length):null;
    group.forEach((p,i)=>{
      dummy.position.set(...p.center);dummy.rotation.set(0,p.angle,0);dummy.scale.set(...p.size);
      if(selected){
        // A small visual minimum keeps narrow copper and pads visible without
        // changing the underlying model, which is exported separately.
        if(p.kind==="trace")dummy.scale.z=Math.max(.14,dummy.scale.z);
        else if(p.kind==="pin"||p.kind==="nail"){dummy.scale.x=Math.max(.22,dummy.scale.x);dummy.scale.z=Math.max(.22,dummy.scale.z);}
        dummy.scale.y+=.014;
      }
      dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
      if(outline){
        const edge=Math.min(.035,Math.min(dummy.scale.x,dummy.scale.z)*.15);
        dummy.scale.x+=edge*2;dummy.scale.z+=edge*2;dummy.updateMatrix();outline.setMatrixAt(i,dummy.matrix);
      }
    });
    mesh.computeBoundingSphere();mesh.renderOrder=selected?21:3;
    const span=sample.kind==="nail"&&sample.layerIds.length>1;
    if(outline){outline.computeBoundingSphere();outline.renderOrder=20;outline.name="Contorno selección";result.push({object:outline,layerIds:sample.layerIds,part:false,span});}
    result.push({object:mesh,layerIds:sample.layerIds,part:sample.kind==="part",span,items:group});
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
    const mesh=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color:selected?TRACE_SELECTED_FILL:TRACE_COLORS[l.role],transparent:true,opacity:selected?1:.45,depthTest:selected?!xray:true,depthWrite:false,toneMapped:false}));
    mesh.name="Límites de zonas · "+l.id;mesh.userData={kind:"zone",layerIds:[l.id]};mesh.renderOrder=selected?22:2;
    result.push({object:mesh,layerIds:[l.id],part:false,span:false,zoneRefs:refs});
  }
  return result;
}
export function createGeneratedModel(plan:GeneratedPlan):Model3D{
  const root=new THREE.Group();root.name=plan.name+" · PCB 3D generado";
  root.userData={sourceFormat:plan.format,sourceName:plan.name,coordinateUnit:"mm",sourceOrigin:plan.origin,sourceUnitsPerMm:plan.unitsPerMm,outlineKind:plan.outlineKind,approximations:plan.notes,statistics:plan.stats,layerStack:plan.layers};
  const shape=new THREE.Shape(plan.outline.map(p=>new THREE.Vector2(p.x,p.y)));
  for(const h of plan.holes)shape.holes.push(new THREE.Path(h.map(p=>new THREE.Vector2(p.x,p.y))));
  const bodyGeometry=new THREE.ExtrudeGeometry(shape,{depth:Math.max(.035,plan.thickness),bevelEnabled:false,curveSegments:1,steps:1});
  bodyGeometry.rotateX(-Math.PI/2);bodyGeometry.translate(0,plan.bottom,0);
  const body=new THREE.Mesh(bodyGeometry,new THREE.MeshStandardMaterial({color:0x315d43,metalness:.04,roughness:.88,side:THREE.DoubleSide}));
  body.name="Laminado · "+(plan.outlineKind==="bounds"?"envolvente estimada":"contorno de origen");root.add(body);
  const groups=[...createPrimitiveGroups(plan.primitives),...createZoneGroups(plan,plan.zones)];
  for(const g of groups)root.add(g.object);
  return {root,body,groups};
}
export function applyModelVisibility(model:Model3D,plan:GeneratedPlan,layers:Set<string>,xray:boolean,components:boolean){
  const visibleIds=new Set(plan.layers.filter(l=>layers.has(l.id)&&(xray||l.role!=="inner")).map(l=>l.id));
  model.body.material.transparent=xray;model.body.material.opacity=xray?.23:1;model.body.material.depthWrite=!xray;model.body.material.needsUpdate=true;
  model.body.renderOrder=xray?1:0;
  for(const g of model.groups)g.object.visible=g.part?components:(!g.span||xray)&&g.layerIds.some(id=>visibleIds.has(id));
  return visibleIds;
}
export function createGeneratedHighlight(plan:GeneratedPlan,net:string,selection:GeneratedSelection|null,layers:Set<string>,xray:boolean,components:boolean){
  const root=new THREE.Group();root.name="Red seleccionada · azul";
  const include=(p:Primitive|GeneratedZone)=>Boolean((net&&p.net===net)||(selection&&p.kind===selection.kind&&p.index===selection.index));
  const items=plan.primitives.filter(p=>include(p)&&(p.kind==="part"?components:p.layerIds.some(id=>layers.has(id)))&&(!(p.kind==="nail"&&p.layerIds.length>1)||xray));
  for(const g of [...createPrimitiveGroups(items,true,xray),...createZoneGroups(plan,plan.zones.filter(z=>include(z)&&layers.has(z.layerId)),true,xray)])root.add(g.object);
  return root;
}

export function pickGenerated(model:Model3D,ray:THREE.Raycaster):PickedPrimitive|null{
  const candidates=model.groups.filter(g=>g.object.visible);
  const byObject=new Map(candidates.map(g=>[g.object,g]));
  const hits=ray.intersectObjects(candidates.map(g=>g.object),false);
  const bodyDistance=model.body.material.transparent?Infinity:ray.intersectObject(model.body,false)[0]?.distance??Infinity;
  for(const hit of hits){
    if(hit.distance>bodyDistance+.045)continue;
    const group=byObject.get(hit.object);
    const item=hit.instanceId!==undefined?group?.items?.[hit.instanceId]:hit.index!==undefined?group?.zoneRefs?.[Math.floor(hit.index/2)]:undefined;
    if(item)return {selection:{kind:item.kind,index:item.index},net:item.net};
  }
  return null;
}

export function disposeGenerated(root:THREE.Object3D){
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();
  root.traverse(o=>{const mesh=o as THREE.Mesh;if(mesh.geometry)geometries.add(mesh.geometry);if(mesh.material)for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])materials.add(m);if(o instanceof THREE.InstancedMesh)o.dispose();});
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
}

export async function exportGenerated(model:Model3D):Promise<ArrayBuffer>{
  const {GLTFExporter}=await import("three/addons/exporters/GLTFExporter.js");
  // Clone the render hierarchy, not the live viewer's selection or camera.
  // glTF units are meters. All confirmed layers are included even when the
  // viewer has them hidden. Body export is opaque, matching solid PCB view.
  const exported=model.root.clone(true);
  exported.scale.setScalar(.001);exported.userData.coordinateUnit="m";
  exported.traverse(o=>{o.visible=true;});
  const body=exported.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  body.material=body.material.clone();body.material.transparent=false;body.material.opacity=1;body.material.depthWrite=true;
  try{
    const result=await new GLTFExporter().parseAsync(exported,{binary:true,onlyVisible:false,trs:false});
    if(!(result instanceof ArrayBuffer))throw Error("No se pudo generar el archivo GLB.");
    return result;
  }finally{body.material.dispose();exported.traverse(o=>{if(o instanceof THREE.InstancedMesh)o.dispose();});}
}
