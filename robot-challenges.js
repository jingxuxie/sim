// Reuse the instrument reset and grader. Only reset may write seeded poses.
export async function loadChallenges(sim,py,read,status){
  const bench=sim.asset==='bench';
  status(bench?'Preparing the chip and tweezers…':'Preparing instrument tasks and optics…');
  let resetting=false, snapshot;
  globalThis.physics_bridge=(op,payload)=>{
    let out;
    if(op==='metadata')out=sim.metadata();
    else if(resetting&&(op==='snapshot'||op==='reset'))out=sim.snapshot();
    else if(resetting&&op==='applyReset')out=sim.applyReset(JSON.parse(payload));
    else if(op==='snapshot')out=sim.latest;
    else if(op==='step'&&snapshot&&!Object.keys(JSON.parse(payload).action).length)out=snapshot;
    else throw Error('Instrument controls are disabled on robot benches.');
    return JSON.stringify(out);
  };
  const modules=new Set(['sim','robot_challenge','nikon_handling','bench_handling',
    ...(bench?['bench_pick']:['tasks','session','imaging','optics','survey','nikon_tasks',
      'nikon_optics',sim.asset+'_tasks',...(sim.meta.python_modules||[])])]);
  await Promise.all([py.loadPackage(bench?['numpy']:['numpy','scipy','pillow']),
    ...Array.from(modules,async name=>py.FS.writeFile(name+'.py',await read('./python/'+name+'.py?v='+
      (name==='robot_challenge'?'force1':'bridge1'))))]);
  py.runPython('from robot_challenge import start, grade');
  const start=py.globals.get('start'),grade=py.globals.get('grade');
  const rpc=bench?null:py.runPython('from session import rpc\nrpc');
  return {
    reset(spec,seed){
      resetting=true;
      try{sim.station=start(spec.workflow,seed,!!spec.force_only);}
      finally{resetting=false;}
    },
    grade(state,event){
      snapshot=sim.tactile?{...state,force_grade:{peak_contact_N:sim.stats.peak_force_N,
        failure:sim.failure,incidents:sim.incidents}}:state;
      try{return JSON.parse(grade(event||''));}
      finally{snapshot=null;}
    },
    specimen(channel){
      if(!rpc)throw Error('No microscope on the open bench.');
      return JSON.parse(rpc(JSON.stringify({op:'specimen',asset:sim.asset,channel})));
    }
  };
}
