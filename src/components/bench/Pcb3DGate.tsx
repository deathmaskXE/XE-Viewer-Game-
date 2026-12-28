import type {SurfaceSelection} from "@/lib/board/route3d";
import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import Pcb3D,{type Pcb1914} from "./Pcb3D";
import { Button } from "@/components/ui/button";
import {XE_3D_ACCESS_PASSWORD} from "@/lib/board/access3d";
import { plainAsset } from "@/lib/board/protected3d";

export default function Pcb3DGate({onBoard,onGeneratedGlb}:{onGeneratedGlb?:(file:File)=>Promise<boolean>;onBoard:(entry:Pcb1914,reference:string,net:string,selection?:SurfaceSelection|null)=>Promise<void>}){
  const [unlocked,setUnlocked]=useState(false);
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  if(unlocked)return <Pcb3D onBoard={onBoard} onGeneratedGlb={onGeneratedGlb} resolveAsset={plainAsset} onLock={()=>{setUnlocked(false);setPassword("");setError("");}}/>;
  return <section className="flex min-h-0 flex-1 items-center justify-center bg-bg p-6" aria-label="Acceso XE PCB 3D">
    <div className="w-full max-w-md rounded-xl border border-border bg-bg-elevated p-6 shadow-xl">
      <LockKeyhole className="mb-3 size-7 text-cyan-300"/>
      <h2 className="text-lg font-semibold">Acceso XE PCB 3D</h2>
      <p className="mt-3 text-sm leading-relaxed text-fg">Solo los usuarios con el pack comprado pueden acceder al visor 3D del control Xbox Series 1914.</p>
      <form className="mt-4 space-y-3" onSubmit={e=>{
        e.preventDefault();
        if(password===XE_3D_ACCESS_PASSWORD){setUnlocked(true);setPassword("");setError("");}
        else setError("Contraseña incorrecta.");
      }}>
        <label htmlFor="xe3d-password" className="block text-sm text-muted">Contraseña de acceso</label>
        <input id="xe3d-password" type="password" autoFocus autoComplete="off" required value={password} onChange={e=>{setPassword(e.target.value);setError("");}} className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-cyan-300"/>
        {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
        <Button className="w-full" variant="primary" type="submit" disabled={!password}>Entrar a XE PCB 3D</Button>
      </form>
    </div>
  </section>;
}
