export type SchematicBox={text:string;x:number;y:number;width:number;height:number};
export type SchematicMatch=SchematicBox&{page:number;source:"text"|"ocr"};
export type PdfTextLike={str:string;transform:number[];width:number;height:number};
/** Exact identifiers, with no substring collisions such as U8 / U80. */
export function exactTextRanges(text:string,needle:string):[number,number][]{
 const wanted=needle.trim().toUpperCase();if(!wanted)return [];
 const upper=text.toUpperCase(),identifier=(c:string|undefined)=>!!c&&/[A-Z0-9_.$+\-\/]/.test(c),out:[number,number][]=[];
 let i=0;while((i=upper.indexOf(wanted,i))>=0){const end=i+wanted.length;if(!identifier(upper[i-1])&&!identifier(upper[end]))out.push([i,end]);i=end;}
 return out;
}
function transform(v:number[],x:number,y:number){return {x:v[0]*x+v[2]*y+v[4],y:v[1]*x+v[3]*y+v[5]};}
export function pdfTextBoxes(items:PdfTextLike[],viewport:{transform:number[];width:number;height:number}):SchematicBox[]{
 return items.flatMap(item=>{
  if(!item.str.trim()||!item.width||!item.transform)return [];
  const [a,b,c,d,e,f]=item.transform,h=Math.max(Math.hypot(c,d),item.height||0,1),mag=Math.hypot(a,b)||1;
  const ux=a/mag,uy=b/mag,nx=-uy,ny=ux,w=item.width;
  const pts=[[-.12*h,0],[.9*h,0],[-.12*h,w],[.9*h,w]].map(([v,u])=>transform(viewport.transform,e+ux*u+nx*v,f+uy*u+ny*v));
  const xs=pts.map(p=>p.x/viewport.width),ys=pts.map(p=>p.y/viewport.height);
  return [{text:item.str,x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)}];
 });
}
export function matchBoxes(boxes:SchematicBox[],needle:string,page:number,source:SchematicMatch["source"]="text"):SchematicMatch[]{
 return boxes.flatMap(b=>exactTextRanges(b.text,needle).map(([start,end])=>{
   // PDF text items often contain one label; for combined horizontal labels
   // use the proportional subrectangle, not a guessed component symbol.
   const horizontal=b.width>=b.height;
   return {...b,text:b.text.slice(start,end),x:b.x+(horizontal?b.width*start/b.text.length:0),y:b.y+(horizontal?0:b.height*start/b.text.length),width:horizontal?b.width*(end-start)/b.text.length:b.width,height:horizontal?b.height:b.height*(end-start)/b.text.length,page,source};
 }));
}
export function knownLabelAt(boxes:SchematicBox[],labels:Set<string>,x:number,y:number):string|null{
 const found=boxes.filter(b=>x>=b.x-.002&&x<=b.x+b.width+.002&&y>=b.y-.002&&y<=b.y+b.height+.002).sort((a,b)=>a.width*a.height-b.width*b.height);
 for(const b of found){const direct=b.text.trim().toUpperCase();if(labels.has(direct))return direct;
  // Only the exact text under the pointer, rather than arbitrary text
  // elsewhere in a multi-label text run.
  const horizontal=b.width>=b.height,t=horizontal?(x-b.x)/Math.max(b.width,1e-9):(y-b.y)/Math.max(b.height,1e-9);
  const at=Math.max(0,Math.min(b.text.length-1,Math.floor(t*b.text.length)));
  for(const label of b.text.toUpperCase().match(/[A-Z0-9_.$+\-\/]+/g)??[]){if(labels.has(label)&&exactTextRanges(b.text,label).some(([a,c])=>at>=a&&at<c))return label;}
 }
 return null;
}
