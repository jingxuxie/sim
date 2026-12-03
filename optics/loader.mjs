export async function read(name,ext){
 const version=name==='montana'&&ext==='json'?5:3;
 const r=await fetch('./data/'+name+'.'+ext+'.gz?v=cryo'+version,{signal:AbortSignal.timeout(60000)});
 if(!r.ok)throw Error('Could not load '+name+' ('+r.status+')');
 const bytes=await r.arrayBuffer();
 if(new Uint8Array(bytes)[0]!==31)return new TextDecoder().decode(bytes);
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
