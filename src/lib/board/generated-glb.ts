import type {Board} from "./types.ts";
import type {LayerAssignments} from "./layers.ts";
import {parseBoard} from "./parse.ts";

// glTF extras are portable metadata, not executable code. XE saves the
// normalized source alongside geometry so reopening does not lose net IDs.
export type XeGlbSource={version:1;board:Board;assignments:LayerAssignments;unitsPerMm:number};
export async function readGeneratedGlb(bytes:ArrayBuffer):Promise<XeGlbSource|null>{
  if(bytes.byteLength<20)return null;
  const view=new DataView(bytes);
  if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2)return null;
  const n=view.getUint32(12,true);
  if(view.getUint32(8,true)!==bytes.byteLength||view.getUint32(16,true)!==0x4e4f534a||n>bytes.byteLength-20||n>100_000_000)throw Error("Archivo GLB inválido o metadatos demasiado grandes.");
  const json=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+n)));
  const source=Array.isArray(json.nodes)?json.nodes.find((node:any)=>node?.extras?.xeBoardview?.version===1)?.extras.xeBoardview:null;
  if(!source)return null;
  if(!source.board||!Array.isArray(source.board.parts)||!Array.isArray(source.board.pins)||!Array.isArray(source.board.segments)||!Array.isArray(source.board.nails)||typeof source.board.format!=="string"||typeof source.board.unitsPerMm!=="number"||!Number.isFinite(source.board.unitsPerMm)||source.board.unitsPerMm<=0)throw Error("El GLB no contiene datos de placa válidos.");
  const board=await parseBoard("XE-boardview.json",new TextEncoder().encode(JSON.stringify(source.board)));
  const assignments=Object.fromEntries(Object.entries(source.assignments??{}).filter(([,role])=>role==="top"||role==="bottom"||role==="inner")) as LayerAssignments;
  const unitsPerMm=typeof source.unitsPerMm==="number"&&Number.isFinite(source.unitsPerMm)&&source.unitsPerMm>0?source.unitsPerMm:board.unitsPerMm;
  return {version:1,board,assignments,unitsPerMm};
}
