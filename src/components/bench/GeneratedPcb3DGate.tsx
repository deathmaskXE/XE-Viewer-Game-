import {useRef,useState} from "react";
import {LockKeyhole,ArrowLeft,FolderOpen} from "lucide-react";
import {Button} from "@/components/ui/button";
import GeneratedPcb3D,{type Props} from "./GeneratedPcb3D";
import {XE_3D_ACCESS_PASSWORD} from "@/lib/board/access3d";
import type {Board} from "@/lib/board/types";

type GateProps=Omit<Props,"board"|"onOpenBoard"|"onLock">&{
  board:Board|null;projectId:string|null;onOpenBoard:(file:File)=>Promise<void>;importing:boolean;notice:string
};
export default function GeneratedPcb3DGate(props:GateProps){
  const [unlocked,setUnlocked]=useState(false),[password,setPassword]=useState(""),[error,setError]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const lock=()=>{setUnlocked(false);setPassword("");setError("");};
  if(unlocked)return <section className="flex min-h-0 flex-1 flex-col">
    <input ref={picker} type="file" className="sr-only" aria-label="Abrir PCB para convertir" accept=".glb,.sqlite3,.kicad_mod,.kicad_pcb,.bin,.brd,.bvr,.bdv,.fz,.cad,.asc,.pcb,.gencad,.gcd,.csv,.txt,.json" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void props.onOpenBoard(f);}}/>
    {props.board?<><GeneratedPcb3D key={props.projectId??props.board.name} {...props} board={props.board} onOpenBoard={()=>picker.current?.click()} onLock={lock}/>{props.importing||props.notice&&!/^Abierto:/.test(props.notice)?<p role="status" className="border-t border-border px-3 py-1 text-xs text-muted">{props.importing?"Abriendo archivo…":props.notice}</p>:null}</>:<div className="flex flex-1 items-center justify-center p-5">
      <div className="w-full max-w-md rounded-xl border border-border bg-bg-elevated p-6">
        <h2 className="text-lg font-semibold">Convertir PCB a 3D</h2>
        <p className="mt-2 text-sm text-muted">Abre un boardview, archivo KiCad PCB o GLB de XE con sus redes para generar el modelo interactivo.</p>
        <Button className="mt-4 w-full" variant="primary" disabled={props.importing} onClick={()=>picker.current?.click()}><FolderOpen className="size-4"/>{props.importing?"Procesando…":"Abrir boardview"}</Button>
        {props.notice&&<p role="status" className="mt-2 text-sm text-muted">{props.notice}</p>}
        <Button className="mt-2 w-full" onClick={lock} variant="quiet"><LockKeyhole className="size-4"/>Bloquear 3D</Button>
      </div>
    </div>}
  </section>;
  return <section className="flex min-h-0 flex-1 items-center justify-center bg-bg p-6" aria-label="Acceso al generador PCB 3D">
    <div className="w-full max-w-md rounded-xl border border-border bg-bg-elevated p-6 shadow-xl">
      <Button variant="quiet" size="sm" onClick={()=>props.onReturn(props.initialNet,props.initialSelection)}><ArrowLeft className="size-4"/>Boardview 2D</Button>
      <LockKeyhole className="mt-4 mb-3 size-7 text-cyan-300"/>
      <h2 className="text-lg font-semibold">Convertir PCB a 3D</h2>
      <p className="mt-3 text-sm leading-relaxed text-fg">Solo los usuarios con el pack comprado pueden acceder al generador y visor PCB 3D.</p>
      <form className="mt-4 space-y-3" onSubmit={e=>{e.preventDefault();if(password===XE_3D_ACCESS_PASSWORD){setUnlocked(true);setPassword("");setError("");}else setError("Contraseña incorrecta.");}}>
        <label htmlFor="generated-password" className="block text-sm text-muted">Contraseña de acceso</label>
        <input id="generated-password" type="password" autoFocus autoComplete="off" required value={password} onChange={e=>{setPassword(e.target.value);setError("");}} className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-cyan-300"/>
        {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
        <Button className="w-full" variant="primary" type="submit" disabled={!password}>Entrar a Convertir a 3D</Button>
      </form>
    </div>
  </section>;
}
