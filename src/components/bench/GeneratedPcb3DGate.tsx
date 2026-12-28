import {useState} from "react";
import {LockKeyhole,ArrowLeft} from "lucide-react";
import {Button} from "@/components/ui/button";
import GeneratedPcb3D,{type Props} from "./GeneratedPcb3D";
export default function GeneratedPcb3DGate(props:Props){
  const [unlocked,setUnlocked]=useState(false),[password,setPassword]=useState(""),[error,setError]=useState("");
  if(unlocked)return <GeneratedPcb3D {...props}/>;
  return <section className="flex min-h-0 flex-1 items-center justify-center bg-bg p-6" aria-label="Acceso al generador PCB 3D">
    <div className="w-full max-w-md rounded-xl border border-border bg-bg-elevated p-6 shadow-xl">
      <Button variant="quiet" size="sm" onClick={()=>props.onReturn(props.initialNet,props.initialSelection)}><ArrowLeft className="size-4"/>Boardview 2D</Button>
      <LockKeyhole className="mt-4 mb-3 size-7 text-cyan-300"/>
      <h2 className="text-lg font-semibold">Generar PCB 3D</h2>
      <p className="mt-3 text-sm leading-relaxed text-fg">Solo los usuarios con el pack comprado pueden acceder al generador y visor PCB 3D.</p>
      <form className="mt-4 space-y-3" onSubmit={e=>{e.preventDefault();if(password==="xe2027"){setUnlocked(true);setPassword("");setError("");}else setError("Contraseña incorrecta.");}}>
        <label htmlFor="generated-password" className="block text-sm text-muted">Contraseña de acceso</label>
        <input id="generated-password" type="password" autoFocus autoComplete="off" required value={password} onChange={e=>{setPassword(e.target.value);setError("");}} className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-cyan-300"/>
        {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
        <Button className="w-full" variant="primary" type="submit" disabled={!password}>Entrar y generar PCB 3D</Button>
      </form>
    </div>
  </section>;
}
