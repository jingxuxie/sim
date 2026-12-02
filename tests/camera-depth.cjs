// Serve the checkout and run: LAB_TEST_URL=http://localhost:8000/ node tests/camera-depth.cjs
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const base=process.env.LAB_TEST_URL||'http://localhost:8000/';

function measure(){
  const frame=lab.captureRGBD(),ideal=lab.captureRGBD({ideal:true});
  const {width:w,height:h,K,T_world_camera:T,depth_m:z,rgb}=frame;
  let valid=0,table=0,vertex=null,conflicts=0;
  for(let i=0;i<z.length;i++){
    const d=ideal.depth_m[i];
    if(!Number.isFinite(d)||d<0||d>20)throw Error('Invalid metric depth');
    const x=d*((i%w)-K[0][2])/K[0][0],y=d*(Math.floor(i/w)-K[1][2])/K[1][1];
    const inside=d>=.45&&d<=10&&Math.abs(y)<d*Math.tan(Math.PI/9)
        &&[.015,.070].every(dx=>Math.abs(x-dx)<d*Math.tan(32.5*Math.PI/180));
    if(z[i] !== (inside?d:0))conflicts++;
    if(!z[i])continue;
    // At the calibrated extrinsic pose, the table should be level at -1 mm.
    const position=row=>row[0]*x+row[1]*y+row[2]*d+row[3];
    if(Math.abs(position(T[2])+.001)<.0002)table++;
    if(!vertex)vertex={i,d,point:T.slice(0,3).map(position),color:Array.from(rgb.slice(i*3,i*3+3))};
    valid++;
  }
  return {w,h,K,valid,table,vertex,conflicts,view:frame.view,geometry:ideal.depth_m.some(d=>d>0),
          aligned:frame.time_s===ideal.time_s&&rgb.every((c,i)=>ideal.rgb[i]===c)};
}

async function main(){
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:[
    '--no-sandbox','--ignore-gpu-blocklist','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
   const p=await b.newPage({viewport:{width:1360,height:880}}),errors=[];
   p.on('pageerror',e=>errors.push(String(e)));
   p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
   // Test Live GPU lighting even on CI's software-only WebGL implementation.
   await p.addInitScript(()=>{
     const proto=WebGL2RenderingContext.prototype,get=proto.getExtension;
     proto.getExtension=function(k){return k==='WEBGL_debug_renderer_info'?null:get.call(this,k)};
   });
   async function save(mode){
     await p.selectOption('#camera-output',mode);
     assert(await p.evaluate(()=>lab.renderCurrentFrame()));
     const [download]=await Promise.all([p.waitForEvent('download'),p.click('#save-sensor')]);
     return fs.readFile(await download.path());
   }
   for(const task of ['stand.yam7-sharpa.afm.access','robot.nikon.camera','stand.bridge-rm75.bench.pick']){
     await p.goto(base+'?task='+task+'&view=overhead&output=depth',{waitUntil:'domcontentloaded'});
     await p.waitForFunction(t=>window.lab?.state?.task===t&&document.querySelector('#model-status').textContent==='3D view ready',task,{timeout:90000});
     assert.equal(await p.inputValue('#camera-output'),'depth');
     const views=await p.locator('#robot-camera option').evaluateAll(els=>els.map(e=>e.value).filter(v=>v&&!v.endsWith('mount')));
     for(const view of views){
       await p.selectOption('#robot-camera',view);
       const s=await p.evaluate(measure);
       assert(s.aligned&&s.geometry&&s.view===view&&s.w===960&&s.h===540);
       assert(s.conflicts<16,'IR mask must match ideal rays within boundary roundoff');
       assert(Math.abs(s.K[0][0]-694.304)<.01);
       console.log(task,view,s.valid,'returns;',s.table,'on worktop');
       if(view==='overhead')assert(s.table>1000);
       if(task.includes('afm')&&view==='overhead'){
         const npy=await save('depth'),ply=await save('cloud');
         assert.equal(npy.toString('ascii',1,6),'NUMPY');
         assert.equal(npy.readFloatLE(10+npy.readUInt16LE(8)+4*s.vertex.i),s.vertex.d);
         const offset=ply.indexOf('end_header\n')+11;
         assert.equal(ply.length-offset,15*s.valid);
         for(let k=0;k<3;k++)assert(Math.abs(ply.readFloatLE(offset+k*4)-s.vertex.point[k])<1e-6);
         assert.deepEqual(Array.from(ply.subarray(offset+12,offset+15)),s.vertex.color);
       }
     }
     await p.selectOption('#depth-range','ideal');
     assert.equal(new URL(p.url()).searchParams.get('range'),'ideal');
     await p.selectOption('#robot-camera','overhead_mount');
     assert(await p.evaluate(()=>lab.renderCurrentFrame()));
     assert(!await p.locator('#camera-output').isVisible());
     assert(!new URL(p.url()).searchParams.has('output'));
   }
   assert.deepEqual(errors,[]);
 }finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
