import type { Board, BoardSegment, Side } from "./types.ts";

export type CopperRole = "top" | "bottom" | "inner";
export type LayerRole = CopperRole | "unknown" | "graphic";
export type LayerAssignments = Record<string, CopperRole>;
export type BoardLayer = "components" | "topCopper" | "bottomCopper" | "pads" | "vias" | "outline" | "zones" | "unclassified" | `inner${number}` | "topSilk" | "bottomSilk" | `source:${string}`;
export type BoardLayerState = Record<string, boolean>;
export const DEFAULT_BOARD_LAYERS: BoardLayerState = { components: true, pads: true, vias: true, outline: true, zones: true };
export const BOARD_LAYER_NAMES: Record<string,string> = {components:"Componentes",topCopper:"TOP · frontal",bottomCopper:"BOTTOM · trasera",pads:"Pads y pines",vias:"Vías y testpoints",outline:"Contorno",zones:"Planos / zonas",topSilk:"TOP SILK",bottomSilk:"BOTTOM SILK",unclassified:"Sin capa indicada"};
export const TRACE_COLORS: Record<LayerRole,string> = {top:"#ff252b",bottom:"#00e7ff",inner:"#ffe135",unknown:"#a9b2bb",graphic:"#39433a"};
// Natural solder-mask appearance is independent of the electrical layer.
export const MASK_TRACE_COLORS: Record<LayerRole,string> = {top:"#3f8255",bottom:"#3f8255",inner:"#527a5a",unknown:"#66866b",graphic:"#a5b7a2"};
export const MASK_BODY_COLOR="#24583c";
export const WIREFRAME_TRACE_COLORS:Record<LayerRole,string>={top:"#63bca0",bottom:"#63bca0",inner:"#a6caa8",unknown:"#8cbaac",graphic:"#bdc9c5"};
export const TECHNICAL_TRACE_COLORS:Record<LayerRole,string>={top:"#75858c",bottom:"#75858c",inner:"#9aabb0",unknown:"#84969d",graphic:"#778b92"};
export type CopperAppearance="mask"|"boardview"|"layers"|"technical";
export const COPPER_APPEARANCES=[["mask","PCB verde"],["boardview","Boardview transparente"],["technical","Vista técnica"],["layers","Colores por capa"]] as const;
export const copperColor=(role:LayerRole,appearance:CopperAppearance="mask")=>appearance==="mask"?MASK_TRACE_COLORS[role]:appearance==="boardview"?WIREFRAME_TRACE_COLORS[role]:appearance==="technical"?TECHNICAL_TRACE_COLORS[role]:TRACE_COLORS[role];
// Selection is a diagnostic overlay, not a change to the source.
export const TRACE_SELECTED_FILL = "#006bff";
export const TRACE_SELECTION_OUTLINE = "#102a56";
export const TRACE_OUTLINE_PX = .7;
/** 3D border per side in meters, kept thin relative to the displayed copper width. */
export function traceOutlineMeters(width:number):number {
  return Math.min(.000035,width*.24);
}
export const ROLE_LABEL: Record<LayerRole,string> = {top:"Frontal",bottom:"Trasera",inner:"Interna",unknown:"Sin confirmar",graphic:"Gráfica"};

export function namedRole(layer?:string):LayerRole {
  if(!layer)return "unknown";
  // Only unambiguous names; numeric identifiers alone do not establish stack order.
  const n=layer.trim().toLowerCase().replace(/[ ._-]/g,"");
  if(/^(?:fcu|frontcu|frontcopper|top|toplayer|topcu|topcopper|frontal|superior)$/.test(n))return "top";
  if(/^(?:bcu|backcu|backcopper|bottom|bottomlayer|bottomcu|bottomcopper|bot|trasera|inferior)$/.test(n))return "bottom";
  if(/^(?:in(?:ner|ternal)?\d+(?:cu|copper)?|(?:midlayer|mid|innerlayer|internal(?:layer|plane)|plane)\d+)$/.test(n))return "inner";
  if(/^(?:edgecuts|outline|contorno|(?:f|b)(?:silks|fab|crtyd|mask|paste|adhes)|(?:top|bottom)(?:silk|silkscreen|overlay|solder|paste)|mechanical\d+)$/.test(n))return "graphic";
  return "unknown";
}
export function layerRole(board:Pick<Board,"format"|"copperStack">,layer?:string,assignments:LayerAssignments={}):LayerRole {
  // Older XZZ projects mislabeled numeric ID 16 as F.SilkS. Preserve its
  // source nets without asserting a physical copper role.
  const named=board.format==="XZZ"&&layer==="F.SilkS"?"unknown":namedRole(layer);
  if(named!=="unknown")return named;
  if(!layer)return "unknown";
  // A stack explicitly stored in a supported source (not XZZ's observed IDs).
  if(board.format!=="XZZ"&&board.copperStack&&board.copperStack.length>=2){
    const i=board.copperStack.indexOf(layer);
    if(i>=0)return i===0?"top":i===board.copperStack.length-1?"bottom":"inner";
  }
  const role=Object.hasOwn(assignments,layer)?assignments[layer]:undefined;
  return role==="top"||role==="bottom"||role==="inner"?role:"unknown";
}
export function layerKey(layer:string):BoardLayer {
  const m=/^In(\d+)\.Cu$/.exec(layer);
  if(m)return `inner${Number(m[1])}`;
  if(layer==="F.Cu")return "topCopper";
  if(layer==="B.Cu")return "bottomCopper";
  if(layer==="F.SilkS")return "topSilk";
  if(layer==="B.SilkS")return "bottomSilk";
  if(layer==="Edge.Cuts")return "outline";
  return `source:${layer}`;
}
export function segmentKey(s:Pick<BoardSegment,"layer"|"side">):BoardLayer {
  if(s.layer)return layerKey(s.layer);
  return s.side==="top"?"topCopper":s.side==="bottom"?"bottomCopper":"unclassified";
}
export function segmentRole(board:Pick<Board,"format"|"copperStack">,s:Pick<BoardSegment,"layer"|"side">,assignments:LayerAssignments={}):LayerRole {
  // The exact layer beats an item's face hint (XZZ mirrored placement is not a copper-stack ID).
  if(s.layer)return layerRole(board,s.layer,assignments);
  return s.side==="top"?"top":s.side==="bottom"?"bottom":"unknown";
}
/** Physical layer and source drawing face are independent. A mirrored XZZ
 * drawing can tell us which side to display without establishing depth. */
export function drawingFace(board:Pick<Board,"format"|"copperStack">,s:Pick<BoardSegment,"layer"|"side">,assignments:LayerAssignments={}):"top"|"bottom"|"inner"|"unknown"|"graphic"{
  const role=segmentRole(board,s,assignments);
  return role==="unknown"&&(s.side==="top"||s.side==="bottom")?s.side:role;
}
export function displayLayerKey(board:Pick<Board,"format"|"copperStack">,s:Pick<BoardSegment,"layer"|"side">,assignments:LayerAssignments={}):BoardLayer{
  if(segmentRole(board,s,assignments)==="unknown"&&(s.side==="top"||s.side==="bottom"))return `source:${s.layer??"Sin ID"}@${s.side}`;
  return segmentKey(s);
}
export function defaultLayerVisible(role:LayerRole,view:Side,key?:BoardLayer,face:LayerRole=role):boolean {
  if(role==="graphic"){
    if(key==="outline")return true;
    if(key==="topSilk")return view!=="bottom";
    if(key==="bottomSilk")return view!=="top";
    return false;
  }
  return view==="both"||face===view;
}
export function segmentLayerVisible(board:Pick<Board,"format"|"copperStack">,segment:Pick<BoardSegment,"layer"|"side">,state:BoardLayerState,view:Side,assignments:LayerAssignments={}):boolean {
  const key=displayLayerKey(board,segment,assignments),role=segmentRole(board,segment,assignments);
  return state[key]??defaultLayerVisible(role,view,key,drawingFace(board,segment,assignments));
}
export function selectionLayerVisible(board:Pick<Board,"format"|"copperStack">,segment:Pick<BoardSegment,"layer"|"side">,state:BoardLayerState,view:Side,assignments:LayerAssignments={}):boolean{
  const role=segmentRole(board,segment,assignments);if(role==="graphic")return false;
  return view==="both"||drawingFace(board,segment,assignments)===view||state[displayLayerKey(board,segment,assignments)]===true;
}
export function traceLayerLabel(board:Pick<Board,"format"|"copperStack">,s:Pick<BoardSegment,"layer"|"side">,assignments:LayerAssignments={}):string {
  const role=segmentRole(board,s,assignments);
  const raw=s.layer?(board.format==="XZZ"&&s.layer==="F.SilkS"?"ID 16":board.format==="XZZ"&&s.layer==="F.Cu"?"ID 1":s.layer.startsWith("XZZ.Cu.")?`ID ${s.layer.split(".").at(-1)}`:s.layer):"sin capa";
  return `${ROLE_LABEL[role]} · ${raw}`;
}
export type LayerRow={key:BoardLayer;source?:string;label:string;role:LayerRole;face:LayerRole;segments:number;zones:number;manual:boolean;assignable:boolean};
export function getLayerRows(board:Board,assignments:LayerAssignments={},view:Side="top"):LayerRow[] {
  const rows=new Map<BoardLayer,LayerRow>();
  const ensure=(layer?:string,side?:Side)=>{
    const key=displayLayerKey(board,{layer,side},assignments);
    let row=rows.get(key);
    if(!row){
      const role=segmentRole(board,{layer,side},assignments),face=drawingFace(board,{layer,side},assignments);
      const source=layer;
      const baseRole=layerRole(board,source,{});
      const label=board.format==="XZZ"&&layer==="F.SilkS"?"ID 16 · sin confirmar":board.format==="XZZ"&&layer==="F.Cu"?"ID 1 · TOP":layer?.startsWith("XZZ.Cu.")?`ID ${layer.split(".").at(-1)}`:layer??BOARD_LAYER_NAMES[key]??"Sin capa";
      row={key,source,label:(source&&board.layerAliases?.[source]?`${label} · ${board.layerAliases[source]}`:label)+(role==="unknown"&&face!=="unknown"?(face==="top"?" · ref. frontal":" · ref. trasera"):""),role,face,segments:0,zones:0,manual:Boolean(source&&Object.hasOwn(assignments,source)&&baseRole==="unknown"),assignable:Boolean(source&&baseRole==="unknown")};
      rows.set(key,row);
    }
    return row;
  };
  for(const s of board.segments)ensure(s.layer,s.side).segments++;
  for(const z of board.copperZones??[])ensure(z.layer).zones++;
  const seen=new Set([...rows.values()].map(r=>r.source));
  for(const layer of [...(board.availableLayers??[]),...(board.format!=="XZZ"?board.copperStack??[]:[])])if(layer&&!seen.has(layer)){ensure(layer);seen.add(layer);}
  // The recorded stack takes precedence over sorting by names. Unconfirmed IDs stay separate.
  const rank:Record<LayerRole,number>=view==="bottom"?{bottom:0,inner:1,top:2,unknown:3,graphic:4}:{top:0,inner:1,bottom:2,unknown:3,graphic:4};
  return [...rows.values()].sort((a,b)=>{
    if(rank[a.face]!==rank[b.face])return rank[a.face]-rank[b.face];
    const stack=board.format==="XZZ"?[]:board.copperStack??[];
    const ai=stack.indexOf(a.source??""),bi=stack.indexOf(b.source??"");
    if(ai>=0&&bi>=0&&ai!==bi)return view==="bottom"?bi-ai:ai-bi;
    return a.label.localeCompare(b.label,undefined,{numeric:true});
  });
}

/** The picked electrical network remains complete even when unrelated copper is filtered. */
export function selectedRouteVisible(board:Pick<Board,"format"|"copperStack">,segment:Pick<BoardSegment,"layer"|"side"|"net">,net:string|null|undefined,view:Side,_paired:boolean,assignments:LayerAssignments={},state:BoardLayerState={}):boolean {
  return Boolean(net&&segment.net===net&&selectionLayerVisible(board,segment,state,view,assignments));
}
