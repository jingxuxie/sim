// Mirrors the native 1 kHz pad/process check. Nothing here sets a body pose.
export class Mechanism {
  constructor(s) {
    this.s=s; this.probe=s.asset==='probe'; this.dt=s.opt.timestep;
    this.die=s.geoms.chip_geom.id; this.bed=s.geoms[s.meta.sample_support].id;
    const ids=names=>names.map(n=>3*s.sites[n].id);
    this.pads=ids(this.probe?['left_pad','right_pad']:['bond_pad_1','bond_pad_2']);
    this.points=s.meta.allowed_chip_contacts.map(n=>s.geoms[n].id);
    this.tips=ids(this.probe?['left_tip','right_tip']:['bond_tip']);
    this.jaws=ids(['jaw_left_tip','jaw_right_tip']);
  }
  reset() {
    this.last=null; this.hold=0; this.above=false;
    Object.assign(this.s.extra,this.probe?{resistance_ohm:null,left_force_N:0,right_force_N:0}:
      {handle_force_N:0,wire_speed_mps:0,bond_count:0,wire_height_m:0,wire_anchors_m:[],wire_broken:false});
  }
  command() {}
  before_step() {}
  fail(reason,k=0) {
    this.s.sample_fault={reason,time:this.s.d.time,a:this.s.geomNames[this.points[k]],b:'chip_geom'};
  }
  after_step() {
    const s=this.s,d=s.d,e=s.extra;
    const loads=this.probe?[null,null]:[null];
    const contacts=d.contact,die=this.die;
    let bed=false;
    try{
      for(let i=0;i<contacts.size();i++){
        const c=contacts.get(i);
        try {
          if(c.dist>0||(die!==c.geom1&&die!==c.geom2))continue;
          const g=c.geom1===die?c.geom2:c.geom1;
          if(g===this.bed)bed=true;
          else if(this.points.includes(g)){
            s.mj.mj_contactForce(s.m,d,i,s.force);
            loads[this.points.indexOf(g)]=Math.max(0,s.force.GetView()[0]);
          }else if(this.probe&&s.geomNames[g].includes('_needle__Shank'))
            return this.fail('probe_shank_contact',Number(s.geomNames[g].startsWith('right')));
        } finally { c.delete(); }
      }
    } finally {contacts.delete();}
    const any=loads.some(z=>z!==null);
    if(this.probe){
      e.resistance_ohm=null;e.left_force_N=loads[0]||0;e.right_force_N=loads[1]||0;
      if(!any)return;
    }else{
      e.handle_force_N=(loads[0]||0)/8;
      if(!any&&(!bed||e.bond_count===2)&&e.bond_count!==1){
        this.last=null;this.hold=0;e.wire_speed_mps=0;return;
      }
    }
    const R=d.geom_xmat,r=9*die,org=d.geom_xpos,p=d.site_xpos;
    if(any&&(!bed||R[r+8]<.995||this.jaws.some(j=>
        Math.hypot(...[0,1,2].map(i=>p[j+i]-org[die*3+i]))<.012)))
      return this.fail('tool_contact_during_loading');
    const local=(i,v,j)=>{
      const x=p[i]-v[j],y=p[i+1]-v[j+1],z=p[i+2]-v[j+2];
      return [0,1,2].map(c=>x*R[r+c]+y*R[r+3+c]+z*R[r+6+c]);
    };
    const inside=(k,pad,tol)=>{
      const [x,y,z]=local(this.tips[k],p,this.pads[pad]);
      return Math.abs(x)<=tol&&Math.abs(y)<=tol&&z>-50e-6;
    };
    if(this.probe){
      for(let k=0;k<2;k++)if(loads[k]!==null&&!inside(k,k,75e-6))
        return this.fail('probe_outside_pad',k);
      if(loads.every(z=>z>=.0003))e.resistance_ohm=1000;
      return;
    }
    const n=e.bond_count,tip=local(this.tips[0],org,3*die);
    const delta=tip.map((v,i)=>this.last?(v-this.last[i])/this.dt:0);
    this.last=tip;
    e.wire_speed_mps=n===1?Math.hypot(...delta):0;
    if(n===1){
      e.wire_height_m=Math.max(tip[2]-.0005,e.wire_height_m);
      this.above=e.wire_height_m>=.00015;
      if(e.wire_speed_mps>.010){e.wire_broken=true;return this.fail('wire_broken');}
    }
    if(!any){this.hold=0;return;}
    if(Math.hypot(delta[0],delta[1])>.002)return this.fail('bond_skid');
    const ready=n===0||(n===1&&this.above);
    const pad=n===2||(n===1&&this.above)?1:0;
    if(!inside(0,pad,45e-6))return this.fail('wedge_outside_pad');
    if(e.handle_force_N>.2)return this.fail('bond_overload');
    this.hold=ready&&e.handle_force_N>=.1?this.hold+this.dt:0;
    if(this.hold>=.040){
      e.bond_count=n+1;
      e.wire_anchors_m=[...e.wire_anchors_m,[tip[0],tip[1],.000513]];
      this.hold=0;
    }
  }
}
