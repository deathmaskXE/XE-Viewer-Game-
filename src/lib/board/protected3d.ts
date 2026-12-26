export type AssetHandle={url:string;release:()=>void};
export type AssetResolver=(name:string,signal?:AbortSignal)=>Promise<AssetHandle>;
type EncryptedAsset={file:string;iv:string};
export type ProtectionManifest={version:1;protected:false}|{
  version:1;protected:true;
  kdf:{name:"PBKDF2-SHA256";salt:string;iterations:number};
  check:{iv:string;ciphertext:string};
  assets:Record<string,EncryptedAsset>;
};
const ROOT=import.meta.env.BASE_URL+"models/xbox1914/";
const enc=new TextEncoder();
const decode=(base64:string)=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
const decrypt=(key:CryptoKey,iv:string,data:BufferSource,aad:string)=>crypto.subtle.decrypt({name:"AES-GCM",iv:decode(iv),additionalData:enc.encode(aad),tagLength:128},key,data);
export const plainAsset:AssetResolver=async name=>({url:ROOT+name,release:()=>{}});
export async function readProtection(signal:AbortSignal):Promise<ProtectionManifest>{
  const response=await fetch(ROOT+"protection.json",{signal,cache:"no-store"});
  if(!response.ok)throw new Error("No se pudo verificar la configuración de acceso 3D.");
  const m:ProtectionManifest=await response.json();
  if(m.version!==1||typeof m.protected!=="boolean")throw new Error("Configuración de acceso 3D no válida.");
  if(m.protected){
    if(m.kdf?.name!=="PBKDF2-SHA256"||decode(m.kdf.salt).length!==16||!Number.isSafeInteger(m.kdf.iterations)||m.kdf.iterations<600_000||m.kdf.iterations>5_000_000||decode(m.check.iv).length!==12||decode(m.check.ciphertext).length<17||!m.assets||Object.keys(m.assets).length<9)throw new Error("Configuración de cifrado 3D no válida.");
    for(const [name,asset] of Object.entries(m.assets))if(!/^[\w.-]+$/.test(name)||asset.file!==name+".xe3d"||decode(asset.iv).length!==12)throw new Error("Archivo cifrado no válido.");
  }
  return m;
}
export async function unlock3D(m:Extract<ProtectionManifest,{protected:true}>,password:string):Promise<AssetResolver>{
  if(!globalThis.crypto?.subtle)throw new Error("El acceso cifrado necesita HTTPS o localhost.");
  if(password.length>256)throw new Error("Contraseña no válida.");
  const material=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]);
  const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt:decode(m.kdf.salt),iterations:m.kdf.iterations,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["decrypt"]);
  try{
    const verified=await decrypt(key,m.check.iv,decode(m.check.ciphertext),"xe-3d-key-check");
    if(new TextDecoder().decode(verified)!=="XE PCB 3D · acceso autorizado · v1")throw Error("Clave no válida");
  }catch{throw new Error("Contraseña incorrecta o archivos dañados.");}
  return async(name,signal)=>{
    const asset=m.assets[name];
    if(!asset)throw new Error("El archivo 3D solicitado no forma parte de la distribución cifrada.");
    const response=await fetch(ROOT+asset.file,{signal,cache:"no-store"});
    if(!response.ok)throw new Error("No se pudo cargar el archivo 3D cifrado.");
    const clear=await decrypt(key,asset.iv,await response.arrayBuffer(),name);
    if(signal?.aborted)throw new DOMException("Carga cancelada","AbortError");
    const blob=new Blob([clear],{type:name.endsWith(".png")?"image/png":"model/gltf-binary"});
    const url=URL.createObjectURL(blob);
    return {url,release:()=>URL.revokeObjectURL(url)};
  };
}
