// Ideal simulated link loads and pad-local tactile readings. Reuse the
// solver's contact pass; no counterparty or world contact coordinates leave
// the monitor. Grading uses the episode peak, display the last command peak.
const digits=['thumb','index','middle','ring','pinky'];
const round=(n,places)=>+n.toFixed(places);

// Columns = flexion side, lateral, distal. Center = measured pad center.
// The axes come from the distal link, not the mesh's inertia eigenvectors.
function padAxes(xmat,p,r=p.axes){
  const i=p.body*9;
  for(let j=0;j<9;j+=3){
    if(p.sharpa){
      const s=p.side==='right'?-1:1;
      r[j]=s*xmat[i+j+1];r[j+1]=s*xmat[i+j+2];r[j+2]=xmat[i+j];
    }else{
      r[j]=xmat[i+j];r[j+1]=xmat[i+j+1];r[j+2]=xmat[i+j+2];
    }
  }
}

export class ForceMonitor {
  constructor(sim){
    this.sim=sim;
    const {m,bodies,geoms}=sim;
    const names=[],links=[];
    for(const {name,id} of Object.values(bodies))names[id]=name;
    this.link=sim.geomArm.map((arm,g)=>{
      if(!arm)return null;
      const side=arm.side,b=m.geom_bodyid[g],name=names[b],prefix=side+'_';
      if(!name.startsWith(prefix))throw Error('Expected a link on the '+side+' robot.');
      return links[b]??={side,name:name.slice(prefix.length),load:0};
    });
    this.readings={};this.peak_N={};this.pads=[];this.pad=[];this.active=[];
    for(const side of sim.sides){
      this.readings[side]={};
      const hand=sim.spec.robots?.[side]?.[1];
      if(hand!=='sharpa'&&hand!=='wuji')continue; // Link loads only on parallel grippers.
      for(const digit of digits){
        const g=geoms[side+'_pad_'+digit].id;
        if(this.link[g]?.side!==side||!sim.pad[g])throw Error('Expected an instrumented robot pad.');
        const p=this.pad[g]={side,digit,body:m.geom_bodyid[g],hand:bodies[side+'_hand'].id,
          sharpa:hand==='sharpa',load:0,axes:new Float64Array(9),values:new Float64Array(9)};
        this.pads.push(p);
      }
    }
    this.reset();
  }
  reset(){
    for(const side of this.sim.sides)this.peak_N[side]=0;
    this.beginMove();
  }
  beginMove(){
    this.beginStep();
    for(const side of this.sim.sides){
      const r=this.readings[side];r.peak_N=0;r.peak_part=null;
    }
    for(const p of this.pads)p.peak_N=0;
  }
  beginStep(){
    for(const side of this.sim.sides)this.readings[side].normal_N=0;
    for(const link of this.active)link.load=0;
    this.active.length=0;
    for(const p of this.pads)if(p.load){p.load=0;p.values.fill(0);}
  }
  contact(c,w){
    const n=w[0];
    if(!Number.isFinite(n))throw Error('Nonfinite robot force.');
    if(n<=0||c.dist>0)return;
    // MuJoCo's normal points from geom1 to geom2. Count a self-contact
    // on both links, but never add the forces on different fingers.
    for(const sign of [-1,1]){
      const g=sign===1?c.geom2:c.geom1,link=this.link[g];
      if(!link)continue;
      if(!link.load)this.active.push(link);
      link.load+=n;
      const p=this.pad[g];
      if(!p)continue;
      const {d}=this.sim;
      if(!p.load)padAxes(d.xmat,p);
      p.load+=n;
      const r=c.frame,pos=c.pos,base=d.geom_xpos,offset=sign*.5*c.dist;
      for(let j=0;j<3;j++){
        const shear=sign*(w[1]*r[3+j]+w[2]*r[6+j]);
        p.values[j]+=shear+sign*n*r[j];
        p.values[3+j]+=shear;
        // Project the contact midpoint back to the robot surface.
        p.values[6+j]+=n*(pos[j]-base[3*g+j]+offset*r[j]);
      }
    }
  }
  endStep(){
    for(const {load,name,side} of this.active){
      const r=this.readings[side];
      if(load>r.normal_N)r.normal_N=load;
      if(load>r.peak_N){r.peak_N=load;r.peak_part=name;}
      if(load>this.peak_N[side])this.peak_N[side]=load;
    }
    for(const p of this.pads)if(p.load>p.peak_N)p.peak_N=p.load;
  }
  observe(side){
    if(!this.sim.sides.includes(side))throw Error('Select a robot arm.');
    const pads={},mat=this.sim.d.xmat;
    for(const p of this.pads){
      if(p.side!==side||!p.peak_N)continue;
      const v=p.values,r=p.axes,h=9*p.hand;
      // Rotate the net force, net friction and weighted center into pad axes.
      const indices=[0,1,2];
      const vector=(k,f=1,places=3)=>indices.map(i=>
        round(f*(r[i]*v[k]+r[3+i]*v[k+1]+r[6+i]*v[k+2]),places));
      // Terminal FK may already be one tick ahead of the sampled load.
      const pose=new Float64Array(9);
      padAxes(mat,p,pose);
      const R_hand=indices.map(j=>indices.map(i=>
        round(mat[h+j]*pose[i]+mat[h+3+j]*pose[3+i]+mat[h+6+j]*pose[6+i],5)));
      pads[p.digit]={normal_N:p.load,peak_N:p.peak_N,force_N:vector(0),shear_N:vector(3),
        center_mm:p.load?vector(6,1000/p.load,2):null,R_hand};
    }
    return {...this.readings[side],pads};
  }
}
