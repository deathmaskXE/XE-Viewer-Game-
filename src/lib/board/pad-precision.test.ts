import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {parseBoard} from "./parse.ts";
import {padBounds,padDistance,padLoops,compactPadMarkers,compactMarkerPixels,compactMarkerDiameter,COMPACT_PAD_MAX_MM,COMPACT_PAD_MAX_PX} from "./pads.ts";
import {acceptsSide,pickBoardCopper} from "./geometry.ts";
import {pickSurfaceCopper,netGeometry} from "./route3d.ts";
import {generatePcbPlan} from "./generated-pcb.ts";
import {buildFlowSpans,padPulseOpacity} from "./diagnostic-route.ts";
import {surfacePadLayouts,surfacePadDistance} from "./pad-display.ts";
import {makeRoute,makeSignalFlow} from "../../components/bench/pcb3d-geometry.ts";
import {createGeneratedModel,applyModelVisibility,createGeneratedHighlight,createGeneratedFlow,pickGenerated,disposeGenerated} from "../../components/bench/generated-pcb-mesh.ts";
import * as THREE from "three";

const source=await readFile(new URL("../../../public/models/xbox1914/MCU_Board.kicad_pcb",import.meta.url));
const board=await parseBoard("MCU_Board.kicad_pcb",source),u=board.unitsPerMm;
const pin=(ref:string,name:string)=>{const index=board.pins.findIndex(p=>board.parts[p.part]?.name===ref&&p.name===name);assert.ok(index>=0);return {p:board.pins[index],index};};
test("real 1914 P9 rear pin 2 respects absolute pad rotation and leaves neighbors intact",()=>{
 const {p,index}=pin("P9","2"),prev=pin("P9","1").p,next=pin("P9","3").p;
 const ext=padBounds(padLoops(p,u));
 assert.ok(Math.abs(ext.width/u-.85)<1e-7);assert.ok(Math.abs(ext.height/u-1.9612)<1e-7);
 assert.ok(p.x+ext.minX>Math.min(prev.x,next.x)+padBounds(padLoops(prev,u)).maxX);
 assert.ok(p.x+ext.maxX<Math.max(prev.x,next.x)+padBounds(padLoops(next,u)).minX);
 // An exact click near the end of the tall pad must beat nearby copper.
 const hit=pickBoardCopper(board,p.x,p.y+.9*u,12,{pin:p=>acceptsSide(p.side,"bottom"),trace:s=>s.layer==="B.Cu"});
 assert.deepEqual(hit,{kind:"pin",index,net:"/46"});
 assert.equal(padDistance(p,u,prev.x,prev.y)>0,true);
 assert.equal(padDistance(p,u,next.x,next.y)>0,true);
 assert.equal(pickSurfaceCopper(board,"B.Cu",p.x,p.y+.9*u,.01*u)?.index,index);
});
test("real 1914 U8 excludes its eight mask/paste-only pseudo-pads and selects full copper nets",()=>{
 const pins=board.pins.filter(p=>board.parts[p.part]?.name==="U8");
 assert.deepEqual(pins.map(p=>p.name),["1","2","3","4","5"]);
 for(const [name,net] of [["1","+1V8"],["2","GND"],["3","/46"],["4","+3.3V"]]){
  const {p,index}=pin("U8",name);
  assert.equal(p.net,net);assert.ok(p.copperOutlines?.length);
  assert.deepEqual(pickBoardCopper(board,p.x,p.y,100,{pin:p=>acceptsSide(p.side,"top"),trace:s=>s.layer==="F.Cu"}),{kind:"pin",index,net});
  assert.equal(pickSurfaceCopper(board,"F.Cu",p.x,p.y,.01*u)?.net,net);
  assert.ok(netGeometry(board,net,{kind:"pin",index}).segments.length>0);
  assert.ok(buildFlowSpans(board,net,{kind:"pin",index}).length>0);
 }
});
test("a stored auxiliary mask pad cannot intercept a real terminal, even in older cached boards",()=>{
 const {p}=pin("U8","4"),legacy={...board,pins:[{...p,name:"",layers:[],net:""},p]};
 const hit=pickBoardCopper(legacy,p.x,p.y,10,{trace:()=>false,nail:()=>false});
 assert.deepEqual(hit,{kind:"pin",index:1,net:"+3.3V"});
});
test("3D generator preserves the exact P9 footprint and the U8 custom copper polygon",()=>{
 const plan=generatePcbPlan(board),{p,index}=pin("P9","2"),u8=pin("U8","4");
 const prim=plan.primitives.find(a=>a.kind==="pin"&&a.index===index&&a.layerIds.includes("B.Cu"))!;
 assert.equal(prim.shape,"polygon");assert.ok(Math.abs(prim.size[0]-.85)<1e-7);assert.ok(Math.abs(prim.size[2]-1.9612)<1e-7);
 const custom=plan.primitives.find(a=>a.kind==="pin"&&a.index===u8.index)!;
 assert.equal(custom.shape,"polygon");assert.equal(custom.contours?.[0].length,5);
 const model=createGeneratedModel(plan);model.root.updateMatrixWorld(true);
 const visible=applyModelVisibility(model,plan,new Set(["B.Cu"]),false,false,"bottom");
 const highlight=createGeneratedHighlight(plan,p.net,{kind:"pin",index},visible,false,false,true,"bottom",visible);
 const ray=new THREE.Raycaster(new THREE.Vector3(prim.center[0],-10,prim.center[2]-.9),new THREE.Vector3(0,1,0));
 assert.deepEqual(pickGenerated(model,ray,highlight),{selection:{kind:"pin",index},net:p.net});
 disposeGenerated(highlight);disposeGenerated(model.root);
});
test("JSON roundtrip preserves source pad contours and the reader version",async()=>{
 const copy=await parseBoard("mcu.json",new TextEncoder().encode(JSON.stringify(board)));
 assert.equal(copy.padGeometryVersion,1);assert.deepEqual(copy.pins[pin("U8","4").index].copperOutlines,pin("U8","4").p.copperOutlines);
});

test("compact indicators for P9 and U8 stay inside copper and never exceed ten screen pixels at any zoom",()=>{
 const markers=compactPadMarkers(board);
 for(const [ref,name] of [["P9","2"],["U8","1"],["U8","2"],["U8","3"],["U8","4"]]){
  const {p}=pin(ref,name),diameter=markers.get(p)!;
  assert.ok(diameter>0&&diameter/u<=COMPACT_PAD_MAX_MM+1e-10);
  for(let i=0;i<48;i++){const a=i*Math.PI/24;assert.ok(padDistance(p,u,p.x+diameter/2*Math.cos(a),p.y+diameter/2*Math.sin(a))<1e-8);}
  for(const zoom of [.01,.1,1,10,100,10000])assert.ok(compactMarkerPixels(diameter,zoom)<=COMPACT_PAD_MAX_PX);
 }
 assert.equal(compactMarkerPixels(1000,10000),10);
 assert.ok(compactMarkerDiameter(.1*u,u)<.1*u);
});
test("legacy oversized neighboring pads receive small separated markers; original hit area remains independent",()=>{
 const p=pin("P9","2").p,other={...p,x:p.x+.1*u,net:"OTHER",name:"3",copperOutlines:undefined,size:{x:5*u,y:5*u}};
 const original={...p,copperOutlines:undefined,size:{x:5*u,y:5*u}};
 const legacy={...board,pins:[original,other]};
 const markers=compactPadMarkers(legacy),a=markers.get(original)!,b=markers.get(other)!;
 assert.ok(a<=.055*u+1e-8&&b<=.055*u+1e-8);
 assert.ok(a/2+b/2<Math.abs(other.x-original.x));
 assert.equal(padDistance(original,u,original.x+u,original.y),0);
 assert.equal(compactMarkerPixels(a,1e6),10);
});
test("3D blue pad and green pulse use the same exact P9 footprint, with no size cap or expansion",()=>{
 const {p,index}=pin("P9","2"),plan=generatePcbPlan(board),pad=plan.primitives.find(v=>v.kind==="pin"&&v.index===index&&v.layerIds.includes("B.Cu"))!;
 const normalSize=pad.size.slice(),layers=new Set(["B.Cu"]),selection={kind:"pin" as const,index};
 const highlight=createGeneratedHighlight(plan,p.net,selection,layers,false,false,true,"bottom",layers);
 const pulse=createGeneratedFlow(plan,[],layers,"bottom",false,{net:"",selection});
 const verify=(root:THREE.Group)=>{
   const meshes=root.children.filter((o):o is THREE.InstancedMesh=>o instanceof THREE.InstancedMesh&&o.userData.kind==="pin"&&o.userData.fullPad===true);
   assert.ok(meshes.length);const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),scale=new THREE.Vector3(),rotation=new THREE.Quaternion();let matches=0;
   for(const mesh of meshes)for(let i=0;i<mesh.count;i++){mesh.getMatrixAt(i,matrix);matrix.decompose(position,rotation,scale);if(Math.hypot(position.x-pad.center[0],position.z-pad.center[2])<1e-4){matches++;assert.ok(Math.abs(scale.x-pad.size[0])<1e-6);assert.ok(Math.abs(scale.z-pad.size[2])<1e-6);}}
   assert.equal(matches,1);return meshes;
 };
 verify(highlight);const meshes=verify(pulse.root);assert.equal(meshes.reduce((n,m)=>n+m.count,0),1);
 pulse.tick(0);const bright=(meshes[0].material as THREE.MeshBasicMaterial).opacity;pulse.tick(.575);assert.ok(bright>.9&&(meshes[0].material as THREE.MeshBasicMaterial).opacity<.2);
 assert.deepEqual(pad.size,normalSize);assert.ok(highlight.children.some(o=>o.name.startsWith("Pistas")));
 disposeGenerated(highlight);disposeGenerated(pulse.root);
});

test("2D display shares exact copper loops, keeps legacy neighboring pads apart and preserves rear pads",()=>{
 const p=pin("P9","2").p;
 assert.deepEqual(surfacePadLayouts(board).get(p),p.copperOutlines);
 const a={...p,copperOutlines:undefined,size:{x:5*u,y:5*u}},b={...a,x:a.x+.2*u,net:"OTHER"},rear={...a,side:"top" as const};
 const legacy={...board,pins:[a,b,rear]},layout=surfacePadLayouts(legacy),one=padBounds(layout.get(a)!),two=padBounds(layout.get(b)!);
 assert.ok(a.x+one.maxX<b.x+two.minX);const gap=(a.x+one.maxX+b.x+two.minX)/2;assert.ok(surfacePadDistance(legacy,a,gap,a.y)>0&&surfacePadDistance(legacy,b,gap,b.y)>0);assert.ok(Math.abs(padBounds(layout.get(rear)!).width-5*u)<1e-6);
 assert.ok(padPulseOpacity(0)>.9&&padPulseOpacity(.575)<.2);
});

test("built-in Xbox 1914 model blue and animated pad meshes preserve the recorded 0.85 × 1.9612 mm footprint",()=>{
 const {p,index}=pin("P9","2"),selection={kind:"pin" as const,index},layers=new Set(["B.Cu"]);
 const staticRoot=makeRoute(board,"",layers,false,selection),pulse=makeSignalFlow(board,"",layers,false,selection);
 const blue=staticRoot.children.find(o=>o.name==="Pads precisos · B.Cu") as THREE.Mesh;
 const green=pulse.root.children.find(o=>o.name==="Pulso de pad completo · B.Cu") as THREE.Mesh;
 assert.ok(blue&&green);
 for(const mesh of [blue,green]){mesh.geometry.computeBoundingBox();const b=mesh.geometry.boundingBox!;assert.ok(Math.abs((b.max.x-b.min.x)*1000-.85)<1e-4);assert.ok(Math.abs((b.max.z-b.min.z)*1000-1.9612)<1e-4);}
 const peak=(green.material as THREE.MeshBasicMaterial).opacity;pulse.tick(.575);assert.ok(peak>.9&&(green.material as THREE.MeshBasicMaterial).opacity<.2);
 assert.ok(!pulse.root.children.some(o=>o.name.includes("F.Cu")));
 disposeGenerated(staticRoot);disposeGenerated(pulse.root);
});

test("legacy KiCad connector P9 pads remain individually separated in the generated 3D model",()=>{
 const legacy={...board,pins:board.pins.map(p=>({...p,copperOutlines:undefined}))};
 const before=JSON.stringify(legacy.pins);
 const plan=generatePcbPlan(legacy);
 const pins=legacy.pins.map((p,i)=>({p,i})).filter(({p})=>legacy.parts[p.part]?.name==="P9"&&p.side==="bottom").sort((a,b)=>a.p.x-b.p.x);
 const interval=(i:number)=>{
   const v=plan.primitives.find(p=>p.kind==="pin"&&p.index===i&&p.layerIds.includes("B.Cu"))!;
   const xs=v.contours?.flat().map(p=>v.center[0]+p.x*v.size[0])??[v.center[0]-v.size[0]/2,v.center[0]+v.size[0]/2];
   return [Math.min(...xs),Math.max(...xs)];
 };
 assert.ok(plan.stats.separatedPads>0);
 for(let j=1;j<pins.length;j++){
   if(Math.abs(pins[j].p.y-pins[j-1].p.y)>u*.01||pins[j].p.x-pins[j-1].p.x<u*.01)continue;
   assert.ok(interval(pins[j-1].i)[1]<interval(pins[j].i)[0],"P9 contacts should have a visible gap");
 }
 assert.equal(JSON.stringify(legacy.pins),before);
 assert.deepEqual(plan.primitives.filter(p=>p.kind==="trace"),generatePcbPlan(board).primitives.filter(p=>p.kind==="trace"));
});

test("fine-pitch approximate pins on both faces have gaps without altering exact pads or electrical nets",()=>{
 const base=board.pins[0];
 const pins=[...Array.from({length:6},(_,i)=>({...base,x:10*u+i*.15*u,y:10*u,side:"top" as const,layers:["F.Cu"],name:String(i),net:"N"+i,size:{x:.5*u,y:1*u},copperOutlines:undefined})),
 ...Array.from({length:6},(_,i)=>({...base,x:10*u+i*.15*u,y:10*u,side:"bottom" as const,layers:["B.Cu"],name:String(i),net:"B"+i,size:undefined,copperOutlines:undefined}))];
 const plan=generatePcbPlan({...board,pins,nails:[],parts:[],segments:[],copperZones:[]});
 assert.equal(plan.stats.separatedPads,12);
 for(const layer of ["F.Cu","B.Cu"]){
   const row=plan.primitives.filter(p=>p.kind==="pin"&&p.layerIds.includes(layer)).sort((a,b)=>a.center[0]-b.center[0]);
   assert.equal(row.length,6);
   for(let i=1;i<row.length;i++){
     const right=Math.max(...row[i-1].contours!.flat().map(p=>row[i-1].center[0]+p.x*row[i-1].size[0]));
     const left=Math.min(...row[i].contours!.flat().map(p=>row[i].center[0]+p.x*row[i].size[0]));
     assert.ok(left-right>=.0225-1e-8);
     assert.equal(row[i].net,pins[row[i].index].net);
   }
 }
 const coincident=generatePcbPlan({...board,pins:[pins[0],pins[6]],nails:[],parts:[],segments:[],copperZones:[]});
 assert.equal(coincident.stats.separatedPads,0,"opposite surfaces must not shrink each other");
});
