import type {BoardPart,BoardPin} from "./types.ts";
export type ComponentClass="resistor"|"capacitor"|"inductor"|"diode"|"ic"|"connector"|"transistor"|"point"|"other";
export type ComponentStyle={kind:ComponentClass;label:string;color:string;endCaps:boolean;metal:boolean};
const styles:Record<ComponentClass,ComponentStyle>={
  resistor:{kind:"resistor",label:"Resistencia",color:"#30343a",endCaps:true,metal:false},
  capacitor:{kind:"capacitor",label:"Capacitor",color:"#c5a575",endCaps:true,metal:false},
  inductor:{kind:"inductor",label:"Inductor / filtro",color:"#55575a",endCaps:true,metal:false},
  diode:{kind:"diode",label:"Diodo",color:"#33383d",endCaps:true,metal:false},
  ic:{kind:"ic",label:"Circuito integrado",color:"#25292e",endCaps:false,metal:false},
  connector:{kind:"connector",label:"Conector",color:"#979da0",endCaps:false,metal:true},
  transistor:{kind:"transistor",label:"Transistor",color:"#303438",endCaps:false,metal:false},
  point:{kind:"point",label:"Punto / terminal",color:"#c5a564",endCaps:false,metal:true},
  other:{kind:"other",label:"Componente",color:"#4d575c",endCaps:false,metal:false},
};
export function componentStyle(part:Pick<BoardPart,"name"|"device">,pinCount:number):ComponentStyle{
  const ref=part.name.trim().toUpperCase(),device=part.device??"";
  if(pinCount===1&&/^(?:N|TP|TESTPOINT|VIA)\d/i.test(ref))return styles.point;
  if(/^R\d|^RN\d/.test(ref)||/\b(?:resistor|resistance|res_smd)\b/i.test(device))return styles.resistor;
  if(/^C\d/.test(ref)||/\b(?:capacitor|cap_smd|mlcc)\b/i.test(device))return styles.capacitor;
  if(/^(?:L|FB|FL|F)\d/.test(ref)||/\b(?:inductor|ferrite)\b/i.test(device))return styles.inductor;
  if(/^D\d/.test(ref)||/\bdiode\b/i.test(device))return styles.diode;
  if(/^(?:Q|TR)\d/.test(ref))return styles.transistor;
  if(/^(?:J|CN|P|CON)\d/.test(ref)||/\bconnector\b/i.test(device))return styles.connector;
  if(/^(?:U|IC)\d/.test(ref)||/\b(?:BGA|QFN|QFP|TQFP|LQFP|SOIC|SOP|SSOP|TSSOP|WSON|DFN)\b/i.test(device))return styles.ic;
  return styles.other;
}
/** Estimate component envelope from the actual pad centres, not arbitrary
 * component positions. Exact package bodies remain unavailable in boardviews. */
export function componentEnvelope(part:BoardPart,pins:BoardPin[],units:number){
  const mm=(v:number)=>v/units;
  const finite=(n?:number):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
  let cx=part.center?.x??pins[0]?.x??0,cy=part.center?.y??pins[0]?.y??0,w=.65,h=.45,angle=(part.rot??0)*Math.PI/180;
  const style=componentStyle(part,pins.length);
  if(pins.length===2&&style.endCaps){
    const [a,b]=pins,dx=mm(b.x-a.x),dy=mm(b.y-a.y),dist=Math.hypot(dx,dy);
    if(dist>.001){
      cx=(a.x+b.x)/2;cy=(a.y+b.y)/2;angle=Math.atan2(dy,dx);
      const knownWidth=[a,b].map(p=>p.size?mm(Math.min(p.size.x,p.size.y)):0).filter(n=>n>0);
      const extent=knownWidth.length?Math.min(...knownWidth):Math.min(.6,dist*.7);
      w=Math.max(.22,dist+Math.min(dist*.28,extent*.65));h=Math.max(.14,Math.min(dist*1.1,extent*1.15));
    }
  }else if(pins.length>1){
    // Estimate an oriented pad bounding box, honoring explicit rotation.
    const cos=Math.cos(angle),sin=Math.sin(angle);let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const p of pins){const x=mm(p.x-cx)*cos+mm(p.y-cy)*sin,y=-mm(p.x-cx)*sin+mm(p.y-cy)*cos;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
    const x=(x1+x0)/2,y=(y1+y0)/2;cx+=(x*cos-y*sin)*units;cy+=(x*sin+y*cos)*units;
    const shrink=style.kind==="connector"?1:.84;w=Math.max(.35,(x1-x0)*shrink);h=Math.max(.26,(y1-y0)*shrink);
  }
  if(finite(part.w)&&finite(part.h)){w=mm(part.w);h=mm(part.h);}
  const height=style.kind==="connector"?Math.min(3.6,Math.max(.6,Math.min(w,h)*.6)):style.kind==="ic"?Math.min(1.8,Math.max(.35,Math.min(w,h)*.26)):Math.min(1.65,Math.max(.13,h*(style.kind==="resistor"?.42:style.kind==="capacitor"?.8:.66)));
  return {center:{x:cx,y:cy},w,h,height,angle,style};
}
