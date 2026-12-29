import {Button} from "@/components/ui/button";
import {useMemo} from "react";
import type {Board} from "@/lib/board/types";
import {pointLabel,networkSummary,type CopperPoint,type PointRoute} from "@/lib/board/diagnostic-route";
export function DiagnosticControls({clean,onClean,highlight,onHighlight,flow,onFlow,pathMode,onPathMode}:{clean:boolean;onClean:()=>void;highlight:boolean;onHighlight:()=>void;flow:boolean;onFlow:()=>void;pathMode:boolean;onPathMode:()=>void}){
 return <div className="flex flex-wrap gap-1"><Button size="sm" variant={clean?"primary":"quiet"} aria-pressed={clean} onClick={onClean}>Modo técnico {clean?"activo":""}</Button><Button size="sm" variant={highlight&&!clean?"primary":"quiet"} aria-pressed={highlight&&!clean} disabled={clean} onClick={onHighlight}>Red iluminada</Button><Button size="sm" variant={flow&&!clean?"primary":"quiet"} aria-pressed={flow&&!clean} disabled={clean} onClick={onFlow}>Flujo verde</Button><Button size="sm" variant={pathMode?"primary":"quiet"} aria-pressed={pathMode} disabled={clean} onClick={onPathMode}>Punto a punto</Button></div>
}
export function PointRouteStatus({board,enabled,origin,dest,route,onClear}:{board:Board;enabled:boolean;origin:CopperPoint|null;dest:CopperPoint|null;route:PointRoute|null;onClear:()=>void}){
 if(!enabled)return null;
 return <div className="flex flex-wrap items-center gap-2 border-b border-border bg-bg-elevated px-3 py-1 text-xs"><span className="font-semibold">XE Point-to-Point</span><span>{!origin?"Toca el punto de origen.":!dest?`${pointLabel(board,origin)} → Toca el destino.`:`${pointLabel(board,origin)} → ${pointLabel(board,dest)}`}</span>{route&&<span role="status" className="text-muted">{route.status==="ok"?`${route.segments.length} tramos registrados · ${route.lengthMm.toFixed(2)} mm`:route.status==="different"?"Los puntos pertenecen a redes distintas.":route.status==="disconnected"?"No hay trayecto geométrico documentado entre ambos.":"No hay geometría de conexión suficiente."}</span>}<Button size="sm" variant="quiet" onClick={onClear}>Reiniciar ruta</Button></div>
}
export function SmartNetInspector({board,net,onPin}:{board:Board;net:string;onPin:(index:number)=>void}){
 const summary=useMemo(()=>networkSummary(board,net),[board,net]);
 if(!net)return null;
 return <div className="rounded border border-border p-2 text-xs"><p className="font-semibold">XE Smart Inspector</p><p className="mt-1 break-all font-mono">{net}</p><p className="mt-1 text-muted">{summary.components.length} componentes · {summary.pins.length} pines · {summary.traces} pistas · {summary.vias} vías · {summary.zones} zonas</p><div className="mt-1 max-h-40 overflow-auto">{summary.pins.map(({p,index,reference})=><button key={index} className="flex w-full gap-2 rounded px-1 py-1 text-left hover:bg-bg-subtle" onClick={()=>onPin(index)}><span className="font-medium">{reference}</span><span className="text-muted">Pin {p.name||"—"} · {p.side==="bottom"?"trasera":p.side==="top"?"frontal":"ambas"}</span></button>)}</div></div>
}
