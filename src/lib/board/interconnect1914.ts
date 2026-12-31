import type {Board,BoardPin} from "./types.ts";

export type Board1914Id="mcu"|"soc"|"power";
export type Boards1914=Record<Board1914Id,Board>;
export type Contact1914={board:Board1914Id;ref:string;pin:string;net:string;index:number;layer:"F.Cu"|"B.Cu"};
export type Link1914={id:string;group:string;a:Contact1914;b:Contact1914;status:"matched"|"inferred"|"review";reason:string};
export type Registration={yaw:number;flip:boolean;x:number;z:number;rmsMm:number;maxMm:number;count:number};
export const BOARD_LABELS:Record<Board1914Id,string>={mcu:"MCU",soc:"SOC",power:"Power Button"};
export const CONTACT_GROUPS=[...Array.from({length:10},(_,i)=>({id:"P"+(i+1),a:"P"+(i+1),b:"P"+(i+1),to:"soc" as const,layerA:"B.Cu" as const,layerB:"B.Cu" as const})),{id:"J5 ↔ J3",a:"J5",b:"J3",to:"power" as const,layerA:"F.Cu" as const,layerB:"F.Cu" as const}];
function contacts(board:Board,id:Board1914Id,ref:string,layer:Contact1914["layer"]) {
  const part=board.parts.findIndex(p=>p.name===ref),map=new Map<string,Contact1914>();
  if(part<0)return map;
  board.pins.forEach((p,index)=>{
    if(p.part!==part||!p.name||!p.layers?.includes(layer))return;
    const previous=map.get(p.name);
    // Castellations have three copper records per number. Prefer the actual face pad.
    if(!previous||p.side===(layer==="F.Cu"?"top":"bottom"))map.set(p.name,{board:id,ref,pin:p.name,net:p.net,index,layer});
  });
  return map;
}
const normalize=(s:string)=>s.replace(/^\/SOC_Board\//,"/");
function classify(a:Contact1914,b:Contact1914):Pick<Link1914,"status"|"reason">{
  if(!a.net||!b.net)return {status:"review",reason:"Falta la red en uno de los archivos."};
  if(b.board==="power")return {status:"inferred",reason:"J5/J3: huellas 2×7 de 1,27 mm, pin a pin; coincidencias de alimentación y masa. Falta confirmar el acoplamiento físico."};
  const na=normalize(a.net),nb=normalize(b.net);
  if(na===nb)return {status:"matched",reason:"Mismo grupo, número de contacto y etiqueta de red en KiCad."};
  // Named buses on one board have local numeric identifiers on the other.
  if((a.ref==="P1"&&((a.pin==="2"&&na==="/2"&&nb==="D+")||(a.pin==="3"&&na==="/3"&&nb==="D-")))||
     (a.ref==="P5"&&((a.pin==="8"&&na==="SDA2"&&nb==="/23")||(a.pin==="9"&&na==="SCL2"&&nb==="/24"))))return {status:"inferred",reason:"Contacto físico coincidente; el nombre de la red es local a cada placa."};
  return {status:"review",reason:"Etiquetas incompatibles en los archivos: no se propaga la continuidad automáticamente."};
}
export function buildInterconnect(boards:Boards1914):Link1914[]{
  const links:Link1914[]=[];
  for(const g of CONTACT_GROUPS){
    const a=contacts(boards.mcu,"mcu",g.a,g.layerA),b=contacts(boards[g.to],g.to,g.b,g.layerB);
    for(const [pin,from] of a){const to=b.get(pin);if(to)links.push({id:g.id+":"+pin,group:g.id,a:from,b:to,...classify(from,to)});}
  }
  return links.sort((a,b)=>CONTACT_GROUPS.findIndex(g=>g.id===a.group)-CONTACT_GROUPS.findIndex(g=>g.id===b.group)||Number(a.a.pin)-Number(b.a.pin));
}
export function pinPoint(boards:Boards1914,c:Contact1914):BoardPin{return boards[c.board].pins[c.index];}
function plane(boards:Boards1914,c:Contact1914):[number,number]{
  const b=boards[c.board],p=pinPoint(boards,c);return [p.x/b.unitsPerMm,-p.y/b.unitsPerMm];
}
/** Planar rigid registration, mm. A reflected board plane is a proper 3D rotation
 * (180 degrees about local X, then yaw); never a negative mesh scale. */
export function transformPlane(r:Registration,p:[number,number]):[number,number]{
  const [x,z0]=p,z=r.flip?-z0:z0,c=Math.cos(r.yaw),s=Math.sin(r.yaw);
  return [c*x+s*z+r.x,-s*x+c*z+r.z];
}
export function register1914(boards:Boards1914,links:Link1914[],to:"soc"|"power"):Registration{
  const pairs=links.filter(l=>l.b.board===to).map(l=>({a:plane(boards,l.a),b:plane(boards,l.b)}));
  if(pairs.length<2)throw Error("No hay suficientes contactos para alinear "+to);
  const n=pairs.length,center=(k:"a"|"b")=>pairs.reduce(([x,z],p)=>[x+p[k][0]/n,z+p[k][1]/n],[0,0]);
  const a=center("a"),b=center("b");
  const candidates=[false,true].map(flip=>{
    let dot=0,cross=0;
    for(const p of pairs){const x=p.b[0]-b[0],z=(p.b[1]-b[1])*(flip?-1:1),u=p.a[0]-a[0],v=p.a[1]-a[1];dot+=x*u+z*v;cross+=z*u-x*v;}
    const yaw=Math.atan2(cross,dot),c=Math.cos(yaw),s=Math.sin(yaw),z=b[1]*(flip?-1:1);
    const r:Registration={yaw,flip,x:a[0]-c*b[0]-s*z,z:a[1]+s*b[0]-c*z,rmsMm:0,maxMm:0,count:n};
    const errors=pairs.map(p=>{const q=transformPlane(r,p.b);return Math.hypot(q[0]-p.a[0],q[1]-p.a[1]);});
    r.rmsMm=Math.sqrt(errors.reduce((t,e)=>t+e*e,0)/n);r.maxMm=Math.max(...errors);return r;
  });
  return candidates.sort((a,b)=>a.rmsMm-b.rmsMm)[0];
}
export type ScopedNet={board:Board1914Id;net:string};
const key=(n:ScopedNet)=>n.board+"\0"+n.net;
/** Names are local to a board. Only explicit, eligible connector edges cross boundaries. */
export function connectedNetworks(links:Link1914[],start:ScopedNet,allowInferred=true){
  const networks:ScopedNet[]=start.net?[start]:[],visited=new Set(networks.map(key)),used=new Set<string>();
  for(let i=0;i<networks.length;i++){
    const n=networks[i];
    for(const l of links){
      if(l.status==="review"||(!allowInferred&&l.status==="inferred"))continue;
      const target=key(l.a)===key(n)?l.b:key(l.b)===key(n)?l.a:null;
      if(!target)continue;
      used.add(l.id);
      if(!visited.has(key(target))){visited.add(key(target));networks.push({board:target.board,net:target.net});}
    }
  }
  return {networks,links:links.filter(l=>used.has(l.id))};
}
