export type AssetHandle={url:string;release:()=>void};
export type AssetResolver=(name:string,signal?:AbortSignal)=>Promise<AssetHandle>;
const ROOT=import.meta.env.BASE_URL+"models/xbox1914/";
export const plainAsset:AssetResolver=async(name,signal)=>{
  if(signal?.aborted)throw new DOMException("Carga cancelada","AbortError");
  return {url:ROOT+name,release:()=>{}};
};

