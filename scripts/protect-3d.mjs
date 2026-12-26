import { createCipheriv, createDecipheriv, randomBytes, pbkdf2Sync } from "node:crypto";
import { readFile, readdir, writeFile, mkdtemp, rename, unlink, rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { resolve,join } from "node:path";
const dir=resolve("dist/models/xbox1914");
const iterations=600_000;
const checkText="XE PCB 3D · acceso autorizado · v1";
async function readSecret(prompt){
  if(!process.stdin.isTTY)throw new Error("Usa una terminal interactiva o define XE_3D_PASSWORD como secreto de compilación.");
  const output=new Writable({write(_chunk,_encoding,cb){cb();}});
  output.isTTY=true;
  const rl=createInterface({input:process.stdin,output,terminal:true});
  process.stdout.write(prompt);
  try{return await new Promise((resolve,reject)=>{rl.once("SIGINT",()=>reject(new Error("Configuración cancelada.")));rl.once("close",()=>reject(new Error("No se pudo leer la contraseña.")));rl.question("",resolve);});}
  finally{rl.close();process.stdout.write("\n");}
}
function encrypt(data,key,aad){
  const iv=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",key,iv);cipher.setAAD(Buffer.from(aad));
  const ciphertext=Buffer.concat([cipher.update(data),cipher.final(),cipher.getAuthTag()]);
  // Validate authenticated encryption before removing any public plaintext files.
  const decipher=createDecipheriv("aes-256-gcm",key,iv);
  decipher.setAAD(Buffer.from(aad));decipher.setAuthTag(ciphertext.subarray(-16));
  const result=Buffer.concat([decipher.update(ciphertext.subarray(0,-16)),decipher.final()]);
  if(!result.equals(data))throw new Error("Fallo de verificación de cifrado.");
  return {iv:iv.toString("base64"),ciphertext};
}
async function main(){
  const current=JSON.parse(await readFile(join(dir,"protection.json"),"utf8"));
  if(current.protected)throw new Error("Esta distribución ya está cifrada. Ejecuta npm run protect:3d para recompilar antes de cambiar la clave.");
  const names=(await readdir(dir)).filter(n=>/\.glb$|_(?:top|bottom)\.png$/i.test(n)).sort();
  if(names.filter(n=>n.endsWith(".glb")).length<3||names.filter(n=>n.endsWith(".png")).length<6)throw new Error("Faltan los modelos originales. Ejecuta primero npm run build.");
  let password=process.env.XE_3D_PASSWORD;
  if(password===undefined){
    if(process.argv.includes("--from-env"))throw new Error("Falta el secreto XE_3D_PASSWORD. No se publicará una distribución sin protección.");
    password=await readSecret("Nueva contraseña 3D (mínimo 12 caracteres): ");
    if(password!==await readSecret("Confirma la contraseña: "))throw new Error("Las contraseñas no coinciden.");
  }
  if(password.length<12||password.length>256)throw new Error("Usa una contraseña de 12 a 256 caracteres; recomendamos 16 o más, única y aleatoria.");
  const salt=randomBytes(16),key=pbkdf2Sync(password,salt,iterations,32,"sha256");
  password=undefined;
  const check=encrypt(Buffer.from(checkText),key,"xe-3d-key-check");
  const manifest={version:1,protected:true,kdf:{name:"PBKDF2-SHA256",salt:salt.toString("base64"),iterations},check:{iv:check.iv,ciphertext:check.ciphertext.toString("base64")},assets:{}};
  const stage=await mkdtemp(resolve(".xe3d-stage-"));
  try{
    for(const name of names){
      const data=await readFile(join(dir,name)),encrypted=encrypt(data,key,name);
      const filename=name+".xe3d";
      await writeFile(join(stage,filename),encrypted.ciphertext);
      manifest.assets[name]={file:filename,iv:encrypted.iv};
      console.log("Protegido:",name);
    }
    for(const {file} of Object.values(manifest.assets))await rename(join(stage,file),join(dir,file));
    for(const name of names)await unlink(join(dir,name));
    await writeFile(join(dir,"protection.json"),JSON.stringify(manifest,null,2)+"\n");
    console.log("Distribución 3D cifrada. Publica únicamente dist/; conserva el código fuente y los modelos originales en privado.");
  }finally{key.fill(0);await rm(stage,{recursive:true,force:true});}
}
main().catch(e=>{console.error("No se completó la protección:",e.message,"No publiques dist/ hasta corregir el error.");process.exitCode=1;});
