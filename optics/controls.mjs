import {irisRadius,ndOD,wheelIndex,wheelSlots,gratingCenter} from './trace.mjs?v=7';

const plateNames={hwp:'Half-wave plate',qwp:'Quarter-wave plate',polarizer:'Linear polarizer'};
const decimals=x=>String(Number(x.toFixed(6)));
const cycle=(x,period)=>((x%period)+period)%period;
function add(parent,tag,label='',cls=''){
  const el=document.createElement(tag);el.className=cls;el.textContent=label;
  parent.append(el);return el;
}
function field(parent,title){
  const box=add(parent,'div','','control');
  const label=add(box,'label',title);
  return {label,box,row:add(box,'div','','row')};
}
function press(parent,title,act){
  const b=add(parent,'button',title);b.type='button';b.onclick=act;
  return b;
}
function mark(button,on){
  button.classList.toggle('picked',on);button.setAttribute('aria-pressed',String(on));
}
function menu(row,title,entries,change){
  const select=add(row,'select');select.setAttribute('aria-label',title);
  for(const [val,label] of entries)select.add(new Option(label,val));
  select.onchange=()=>change(select.value);
  return select;
}
function number(parent,title,min,max,step){
  const n=add(parent,'input');
  n.type='number';n.step=step;n.setAttribute('aria-label',title);
  if(min!=null)n.min=min;
  if(max!=null)n.max=max;
  n.onkeydown=e=>{if(e.key==='Enter')n.blur();};
  return n;
}
function rounded(n,v){
  if(document.activeElement!==n)n.value=decimals(v);
}
function checked(n,get,change){
  n.onchange=()=>{
    const v=n.valueAsNumber;
    if(!Number.isFinite(v)||n.validity.rangeUnderflow||n.validity.rangeOverflow){
      n.value=decimals(get());return;
    }
    change(v);
  };
}
function filterTitle(f){
  const {min,max,od}=f;
  const pass=min&&max?min+'–'+max+' nm':min?'≥ '+min+' nm':max?'≤ '+max+' nm':'';
  return [pass,od?'OD '+od:''].filter(Boolean).join(' · ')||'Clear';
}

// During travel toggle the intended stop, so another click reverses motion.
const drawerOpen=s=>(s.drawerTarget??s.q['drawer.pull'])>=169.9;
export function toggleDrawer(state,drawer,emit){
  emit({q:{'drawer.pull':drawerOpen(state)?0:drawer.pull}},false,true);
}

function kitControls(el,c,spec,initial,emit,frame,select){
  const kit=spec.components.find(c=>c.id==='drawer');
  const {stack,taps}=kit;
  const title=id=>spec.components.find(c=>c.id===id).title;
  const {box,row}=field(el,'Alignment iris kit');
  const drawer=press(row,'Open drawer',()=>{
    frame('drawer');
    toggleDrawer(state,kit,emit);
  });
  const dump=press(row,'Block excitation',()=>{
    emit({q:{'stop.flip':state.q['stop.flip']>45?0:90}});
  });
  const parts=menu(add(box,'div','','row'),'Kit part',stack.map(id=>[id,title(id)]),()=>{
    update(state);frame(parts.value);
  });
  const tapsRow=add(box,'div','','row');
  const tap=menu(tapsRow,'Table tap',taps.map(y=>[y,'Tap (825, '+y+') mm']),()=>{});
  tap.value=initial.assembly?.tap??300;
  const actions=add(box,'div','','row');
  function command(op,label){
    return press(actions,label,()=>{
      const part=parts.value;
      frame(op==='pick'||op==='return'?'drawer':part);
      emit({assembly:{op,part,tap:Number(tap.value)}});
    });
  }
  const pick=command('pick','Pick up'),place=command('place','Fit part');
  const remove=command('remove','Remove'),back=command('return','Return to drawer');
  const note=add(box,'small');
  const links=add(box,'div','','row');
  const controls=['kit_bolt','kit_holder','kit_iris'].map((id,i)=>
    [id,press(links,['Fork bolt','Post lock','Aperture'][i],()=>
      select(id,true,spec.joints.find(j=>j.comp===id&&j.socket)))]);
  let state=initial;
  parts.value=initial.assembly?.held|| (c.id==='drawer'?initial.assembly?.parked[0]||'kit_iris':c.id);
  function update(s){
    const a=s.assembly;
    if(!a)return;
    const old=state.assembly?.held;
    state=s;
    if(a.held)parts.value=a.held;
    else if(old){
      const placed=a.mounted.includes(old);
      parts.value=(placed?a.parked[0]:a.mounted.at(-1))||old;
    }
    const k=parts.value,inDrawer=a.parked.includes(k),mounted=a.mounted.includes(k),held=a.held===k;
    const closed=s.q['drawer.pull']<169.9,blocked=s.q['stop.flip']<45;
    drawer.textContent=drawerOpen(s)?'Close drawer':'Open drawer';
    dump.textContent=blocked?'Unblock excitation':'Block excitation';
    drawer.disabled=!!a.moving;dump.disabled=!!a.moving;
    tap.disabled=a.tap!=null;
    if(a.tap!=null)tap.value=a.tap;
    tapsRow.hidden=k!=='kit_holder';parts.disabled=!!(a.moving||a.held);
    pick.hidden=!inDrawer;place.hidden=back.hidden=!held;remove.hidden=!mounted;
    const busy=!!s.driver||!!a.moving||s.drawerTarget!=null;
    pick.disabled=back.disabled=closed||busy;
    place.disabled=remove.disabled=busy;
    note.textContent=a.moving?'Moving '+title(a.moving)+'.':
      s.driver?'Park the driver before moving a part.':
      held?'Held above the bench.':mounted?'Fitted to the mount.':
      closed?'Open the drawer fully to reach this part.':'Stored in the drawer.';
    for(const [id,b] of controls)b.hidden=!a.mounted.includes(id);
  }
  return update;
}

// emit requests a change; update displays actual joint positions returned by
// the worker. A post cannot change height until its screw has been loosened.
export function makeControls(el,c,spec,state,emit,{socket,frame,select,benchmark}){
  el.replaceChildren();
  const refresh=[];
  if(c.kind==='drawer'||c.kind==='kit_part')
    refresh.push(kitControls(el,c,spec,state,emit,frame,select));
  const sites=spec.sites.filter(s=>s.comp===c.id);
  const joints=spec.joints.filter(j=>j.comp===c.id&&!j.hidden);
  const settings=s=>({...c,...s,...state.settings?.[s.id]});
  const set=(s,kv)=>emit({settings:{[s.id]:kv}});
  const turn=(id,v)=>emit({q:{[id]:v}});
  const fixed=id=>benchmark?.task.knobs&&!benchmark.task.knobs.includes(id);
  function lockSetting(node,site,key){
    if(benchmark&&!benchmark.allow[site]?.includes(key)){
      node.disabled=true;node.title='Fixed for this task';
    }
  }
  function numeric(parent,title,s,key,def,min,max,step,scale=1){
    const row=add(parent,'div','','row');
    const l=add(row,'label',title);l.style.flex='1';
    const n=number(row,title,min,max,step);
    n.id=s.id+'-'+key;l.htmlFor=n.id;n.dataset.setting=n.id;
    lockSetting(n,s.id,key);
    const value=()=>scale*(settings(s)[key]??def);
    checked(n,value,v=>set(s,{[key]:v/scale}));
    refresh.push(()=>rounded(n,value()));
  }
  function chooser(s,title,key,entries){
    const {row}=field(el,title);
    const list=menu(row,title,entries,v=>set(s,{[key]:v}));
    lockSetting(list,s.id,key);
    refresh.push(()=>list.value=settings(s)[key]??s.kind);
  }

  for(const s of sites){
    if(s.kind in plateNames)chooser(s,'Installed optic','plate',Object.entries(plateNames));
    if(s.kind==='chopper'){
      const {row,box}=field(el,'Chopper exposure');
      const mode=menu(row,'Chopper exposure',[
        ['phase','Stationary · set phase'],['average','Spinning · exposure average']
      ],v=>set(s,{average:v==='average'}));
      lockSetting(mode,s.id,'average');
      const note=add(box,'small','50% open over a full cycle. The view shows a single phase.');
      refresh.push(()=>{
        const average=settings(s).average;
        mode.value=average?'average':'phase';note.hidden=!average;
      });
    }
    if(s.kind==='source'||s.opo){
      const white=s.polarization===null;
      const tunable=s.name==='red'||['tisa','msquared'].includes(c.variant)||s.opo;
      const title=s.opo?'Converted output':c.variant==='wl'?'Broadband white':white?'White light':
        tunable?'Tunable output':'Fixed output · '+s.wavelength+' nm';
      const box=add(el,'div','','control'),row=add(box,'div','','row');
      add(row,'label',title).style.flex='1';
      const btn=press(row,'',()=>set(s,{on:settings(s).on===false}));
      btn.setAttribute('aria-label',title+' power switch');
      lockSetting(btn,s.id,'on');
      refresh.push(()=>{
        const on=settings(s).on!==false;
        btn.textContent=on?'On':'Off';mark(btn,on);
      });
      if(s.opo)add(box,'small','Requires the Ti:sapphire pump.');
      else numeric(box,'Power (mW)',s,'power',1,0,10000,.01);
      if(white)add(box,'small',c.variant==='wl'?
        'Nearly parallel light enters the objective and focuses to a spot.':
        'Illuminates a wide field at the sample.');
      if(tunable){
        const range=s.opo?[950,2400]:s.name==='red'?[680,1300]:[670,1050];
        numeric(box,'Wavelength (nm)',s,'wavelength',700,...range,1);
      }
      if(!white)numeric(box,'Linear polarization (°)',s,'polarization',0,null,null,1);
    }
  }
  if(spec.id==='atto-fiber'&&['port','ms_fc','green_fc'].includes(c.id)){
    const {row}=field(el,'Fiber patched to the board');
    const plugs=spec.sites.filter(s=>['ms_fc','green_fc'].includes(s.comp)&&s.kind==='fiber_in');
    const list=menu(row,'Excitation fiber',[['','Disconnected'],['ms_fc','M Squared SolsTiS'],['green_fc','532 nm DPSS']],v=>{
      emit({settings:Object.fromEntries(plugs.map(s=>[s.id,{link:s.comp===v?'port.optic':null}]))});
    });
    lockSetting(list,plugs[0].id,'link');
    refresh.push(()=>list.value=plugs.find(s=>settings(s).link==='port.optic')?.comp??'');
  }

  function joint(parent,j){
    const unit=j.kind==='slide'?'mm':'°';
    const title=j.title.includes('°')?j.title:j.title+' ('+unit+')';
    const {label,box,row}=field(parent,title),step=j.step||.1,periodic=j.lo==null;
    if(j.kit&&j.name==='lever')refresh.push(()=>box.hidden=!state.assembly?.mounted.includes(c.id));
    const r=add(row,'input');r.type='range';r.min=j.lo??0;r.max=j.hi??360;r.step=step;
    const n=number(row,title,j.lo,j.hi,step);
    n.id=j.id;label.htmlFor=j.id;n.dataset.joint=r.dataset.joint=j.id;
    r.setAttribute('aria-label',title+' slider');
    const value=()=>state.q[j.id];
    const assisted=benchmark?.task.tools&&['screw','clamp'].includes(j.name);
    if(fixed(j.id)||assisted){
      const reason=fixed(j.id)?'fixed':'use driver';
      label.textContent+=' · '+reason;
    }
    const disabled=()=>!!fixed(j.id)||!!assisted||!!j.lock&&state.q[j.lock]<59.999999||
      c.kind==='chopper'&&j.name==='rotate'&&!!settings(sites[0]).average;
    // One pixel of full-travel steering or sample motion can be enough
    // to lose the signal. Zoom the slider around the measured position;
    // the number field always has the full range of the real joint.
    const span={tip:30,tilt:30,x:.025,y:.025,z:.025,grating:1,delay:.10}[j.name];
    if(span){
      let fine=j.name!=='grating';
      function zoom(){
        const center=value();
        r.min=decimals(fine?Math.max(j.lo,center-span):j.lo);
        r.max=decimals(fine?Math.min(j.hi,center+span):j.hi);
        r.value=center;
        mark(button,fine);
        button.title=fine?'Use full slider travel':'Zoom slider to ±'+span+' '+unit;
      }
      const button=press(row,'Fine',()=>{fine=!fine;zoom();});
      button.setAttribute('aria-label','Fine control · '+j.title);
      zoom();
      refresh.push(()=>{
        if(fine&&(value()<+r.min-1e-8||value()>+r.max+1e-8))zoom();
      });
    }
    r.oninput=()=>{n.value=r.value;turn(j.id,r.valueAsNumber);};
    checked(n,value,v=>turn(j.id,v));
    refresh.push(()=>{
      const v=value();n.disabled=r.disabled=disabled();
      rounded(n,j.socket||j.lock?Number(v.toFixed(j.socket?1:3)):v);
      if(!r.matches(':active'))r.value=periodic&&(v<0||v>360)?cycle(v,360):v;
    });
    function buttons(pairs,period=0){
      const row=add(box,'div','','row');
      for(const [v,text] of pairs){
        const b=press(row,text,()=>turn(j.id,v));
        if(c.kind.endsWith('_wheel')&&j.name==='rotate')b.setAttribute('aria-label','Slot '+text);
        refresh.push(()=>{
          b.disabled=disabled();
          const d=Math.abs(value()-v);
          mark(b,!b.disabled&&Math.abs(period?d-Math.round(d/period)*period:d)<1e-5);
        });
      }
    }
    const note=fn=>{
      const info=add(box,'small');refresh.push(()=>info.textContent=fn(value()));
    };
    if(j.name==='flip')buttons([[0,'In'],[90,'Out']]);
    if(j.name==='port_in')buttons([[0,'Front slit'],[90,'Side slit']]);
    if(j.name==='port_out')buttons([[0,'CMOS'],[90,c.variant==='streak'?'Streak':'CCD']]);
    if(j.name==='lever')note(v=>'Opening: '+(2*irisRadius(v)).toFixed(2)+' mm');
    if(j.name==='delay')note(v=>'Delay: '+(v*(sites[0].fsPerMm??30)).toFixed(2)+' fs');
    if(j.name==='rotate'){
      if(c.kind in plateNames)buttons([0,22.5,45,90].map(a=>[a,a+'°']),180);
      if(c.kind.endsWith('_wheel'))buttons(Array.from({length:6},(_,i)=>[60*i,String(i+1)]),360);
      if(c.kind==='chopper')buttons([[0,'Open'],[18,'Blocked']],36);
      if(c.kind==='nd')note(v=>{
        const dial=((v+90)%360+360)%360,od=ndOD(v);
        return 'Dial '+dial.toFixed(1)+'° · OD '+od.toFixed(2)+' · '+(100*10**-od).toPrecision(3)+'% on axis';
      });
    }
    if(j.name==='grating'){
      const s=sites.find(a=>a.kind==='grating');
      const row=add(box,'div','','row');
      add(row,'label','Center (nm)').style.flex='1';
      const x=number(row,'Center wavelength (nm)',null,null,.1);
      x.disabled=!!fixed(j.id);
      const center=v=>gratingCenter(v,settings(s));
      checked(x,()=>center(value()),target=>{
        let a=j.lo,b=j.hi;
        for(let k=0;k<32;k++){
          const mid=(a+b)*.5;
          if(center(mid)<target)a=mid;else b=mid;
        }
        turn(j.id,(a+b)/2);
      });
      refresh.push(()=>{
        x.min=center(j.lo);x.max=center(j.hi);
        rounded(x,Math.round(100*center(value()))/100);
      });
    }
  }
  // Put the knobs used for alignment ahead of the mounting hardware.
  const adjuster=j=>j.name==='tip'||j.name==='tilt';
  const post=j=>j.lock||(j.socket&&!adjuster(j));
  joints.filter(j=>!post(j)).forEach(j=>joint(el,j));

  for(const s of sites){
    if(s.kind==='sample'){
      const details=add(el,'details');
      add(details,'summary','Simulated sample');
      const box=add(details,'div','','control');
      numeric(box,'Emission peak (nm)',s,'emission',720,350,2400,1);
      numeric(box,'Line width (nm)',s,'fwhm',3,.01,150,.01);
      numeric(box,'Collected yield (%)',s,'yield',.001,0,100,.01,100);
      numeric(box,'Reflectance (%)',s,'reflectance',.04,0,100,.1,100);
    }
    if(s.kind.endsWith('_wheel')||s.kind==='flip_filter'){
      const wheel=s.kind!=='flip_filter';
      const details=add(el,'details'),summary=add(details,'summary');
      const {box,row}=field(details,'Installed filter');
      const defaults=wheelSlots(s.kind);
      const options=[...wheelSlots('nd_wheel'),...wheelSlots('spec_wheel').slice(1)];
      const chosen=()=>wheelIndex(state.q[s.comp+'.rotate']);
      const slots=()=>defaults.map((f,i)=>settings(s).slots?.[i]??f);
      function install(filter){
        if(wheel){
          const all=slots();all[chosen()]=filter;set(s,{slots:all});
        }else set(s,{min:0,max:3000,od:0,...filter});
      }
      const list=menu(row,'Installed filter',[
        ...options.map((f,i)=>[i,filterTitle(f)]),['custom','Custom…']
      ],i=>{
        custom.hidden=i!=='custom';
        if(custom.hidden)install(options[Number(i)]);
      });
      const custom=add(box,'div','','control');
      const fields=[['From (nm)',0,3000,1],['To (nm)',1,3000,1],['Optical density',0,16,.01]].map(([title,...range])=>{
        const line=add(custom,'div','','row');
        add(line,'label',title).style.flex='1';
        return number(line,title,...range);
      });
      const [lo,hi,od]=fields;
      const fit=press(add(custom,'div','','row'),'Fit filter',()=>{
        for(const f of fields)if(!Number.isFinite(f.valueAsNumber)||f.validity.rangeOverflow||f.validity.rangeUnderflow){
          f.focus();f.reportValidity();return;
        }
        if(+lo.value>=+hi.value){
          hi.setCustomValidity('The upper wavelength must exceed the lower one.');
          hi.reportValidity();hi.setCustomValidity('');return;
        }
        install({min:+lo.value,max:+hi.value,od:+od.value});
      });
      for(const field of [fit,list,lo,hi,od])lockSetting(field,s.id,wheel?'slots':'min');
      let previous;
      refresh.push(()=>{
        const index=wheel?chosen():0,f=wheel?slots()[index]:settings(s);
        const loaded={min:f.min||undefined,max:f.max===3000?undefined:f.max,od:f.od||undefined};
        const title=filterTitle(loaded);
        const key=index+title;
        if(key===previous)return;
        previous=key;
        summary.textContent=(wheel?'Slot '+(index+1):'Filter')+' · '+title;
        lo.value=loaded.min||0;hi.value=loaded.max||3000;od.value=loaded.od||0;
        const matched=options.findIndex(o=>filterTitle(o)===title);
        custom.hidden=matched>=0;list.value=custom.hidden?String(matched):'custom';
      });
    }
  }
  const height=joints.find(j=>j.name==='height');
  const drivers=spec.components.filter(c=>c.kind==='driver');
  const rank=j=>adjuster(j)?0:j.name==='screw'?1:2;
  const screws=joints.filter(j=>j.socket).sort((a,b)=>rank(a)-rank(b));
  if(screws.length){
    const details=add(el,'details','','fasteners'),summary=add(details,'summary');
    if(c.kind==='kit_part')refresh.push(()=>details.hidden=!state.assembly?.mounted.includes(c.id));
    const held=()=>state.supported?.includes(c.id)??false;
    const status=()=>state.q[height.lock]<59.999999?'Locked':held()?'Supported':
       state.q[height.id]<=height.lo+.000001?'Lower stop':'Sliding';
    const current=screws.find(j=>j.id===state.driver?.joint);
    const steering=screws.some(adjuster);
    details.open=!!(socket||current||held());
    refresh.push(()=>{
      summary.textContent=steering?'Mirror drivers & post':height?'Post & bolts · '+status():'Mounting screws';
    });
    const row=add(details,'div','','row socket-choice');
    const list=menu(row,'Socket',screws.map(j=>[j.id,j.title]),id=>{
      frame(id);update(state);
    });
    const chosen=()=>screws.find(s=>s.id===list.value);
    list.value=socket?.id||current?.id||(held()?height.lock:screws[0].id);
    press(row,'Close-up',()=>frame(list.value));
    if(height){
      const post=add(details,'div','','post');
      const row=add(post,'div','','row');
      const b=press(row,'Support post',()=>emit({support:{id:c.id,on:!held()}}));
      const note=add(row,'small');
      refresh.push(()=>{
        post.hidden=adjuster(chosen())&&!held()&&status()==='Locked'||
          c.kind==='kit_part'&&!state.assembly?.mounted.includes('kit_post');
        mark(b,held());
        note.textContent=held()?'Held at selected height.':status()==='Locked'?'Slides from 60° of release.':status();
      });
      joint(post,height);
    }else if(c.kind!=='kit_part'&&screws.some(j=>j.name==='screw')){
      add(details,'small','Height fixed by cage rods.');
    }
    if(c.forkDistance){
      const mount=add(details,'div','','post');
      add(mount,'small','Loosen to 60° to move the pedestal. The bolt stays in its tap. Positive slide moves away from it.');
      for(const name of ['slot','arc'])joint(mount,joints.find(j=>j.name===name));
      const note=add(mount,'small');
      refresh.push(()=>{
        mount.hidden=chosen().name!=='clamp';
        const p=state.poses[c.id+'.pedestal'].p;
        note.textContent='Pedestal · X '+p[0].toFixed(2)+' · Y '+p[1].toFixed(2)+' mm';
      });
    }
    for(const j of screws.filter(j=>!adjuster(j))){
      const area=add(details,'div');
      refresh.push(()=>area.hidden=list.value!==j.id);
      joint(area,j);
    }
    const feed=add(details,'output','','feed');
    const {box,row:tools,label}=field(details,'');
    const tool=menu(tools,'Driver',[],()=>update(state));
    const angleRow=add(box,'div','','row');
    add(angleRow,'span','Key angle');
    const index=menu(angleRow,'Key angle',[['','Auto'],
        ...Array.from({length:6},(_,i)=>[i,(60*i)+'°'])],()=>{
      if(state.driver?.tool===tool.value&&state.driver.joint===list.value)
        emit({seat:request()});
    });
    const request=()=>({tool:tool.value,joint:list.value,
      ...(!angleRow.hidden&&index.value!==''&&{index:Number(index.value)})});
    const seat=press(tools,'Seat',()=>emit({seat:request()}));
    const park=press(tools,'Park',()=>emit({park:true}));
    park.title='Return tool to the tray';
    const actions=add(box,'div','','row');
    const step=menu(actions,'Turn by',[],()=>{});
    const rotate=sign=>emit({drive:{...request(),delta:sign*Number(step.value)}});
    const minus=press(actions,'',()=>rotate(-1));
    const plus=press(actions,'',()=>rotate(1));
    const hint=add(box,'small');
    let size,selected;
    refresh.push(()=>{
      const j=chosen(),id=j.id,angle=state.q[id],mirror=adjuster(j);
      if(j.socket.hex!==size){
        size=j.socket.hex;
        const fits=drivers.filter(d=>d.hex===size);
        tool.replaceChildren(...fits.map(d=>new Option(d.reach?'Allen key':'Screwdriver',d.id)));
        if(fits.some(d=>d.id===state.driver?.tool))tool.value=state.driver.tool;
        label.textContent=(mirror?'5/64″ (2 mm)':size+' mm')+' hex tool';
        const turns=mirror?[1,5,15,30,90,180,360]:[30,90,180,360];
        if(c.id==='kit_bolt')turns.push(2160);
        step.replaceChildren(...turns.map(deg=>new Option(deg===2160?'6 turns':deg+'°',deg)));
        step.value=c.id==='kit_bolt'?2160:mirror?5:90;
        minus.textContent=mirror?'Back out':'Tighten';plus.textContent=mirror?'Advance':'Loosen';
      }
      const active=state.driver?.joint===id&&state.driver.tool===tool.value;
      angleRow.hidden=!drivers.find(d=>d.id===tool.value)?.reach;
      if(selected!==id+tool.value)index.value='';
      selected=id+tool.value;
      if(active&&!angleRow.hidden)index.value=state.driver.index;
      const lead=state.q[id+'_lead'];
      feed.textContent=mirror?angle.toFixed(1)+'° · '+Math.abs(1000*lead).toFixed(1)+' µm '+(lead<0?'out':'in'):
        (angle/360).toFixed(2)+' turns · '+lead.toFixed(3)+' mm out';
      minus.disabled=!!fixed(id)||angle<=j.lo+.000001;plus.disabled=!!fixed(id)||angle>=j.hi-.000001;
      seat.textContent=active?'Seated':'Seat';seat.disabled=active;
      park.disabled=!state.driver;
      hint.textContent=mirror?'Clockwise advances · '+j.socket.pitch+' mm per turn.':
        active?'Counterclockwise loosens · '+j.socket.pitch+' mm per turn.':
        'Tighten or Loosen seats the driver for you.';
    });
  }
  if(c.kind==='rack'||c.kind==='card_rack'){
    if(spec.components.some(p=>p.kind==='drawer'))press(el,'Parts drawer · alignment iris',()=>select('drawer',true));
    for(const [title,items] of [
      ['Hex tools',drivers],['Laser viewing cards',spec.components.filter(o=>o.kind==='card')]
    ]){
      const box=add(el,'div','','control tool-list');
      add(box,'label',title);
      for(const t of items){
        const b=press(box,'',()=>select(t.id,true));
        const swatch=add(b,'i');
        swatch.style.background=t.pad||(t.reach?'#7c868f':t.hex===2?'#b2272c':'#165696');
        add(b,'strong',t.bands?t.id.toUpperCase():t.hex+' mm '+(t.reach?'Allen key':'screwdriver'));
        add(b,'small',t.bands?t.bands.map(band=>band.join('–')).join(', ')+' nm':
            t.hex===2?'Mirrors':'Posts, clamps');
      }
    }
  }
  if(c.kind==='driver'){
    add(el,'p',c.hex===2?'Fits the two rear mirror adjusters.':'Fits post locks and clamp bolts.');
    const {row}=field(el,'Choose a socket');
    const titles=new Map(spec.components.map(p=>[p.id,p.title]));
    const bolts=spec.joints.filter(j=>j.socket?.hex===c.hex);
    const list=menu(row,'Choose a socket',bolts.map(j=>[j.id,titles.get(j.comp)+' · '+j.title]),()=>{});
    const starter=c.hex===2?'ex1.tip':c.reach?'opo_turn.clamp':'entry.clamp';
    if(bolts.some(j=>j.id===starter))list.value=starter;
    if(bolts.some(j=>j.id===state.driver?.joint))list.value=state.driver.joint;
    press(row,'Seat',()=>{
      const j=bolts.find(s=>s.id===list.value);
      select(j.comp,true,j);
      el.querySelector('[aria-label="Driver"]').value=c.id;
      emit({seat:{joint:j.id,tool:c.id}});
    });
    const park=press(row,'Park',()=>emit({park:true}));
    refresh.push(()=>park.hidden=state.driver?.tool!==c.id);
  }
  function update(next){state=next;refresh.forEach(f=>f(state));}
  update(state);
  return update;
}
