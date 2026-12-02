// Reuse the instrument reset and grader. Only reset may write seeded poses.
export async function loadChallenges(sim,py,read,status){
  status('Preparing instrument tasks and optics…');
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
  const modules=new Set(['sim','tasks','session','robot_challenge','imaging','optics','survey',
    'nikon_tasks','nikon_handling','nikon_optics','bench_handling',sim.asset+'_tasks',
    ...(sim.meta.python_modules||[])]);
  await Promise.all([py.loadPackage(['numpy','scipy','pillow']),
    ...Array.from(modules,async name=>py.FS.writeFile(name+'.py',await read('./python/'+name+'.py?v=stand1')))]);
  py.runPython('from robot_challenge import start, grade\nfrom session import rpc');
  const start=py.globals.get('start'),grade=py.globals.get('grade'),rpc=py.globals.get('rpc');
  return {
    reset(spec,seed){
      resetting=true;
      try{sim.station=start(spec.workflow,seed);}
      finally{resetting=false;}
    },
    grade(state,event){
      snapshot=state;
      try{return JSON.parse(grade(event||''));}
      finally{snapshot=null;}
    },
    specimen(channel){return JSON.parse(rpc(JSON.stringify({op:'specimen',asset:sim.asset,channel})));}
  };
}
