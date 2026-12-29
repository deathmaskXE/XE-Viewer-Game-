import { ellipse,rectangle,roundedRectangle,normalizeLoop,loopDistance } from "./pads.ts";
import { largestClosedContour } from "./contour.ts";
import { MIL_PER_MM, type Board, type BoardPoint, type Side } from "./types.ts";

type Node = (string | Node)[];
const children = (node: Node, key: string) => node.filter((item): item is Node => Array.isArray(item) && item[0] === key);
const child = (node: Node, key: string): Node => children(node, key)[0] ?? [];
const number = (node: Node, index: number) => Number(node[index]) || 0;
const str = (node: Node, index: number) => typeof node[index] === "string" ? node[index] as string : "";
const point = (node: Node): BoardPoint => ({ x: number(node, 1), y: number(node, 2) });

export function readTree(text: string): Node {
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[()]|[^\s()]+/g) ?? [];
  const root: Node = [], stack = [root];
  for (const token of tokens) {
    if (token === "(") { const node: Node = []; stack[stack.length - 1].push(node); stack.push(node); }
    else if (token === ")") { if (stack.length === 1) throw new Error("KiCad: paréntesis inesperado."); stack.pop(); }
    else stack[stack.length - 1].push(token.startsWith('"') ? token.slice(1, -1).replace(/\\(["\\])/g, "$1") : token);
  }
  if (stack.length !== 1 || !Array.isArray(root[0])) throw new Error("El archivo KiCad está incompleto.");
  return root[0];
}

export function arcPoints(start: BoardPoint, mid: BoardPoint, end: BoardPoint): BoardPoint[] {
  const d = 2 * (start.x * (mid.y - end.y) + mid.x * (end.y - start.y) + end.x * (start.y - mid.y));
  if (Math.abs(d) < 1e-10) return [start, end];
  const norm = (p: BoardPoint) => p.x * p.x + p.y * p.y;
  const cx = (norm(start) * (mid.y - end.y) + norm(mid) * (end.y - start.y) + norm(end) * (start.y - mid.y)) / d;
  const cy = (norm(start) * (end.x - mid.x) + norm(mid) * (start.x - end.x) + norm(end) * (mid.x - start.x)) / d;
  const angle = (p: BoardPoint) => Math.atan2(p.y - cy, p.x - cx);
  const wrap = (v: number) => (v + Math.PI * 2) % (Math.PI * 2);
  const a = angle(start), sweep = wrap(angle(mid) - a) <= wrap(angle(end) - a) ? wrap(angle(end) - a) : wrap(angle(end) - a) - Math.PI * 2;
  const radius = Math.hypot(start.x - cx, start.y - cy), count = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 36)));
  return Array.from({ length: count + 1 }, (_, i) => i === 0 ? start : i === count ? end : { x: cx + radius * Math.cos(a + sweep * i / count), y: cy + radius * Math.sin(a + sweep * i / count) });
}

export function parseKicad(name: string, text: string): Board {
  let root = readTree(text);
  const standalone = root[0] === "footprint" || root[0] === "module";
  if (standalone) root = ["kicad_pcb", root];
  if (root[0] !== "kicad_pcb") throw new Error("Abre la placa .kicad_pcb. Los esquemas y proyectos KiCad necesitan otro lector.");
  const board: Board = { name: name.replace(/\.[^.]+$/, ""), format: standalone ? "KiCad huella" : "KiCad", unitsPerMm: MIL_PER_MM, padGeometryVersion:1, parts: [], pins: [], nails: [], segments: [], outline: [], outlineSegments: [], availableLayers: [], copperZones: [] };
  const declaredThickness=number(child(child(root,"general"),"thickness"),1);
  if(declaredThickness>0)board.thicknessMm=declaredThickness;
  const isCopperLayer=(s:string)=>/^(F|B|In\d+)\.Cu$/.test(s);
  const layerEntries=child(root,"layers").filter(Array.isArray) as Node[];
  const declaredCopper=layerEntries.map(e=>str(e,1)).filter(isCopperLayer);
  if(declaredCopper.length)board.copperStack=[...new Set(declaredCopper)];
  board.layerAliases=Object.fromEntries(layerEntries.map(e=>[str(e,1),str(e,3)]).filter(([key,alias])=>isCopperLayer(key)&&alias&&key!==alias));
  // Calculate real layer positions from explicit copper/dielectric thicknesses.
  // Exported KiCad GLB uses the laminate underside as y=0 and meters for geometry.
  const stack=children(child(child(root,"setup"),"stackup"),"layer");
  const stackParts=stack.map(l=>({name:str(l,1),type:str(child(l,"type"),1),thickness:children(l,"thickness").reduce((sum,t)=>sum+number(t,1),0)}))
    .filter(l=>isCopperLayer(l.name)||/^dielectric/i.test(l.name));
  const ordered=stackParts.filter(l=>isCopperLayer(l.name)).map(l=>l.name);
  if(declaredCopper.length>=2&&ordered.join("|")===declaredCopper.join("|")&&stackParts.every(l=>l.thickness>0)&&stackParts.at(-1)?.name==="B.Cu"){
    const heights:Record<string,number>={},thicknesses:Record<string,number>={};
    let y=-(stackParts.at(-1)!.thickness);
    for(const l of [...stackParts].reverse()){
      if(isCopperLayer(l.name)){heights[l.name]=y+l.thickness/2;thicknesses[l.name]=l.thickness;}
      y+=l.thickness;
    }
    board.copperHeightsMm=heights;board.copperThicknessMm=thicknesses;
  }
  const copperLayers=(tokens:Node)=>tokens.slice(1).flatMap(t=>typeof t!=="string"?[]:t==="*.Cu"?declaredCopper.length?declaredCopper:["F.Cu","B.Cu"]:t==="F&B.Cu"?["F.Cu","B.Cu"]:isCopperLayer(t)?[t]:[]);
  const nets = new Map(children(root, "net").map((node) => [str(node, 1), str(node, 2)]));
  const netName = (node: Node) => { const net = child(node, "net"); return str(net, 2) || nets.get(str(net, 1)) || (Number.isNaN(Number(str(net, 1))) ? str(net, 1) : ""); };
  const convert = (p: BoardPoint) => ({ x: p.x * MIL_PER_MM, y: -p.y * MIL_PER_MM });
  const edges = (points: BoardPoint[], transform: (p: BoardPoint) => BoardPoint, boundary: boolean, net?: string, side?: Side, layer?: string, width?: number) => {
    for (let i = 1; i < points.length; i++) { const a = convert(transform(points[i - 1])), b = convert(transform(points[i])); const edge = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, net, side, layer, width }; board.segments.push(edge); if (boundary) board.outlineSegments!.push(edge); }
  };
  const graphic = (node: Node, transform: (p: BoardPoint) => BoardPoint, copper = false) => {
    const sourceLayer = str(child(node, "layer"), 1);
    copper = copper || /^(F|B|In\d+)\.Cu$/.test(sourceLayer);
    const kind = str(node, 0), boundary = str(child(node, "layer"), 1) === "Edge.Cuts";
    if (!boundary && !copper && !standalone && !/^(F|B)\.(SilkS|Fab|CrtYd)$/.test(str(child(node,"layer"),1))) return;
    const a = point(child(node, "start")), b = point(child(node, "end"));
    let points: BoardPoint[] = [];
    if (kind.endsWith("line") || kind === "segment") points = [a, b];
    else if (kind.endsWith("rect")) points = [a, {x:b.x,y:a.y}, b, {x:a.x,y:b.y}, a];
    else if (kind.endsWith("poly")) { points = children(child(node, "pts"), "xy").map(point); if (points.length) points.push(points[0]); }
    else if (kind.endsWith("circle")) { const center = point(child(node, "center")), r = Math.hypot(b.x-center.x,b.y-center.y); points = Array.from({length:73},(_,i)=>({x:center.x+r*Math.cos(i*Math.PI/36),y:center.y+r*Math.sin(i*Math.PI/36)})); }
    else if (kind.endsWith("arc")) {
      const mid = child(node, "mid");
      if (mid.length) points = arcPoints(a, point(mid), b);
      else { const sweep = number(child(node,"angle"),1)*Math.PI/180; const r=Math.hypot(b.x-a.x,b.y-a.y), start=Math.atan2(b.y-a.y,b.x-a.x); const count=Math.max(4,Math.ceil(Math.abs(sweep)/(Math.PI/36))); points=Array.from({length:count+1},(_,i)=>({x:a.x+r*Math.cos(start+sweep*i/count),y:a.y+r*Math.sin(start+sweep*i/count)})); }
    }
    const layer = str(child(node, "layer"), 1);
    const rawWidth = number(child(node,"width"),1) || number(child(child(node,"stroke"),"width"),1);
    edges(points, transform, boundary, copper ? netName(node) : undefined, copper ? (layer === "F.Cu" ? "top" : layer === "B.Cu" ? "bottom" : "both") : undefined, layer, rawWidth>0 ? rawWidth*MIL_PER_MM : undefined);
  };
  // KiCad pad orientation is the absolute board angle, not a second
  // footprint-relative angle. Pad primitive coordinates use local Y-down.
  const padCopperOutlines=(pad:Node,size:BoardPoint):BoardPoint[][]|undefined=>{
    if(!(size.x>0&&size.y>0))return undefined;
    const shape=str(pad,3),angle=number(child(pad,"at"),3)*Math.PI/180;
    const transformPad=(p:BoardPoint)=>({x:(p.x*Math.cos(angle)+p.y*Math.sin(angle))*MIL_PER_MM,y:(p.x*Math.sin(angle)-p.y*Math.cos(angle))*MIL_PER_MM});
    const actual=(loops:BoardPoint[][])=>loops.filter(l=>l.length>=3).map(l=>normalizeLoop(l.map(transformPad)));
    if(shape==="circle")return actual([ellipse(size.x,size.y)]);
    if(shape==="oval")return actual([roundedRectangle(size.x,size.y,Math.min(size.x,size.y)/2)]);
    if(shape==="roundrect")return actual([roundedRectangle(size.x,size.y,Math.min(size.x,size.y)*Math.max(0,Math.min(.5,number(child(pad,"roundrect_rratio"),1))))]);
    if(shape==="custom"){
      const options=child(pad,"options"),anchor=str(child(options,"anchor"),1)==="rect"?rectangle(size.x,size.y):ellipse(size.x,size.y),loops:BoardPoint[][]=[];
      const capsule=(a:BoardPoint,b:BoardPoint,width:number)=>{
        if(!(width>0))return;const d=Math.hypot(b.x-a.x,b.y-a.y),alpha=Math.atan2(b.y-a.y,b.x-a.x);
        if(!d){loops.push(ellipse(width,width,24).map(p=>({x:p.x+a.x,y:p.y+a.y})));return;}
        loops.push(roundedRectangle(d+width,width,width/2).map(p=>({x:(a.x+b.x)/2+p.x*Math.cos(alpha)-p.y*Math.sin(alpha),y:(a.y+b.y)/2+p.x*Math.sin(alpha)+p.y*Math.cos(alpha)})));
      };
      for(const primitive of child(pad,"primitives").slice(1)){
        if(!Array.isArray(primitive))continue;
        const kind=str(primitive,0),width=number(child(primitive,"width"),1),filled=str(child(primitive,"fill"),1)==="yes"||str(child(primitive,"fill"),1)==="solid";
        const a=point(child(primitive,"start")),b=point(child(primitive,"end"));let outline:BoardPoint[]=[];
        if(kind==="gr_poly")outline=children(child(primitive,"pts"),"xy").map(point);
        else if(kind==="gr_rect")outline=[a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}];
        else if(kind==="gr_circle"){const c=point(child(primitive,"center")),r=Math.hypot(b.x-c.x,b.y-c.y);outline=ellipse(r*2,r*2).map(p=>({x:p.x+c.x,y:p.y+c.y}));}
        else if(kind==="gr_line"){capsule(a,b,width);continue;}
        else if(kind==="gr_arc"&&child(primitive,"mid").length){const ps=arcPoints(a,point(child(primitive,"mid")),b);for(let i=1;i<ps.length;i++)capsule(ps[i-1],ps[i],width);continue;}
        if(outline.length>=3){if(filled)loops.push(outline);if(width>0)for(let i=0;i<outline.length;i++)capsule(outline[i],outline[(i+1)%outline.length],width);}
      }
      // Avoid drawing an internal seam when the required anchor is already
      // wholly covered by a filled copper primitive (e.g. Xbox MCU U8).
      if(!loops.some(loop=>anchor.every(p=>loopDistance(loop,p.x,p.y)<1e-9)))loops.unshift(anchor);
      return actual(loops);
    }
    if(shape==="trapezoid"){
      const d=point(child(pad,"rect_delta")),x=size.x/2,y=size.y/2,dx=d.x/2,dy=d.y/2;
      return actual([[{x:-x-dy,y:-y+dx},{x:x+dy,y:-y-dx},{x:x-dy,y:y+dx},{x:-x+dy,y:y-dx}]]);
    }
    return actual([rectangle(size.x,size.y)]);
  };
  for (const footprint of [...children(root, "footprint"), ...children(root, "module")]) {
    const at = child(footprint, "at"), origin = point(at), angle = -number(at, 3)*Math.PI/180;
    const side: Side = str(child(footprint,"layer"),1).startsWith("B.") ? "bottom" : "top";
    const transform = (p: BoardPoint) => { const x = p.x; /* Bottom footprint primitives are already flipped in the board file. */ return {x:origin.x+x*Math.cos(angle)-p.y*Math.sin(angle),y:origin.y+x*Math.sin(angle)+p.y*Math.cos(angle)}; };
    const properties = children(footprint,"property"), texts=children(footprint,"fp_text");
    const ref = properties.find(p=>str(p,1)==="Reference"), reference=texts.find(p=>str(p,1)==="reference");
    const value = properties.find(p=>str(p,1)==="Value"), oldValue=texts.find(p=>str(p,1)==="value");
    const index=board.parts.length;
    board.parts.push({name:str(ref??[],2)||str(reference??[],2)||`U${index+1}`,side,kind:children(footprint,"pad").some(p=>str(p,2)==="thru_hole")?"th":"smd",device:str(value??[],2)||str(oldValue??[],2)||str(footprint,1),center:convert(origin),rot:number(at,3)});
    for(const pad of children(footprint,"pad")) {
      const position=convert(transform(point(child(pad,"at")))),layers=copperLayers(child(pad,"layers")),size=point(child(pad,"size"));
      // Mask/paste-only records are not electrical pads and must never win a click.
      if(!layers.length&&child(pad,"layers").length)continue;
      const both=layers.includes("F.Cu")&&layers.includes("B.Cu");
      board.pins.push({...position,name:str(pad,1),part:index,net:netName(pad),side:both?"both":layers.includes("B.Cu")?"bottom":layers.includes("F.Cu")?"top":side,layers,size:{x:size.x*MIL_PER_MM,y:size.y*MIL_PER_MM},copperOutlines:padCopperOutlines(pad,size)});
    }
    for(const item of footprint) if(Array.isArray(item)&&str(item,0).startsWith("fp_")) graphic(item,transform);
  }
  for(const item of root) if(Array.isArray(item)) { const kind=str(item,0); if(kind.startsWith("gr_")) graphic(item,p=>p); else if(kind==="segment"||kind==="arc") graphic(item,p=>p,true); else if(kind==="via") { const pos=convert(point(child(item,"at"))); const layers=copperLayers(child(item,"layers")); const diameter=number(child(item,"size"),1); board.nails.push({...pos,net:netName(item),side:"both",probe:0,layers,diameter:diameter>0?diameter*MIL_PER_MM:undefined}); } }
  // Stored, already-filled copper shapes only; a zone outline is not proof of copper.
  for(const zone of children(root,"zone")){
    if(child(zone,"keepout").length)continue;
    const net=netName(zone)||str(child(zone,"net_name"),1);
    for(const fill of children(zone,"filled_polygon")){
      const layer=str(child(fill,"layer"),1)||str(child(zone,"layer"),1);
      if(!/^(F|B|In\d+)\.Cu$/.test(layer))continue;
      const points=children(child(fill,"pts"),"xy").map(point).map(convert);
      if(points.length>=3)board.copperZones!.push({layer,net,points});
    }
  }
  // KiCad's (layers ...) table gives physical copper order, including unused layers.
  board.availableLayers = Array.from(new Set([
    ...declaredCopper,
    ...board.copperZones!.map(z=>z.layer),
    ...board.segments.map(segment => segment.layer).filter((layer): layer is string => !!layer && layer !== "Edge.Cuts"),
  ]));
  board.outline=largestClosedContour(board.outlineSegments!.flatMap(e=>[{x:e.x1,y:e.y1},{x:e.x2,y:e.y2}]));
  if(!board.parts.length&&!board.pins.length&&!board.segments.length) throw new Error("La placa KiCad no contiene geometría visible.");
  return board;
}
