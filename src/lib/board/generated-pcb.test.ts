import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {generatePcbPlan,recoverOutlineLoops,generatedFaceLayerIds} from "./generated-pcb.ts";
import {parseBoard} from "./parse.ts";
import {readGeneratedGlb} from "./generated-glb.ts";
import {segmentRole,drawingFace,segmentLayerVisible,displayLayerKey,getLayerRows} from "./layers.ts";
import {pickBoardCopper} from "./geometry.ts";
import {netGeometry,pickSurfaceCopper} from "./route3d.ts";
import {TRACE_COLORS,MASK_TRACE_COLORS,WIREFRAME_TRACE_COLORS,TRACE_SELECTED_FILL,copperColor} from "./layers.ts";
import {generatedViewLayerIds,generatedOpeningLayerIds,generatedXrayLayerIds,generatedPaneLayerIds,generatedViewRects} from "./generated-view.ts";
import {XE_3D_ACCESS_PASSWORD} from "./access3d.ts";
import type {Board,BoardSegment} from "./types.ts";
import {createGeneratedModel,applyModelVisibility,createGeneratedHighlight,pickGenerated,exportGenerated,disposeGenerated} from "../../components/bench/generated-pcb-mesh.ts";

const seg=(x1:number,y1:number,x2:number,y2:number,layer="Edge.Cuts"):BoardSegment=>({x1,y1,x2,y2,layer});
function sample():Board{
  return {name:"Test PCB",format:"Mesa JSON",unitsPerMm:1,outline:[{x:0,y:0},{x:60,y:0},{x:60,y:40},{x:0,y:40}],copperStack:["F.Cu","In1.Cu","B.Cu"],copperHeightsMm:{"F.Cu":1.5,"In1.Cu":.7,"B.Cu":-.02},segments:[
    {...seg(5,12,55,12,"F.Cu"),width:.7,net:"SIG"},{...seg(5,28,55,28,"B.Cu"),width:.7,net:"SIG"},{...seg(5,20,55,20,"In1.Cu"),width:.5,net:"SIG"},{...seg(5,35,55,35,"F.Cu"),width:.7,net:"OTHER"},{...seg(5,5,55,5,"F.Cu"),width:.7}
  ],parts:[{name:"R1",side:"top",kind:"smd",center:{x:5,y:12}}],pins:[{x:5,y:12,net:"SIG",part:0,side:"top",name:"1",size:{x:1,y:1},layers:["F.Cu"]}],nails:[{x:55,y:12,net:"SIG",side:"both",probe:0,diameter:.6,layers:["F.Cu","B.Cu"]}]};
}
test("recover physical contours, including a hole and reported microscopic gap",()=>{
  const edges=[seg(0,0,20,0),seg(20,.009,20,20),seg(20,20,0,20),seg(0,20,0,0),seg(5,5,7,5),seg(7,5,7,7),seg(7,7,5,7),seg(5,7,5,5)];
  const {loops,gapMm}=recoverOutlineLoops(edges,1);
  assert.equal(loops.length,2);assert.ok(gapMm>=.0089&&gapMm<=.0091);
  const b=sample();b.outline=[];b.outlineSegments=edges;
  const p=generatePcbPlan(b);assert.equal(p.outlineKind,"stitched");assert.equal(p.holes.length,1);
});
test("generator uses source coordinates, widths, layer heights and explicit via endpoints",()=>{
  const p=generatePcbPlan(sample());
  assert.equal(p.stats.traces,5);assert.equal(p.stats.viaSpans,1);assert.equal(p.exactStack,true);
  const trace=p.primitives.find(x=>x.kind==="trace"&&x.index===0)!;
  assert.deepEqual(trace.center,[0,1.5,8]);assert.deepEqual(trace.size,[50,.035,.7]);assert.equal(trace.color,MASK_TRACE_COLORS.top);
  assert.deepEqual(p.layers.map(l=>l.y),[1.5,.7,-.02]);
  const via=p.primitives.find(x=>x.kind==="nail"&&x.layerIds.length===2)!;assert.equal(via.center[1],.74);
});
test("unknown numeric layer is retained as a reference until confirmed; missing tracks are not interpolated",()=>{
  const b=sample();b.format="XZZ";b.segments=[{...seg(5,12,15,12,"XZZ.Cu.99"),net:"SIG",width:.2}];b.copperStack=["F.Cu","XZZ.Cu.99","B.Cu"];
  const p=generatePcbPlan(b);assert.equal(p.stats.unplacedTraces,1);assert.equal(p.stats.traces,1);
  const q=p.primitives.find(t=>t.kind==="trace")!;assert.equal(q.color,MASK_TRACE_COLORS.unknown);assert.equal(p.layers.find(l=>l.id===q.layerIds[0])?.role,"unknown");
  const assigned=generatePcbPlan(b,{"XZZ.Cu.99":"bottom"});assert.equal(assigned.stats.traces,1);assert.equal(assigned.stats.unplacedTraces,0);assert.equal(assigned.primitives.find(t=>t.kind==="trace")?.color,MASK_TRACE_COLORS.bottom);
  b.segments=[];b.nails[0].layers=undefined;assert.equal(generatePcbPlan(b).stats.traces,0);assert.equal(generatePcbPlan(b).stats.viaSpans,0);
});
test("click actual named or unnamed copper, never equate all unnamed items to a net",()=>{
  const b=sample();
  assert.deepEqual(pickBoardCopper(b,30,12,15,{trace:s=>s.layer==="F.Cu"}),{kind:"trace",index:0,net:"SIG"});
  assert.deepEqual(pickBoardCopper(b,30,5,15),{kind:"trace",index:4,net:""});
  const hit=pickSurfaceCopper(b,"F.Cu",30,5,.1)!;assert.equal(hit.index,4);
  assert.equal(netGeometry(b,"",hit).segments.length,1);assert.equal(netGeometry(b,"").segments.length,0);assert.equal(netGeometry(b,"SIG").segments.length,3);
});
test("3D ray hits actual layer geometry, selection creates solid blue full net, X-ray is independent",()=>{
  const p=generatePcbPlan(sample()),m=createGeneratedModel(p);m.root.updateMatrixWorld(true);
  const ids=new Set(p.layers.map(l=>l.id));
  const visible=applyModelVisibility(m,p,ids,true,false);
  const ray=new THREE.Raycaster(new THREE.Vector3(0,30,8),new THREE.Vector3(0,-1,0));
  assert.deepEqual(pickGenerated(m,ray),{selection:{kind:"trace",index:0},net:"SIG"});
  const highlight=createGeneratedHighlight(p,"SIG",null,visible,true,false);
  const blue=new THREE.Color(TRACE_SELECTED_FILL);
  const traces=highlight.children.filter(o=>o.name.startsWith("Pistas")&&(o as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.equals(blue));
  assert.equal(traces.length,3);assert.ok(m.body.material.transparent);
  const solid=applyModelVisibility(m,p,ids,false,false);assert.equal(solid.has("In1.Cu"),false);assert.equal(m.body.material.transparent,false);
  assert.deepEqual(pickGenerated(m,ray),{selection:{kind:"trace",index:0},net:"SIG"});
  // Disable every normal layer and keep an opaque laminate; the full route
  // must still show exterior copper only; hidden internals require X-ray.
  const hidden=applyModelVisibility(m,p,new Set<string>(),false,false);
  const full=createGeneratedHighlight(p,"SIG",null,hidden,false,false,true);
  const all=full.children.filter(o=>o.name.startsWith("Pistas")&&(o as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.equals(blue));
  assert.equal(all.length,2);assert.ok(all.every(o=>(o as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.depthTest));
  assert.equal(m.body.material.transparent,false);
  assert.deepEqual(pickGenerated(m,ray,full),{selection:{kind:"trace",index:0},net:"SIG"});
  const filtered=createGeneratedHighlight(p,"SIG",null,hidden,false,false,false);assert.equal(filtered.children.length,0);
  disposeGenerated(filtered);disposeGenerated(full);disposeGenerated(highlight);disposeGenerated(m.root);
});
test("GLB binary export includes all stored layers and can be loaded by Three.js",async()=>{
  // Node substitute for the browser FileReader (the exporter receives actual Blobs).
  class Reader {
    result:ArrayBuffer|null=null;onloadend:(()=>void)|null=null;
    readAsArrayBuffer(blob:Blob){void blob.arrayBuffer().then(bytes=>{this.result=bytes;this.onloadend?.();});}
  }
  Object.defineProperty(globalThis,"FileReader",{value:Reader,configurable:true});
  const p=generatePcbPlan(sample()),m=createGeneratedModel(p);
  applyModelVisibility(m,p,new Set(["F.Cu"]),false,false,"top","boardview");
  const bSource=sample();
  const bytes=await exportGenerated(m,{version:1,board:bSource,assignments:{},unitsPerMm:1}),view=new DataView(bytes);
  const reopened=await readGeneratedGlb(bytes);assert.ok(reopened);assert.deepEqual(reopened.board.segments.map(s=>s.net),bSource.segments.map(s=>s.net));assert.equal(reopened.unitsPerMm,1);
  const reopenedPlan=generatePcbPlan(reopened.board,reopened.assignments,reopened.unitsPerMm);assert.equal(reopenedPlan.primitives.filter(p=>p.kind==="trace"&&p.net==="SIG").length,3);
  assert.equal(view.getUint32(0,true),0x46546c67);assert.equal(view.getUint32(4,true),2);assert.equal(view.getUint32(8,true),bytes.byteLength);
  const gltf=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+view.getUint32(12,true))));
  assert.ok(gltf.extensionsUsed.includes("EXT_mesh_gpu_instancing"));
  assert.ok(!gltf.nodes.some((n:{name?:string})=>n.name==="__XE_BOARDVIEW_PREVIEW"));
  assert.equal(m.preview.visible,true);assert.equal(m.body.visible,false);
  assert.ok(gltf.nodes.some((n:{extras?:{layerIds?:string[]}})=>n.extras?.layerIds?.includes("In1.Cu")));
  const loaded=await new GLTFLoader().parseAsync(bytes,"");
  assert.ok(loaded.scene.children.length>0);
  const b=new THREE.Box3().setFromObject(loaded.scene);
  assert.ok(Math.abs(b.getSize(new THREE.Vector3()).x-.06)<.001);
  disposeGenerated(loaded.scene);disposeGenerated(m.root);
});
test("real Xbox 1914 SOC and Switch 2: complete recorded network in both faces and reference layers",async()=>{
  const soc=await parseBoard("SOC_Board.kicad_pcb",await readFile(new URL("../../../public/models/xbox1914/SOC_Board.kicad_pcb",import.meta.url)));
  const a=generatePcbPlan(soc);
  assert.ok(generatedViewLayerIds(a,"top").has("In1.Cu"));assert.ok(generatedViewLayerIds(a,"bottom").has("In1.Cu"));
  assert.ok(generatedViewLayerIds(a,"bottom").has("B.Cu"));assert.ok(!generatedViewLayerIds(a,"bottom").has("F.Cu"));
  assert.equal(a.stats.traces,1463);assert.equal(a.stats.unplacedTraces,0);assert.equal(a.exactStack,true);assert.equal(a.layers.length,4);
  const real=createGeneratedModel(a);const bytes=await exportGenerated(real);
  const loaded=await new GLTFLoader().parseAsync(bytes,"");assert.ok(loaded.scene.children.length);disposeGenerated(loaded.scene);disposeGenerated(real.root);
  const xzz=await parseBoard("Switch2-BEE-CPU-01 PCB layer.pcb",await readFile(new URL("../../../attachments/Switch2-BEE-CPU-01 PCB layer.pcb",import.meta.url)));
  const b=generatePcbPlan(xzz);
  assert.equal(b.stats.traces,24220);assert.equal(b.stats.unplacedTraces,20692);assert.equal(b.outlineKind,"stitched");
  const net9=b.primitives.filter(p=>p.kind==="trace"&&p.net==="Net9");
  assert.equal(net9.length,643);assert.equal(net9.filter(p=>p.layerIds.some(id=>b.layers.find(l=>l.id===id)?.role==="unknown")).length,549);
  assert.equal(b.primitives.filter(p=>p.kind==="trace"&&p.net==="Net8").length,573);
  const sourceTraces=xzz.segments.filter(s=>s.net==="Net9"&&segmentRole(xzz,s)!=="graphic"&&Math.hypot(s.x2-s.x1,s.y2-s.y1)>0);
  assert.equal(net9.length,sourceTraces.length);
  const top=generatedFaceLayerIds(b,"top"),bottom=generatedFaceLayerIds(b,"bottom");
  const topTracks=b.primitives.filter(p=>p.kind==="trace"&&p.layerIds.some(id=>top.has(id)));
  const bottomTracks=b.primitives.filter(p=>p.kind==="trace"&&p.layerIds.some(id=>bottom.has(id)));
  assert.ok(topTracks.length>10000);assert.ok(bottomTracks.length>7000);
  assert.ok(topTracks.every(p=>drawingFace(xzz,xzz.segments[p.index])==="top"));
  assert.ok(bottomTracks.every(p=>drawingFace(xzz,xzz.segments[p.index])==="bottom"));
  assert.equal(topTracks.length+bottomTracks.length,b.stats.traces);
  const m=createGeneratedModel(b);assert.ok(m.root.children.length>3);
  const visible=applyModelVisibility(m,b,new Set<string>(),false,false);
  const h=createGeneratedHighlight(b,"Net9",null,visible,false,false,true);
  const blue=new THREE.Color(TRACE_SELECTED_FILL);
  const full=h.children.filter(o=>o.name.startsWith("Pistas")&&(o as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.equals(blue));
  assert.equal(full.reduce((n,o)=>n+(o as THREE.InstancedMesh).count,0),643);
  disposeGenerated(h);disposeGenerated(m.root);
});

test("physical faces and reference drawings isolate correctly with green solder mask",()=>{
  const b=sample();b.format="XZZ";
  b.segments.push({...seg(4,4,8,4,"XZZ.Cu.99"),side:"top",net:"REF"},{...seg(4,8,8,8,"XZZ.Cu.99"),side:"bottom",net:"REF"});
  const f=b.segments[5],r=b.segments[6];
  assert.equal(segmentRole(b,f),"unknown");assert.equal(drawingFace(b,r),"bottom");
  assert.notEqual(displayLayerKey(b,f),displayLayerKey(b,r));
  assert.equal(segmentLayerVisible(b,f,{},"top"),true);assert.equal(segmentLayerVisible(b,r,{},"top"),false);
  assert.equal(segmentLayerVisible(b,r,{},"bottom"),true);assert.equal(segmentLayerVisible(b,f,{},"bottom"),false);
  const rows=getLayerRows(b);assert.equal(rows.filter(r=>r.source==="XZZ.Cu.99").length,2);
  assert.equal(segmentLayerVisible(b,r,{[displayLayerKey(b,r)]:true},"top"),true);
  const plan=generatePcbPlan(b),top=generatedFaceLayerIds(plan,"top"),bottom=generatedFaceLayerIds(plan,"bottom");
  assert.ok([...top].every(id=>!bottom.has(id)));
  const rearRef=plan.primitives.find(p=>p.kind==="trace"&&p.index===6)!;
  assert.ok(bottom.has(rearRef.layerIds[0]));
  const model=createGeneratedModel(plan);
  const visible=applyModelVisibility(model,plan,bottom,false,true,"bottom");
  assert.ok(visible.has(rearRef.layerIds[0]));assert.ok(!visible.has("F.Cu"));
  const traces=model.groups.filter(g=>g.object.visible&&g.object.userData.kind==="trace");
  assert.ok(traces.length>0);assert.ok(traces.every(g=>g.layerIds.every(id=>bottom.has(id))));
  const rear=traces.find(g=>g.layerIds.includes("B.Cu"));assert.ok(rear);
  assert.ok((rear.object as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.equals(new THREE.Color(MASK_TRACE_COLORS.bottom)));
  applyModelVisibility(model,plan,bottom,false,true,"bottom","layers");
  assert.ok((rear.object as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>).material.color.equals(new THREE.Color(TRACE_COLORS.bottom)));
  const h=createGeneratedHighlight(plan,"REF",null,visible,false,false,false,"bottom");
  assert.equal(h.children.filter(o=>o.name.startsWith("Pistas")).reduce((n,o)=>n+(o as THREE.InstancedMesh).count,0),1);
  disposeGenerated(h);disposeGenerated(model.root);
});
test("component bodies use classified materials, actual pad orientation and separate faces",()=>{
  const b=sample();b.parts=[{name:"C18",kind:"smd",side:"bottom"},{name:"R11",kind:"smd",side:"top"},{name:"TP7",kind:"smd",side:"top"}];
  b.pins=[{x:10,y:10,net:"A",part:0,side:"bottom",name:"1"},{x:10,y:11,net:"B",part:0,side:"bottom",name:"2"},{x:20,y:20,net:"A",part:1,side:"top",name:"1"},{x:21,y:20,net:"B",part:1,side:"top",name:"2"},{x:50,y:20,net:"A",part:2,side:"top",name:"1"}];
  const p=generatePcbPlan(b);const cap=p.primitives.filter(p=>p.kind==="part"&&p.index===0),res=p.primitives.filter(p=>p.kind==="part"&&p.index===1);
  assert.equal(cap.length,3);assert.equal(cap.filter(p=>p.finish==="metal").length,2);assert.equal(cap[0].componentClass,"capacitor");assert.equal(cap[0].angle,Math.PI/2);assert.equal(cap[0].partSide,"bottom");
  assert.equal(res.length,3);assert.equal(res[0].componentClass,"resistor");assert.notEqual(res[0].color,cap[0].color);assert.ok(!p.primitives.some(p=>p.kind==="part"&&p.index===2));
  const m=createGeneratedModel(p);const ids=generatedFaceLayerIds(p,"bottom");applyModelVisibility(m,p,ids,false,true,"bottom");
  assert.ok(m.groups.filter(g=>g.part&&g.object.visible).every(g=>g.partSide==="bottom"));
  disposeGenerated(m.root);
});

test("X-ray includes internal copper from superior and inferior while isolating the opposite face",()=>{
  const p=generatePcbPlan(sample()),m=createGeneratedModel(p);
  const front=generatedViewLayerIds(p,"top"),rear=generatedViewLayerIds(p,"bottom");
  assert.deepEqual([...front].sort(),["F.Cu","In1.Cu"]);assert.deepEqual([...rear].sort(),["B.Cu","In1.Cu"]);
  for(const [side,ids] of [["top",front],["bottom",rear]] as const){
    const opaque=applyModelVisibility(m,p,ids,false,true,side);assert.ok(!opaque.has("In1.Cu"));
    const xray=applyModelVisibility(m,p,ids,true,true,side);assert.ok(xray.has("In1.Cu"));
    assert.equal(xray.has(side==="top"?"B.Cu":"F.Cu"),false);
    assert.ok(m.groups.some(g=>g.object.visible&&g.layerIds.includes("In1.Cu")&&g.object.userData.kind==="trace"));
    assert.equal(m.body.material.transparent,true);
    const ray=new THREE.Raycaster(new THREE.Vector3(0,side==="top"?30:-30,0),new THREE.Vector3(0,side==="top"?-1:1,0));
    assert.deepEqual(pickGenerated(m,ray),{selection:{kind:"trace",index:2},net:"SIG"});
  }
  const both=generatedViewLayerIds(p,"exterior");
  assert.deepEqual([...generatedPaneLayerIds(p,both,"top")].sort(),["F.Cu","In1.Cu"]);
  assert.deepEqual([...generatedPaneLayerIds(p,both,"bottom")].sort(),["B.Cu","In1.Cu"]);
  for(const side of ["top","bottom"] as const){
    const scope=generatedPaneLayerIds(p,both,side),h=createGeneratedHighlight(p,"SIG",null,scope,false,true,true,side,scope);
    const traces=h.children.filter(o=>o.name.startsWith("Pistas"));
    assert.equal(traces.reduce((n,o)=>n+(o as THREE.InstancedMesh).count,0),1);
    const opposite=side==="top"?"B.Cu":"F.Cu";
    const v=applyModelVisibility(m,p,new Set(p.layers.map(l=>l.id)),false,true,side);
    assert.ok(!v.has(opposite)&&!v.has("In1.Cu"));
    const hx=createGeneratedHighlight(p,"SIG",null,scope,true,true,true,side,scope);
    assert.equal(hx.children.filter(o=>o.name.startsWith("Pistas")).reduce((n,o)=>n+(o as THREE.InstancedMesh).count,0),2);disposeGenerated(hx);
    assert.ok(traces.every(o=>o.userData.layerIds.every((id:string)=>scope.has(id))));
    disposeGenerated(h);
  }
  disposeGenerated(m.root);
});
test("both-view layouts divide the renderer without overlap at desktop and mobile sizes",()=>{
  assert.deepEqual(generatedViewRects(1001,502,true),[{x:0,y:0,width:500,height:502},{x:500,y:0,width:501,height:502}]);
  assert.deepEqual(generatedViewRects(401,801,true),[{x:0,y:401,width:401,height:400},{x:0,y:0,width:401,height:401}]);
  assert.deepEqual(generatedViewRects(1001,502,false),[{x:0,y:0,width:1001,height:502}]);
});
test("transparent Boardview keeps pickable copper and outlines but removes solid fill",()=>{
  const p=generatePcbPlan(sample()),m=createGeneratedModel(p),ids=generatedViewLayerIds(p,"top");
  applyModelVisibility(m,p,ids,false,true,"top","boardview");
  assert.equal(m.body.visible,false);assert.equal(m.preview.visible,true);
  assert.ok(m.outlines.some(g=>g.kind==="part"&&g.object.visible));
  const part=m.groups.find(g=>g.part&&g.object.visible)!;
  assert.equal((part.object as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>).material.opacity,0);
  assert.equal(copperColor("top","boardview"),WIREFRAME_TRACE_COLORS.top);
  const ray=new THREE.Raycaster(new THREE.Vector3(0,30,8),new THREE.Vector3(0,-1,0));
  assert.deepEqual(pickGenerated(m,ray),{selection:{kind:"trace",index:0},net:"SIG"});
  applyModelVisibility(m,p,ids,false,true,"top","mask");
  assert.equal(m.body.visible,true);assert.equal(m.preview.visible,false);
  assert.equal((part.object as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>).material.opacity,1);
  disposeGenerated(m.root);assert.equal(XE_3D_ACCESS_PASSWORD,"xe2027");
});

test("technical presentation preserves exact layer widths and restores the solid model",()=>{
  const p=generatePcbPlan(sample()),m=createGeneratedModel(p),ids=new Set(p.layers.map(l=>l.id));
  applyModelVisibility(m,p,ids,false,true,"bottom","technical");
  assert.equal(m.body.visible,false);assert.equal(m.preview.visible,true);
  assert.ok(m.groups.filter(g=>g.object.visible&&g.object.userData.kind==="trace").every(g=>g.layerIds.includes("B.Cu")));
  assert.ok(m.groups.some(g=>g.object.visible&&g.object.userData.kind==="trace"&&g.object.name.includes("Uniones redondeadas")));
  applyModelVisibility(m,p,ids,false,true,"bottom","mask");
  assert.equal(m.body.visible,true);assert.equal(m.preview.visible,false);
  disposeGenerated(m.root);
});

test("new 3D boards open with only confirmed outer layers, then manual X-ray enables hidden data",()=>{
  const b=sample();b.format="XZZ";b.segments.push({...seg(4,4,8,4,"XZZ.Cu.99"),side:"top",net:"REF"});
  const plan=generatePcbPlan(b),model=createGeneratedModel(plan);
  const opening=generatedOpeningLayerIds(plan);
  assert.deepEqual([...opening].sort(),["B.Cu","F.Cu"]);
  for(const face of ["top","bottom"] as const){
    const visible=applyModelVisibility(model,plan,generatedPaneLayerIds(plan,opening,face),false,true,face);
    assert.deepEqual([...visible],[face==="top"?"F.Cu":"B.Cu"]);
    assert.equal(model.body.material.transparent,false);
    assert.ok(model.groups.filter(g=>g.object.visible&&!g.part).every(g=>g.layerIds.every(id=>visible.has(id))));
  }
  const xray=generatedXrayLayerIds(plan,opening,true);
  assert.ok(xray.has("In1.Cu"));assert.ok([...xray].some(id=>id.startsWith("@ref:")));
  for(const face of ["top","bottom"] as const){
    const visible=applyModelVisibility(model,plan,generatedPaneLayerIds(plan,xray,face),true,true,face);
    assert.ok(visible.has("In1.Cu"));
  }
  assert.deepEqual(generatedXrayLayerIds(plan,xray,false),opening);
  disposeGenerated(model.root);
});
