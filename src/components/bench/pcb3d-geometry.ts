import * as THREE from "three";
import type { AssetResolver } from "@/lib/board/protected3d";
import {compactMarkerDiameter,padLoops} from "../../lib/board/pads.ts";
import {surfacePadLayouts} from "../../lib/board/pad-display.ts";
import type { Board } from "../../lib/board/types.ts";
import { buildFlowSpans,pulseRanges,padPulseOpacity } from "../../lib/board/diagnostic-route.ts";
import { boardPointToWorld, netGeometry, type SurfaceSelection } from "../../lib/board/route3d.ts";
import { layerRole, TRACE_COLORS, TRACE_SELECTED_FILL, TRACE_SELECTION_OUTLINE, traceOutlineMeters } from "../../lib/board/layers.ts";

type SurfaceInfo={size:[number,number];bbox:[number,number,number,number]};
export type Surfaces={top:SurfaceInfo;bottom:SurfaceInfo};
export async function prepareBoardSkin(root:THREE.Object3D,components:Set<THREE.Object3D>,base:string,file:string,resolveAsset:AssetResolver,signal?:AbortSignal){
  const manifest:Record<string,Surfaces>=await fetch(base+"surfaces.json",{signal}).then(r=>{if(!r.ok)throw Error("Superficies no disponibles");return r.json();});
  const data=manifest[file];if(!data)throw Error("Superficies no disponibles");
  const body:THREE.Mesh[]=[],hidden:THREE.Mesh[]=[],componentMaterials=new Set<THREE.MeshStandardMaterial>();
  root.updateMatrixWorld(true);
  root.traverse(o=>{
    if(!(o instanceof THREE.Mesh)||Array.isArray(o.material)||!(o.material instanceof THREE.MeshStandardMaterial))return;
    let p:THREE.Object3D|null=o,component=false;
    while(p&&p!==root){if(components.has(p)){component=true;break;}p=p.parent;}
    if(component){componentMaterials.add(o.material);return;}
    const m=o.material,c=m.color;
    if(!m.transparent&&Math.abs(c.r-.42)<.015&&Math.abs(c.g-.45)<.015&&Math.abs(c.b-.29)<.015)body.push(o);
    else hidden.push(o);
  });
  if(!body.length)throw Error("No se encontró el laminado original");
  const bounds=new THREE.Box3();body.forEach(m=>bounds.expandByObject(m));
  const textures=await Promise.all((["top","bottom"] as const).map(async side=>{
    const asset=await resolveAsset(file+"_"+side+".png",signal);
    try{return await new THREE.TextureLoader().loadAsync(asset.url);}finally{asset.release();}
  }));
  const skin=new THREE.Group();skin.name="Superficies ortográficas KiCad";
  const {min,max}=bounds;
  const surfaces:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>[]=[];
  (["top","bottom"] as const).forEach((side,i)=>{
    const tex=textures[i];tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
    const {size:[w,h],bbox:[l,t,r,b]}=data[side];const u0=l/w,u1=r/w,v0=1-b/h,v1=1-t/h;
    const y=side==="top"?max.y+.000051:min.y-.000051;
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute([min.x,y,min.z,max.x,y,min.z,max.x,y,max.z,min.x,y,max.z],3));
    g.setAttribute("uv",new THREE.Float32BufferAttribute(side==="top"?[u0,v1,u1,v1,u1,v0,u0,v0]:[u1,v1,u0,v1,u0,v0,u1,v0],2));
    g.setIndex(side==="top"?[0,2,1,0,3,2]:[0,1,2,0,2,3]);g.computeVertexNormals();
    const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({map:tex,alphaTest:.45,toneMapped:false}));mesh.renderOrder=2;skin.add(mesh);surfaces.push(mesh);
  });
  hidden.forEach(m=>m.visible=false);
  const bodyMaterials=new Set<THREE.MeshStandardMaterial>();
  body.forEach(m=>{const mat=(m.material as THREE.MeshStandardMaterial).clone();m.material=mat;mat.color.setHex(0x536044);mat.metalness=0;mat.roughness=.85;bodyMaterials.add(mat);});
  componentMaterials.forEach(m=>{if(m.metalness>.95&&m.roughness>.8){const c=m.color;const bright=Math.min(c.r,c.g,c.b)>.55;m.metalness=bright?.6:.06;m.roughness=bright?.48:.72;}});
  return {skin,bounds,xray:(enabled:boolean)=>{
    for(const mesh of surfaces){mesh.material.transparent=enabled;mesh.material.opacity=enabled?.28:1;mesh.material.alphaTest=enabled?.12:.45;mesh.material.depthWrite=!enabled;mesh.material.needsUpdate=true;}
    for(const m of bodyMaterials){m.transparent=enabled;m.opacity=enabled?.12:1;m.depthWrite=!enabled;m.needsUpdate=true;}
  }};
}
export function makeRoute(board:Board,net:string,layers:Set<string>,xray:boolean,selection?:SurfaceSelection|null){
  const group=new THREE.Group();group.name="Net: "+net;
  const g=netGeometry(board,net,selection),h=board.copperHeightsMm??{};
  const point=(x:number,y:number,layer:string)=>{
    const p=boardPointToWorld(board,{x,y},layer);
    // In opaque view, offset only the visual highlight outside the solder mask.
    if(!xray&&layer==="F.Cu")p[1]+=.000055;
    if(!xray&&layer==="B.Cu")p[1]-=.000055;
    return new THREE.Vector3(...p);
  };
  const mat=(color:string)=>new THREE.MeshBasicMaterial({color,transparent:xray,depthTest:!xray,depthWrite:false,toneMapped:false});
  const dummy=new THREE.Object3D(),axis=new THREE.Vector3(0,0,1);
  for(const layer of Object.keys(h)){
    if(!layers.has(layer)||(!xray&&layerRole(board,layer)==="inner"))continue;
    const color=TRACE_SELECTED_FILL,items=g.segments.filter(s=>s.layer===layer);
    if(items.length){
      const boxes=new THREE.BoxGeometry(1,1,1);
      const mesh=new THREE.InstancedMesh(boxes,mat(color),items.length);
      const outline=new THREE.InstancedMesh(boxes,mat(TRACE_SELECTION_OUTLINE),items.length);
      outline.name="Contorno fino · "+layer;
      items.forEach((s,i)=>{const a=point(s.x1,s.y1,layer),b=point(s.x2,s.y2,layer),dir=b.clone().sub(a);
        dummy.position.copy(a).add(b).multiplyScalar(.5);dummy.quaternion.setFromUnitVectors(axis,dir.clone().normalize());const width=Math.max((s.width??0)/board.unitsPerMm/1000,.00008),height=Math.max((board.copperThicknessMm?.[layer]??.035)/1000,.000045),length=Math.max(dir.length(),.00004);
        dummy.scale.set(width,height,length);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
        const edge=traceOutlineMeters(width);
        // Keep centers/heights identical; the visual casing is only slightly wider/longer.
        dummy.scale.set(width+2*edge,height,length+2*edge);dummy.updateMatrix();outline.setMatrixAt(i,dummy.matrix);
      });outline.renderOrder=11.5;outline.computeBoundingSphere();group.add(outline);
      mesh.renderOrder=12;mesh.computeBoundingSphere();group.add(mesh);
    }
    // Exact filled-polygon boundaries, rather than invented connections through a plane.
    const vertices:number[]=[];
    for(const zone of g.zones.filter(z=>z.layer===layer)){for(let i=0;i<zone.points.length;i++){const a=zone.points[i],b=zone.points[(i+1)%zone.points.length];vertices.push(...point(a.x,a.y,layer).toArray(),...point(b.x,b.y,layer).toArray());}}
    if(vertices.length){const geometry=new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));const z=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color,depthTest:!xray,depthWrite:false,transparent:true,opacity:.64,toneMapped:false}));z.renderOrder=11;group.add(z);}
    for(const object of surfacePadMeshes(board,g,layer,xray,false))group.add(object);
  }
  if(xray&&g.vias.length){
    const vias=g.vias.filter(v=>v.layers?.some(l=>layers.has(l)));
    const mesh=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,10),mat(TRACE_SELECTED_FILL),vias.length);
    vias.forEach((v,i)=>{const a=point(v.x,v.y,v.layers![0]),b=point(v.x,v.y,v.layers![1]);const r=compactMarkerDiameter(v.diameter??.24*board.unitsPerMm,board.unitsPerMm)/board.unitsPerMm/2000;dummy.position.copy(a).add(b).multiplyScalar(.5);dummy.rotation.set(0,0,0);dummy.scale.set(r,Math.max(Math.abs(a.y-b.y),.00005),r);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.renderOrder=13;mesh.computeBoundingSphere();group.add(mesh);
  }
  return group;
}

/** Full pad surface in physical KiCad coordinates. Both blue selection
 * and the green pulse use exactly the same footprint. */
function surfacePadMeshes(board:Board,g:ReturnType<typeof netGeometry>,layer:string,xray:boolean,flow:boolean){
  const objects:THREE.Object3D[]=[];
  const sign=layer==="B.Cu"?-1:1,unit=board.unitsPerMm*1000;
  const y=(board.copperHeightsMm?.[layer]??0)/1000+sign*(flow?.00015:xray?.00004:.000102);
  const color=flow?"#52ff6b":TRACE_SELECTED_FILL;
  const material=()=>new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,transparent:flow||xray,depthWrite:false,depthTest:!xray,toneMapped:false});
  const layouts=surfacePadLayouts(board),faces:number[]=[],edges:number[]=[];
  for(const p of g.pins.filter(p=>p.layers?.includes(layer))){
    for(const loop of layouts.get(p)??padLoops(p,board.unitsPerMm)){
      const pts=loop.map(pt=>new THREE.Vector2((p.x+pt.x)/unit,(p.y+pt.y)/unit));
      for(const tri of THREE.ShapeUtils.triangulateShape(pts,[]))for(const i of tri)faces.push(pts[i].x,y,-pts[i].y);
      for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];edges.push(a.x,y+sign*.000001,-a.y,b.x,y+sign*.000001,-b.y);}
    }
  }
  if(faces.length){
    const mesh=new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(faces,3)),material());
    mesh.name=flow?"Pulso de pad completo · "+layer:"Pads precisos · "+layer;mesh.renderOrder=flow?34:14;objects.push(mesh);
  }
  if(edges.length){
    const border=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute(edges,3)),new THREE.LineBasicMaterial({color:TRACE_SELECTION_OUTLINE,depthWrite:false,depthTest:!xray,toneMapped:false}));
    border.renderOrder=flow?35:15;objects.push(border);
  }
  const vias=g.vias.filter(v=>v.layers?.includes(layer));
  if(vias.length){
    const mesh=new THREE.InstancedMesh(new THREE.RingGeometry(.43,1,32),material(),vias.length),dummy=new THREE.Object3D();
    vias.forEach((v,i)=>{const r=(v.diameter??.24*board.unitsPerMm)/unit/2;dummy.position.set(v.x/unit,y,-v.y/unit);dummy.rotation.set(-Math.PI/2,0,0);dummy.scale.set(r,r,1);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
    mesh.name=flow?"Pulso de vía · "+layer:"Vías precisas · "+layer;mesh.renderOrder=flow?34:14;mesh.computeBoundingSphere();objects.push(mesh);
  }
  return objects;
}

/** Visual pulses on the original KiCad geometry, not an electrical simulation. */
export function makeSignalFlow(board:Board,net:string,layers:Set<string>,xray:boolean,selection:SurfaceSelection|null){
  const spans=buildFlowSpans(board,net,selection).filter(span=>{
    const l=board.segments[span.index]?.layer;
    return Boolean(l&&layers.has(l)&&Object.hasOwn(board.copperHeightsMm??{},l)&&(xray||l==="F.Cu"||l==="B.Cu"));
  });
  const root=new THREE.Group();root.name="XE Signal Flow";
  const capacity=Math.max(1,spans.reduce((n,s)=>n+Math.ceil(s.length/14)+2,0));
  const geometry=new THREE.BoxGeometry(1,1,1);
  const core=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:0x58ff69,depthWrite:false,depthTest:!xray,toneMapped:false}),capacity);
  const glow=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial({color:0x39ff82,transparent:true,opacity:.3,depthWrite:false,depthTest:!xray,toneMapped:false}),capacity);
  core.renderOrder=33;glow.renderOrder=32;core.frustumCulled=glow.frustumCulled=false;root.add(glow,core);
  const g=netGeometry(board,net,selection);
  const pads=Object.keys(board.copperHeightsMm??{}).filter(l=>layers.has(l)&&(xray||l==="F.Cu"||l==="B.Cu")).flatMap(l=>surfacePadMeshes(board,g,l,xray,true));
  if(pads.length)root.add(...pads);
  const dummy=new THREE.Object3D(),axis=new THREE.Vector3(0,0,1);
  function tick(seconds:number){let count=0;
    for(const p of pads)if(p instanceof THREE.Mesh)(p.material as THREE.MeshBasicMaterial).opacity=padPulseOpacity(seconds);
    for(const span of spans){const s=board.segments[span.index],l=s.layer!;
      const a=new THREE.Vector3(...boardPointToWorld(board,{x:s.x1,y:s.y1},l)),b=new THREE.Vector3(...boardPointToWorld(board,{x:s.x2,y:s.y2},l)),dir=b.clone().sub(a),length=dir.length();
      const width=Math.max(.000075,(s.width??0)/board.unitsPerMm/1000),offset=l==="B.Cu"?-.00009:.00009;
      dummy.quaternion.setFromUnitVectors(axis,dir.clone().normalize());
      for(const [lo,hi] of pulseRanges(span,seconds)){
        dummy.position.copy(a).addScaledVector(dir,(lo+hi)/2);dummy.position.y+=offset;
        dummy.scale.set(width,.000025,Math.max(.000001,length*(hi-lo)));dummy.updateMatrix();glow.setMatrixAt(count,dummy.matrix);
        dummy.scale.x=width*.72;dummy.updateMatrix();core.setMatrixAt(count++,dummy.matrix);
      }
    }
    core.count=glow.count=count;core.instanceMatrix.needsUpdate=glow.instanceMatrix.needsUpdate=true;
  }
  tick(0);return {root,tick};
}
