// Record a seed-11 guided replay from the running lab (Chromium + FFmpeg).
// Example: LAB_TEST_URL=http://localhost:8000/ node scripts/record_optics.cjs mt.kit-build
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');

async function record(id){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
   args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'optics-video-'));
 console.log(id,dir);
 try{
  const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1.5});
  // Let the actual player run and score every step. Pace ONLY its
  // simulation clock, so a slow renderer never drops a moving pose.
  await page.addInitScript(()=>{
    const send=Worker.prototype.postMessage;
    Worker.prototype.postMessage=function(msg,...rest){
      if(!msg.dt)return send.call(this,msg,...rest);
      window.tick=dt=>{window.tick=null;send.call(this,{...msg,dt},...rest);};
    };
  });
  await page.goto((process.env.LAB_TEST_URL||'http://localhost:8000/')+'optics/?task='+id+'&seed=11');
  await page.waitForFunction(()=>window.spectroscopy?.benchmark?.report,null,{timeout:60000});
  const {title,goal,demo}=await page.evaluate(()=>{
    const s=window.spectroscopy,t=s.benchmark.task,$=id=>document.getElementById(id);
    const h=document.createElement('header');
    document.querySelector('header').hidden=true;
    document.body.prepend(h);
    h.innerHTML='<b>Quantum Lab</b><strong></strong><span></span>';
    h.querySelector('strong').textContent=t.title;
    h.querySelector('span').textContent=$('heading').textContent+'   ·   Seed 11';
    document.querySelector('aside').append($('checks'),$('feedback'));
    $('cue').textContent=t.goal;$('run-mode').textContent='Guided demo';$('cue-part').textContent=t.id;
    s.view.frame('overview');
    return {title:t.title,goal:t.goal,demo:t.demo};
  });
  // Keep the original 3D view, captions, checks and readouts on screen.
  await page.addStyleTag({content:`
    #tools,#layers,#switched,aside>.panel,.playbar,#zoom-peak{display:none!important}
    header{justify-content:start;gap:24px} header b{color:#97e6d6;font-size:19px}
    header strong{font-size:22px;font-weight:560}
    header span{margin-left:auto;font-size:16px;white-space:pre;color:#bfd7d3}
    main{grid-template-columns:1fr 360px}
    aside{display:flex;flex-direction:column;padding:12px;overflow:hidden;background:#f5f7f6}
    #checks{margin:0;background:white}
    #checks li{font-size:14px;padding:6px 8px 6px 30px}
    #checks li small:not(:empty){margin-left:8px;display:inline-block;font-size:13px;font-weight:600}
    #checks li.pass small{color:#166859}
    #feedback{margin-top:auto;flex:none} #detector{appearance:none;font-size:16px!important}
    #output{font-size:15px}
    #challenge{min-height:122px;padding:13px 18px;position:relative}
    #challenge:after{content:'';position:absolute;bottom:0;left:0;height:4px;background:#86dfcb;width:var(--percent)}
    #challenge #rubric,#cue-value,.cue{font-size:16px} .cue div{gap:9px}
    .cue p{font-size:20px;line-height:1.32;margin:6px 0 0}
    #challenge:not([style]) .cue p{font-size:17px}
  `});
  const frames=[];
  async function shot(seconds){
    await page.waitForFunction(()=>!spectroscopy.view.pending);
    const file=frames.length+'.jpg';
    await page.screenshot({path:path.join(dir,file),type:'jpeg',quality:96});
    frames.push({file,seconds});
  }
  await shot(Math.max(5,goal.length/24));
  for(const [i,step] of demo.entries()){
    const first=frames.length;
    await page.evaluate(()=>{
      window.before=spectroscopy.benchmark.report;
      document.querySelector('#next-step').click();
    });
    await page.waitForFunction(()=>spectroscopy.benchmark.report!==before);
    await page.evaluate(p=>document.querySelector('#challenge').style.setProperty('--percent',p+'%'),100*(i+1)/demo.length);
    const dt=step.drive&&Math.abs(step.drive.delta)<120 ? .025 : .064;
    while(await page.evaluate(()=>spectroscopy.state.moving)){
      await page.waitForFunction(()=>!!window.tick);
      await shot(frames.length===first ? .44 : .08);
      await page.evaluate(dt=>{window.before=spectroscopy.state;window.tick(dt);},dt);
      await page.waitForFunction(()=>spectroscopy.state!==before);
      assert(frames.length-first<160,'Motion did not settle');
    }
    const elapsed=frames.slice(first).reduce((total,f)=>total+f.seconds,0);
    await shot(Math.max(1.05,Math.max(2.10,step.say.length/20)-elapsed));
    console.log(i+1,first,frames.length-1,step.say);
  }
  const report=await page.evaluate(()=>spectroscopy.benchmark.report);
  assert.equal(report.status,'success');
  await page.evaluate(()=>{
    const s=spectroscopy;
    s.view.frame(s.spec.id==='montana'?'kit_iris':'board');
  });
  await shot(4.5);
  console.log(report.status,report.checks.map(c=>c.read));
  fs.writeFileSync(path.join(dir,'frames.txt'),frames.map(f=>'file '+f.file+'\nduration '+f.seconds.toFixed(3)).join('\n')+'\nfile '+frames.at(-1).file);
  const output=path.join(__dirname,'../optics/tasks/video');
  fs.mkdirSync(output,{recursive:true});
  execFileSync(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-y','-f','concat','-i',path.join(dir,'frames.txt'),
    '-vf','scale=1280:720:flags=lanczos:out_range=tv:out_color_matrix=bt709,fps=25,format=yuv420p',
    '-c:v','libx264','-crf','17','-threads','8','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',
    '-movflags','+faststart','-metadata','title='+title+' · '+id+' · seed 11',path.join(output,id+'.mp4')]);
 }finally{
  await browser.close();
  if(!process.env.KEEP_FRAMES)fs.rmSync(dir,{recursive:true,force:true});
 }
}
record(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1});
