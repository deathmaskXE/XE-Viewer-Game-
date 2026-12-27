import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {generatePcbPlan,recoverOutlineLoops} from "./generated-pcb.ts";
import {parseBoard} from "./parse.ts";
import {pickBoardCopper} from "./geometry.ts";
import {netGeometry,pickSurfaceCopper} from "./route3d.ts";
import {TRACE_COLORS,TRACE_SELECTED_FILL} from "./layers.ts";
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
  assert.deepEqual(trace.center,[0,1.5,8]);assert.deepEqual(trace.size,[50,.035,.7]);assert.equal(trace.color,TRACE_COLORS.top);
  assert.deepEqual(p.layers.map(l=>l.y),[1.5,.7,-.02]);
  const via=p.primitives.find(x=>x.kind==="nail"&&x.layerIds.length===2)!;assert.equal(via.center[1],.74);
});
test("unknown numeric layer is omitted until confirmed and missing tracks are not interpolated",()=>{
  const b=sample();b.format="XZZ";b.segments=[{...seg(5,12,15,12,"XZZ.Cu.99"),net:"SIG",width:.2}];b.copperStack=["F.Cu","XZZ.Cu.99","B.Cu"];
  const p=generatePcbPlan(b);assert.equal(p.stats.unplacedTraces,1);assert.equal(p.stats.traces,0);
  assert.equal(generatePcbPlan(b,{"XZZ.Cu.99":"bottom"}).stats.traces,1);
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
  disposeGenerated(highlight);disposeGenerated(m.root);
});
test("GLB binary export includes all stored layers and can be loaded by Three.js",async()=>{
  // Node substitute for the browser FileReader (the exporter receives actual Blobs).
  class Reader {
    result:ArrayBuffer|null=null;onloadend:(()=>void)|null=null;
    readAsArrayBuffer(blob:Blob){void blob.arrayBuffer().then(bytes=>{this.result=bytes;this.onloadend?.();});}
  }
  Object.defineProperty(globalThis,"FileReader",{value:Reader,configurable:true});
  const p=generatePcbPlan(sample()),m=createGeneratedModel(p);
  applyModelVisibility(m,p,new Set(["F.Cu"]),false,false);
  const bytes=await exportGenerated(m),view=new DataView(bytes);
  assert.equal(view.getUint32(0,true),0x46546c67);assert.equal(view.getUint32(4,true),2);assert.equal(view.getUint32(8,true),bytes.byteLength);
  const gltf=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+view.getUint32(12,true))));
  assert.ok(gltf.extensionsUsed.includes("EXT_mesh_gpu_instancing"));
  assert.ok(gltf.nodes.some((n:{extras?:{layerIds?:string[]}})=>n.extras?.layerIds?.includes("In1.Cu")));
  const loaded=await new GLTFLoader().parseAsync(bytes,"");
  assert.ok(loaded.scene.children.length>0);
  const b=new THREE.Box3().setFromObject(loaded.scene);
  assert.ok(Math.abs(b.getSize(new THREE.Vector3()).x-.06)<.001);
  disposeGenerated(loaded.scene);disposeGenerated(m.root);
});
test("real Xbox 1914 SOC and Switch 2 files: only confirmed source geometry",async()=>{
  const soc=await parseBoard("SOC_Board.kicad_pcb",await readFile(new URL("../../../public/models/xbox1914/SOC_Board.kicad_pcb",import.meta.url)));
  const a=generatePcbPlan(soc);
  assert.equal(a.stats.traces,1463);assert.equal(a.stats.unplacedTraces,0);assert.equal(a.exactStack,true);assert.equal(a.layers.length,4);
  const real=createGeneratedModel(a);const bytes=await exportGenerated(real);
  const loaded=await new GLTFLoader().parseAsync(bytes,"");assert.ok(loaded.scene.children.length);disposeGenerated(loaded.scene);disposeGenerated(real.root);
  const xzz=await parseBoard("Switch2-BEE-CPU-01 PCB layer.pcb",await readFile(new URL("../../../attachments/Switch2-BEE-CPU-01 PCB layer.pcb",import.meta.url)));
  const b=generatePcbPlan(xzz);
  assert.ok(b.stats.traces>3000);assert.ok(b.stats.unplacedTraces>18000);assert.equal(b.outlineKind,"stitched");
  const m=createGeneratedModel(b);assert.ok(m.root.children.length>3);disposeGenerated(m.root);
});
