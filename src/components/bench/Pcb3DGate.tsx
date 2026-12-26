import { useEffect,useRef,useState } from "react";
import { LockKeyhole } from "lucide-react";
import Pcb3D,{type Pcb1914} from "./Pcb3D";
import { Button } from "@/components/ui/button";
import { plainAsset,readProtection,unlock3D,type AssetResolver,type ProtectionManifest } from "@/lib/board/protected3d";

export default function Pcb3DGate({onBoard}:{onBoard:(entry:Pcb1914,reference:string,net:string)=>Promise<void>}){
  const [manifest,setManifest]=useState<ProtectionManifest|null>(null);
  const [resolver,setResolver]=useState<AssetResolver|null>(null);
  const [password,setPassword]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const active=useRef(true);
  useEffect(()=>{
    active.current=true;
    const controller=new AbortController();
    readProtection(controller.signal).then(m=>{if(!controller.signal.aborted)setManifest(m);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"No se pudo comprobar el acceso 3D.");});
    return ()=>{active.current=false;controller.abort();};
  },[]);
  if(manifest?.protected===false)return <Pcb3D onBoard={onBoard} resolveAsset={plainAsset}/>;
  if(resolver)return <Pcb3D onBoard={onBoard} resolveAsset={resolver} onLock={()=>{setResolver(null);setPassword("");setError("");}}/>;
  return <section className="flex min-h-0 flex-1 items-center justify-center bg-bg p-6" aria-label="Acceso XE PCB 3D">
    <div className="w-full max-w-sm rounded-xl border border-border bg-bg-elevated p-6 shadow-xl">
      <LockKeyhole className="mb-3 size-7 text-cyan-300"/>
      <h2 className="text-lg font-semibold">Acceso XE PCB 3D</h2>
      {!manifest?<p className="mt-2 text-sm text-muted" role="status">{error||"Verificando configuración de acceso…"}</p>:
        <form className="mt-3 space-y-3" onSubmit={async e=>{
          e.preventDefault();if(busy||!password||!manifest.protected)return;
          setBusy(true);setError("");
          try{const access=await unlock3D(manifest,password);if(active.current){setResolver(()=>access);setPassword("");}}
          catch(err){if(active.current)setError(err instanceof Error?err.message:"No se pudo desbloquear el visor.");}
          finally{if(active.current)setBusy(false);}
        }}>
          <label htmlFor="xe3d-password" className="block text-sm text-muted">Contraseña de acceso</label>
          <input id="xe3d-password" type="password" autoComplete="current-password" maxLength={256} required disabled={busy} value={password} onChange={e=>setPassword(e.target.value)} className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-cyan-300"/>
          {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
          <Button className="w-full" variant="primary" type="submit" disabled={busy||!password}>{busy?"Desbloqueando…":"Entrar a XE PCB 3D"}</Button>
          <p className="text-xs text-muted">Los archivos 3D se descifran en este dispositivo. La contraseña no se envía al servidor.</p>
        </form>}
    </div>
  </section>;
}
