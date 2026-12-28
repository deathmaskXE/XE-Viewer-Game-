import assert from "node:assert/strict";
import test from "node:test";
import { largestClosedContour } from "./contour.ts";
import { brdCipherByte, parseBoard } from "./parse.ts";

const PLAIN = `str_length:
0
var_data:
4 2 3 1
Format:
0 0
1000 0
1000 800
0 800
Parts:
U1 5 2
C1 5 3
Pins:
100 200 1 1 VCC
300 200 -1 1 GND
150 400 3 2 GND
Nails:
9 500 400 1 GND
`;

function encodeBrd(text: string): Uint8Array {
  const inverse = new Map<number, number>();
  for (let i = 0; i < 256; i++) {
    const y = brdCipherByte(i);
    if (!inverse.has(y)) inverse.set(y, i);
  }
  const plain = new TextEncoder().encode(text);
  return Uint8Array.from(plain, (byte) => {
    const encoded = inverse.get(byte);
    assert.ok(encoded !== undefined, `sin inverso para ${byte}`);
    return encoded;
  });
}

test("plain BRD keeps parts, pins and outline", async () => {
  const board = await parseBoard("demo.brd", new TextEncoder().encode(PLAIN));
  assert.equal(board.format, "BRD");
  assert.equal(board.parts.length, 2);
  assert.equal(board.parts[0]?.name, "U1");
  assert.equal(board.parts[0]?.side, "top");
  assert.equal(board.parts[0]?.kind, "smd");
  assert.equal(board.pins.length, 3);
  assert.equal(board.pins[0]?.part, 0);
  assert.equal(board.pins[0]?.net, "VCC");
  assert.equal(board.pins[2]?.part, 1);
  assert.equal(board.pins[2]?.net, "GND");
  assert.equal(board.outline.length, 4);
  assert.equal(board.nails[0]?.net, "GND");
});

test("encoded BRD round-trips through the OpenBoardView cipher", async () => {
  const encoded = encodeBrd(PLAIN);
  assert.deepEqual([...encoded.slice(0, 4)], [0x23, 0xe2, 0x63, 0x28]);
  const board = await parseBoard("cipher.brd", encoded);
  assert.equal(board.parts[1]?.name, "C1");
  assert.equal(board.pins[1]?.net, "GND");
});

test("BRD2 assigns pins and flips the bottom side", async () => {
  const text = `BRDOUT: 4 1000 800
0 0
1000 0
1000 800
0 800
NETS: 2
1 GND
2 VCC
PARTS: 2
U1 100 100 200 180 0 1
R1 100 100 160 140 1 2
PINS: 2
150 140 2 1
130 120 1 2
NAILS: 0
`;
  const board = await parseBoard("board.brd", new TextEncoder().encode(text));
  assert.equal(board.format, "BRD2");
  assert.equal(board.pins[0]?.part, 0);
  assert.equal(board.pins[0]?.net, "VCC");
  assert.equal(board.pins[1]?.part, 1);
  assert.equal(board.pins[1]?.y, 800 - 120);
  assert.equal(board.parts[1]?.side, "bottom");
});

test("CSV groups pins by reference", async () => {
  const text = "ref,x,y,side,net,pin\nC10,10,20,top,GND,1\nC10,30,20,top,VCC,2\n";
  const board = await parseBoard("parts.csv", new TextEncoder().encode(text));
  assert.equal(board.parts.length, 1);
  assert.equal(board.parts[0]?.name, "C10");
  assert.equal(board.pins[1]?.net, "VCC");
});


test("BIN detects compatible content and rejects unknown binary data", async () => {
  const board = await parseBoard("control.bin", encodeBrd(PLAIN));
  assert.equal(board.pins.length, 3);
  await assert.rejects(parseBoard("firmware.bin", Uint8Array.of(0, 255, 2, 1)), /no contiene un boardview reconocido/);
});

test("boundary stitching preserves a concave silhouette from unordered edges", () => {
  const shape = [{x:0,y:0},{x:4,y:0},{x:4,y:2},{x:2,y:2},{x:2,y:4},{x:0,y:4}];
  const edges = shape.map((a, i) => [a, shape[(i + 1) % shape.length]]);
  const contour = largestClosedContour([edges[3], edges[0], edges[5], edges[2], edges[1], edges[4]].flat());
  assert.equal(contour.length, 6);
  assert.ok(contour.some(p => p.x === 2 && p.y === 2));
  assert.equal(largestClosedContour([{x:0,y:0},{x:1,y:0}]).length, 0);
});

test("GenCAD padstack coordinates, rotation and mirror preserve component geometry", async () => {
  const text = `$HEADER
GENCAD 1.4
UNITS USER 1000
$ENDHEADER
$BOARD
LINE 0 0 1000 0
LINE 1000 0 1000 800
LINE 1000 800 0 800
LINE 0 800 0 0
$ENDBOARD
$SHAPES
SHAPE QFN
PIN 1 PADSTACK_A -50 30 TOP 0 0
PIN 2 PADSTACK_A 50 -30 TOP 0 0
$ENDSHAPES
$COMPONENTS
COMPONENT U1
PLACE 500 400
LAYER TOP
ROTATION 90
SHAPE QFN 0 0
COMPONENT U2
PLACE 200 300
LAYER BOTTOM
ROTATION 90
SHAPE QFN MIRRORY FLIP
$ENDCOMPONENTS
$SIGNALS
SIGNAL VCC
NODE U1 1
$ENDSIGNALS`;
  const board = await parseBoard("camcad.cad", new TextEncoder().encode(text));
  assert.equal(board.outline.length, 4);
  assert.equal(board.pins.length, 4);
  assert.equal(board.pins[0].net, "VCC");
  assert.ok(Math.abs(board.pins[0].x - 470) < 0.001);
  assert.ok(Math.abs(board.pins[0].y - 350) < 0.001);
  assert.ok(Math.abs(board.pins[2].x - 230) < 0.001);
  assert.ok(Math.abs(board.pins[2].y - 250) < 0.001);
});

test("KiCad reads rotated footprints, nets, vias and Edge.Cuts in millimeters", async () => {
  const source = `(kicad_pcb (version 20240108)
    (net 1 "GND")
    (footprint "Package:QFN" (layer "F.Cu") (at 10 20 90)
      (property "Reference" "U1") (property "Value" "IC")
      (pad "1" smd rect (at 2 0) (size 1 1) (layers "F.Cu") (net 1 "GND"))
      (pad "2" thru_hole circle (at -2 0) (size 1 1) (layers "*.Cu") (net 1 "GND")))
    (via (at 5 5) (net 1))
    (segment (start 5 5) (end 10 18) (layer "F.Cu") (net 1))
    (gr_rect (start 0 0) (end 30 40) (layer "Edge.Cuts")))`;
  const board = await parseBoard("controller.kicad_pcb", new TextEncoder().encode(source));
  assert.equal(board.format, "KiCad");
  assert.equal(board.parts[0].name, "U1");
  assert.equal(board.pins.length, 2);
  assert.equal(board.nails.length, 1); // Vía física sin etiqueta artificial
  assert.equal(board.pins[0].net, "GND");
  assert.equal(board.pins[1].side, "both");
  assert.ok(Math.abs(board.pins[0].x / board.unitsPerMm - 10) < 0.00001);
  assert.ok(Math.abs(board.pins[0].y / board.unitsPerMm + 18) < 0.00001);
  assert.equal(board.outline.length, 4);
  assert.ok(board.segments.some(s => s.net === "GND"));
});

test("KiCad supports old module references, quoted strings and curved boundaries", async () => {
  const source = `(kicad_pcb (version 20171130)
    (module "R" (layer "B.Cu") (at 0 0) (fp_text reference "R1")
      (pad 1 smd rect (at 0 0) (layers "B.Cu") (net 1 "a\\\"b")))
    (gr_arc (start 1 0) (mid 0 1) (end -1 0) (layer "Edge.Cuts"))
    (gr_line (start -1 0) (end 1 0) (layer "Edge.Cuts")))`;
  const board = await parseBoard("old.kicad_pcb", new TextEncoder().encode(source));
  assert.equal(board.parts[0].name, "R1");
  assert.equal(board.parts[0].side, "bottom");
  assert.equal(board.pins[0].net, 'a"b');
  assert.ok(board.outline.length > 10);
});

test("standalone KiCad footprint retains pads and body graphics", async () => {
  const source = `(footprint "USB_C" (layer "F.Cu")
    (fp_text reference "REF**")
    (fp_rect (start -5 -3) (end 5 3) (layer "F.SilkS"))
    (pad "A1" smd rect (at -2 1) (size 1 1) (layers "F.Cu"))
    (pad "A2" smd rect (at 2 1) (size 1 1) (layers "F.Cu")))`;
  const board = await parseBoard("USB_C.kicad_mod", new TextEncoder().encode(source));
  assert.equal(board.format, "KiCad huella");
  assert.equal(board.parts.length, 1);
  assert.equal(board.pins.length, 2);
  assert.equal(board.pins[0].name, "A1");
  assert.equal(board.segments.length, 4);
});

test("KiCad schematic renders embedded symbols, labels and wires safely", async () => {
  const { schematicSvg } = await import("./kicad-schematic.ts");
  const svg = schematicSvg(`(kicad_sch (paper "A4")
    (lib_symbols (symbol "Device:R" (symbol "R_0_1" (rectangle (start -1 -2) (end 1 2)))))
    (wire (pts (xy 10 10) (xy 20 10)))
    (symbol (lib_id "Device:R") (at 20 10 90) (unit 1) (property "Reference" "R1" (at 22 10)))
    (label "A&B" (at 10 10)))`);
  assert.ok(svg.includes('rotate(-90)'));
  assert.ok(svg.includes('A&amp;B'));
  assert.ok(svg.includes('R1'));
  assert.ok(svg.includes('10,10 20,10'));
});

test("XZZ separates matching mirrored faces and preserves shared nets", async () => {
  const { separateXzzFaces } = await import("./xzz.ts");
  const polygon = [{x:0,y:0},{x:10,y:0},{x:8,y:7},{x:0,y:5}];
  const front = polygon.map((p,i)=>({x1:p.x,y1:p.y,x2:polygon[(i+1)%4].x,y2:polygon[(i+1)%4].y}));
  const back = front.map(e=>({...e,x1:30-e.x1,x2:30-e.x2}));
  const board = {name:"test",format:"XZZ",unitsPerMm:1,outline:[],outlineSegments:[...front,...back],segments:[{x1:28,y1:2,x2:25,y2:3,net:"VCC"}],parts:[{name:"R1",side:"top" as const,kind:"smd" as const,center:{x:2,y:2}},{name:"C1",side:"top" as const,kind:"smd" as const,center:{x:28,y:2}}],pins:[{x:28,y:2,net:"VCC",part:1,side:"top" as const,name:"1"}],nails:[]};
  assert.equal(separateXzzFaces(board),true);
  assert.equal(board.parts[1].side,"bottom");
  assert.equal(board.pins[0].x,2);
  assert.equal(board.pins[0].net,"VCC");
  assert.equal(board.segments[0].x2,5);
  assert.equal(board.outlineSegments.length,4);
  assert.equal(separateXzzFaces(board),false);
});

test("layer roles are from explicit source metadata; unknown XZZ IDs are not inferred", async()=>{
  const {segmentRole,layerRole,getLayerRows,segmentLayerVisible,TRACE_COLORS}=await import("./layers.ts");
  const board={name:"sample",format:"KiCad",unitsPerMm:1,outline:[],parts:[],pins:[],nails:[],segments:[],copperStack:["F.Cu","In1.Cu","In2.Cu","B.Cu"]};
  assert.equal(segmentRole(board,{layer:"F.Cu",side:"bottom"}),"top");
  assert.equal(segmentRole(board,{layer:"B.Cu",side:"top"}),"bottom");
  assert.equal(segmentRole(board,{layer:"In2.Cu",side:"both"}),"inner");
  assert.equal(layerRole(board,"F.SilkS"),"graphic");
  assert.equal(segmentRole(board,{side:"both"}),"unknown");
  assert.equal(segmentLayerVisible(board,{layer:"B.Cu"},{}, "top"),false);
  assert.equal(segmentLayerVisible(board,{layer:"B.Cu"},{bottomCopper:true},"top"),true);
  assert.equal(segmentLayerVisible(board,{layer:"In1.Cu"},{inner1:false},"top"),false);
  assert.deepEqual([TRACE_COLORS.top,TRACE_COLORS.bottom,TRACE_COLORS.inner],["#ff252b","#00e7ff","#ffe135"]);
  assert.equal(getLayerRows(board).filter(r=>r.role==="inner").length,2);
  const xzz={...board,format:"XZZ",copperStack:["F.Cu","XZZ.Cu.3","XZZ.Cu.11"]};
  assert.equal(segmentRole(xzz,{layer:"XZZ.Cu.11",side:"bottom"}),"unknown");
  assert.equal(segmentRole(xzz,{layer:"XZZ.Cu.11",side:"bottom"},{"XZZ.Cu.11":"bottom"}),"bottom");
  assert.equal(segmentRole(xzz,{layer:"XZZ.Cu.3",side:"top"},{"XZZ.Cu.3":"inner"}),"inner");
  assert.equal(segmentRole(xzz,{layer:"F.Cu"},{"F.Cu":"bottom"}),"top");
  assert.equal(segmentRole(xzz,{layer:"XZZ.30"}),"unknown");
});
test("KiCad preserves exact trace width, copper layer, and stored filled zone geometry", async()=>{
  const text=`(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (31 "B.Cu" signal))
  (net 1 "GND") (segment (start 1 2) (end 4 2) (width 0.25) (layer "B.Cu") (net 1))
  (segment (start 1 3) (end 4 3) (width 0.1) (layer "In1.Cu") (net 1))
  (zone (net 1) (net_name "GND") (layer "In1.Cu") (polygon (pts (xy 0 0) (xy 1 0) (xy 1 1)))
    (filled_polygon (layer "In1.Cu") (pts (xy 2 2) (xy 4 2) (xy 4 4) (xy 2 4))))
  (zone (net 1) (layer "F.Cu") (polygon (pts (xy 0 0) (xy 1 0) (xy 1 1)))))`;
  const b=await parseBoard("trace.kicad_pcb",new TextEncoder().encode(text));
  assert.equal(b.segments[0].layer,"B.Cu");
  assert.ok(Math.abs(b.segments[0].width!-.25*b.unitsPerMm)<1e-9);
  assert.equal(b.segments[1].layer,"In1.Cu");
  assert.equal(b.copperZones?.length,1);
  assert.equal(b.copperZones?.[0].net,"GND");
  assert.equal(b.copperZones?.[0].layer,"In1.Cu");
  assert.equal(b.copperZones?.[0].points.length,4);
});
test("JSON does not discard source trace layers, net names, width or explicit copper stack",async()=>{
 const raw={parts:[],pins:[],copperStack:["copper A","copper B","copper C"],segments:[{x1:1,y1:2,x2:3,y2:4,layer:"copper B",width:0.25,net:"GND"}]};
 const b=await parseBoard("trace.json",new TextEncoder().encode(JSON.stringify(raw)));
 const {segmentRole}=await import("./layers.ts");
 assert.equal(b.segments[0].layer,"copper B");assert.equal(b.segments[0].net,"GND");assert.equal(b.segments[0].width,.25);assert.equal(segmentRole(b,b.segments[0]),"inner");
});
test("Altium explicit tracks retain coordinates and source layers",async()=>{
 const b=await parseBoard("pcb.asc",new TextEncoder().encode("RECORD=TRACK|LAYER=Bottom Layer|X1=1mm|Y1=2mm|X2=3mm|Y2=4mm|WIDTH=0.2mm|NETNAME=VCC\nRECORD=TRACK|LAYER=MidLayer1|X1=1mm|Y1=2mm|X2=4mm|Y2=2mm|WIDTH=0.1mm|NETNAME=GND"));
 const {segmentRole}=await import("./layers.ts");
 assert.equal(b.segments.length,2);assert.equal(segmentRole(b,b.segments[0]),"bottom");assert.equal(segmentRole(b,b.segments[1]),"inner");assert.equal(b.segments[0].net,"VCC");
});
test("GenCAD preserves explicit route layer and width without treating board outline as copper",async()=>{
 const text=`$HEADER
UNITS MM
$ENDHEADER
$BOARD
LINE 0 0 10 0
$ENDBOARD
$TRACKS
TRACK T1 0.25
$ENDTRACKS
$ROUTES
ROUTE VCC
TRACK T1
LAYER TOP
LINE 1 1 8 1
LAYER INNER1
LINE 1 2 8 2
LAYER BOTTOM
LINE 1 3 8 3
$ENDROUTES`;
 const b=await parseBoard("routes.cad",new TextEncoder().encode(text));
 const {segmentRole}=await import("./layers.ts");
 assert.deepEqual(b.segments.map(s=>segmentRole(b,s)),["graphic","top","inner","bottom"]);
 assert.equal(b.segments[1].width,.25);assert.equal(b.segments[3].net,"VCC");
});

test("KiCad rear pad coordinates, physical stack and 3D route selection use source data", async () => {
  const { netGeometry, boardPointToWorld, pickSurfaceNet } = await import("./route3d.ts");
  const { parseKicad } = await import("./kicad.ts");
  const board=parseKicad("stack", `(kicad_pcb (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (2 "In2.Cu" power) (31 "B.Cu" signal))
  (setup (stackup (layer "F.Cu" (type "copper") (thickness 0.035)) (layer "dielectric 1" (type "core") (thickness 0.1)) (layer "In1.Cu" (type "copper") (thickness 0.035)) (layer "dielectric 2" (type "core") (thickness 1.24)) (layer "In2.Cu" (type "copper") (thickness 0.035)) (layer "dielectric 3" (type "core") (thickness 0.1)) (layer "B.Cu" (type "copper") (thickness 0.035))))
  (net 1 "SIG") (net 2 "OTHER")
  (footprint "R" (layer "B.Cu") (at 10 20 90) (property "Reference" "R1") (pad "1" smd rect (at -2 1) (size 1 0.5) (layers "B.Cu") (net 1 "SIG")))
  (segment (start 11 22) (end 12 22) (width 0.2) (layer "B.Cu") (net 1))
  (segment (start 12 22) (end 14 23) (width 0.2) (layer "In1.Cu") (net 1))
  (segment (start 12 22) (end 13 22) (width 0.2) (layer "F.Cu") (net 2))
  (via (at 12 22) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1)))`);
  const pin=board.pins[0],u=board.unitsPerMm;
  assert.ok(Math.abs(pin.x/u-11)<1e-8&&Math.abs(pin.y/u+22)<1e-8);
  assert.ok(Math.abs(board.copperHeightsMm!["F.Cu"]-1.5275)<1e-8);
  assert.ok(Math.abs(board.copperHeightsMm!["In1.Cu"]-1.3925)<1e-8);
  assert.deepEqual(netGeometry(board,"SIG").segments.map(s=>s.layer),["B.Cu","In1.Cu"]);
  assert.equal(netGeometry(board,"SIG").vias.length,1);
  assert.equal(pickSurfaceNet(board,"B.Cu",11*u,-22*u,.1*u)?.reference,"R1");
  assert.equal(pickSurfaceNet(board,"F.Cu",12.8*u,-22*u,.1*u)?.net,"OTHER");
  const pos=boardPointToWorld(board,pin,"B.Cu");
  assert.ok(Math.abs(pos[0]-.011)<1e-10&&Math.abs(pos[1]+.0000175)<1e-10&&Math.abs(pos[2]-.022)<1e-10);
});

test("linked camera mirrors the same physical point through pan, zoom, rotation and unequal viewport sizes", async()=>{
  const {captureCamera,followCamera,projectCameraPoint,anchorCameraPoint}=await import("./camera.ts");
  const origin=50,front={w:620,h:460},rear={w:420,h:270},world={x:31,y:24};
  for(const rotation of [0,90,180,270]){
    for(const [source,mirror,size,target] of [["front",false,front,rear],["rear",true,rear,front]] as const){
      const screen={x:size.w*.82,y:size.h*.68},cam=anchorCameraPoint(world,screen,4.5,size,mirror,origin,rotation);
      const snap=captureCamera("board",source,cam,size,mirror,origin,rotation,world);
      const other=followCamera(snap,target,!mirror,origin);
      const q=projectCameraPoint(world,other.cam,target,!mirror,origin,other.rotation);
      assert.ok(Math.abs(q.x/target.w-(1-.82))<1e-9);
      assert.ok(Math.abs(q.y/target.h-.68)<1e-9);
      assert.equal(other.cam.zoom,4.5);
      assert.equal((rotation+other.rotation)%360,0);
      // Camera must adjust, not move the indicated PCB point when the cursor approaches an edge.
      const near=anchorCameraPoint(world,{x:size.w-1,y:1},7,size,mirror,origin,rotation);
      const edge=captureCamera("board",source,near,size,mirror,origin,rotation,world);
      const f=followCamera(edge,target,!mirror,origin);
      const a=projectCameraPoint(world,f.cam,target,!mirror,origin,f.rotation);
      assert.ok(Math.abs(a.x-20)<1e-9&&Math.abs(a.y-20)<1e-9);
      assert.deepEqual(edge.cursor?.world,world);
    }
  }
});

test("selected network stays complete on physical faces without exposing other hidden nets",async()=>{
  const { selectedRouteVisible }=await import("./layers.ts");
  const board={format:"KiCad",copperStack:["F.Cu","In1.Cu","B.Cu"]};
  const segment=(net:string,layer:string)=>({net,layer});
  assert.equal(selectedRouteVisible(board,segment("SIG","B.Cu"),"SIG","top",false),false);
  assert.equal(selectedRouteVisible(board,segment("SIG","B.Cu"),"SIG","top",false,{},{bottomCopper:true}),true);
  assert.equal(selectedRouteVisible(board,segment("SIG","B.Cu"),"SIG","top",true),false);
  assert.equal(selectedRouteVisible(board,segment("SIG","B.Cu"),"SIG","bottom",true),true);
  assert.equal(selectedRouteVisible(board,segment("SIG","In1.Cu"),"SIG","top",true),false);
  assert.equal(selectedRouteVisible(board,segment("SIG","In1.Cu"),"SIG","top",true,{},{inner1:true}),true);
  assert.equal(selectedRouteVisible(board,segment("OTHER","F.Cu"),"SIG","top",true),false);
  assert.equal(selectedRouteVisible(board,segment("SIG","F.SilkS"),"SIG","top",false),false);
});
