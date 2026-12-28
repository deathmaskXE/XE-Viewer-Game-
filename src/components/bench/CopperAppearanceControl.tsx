import {Button} from "@/components/ui/button";
import {COPPER_APPEARANCES,type CopperAppearance} from "@/lib/board/layers";

export function CopperAppearanceControl({value,onChange}:{value:CopperAppearance;onChange:(style:CopperAppearance)=>void}){
  return <div role="group" aria-label="Apariencia de placa" className="inline-flex flex-wrap gap-0.5 rounded-panel border border-border p-0.5">
    {COPPER_APPEARANCES.map(([style,label])=><Button key={style} size="sm" variant={value===style?"primary":"quiet"} aria-pressed={value===style} onClick={()=>onChange(style)}>{label}</Button>)}
  </div>;
}
