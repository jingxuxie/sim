// LAB_TEST_URL=http://localhost:8000/ node tests/live-metal.cjs
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');

async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
  args:['--no-sandbox','--no-proxy-server',...JSON.parse(process.env.CHROMIUM_GPU_ARGS||
   '["--use-angle=swiftshader","--enable-unsafe-swiftshader"]')]});
 try{
  const page=await browser.newPage({viewport:{width:1360,height:890}});
  // Exercise the live GPU reflection path even on software-only CI hosts.
  await page.addInitScript(()=>{
   const proto=WebGL2RenderingContext.prototype,get=proto.getExtension;
   proto.getExtension=function(name){
     return name==='WEBGL_debug_renderer_info'?null:get.call(this,name);
   };
  });
  await page.goto(process.env.LAB_TEST_URL||'http://localhost:8000/');
  await page.waitForFunction(()=>window.viewerReady);
  const failures=[];
  for(const asset of ['bonder','transfer']){
   await page.click('[data-asset="'+asset+'"]');
   await page.waitForFunction(()=>document.querySelector('#model-status').textContent==='3D view ready'&&lab.state,null,{timeout:90000});
   assert.equal(await page.inputValue('#render-quality'),'fast');
   assert.equal(await page.evaluate(()=>lab.rendering.software),false);
   assert(await page.evaluate(()=>lab.renderCurrentFrame()));
   // Median sRGB luma on two exposed patches of brushed metal and the
   // black camera or microscope casing. Ignore screw heads and tapped holes.
   const frame=await page.locator('#canvas canvas').screenshot();
   const [left,right,black]=await page.evaluate(async({png,asset})=>{
    const image=new Image();image.src='data:image/png;base64,'+png;
    await image.decode();
    const {width,height}=image;
    const ctx=new OffscreenCanvas(width,height).getContext('2d');
    ctx.drawImage(image,0,0);
    // Offsets from the optical centre in an 810 px high landscape view.
    const patches=asset==='bonder'?[[-117,101],[-2,161],[8,-125]]:
      [[-108,177],[51,240],[-98,-45]];
    return patches.map(([dx,dy])=>{
     const x=Math.round(width/2+dx*height/810),y=Math.round(height/2+dy*height/810);
     const {data}=ctx.getImageData(x-5,y-5,11,11),values=[];
     for(let i=0;i<data.length;i+=4)
       values.push(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2]);
     return Math.round(values.sort((a,b)=>a-b)[60]);
    });
   },{png:frame.toString('base64'),asset});
   console.log(asset,{left,right,black});
   if(black>72||[left,right].some(v=>v<60||v>230||v-black<30))failures.push(asset);
   await page.click('#back');
  }
  assert.deepEqual(failures,[],'Brushed silver must stay distinct from dark paint without clipping');
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
