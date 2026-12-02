const degrees = 180 / Math.PI;
const axes = ['X','Y','Z'];
const fixed = x => Number(x.toFixed(2)).toFixed(2); // avoid displaying −0.00
function setValue(field, value) {
  if (field.value !== value) field.value = value;
}

function steps(id, values, unit) {
  return `<select id="${id}">${values.map(n =>
    `<option value="${n}"${n===5?' selected':''}>${n}${unit}</option>`
  ).join('')}</select>`;
}

function pair(axis) {
  const motion = axis < 3 ? 'Move along lab' : 'Rotate about tool';
  return `<div class="arm-pair">${[-1,1].map(sign => {
    const label = `${motion} ${axes[axis%3]}, ${sign<0?'negative':'positive'}`;
    return `<button type="button" data-axis="${axis}" data-sign="${sign}"
      aria-label="${label}" title="${label}">${sign<0?'−':'+'}</button>`;
  }).join('')}</div>`;
}

function jointInput(i,label){
  return `<label for="arm-j${i+1}">${label}</label><span class="arm-angle">—</span>
    <input id="arm-j${i+1}" type="number" step="0.01" aria-label="${label} target in degrees">`;
}
function digitName(name){
  const finger=name.match(/^finger(\d)_joint(\d)$/);
  if(finger)return ['Thumb','Index','Middle','Ring','Pinky'][finger[1]-1]+' '+finger[2];
  return name[0].toUpperCase()+name.slice(1).replaceAll('_',' ');
}

export function buildArmControls(send,spec,side=spec.primary) {
  const schema=spec.hardware?.[side]||spec.hardware;
  const count=schema?.arm_joints.length||7;
  const hand=schema?.hand_joints||['finger_joint1','finger_joint2'];
  const dex=schema?.parallel===false;
  const selected=document.getElementById('arm-side');
  if(selected)selected.value=side;
  const el = document.createElement('fieldset');
  el.className = 'arm-manual';
  el.disabled = true;
  el.setAttribute('aria-label','Manual robot controls');
  el.innerHTML = `
    <div class="arm-jogs">
      <strong>Position</strong>
      <label for="arm-move">Move</label>
      <label for="arm-rotate">Rotate</label>
      <span>Actual (mm)</span>
      ${steps('arm-move',[.01,.1,.5,1,2,5,10,25,50],' mm')}
      ${steps('arm-rotate',[.1,.5,1,2,5,10,15,30],'°')}
      ${axes.map((axis,i) => `<div class="arm-position"><b>${axis}</b><span>—</span></div>
        ${pair(i)}${pair(i+3)}`).join('')}
    </div>
    <p>Move the tool center along lab axes. Rotate about the tool’s own axes.</p>
    ${dex?'':`<strong>Jaw width (mm)</strong>
    <div class="arm-jaw">
      <span>Actual <b id="arm-width-actual">—</b></span>
      <label for="arm-width">Target</label>
      <input id="arm-width" type="number" min="0" max="80" step="0.01"
        aria-label="Target jaw width in millimeters">
    </div>
    <input id="arm-width-slider" type="range" min="0" max="80" step="0.1"
      aria-label="Target jaw width in millimeters">`}
    <details>
      <summary>Joint angles (°)</summary>
      <div class="arm-angles">
        <span>Joint</span><span>Actual</span><span>Target</span>
        ${Array.from({length:count},(_,i)=>jointInput(i,'J'+(i+1))).join('')}
      </div>
    </details>
    ${dex?`<div class="arm-shapes">
      <button type="button" data-shape="point">Point index</button>
      <button type="button" data-shape="rest">Rest fingers</button>
    </div><details class="arm-fingers">
      <summary>Finger joints (°)</summary>
      <div class="arm-angles"><span>Joint</span><span>Actual</span><span>Target</span>
        ${hand.map((n,i)=>jointInput(i+count,digitName(n))).join('')}
      </div>
    </details>`:''}`;
  document.getElementById('controls').replaceChildren(el);
  const find = selector => el.querySelector(selector);
  const pos = el.querySelectorAll('.arm-position span');
  const angles = el.querySelectorAll('.arm-angle');
  const width = find('#arm-width'), slider = find('#arm-width-slider');
  const actualWidth = find('#arm-width-actual');
  const joints = [...el.querySelectorAll('.arm-angles input')];
  let state, draft, pending = 0, trial = 0, commands = Promise.resolve();

  // Build absolute commands only after the last jog has returned its new IK
  // solution. Changing the jaws immediately after a jog must not undo the jog.
  function command(build) {
    const session = trial;
    pending++;
    commands = commands.then(() => {
      if (el.isConnected && session===trial && state && !state.done) {
        return send('command',{side:state.side,...build(state)});
      }
    }).finally(() => {
      if (!--pending) showTargets();
    });
  }
  el.addEventListener('click', event => {
    const shape=event.target.dataset.shape;
    if(shape){
      const pose=side===spec.primary?spec:spec.companion;
      const digits=shape==='point'?(spec.point||pose.frames[0][2].slice(count)):pose.home.slice(count);
      command(s=>({action:[...s.armTarget.slice(0,count),...digits]}));
      return;
    }
    const button = event.target.closest('button[data-axis]');
    if (!button) return;
    const axis = Number(button.dataset.axis), sign = Number(button.dataset.sign);
    const step = axis<3 ? find('#arm-move').value/1000 : find('#arm-rotate').value/degrees;
    command(() => ({jog:[axis,sign*step]}));
  });

  function showTargets() {
    if (!state || pending) return;
    if (width && draft!==width && draft!==slider) {
      const mm = Math.max(0,2000*state.armTarget[count]);
      setValue(width,fixed(mm));
      setValue(slider,String(Math.round(mm*10)/10));
    }
    joints.forEach((field,i) => {
      if (field!==draft) setValue(field,fixed(degrees*state.armTarget[i]));
    });
  }

  function bind(field, index, scale) {
    field.oninput = () => {
      draft = field;
      if (field===slider) width.value = slider.value;
    };
    field.onkeydown = event => {
      if (event.key==='Escape') {
        draft=null;
        showTargets();
        field.blur();
      }
      if (event.key==='Enter') field.blur();
    };
    field.onchange = () => {
      if (draft!==field) return;
      draft=null;
      const value = field.valueAsNumber / scale;
      if (!Number.isFinite(value)) return showTargets();
      command(s => {
        const action = [...s.armTarget], [lo,hi] = s.armLimits[index];
        action[index] = Math.min(hi,Math.max(!dex&&index===count?Math.max(0,lo):lo,value));
        return {action};
      });
    };
    field.onblur = () => {
      if (draft===field) {draft=null;showTargets();}
    };
  }
  const jaws=dex?[]:[width,slider];
  for(const field of jaws)bind(field,count,2000);
  joints.forEach((field,i) => bind(field,i,degrees));

  return function update(s) {
    if (!s?.armTarget) return;
    const side=selected?.value||'robot';
    s={...s,...s.arms?.[side],side};
    if (!state || side!==state.side || s.task!==state.task || s.seed!==state.seed || s.time<state.time || s.done) {
      draft=null;
      trial++;
      for(const control of jaws){
        const [lo,hi]=s.armLimits[count];
        control.min=Math.max(0,2000*lo);control.max=2000*hi;
      }
      joints.forEach((field,i) => {
        const [lo,hi] = s.armLimits[i];
        field.min = fixed(degrees*lo);
        field.max = fixed(degrees*hi);
        field.title = `${field.min}° to ${field.max}°`;
      });
    }
    state=s;
    el.disabled=!!s.done;
    const write = (node,x) => {
      const n = fixed(x);
      if (node.textContent!==n) node.textContent=n;
    };
    pos.forEach((node,i) => write(node,1000*s.sites[side+'_tcp'][i]));
    angles.forEach((node,i) => write(node,degrees*s.q[side+'_'+(i<count?'joint'+(i+1):hand[i-count])]));
    if(actualWidth)write(actualWidth,Math.max(0,1000*(s.q[side+'_'+hand[0]]+s.q[side+'_'+hand[1]])));
    showTargets();
  };
}
