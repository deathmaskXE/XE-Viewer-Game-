import {padDistance} from "./pads.ts";
import type {Board,BoardPoint} from "./types.ts";
import {drawingFace,segmentRole,type LayerAssignments} from "./layers.ts";
export type CopperPoint={kind:"trace"|"pin"|"nail";index:number};
export type FlowSpan={index:number;from:number;reverse:boolean;length:number};
export type PointRoute={net:string;status:"ok"|"different"|"missing"|"disconnected";segments:number[];vias:number[];lengthMm:number;spans:FlowSpan[]};
const empty=(net:string,status:PointRoute["status"]):PointRoute=>({net,status,segments:[],vias:[],lengthMm:0,spans:[]});
export function pointNet(b:Board,p:CopperPoint|null|undefined):string{
  if(!p)return "";return (p.kind==="trace"?b.segments[p.index]?.net:p.kind==="pin"?b.pins[p.index]?.net:b.nails[p.index]?.net)??"";
}
export function pointLabel(b:Board,p:CopperPoint):string{
  if(p.kind==="pin"){const pin=b.pins[p.index];return pin?[(b.parts[pin.part]?.name??"Pad"),pin.name].filter(Boolean).join(" · "):"Pad";}
  if(p.kind==="nail")return "Vía / punto "+(b.nails[p.index]?.probe??p.index+1);
  return "Pista "+(p.index+1);
}
type Edge={to:number;cost:number;index:number;kind:"trace"|"via"};type Node={p:BoardPoint;layer:string;edges:Edge[]};
type Graph={nodes:Node[];traces:Map<number,[number,number]>;positions:Map<string,number[]>;viaNodes:Map<number,number[]>;units:number};
function graph(b:Board,net:string,a:LayerAssignments):Graph{
  const units=b.unitsPerMm||1,step=Math.max(units*.002,1e-8),nodes:Node[]=[],keys=new Map<string,number>(),positions=new Map<string,number[]>(),traces=new Map<number,[number,number]>(),viaNodes=new Map<number,number[]>();
  // Quantize only at two microns to account for parser rounding, not gaps.
  const xy=(p:BoardPoint)=>Math.round(p.x/step)+","+Math.round(p.y/step);
  const layer=(s:{layer?:string;side?:"top"|"bottom"|"both"})=>s.layer?segmentRole(b,s,a)==="unknown"&&s.side?s.layer+"@"+s.side:s.layer:s.side??"unknown";
  const vertex=(p:BoardPoint,l:string)=>{const key=l+"|"+xy(p);let i=keys.get(key);if(i!==undefined)return i;i=nodes.length;keys.set(key,i);nodes.push({p,layer:l,edges:[]});const list=positions.get(xy(p))??[];list.push(i);positions.set(xy(p),list);return i;};
  const connect=(i:number,j:number,cost:number,index:number,kind:Edge["kind"])=>{if(i===j)return;nodes[i].edges.push({to:j,cost,index,kind});nodes[j].edges.push({to:i,cost,index,kind});};
  b.segments.forEach((s,i)=>{if(s.net!==net||segmentRole(b,s,a)==="graphic")return;const p={x:s.x1,y:s.y1},q={x:s.x2,y:s.y2},length=Math.hypot(q.x-p.x,q.y-p.y)/units;if(!length||!Number.isFinite(length))return;const l=layer(s),u=vertex(p,l),v=vertex(q,l);traces.set(i,[u,v]);connect(u,v,length,i,"trace");});
  // Join layers only across an explicitly documented via/through-hole;
  // merely passing through the same XY coordinates is not a connection.
  const connectPoint=(p:BoardPoint&{layers?:string[]},index:number,via:boolean)=>{
    if(!p.layers||p.layers.length<2)return;
    const here=positions.get(xy(p))??[],ids=here.filter(i=>p.layers!.includes(nodes[i].layer));
    for(let j=1;j<ids.length;j++)connect(ids[0],ids[j],.001,index,"via");
    if(via&&ids.length)viaNodes.set(index,ids);
  };
  b.nails.forEach((v,i)=>{if(v.net===net)connectPoint(v,i,true);});
  b.pins.forEach((p,i)=>{if(p.net===net&&b.parts[p.part]?.kind==="th")connectPoint(p,-i-1,false);});
  return {nodes,traces,positions,viaNodes,units};
}
function seeds(b:Board,g:Graph,p:CopperPoint,a:LayerAssignments):number[]{
  if(p.kind==="trace")return [...(g.traces.get(p.index)??[])];
  const pin=p.kind==="pin"?b.pins[p.index]:b.nails[p.index];if(!pin)return [];
  const size=p.kind==="pin"?b.pins[p.index]?.size:undefined,diam=p.kind==="nail"?b.nails[p.index]?.diameter:undefined;
  const rx=Math.max(g.units*.002,(size?.x??diam??0)/2),ry=Math.max(g.units*.002,(size?.y??diam??0)/2);
  const sides=pin.side;return g.nodes.flatMap((n,i)=>{
    const known=pin.layers?.length?pin.layers.includes(n.layer):sides==="both"||drawingFace(b,{layer:n.layer.split("@")[0],side:n.layer.endsWith("@bottom")?"bottom":n.layer.endsWith("@top")?"top":n.layer==="top"?"top":n.layer==="bottom"?"bottom":undefined},a)===sides;
    return known&&(p.kind==="pin"?padDistance(b.pins[p.index],g.units,n.p.x,n.p.y)<=g.units*.002:Math.hypot(n.p.x-pin.x,n.p.y-pin.y)<=Math.max(rx,ry))?[i]:[];
  });
}
function distances(g:Graph,start:number[]){
  const n=g.nodes.length,dist=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),edges:(Edge|undefined)[]=new Array(n),heap:[number,number][]=[];
  const push=(v:[number,number])=>{let i=heap.length;heap.push(v);while(i>0){const parent=(i-1)>>1;if(heap[parent][0]<=v[0])break;heap[i]=heap[parent];i=parent;}heap[i]=v;};
  const pop=()=>{const root=heap[0],last=heap.pop()!;if(heap.length){let i=0;while(i*2+1<heap.length){let c=i*2+1;if(c+1<heap.length&&heap[c+1][0]<heap[c][0])c++;if(heap[c][0]>=last[0])break;heap[i]=heap[c];i=c;}heap[i]=last;}return root;};
  for(const v of start){dist[v]=0;push([0,v]);}
  while(heap.length){const [d,v]=pop();if(d!==dist[v])continue;for(const edge of g.nodes[v].edges){const other=d+edge.cost;if(other<dist[edge.to]){dist[edge.to]=other;prev[edge.to]=v;edges[edge.to]=edge;push([other,edge.to]);}}}
  return {dist,prev,edges};
}
export function findPointRoute(b:Board,start:CopperPoint,end:CopperPoint,a:LayerAssignments={}):PointRoute{
  const net=pointNet(b,start);if(!net||!pointNet(b,end))return empty(net,"missing");if(net!==pointNet(b,end))return empty(net,"different");
  const g=graph(b,net,a),src=seeds(b,g,start,a),dst=seeds(b,g,end,a);if(!src.length||!dst.length)return empty(net,"missing");
  const {dist,prev,edges}=distances(g,src);let target=dst.reduce((best,v)=>dist[v]<dist[best]?v:best,dst[0]);if(!Number.isFinite(dist[target]))return empty(net,"disconnected");
  const segments=new Set<number>(),vias=new Set<number>(),ordered:FlowSpan[]=[];let length=0;
  while(prev[target]>=0){const e=edges[target]!;if(e.kind==="trace"){const ids=g.traces.get(e.index)!;segments.add(e.index);ordered.push({index:e.index,from:dist[prev[target]],reverse:ids[1]===prev[target],length:e.cost});length+=e.cost;}else if(e.index>=0)vias.add(e.index);target=prev[target];}
  // A clicked trace is itself part of the visual route, even if its endpoint
  // was the route's nearest seed. No non-source geometry is created.
  for(const p of [start,end])if(p.kind==="trace"&&!segments.has(p.index)){const s=b.segments[p.index],l=Math.hypot(s.x2-s.x1,s.y2-s.y1)/g.units;if(l){segments.add(p.index);ordered.push({index:p.index,from:p===start?0:length,reverse:false,length:l});length+=l;}}
  return {net,status:"ok",segments:[...segments],vias:[...vias],lengthMm:length,spans:ordered};
}
export function buildFlowSpans(b:Board,net:string,origin:CopperPoint|null,a:LayerAssignments={}):FlowSpan[]{
  if(!net){if(origin?.kind!=="trace")return [];const s=b.segments[origin.index];return s?[{index:origin.index,from:0,reverse:false,length:Math.hypot(s.x2-s.x1,s.y2-s.y1)/(b.unitsPerMm||1)}]:[];}
  const g=graph(b,net,a);if(!g.nodes.length)return [];
  const starts=origin&&pointNet(b,origin)===net?seeds(b,g,origin,a):[];
  const {dist}=distances(g,starts.length?starts:[0]);
  return [...g.traces].map(([index,[u,v]])=>{const s=b.segments[index],length=Math.hypot(s.x2-s.x1,s.y2-s.y1)/g.units;const connected=Number.isFinite(dist[u])||Number.isFinite(dist[v]);return {index,length,from:connected?Math.min(dist[u],dist[v]):0,reverse:connected&&dist[v]<dist[u]};});
}
/** Short moving luminous section, confined to each actual segment. The
 * pulse repeats; disconnected geometry has its own local visual phase. */
export function pulseRanges(span:FlowSpan,seconds:number):[number,number][]{
  const length=span.length;if(!Number.isFinite(length)||length<=0)return [];
  const period=14,width=2.6,head=((seconds*22-span.from)%period+period)%period,result:[number,number][]=[];
  for(let p=head-width;p<length;p+=period){const a=Math.max(0,p),b=Math.min(length,p+width);if(b>a)result.push(span.reverse?[1-b/length,1-a/length]:[a/length,b/length]);}
  return result;
}
export function networkSummary(b:Board,net:string){
  const pins=b.pins.flatMap((p,index)=>p.net===net?[{p,index,reference:b.parts[p.part]?.name??"Pad"}]:[]);
  const components=[...new Set(pins.map(p=>p.reference))];
  return {pins,components,traces:b.segments.filter(s=>s.net===net&&segmentRole(b,s)!=="graphic").length,vias:b.nails.filter(v=>v.net===net).length,zones:(b.copperZones??[]).filter(z=>z.net===net).length};
}

/** Full-footprint green pulse; opacity varies, never the pad dimensions.
 * This is a visual animation, not a measured current or propagation time. */
export function padPulseOpacity(seconds:number):number{
  return .12+.83*(.5+.5*Math.cos(seconds*Math.PI*2/1.15));
}
