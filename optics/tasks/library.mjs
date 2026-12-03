import {tasks,names,levels} from './catalog.mjs?v=7';

const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const seed=$('seed'),fields=['q','setup','group','level'];
const featured={
 'mt.kit-build':['../data/montana-drawer-preview.jpg','Six parts in the alignment iris drawer'],
 'af.spatial-bench':['../data/atto-free-preview.jpg','Main table and raised optical board'],
 'ab.circular-recovery':['./video/ab.circular-recovery.jpg','Fiber connectors and wave plates on the raised board']
};
seed.value=params.get('seed')??0;
if(!seed.validity.valid)seed.value=0;
let current=seed.valueAsNumber,all=tasks(current);
const groups=[...new Set(all.map(t=>t.group))];
for(const [key,title] of Object.entries(names))$('setup').add(new Option(title,key));
for(const group of groups)$('group').add(new Option(group,group));
levels.slice(1).forEach((title,i)=>$('level').add(new Option(title,i+1)));
for(const field of fields){
 const node=$(field),alias={q:'keyword',group:'category'}[field];
 node.value=params.get(field)||(alias&&params.get(alias))||'';
 if(node.selectedIndex===-1)node.selectedIndex=0;
}

function add(parent,tag,text,cls){
 const node=document.createElement(tag);
 if(text)node.textContent=text;
 if(cls)node.className=cls;
 parent.append(node);
 return node;
}

function card(parent,t,highlight=false){
 const card=add(parent,'article',null,highlight?'highlight':'entry');
 card.dataset.task=t.id;
 const bench=names[t.setup];
 if(highlight){
  const img=add(card,'img');
  const [path,alt]=featured[t.id];
  img.src=path+'?v=7';
  img.alt=alt;
  img.decoding='async';
 }
 const content=add(card,'div',null,'content');
 const meta=add(content,'div',null,'meta');
 add(meta,'span',bench,'bench');
 const level=add(meta,'span',highlight?t.group:levels[t.level],'level');
 level.dataset.level=t.level;
 const title=add(content,'h3',t.title);
 title.id=t.id;
 card.setAttribute('aria-labelledby',t.id);
 add(content,'p',t.goal);
 const foot=add(card,'div',null,'foot');
 const ref=add(foot,'div',null,'reference');
 add(ref,'code',t.id);
 if(Object.hasOwn(featured,t.id)){
  const watch=add(ref,'a','Watch video · seed 11','watch');
  watch.href='./video/'+t.id+'.mp4';
  watch.type='video/mp4';
  watch.setAttribute('aria-label','Watch video, seed 11: '+t.title);
 }
 const actions=add(foot,'div',null,'actions');
 const url='../?'+new URLSearchParams({setup:t.setup,task:t.id,seed:current});
 const start=add(actions,'a','Start task','start'),play=add(actions,'a','Live demo','play');
 start.href=url;
 play.href=url+'&demo=1';
 play.title=t.demo.length+(t.demo.length===1?' step':' steps');
 start.setAttribute('aria-label','Start task: '+t.title);
 play.setAttribute('aria-label','Live demo: '+t.title);
}

const normalize=text=>text.toLowerCase().replace(/[µμ]/g,'u');
function render(){
 const [query,setup,group,level]=fields.map(k=>$(k).value.trim());
 const terms=normalize(query).split(/\s+/).filter(Boolean);
 const matches=all.filter(t=>{
  if(setup&&t.setup!==setup||group&&t.group!==group||level&&t.level!==Number(level))return false;
  if(!terms.length)return true;
  const words=normalize([t.id,t.title,t.group,t.goal,t.setup,names[t.setup],...t.checks.map(c=>c.label)].join(' '));
  return terms.every(word=>words.includes(word));
 });
 const filtered=!!(query||setup||level||group);
 const showFeatures=!query&&!group&&!level;
 const picks=showFeatures?Object.keys(featured).map(id=>matches.find(t=>t.id===id)).filter(Boolean):[];
 const list=matches.filter(t=>!picks.includes(t));
 $('free').href=setup?'../?setup='+setup:'../';
 $('clear').disabled=!filtered;
 $('count').textContent=filtered?matches.length+' of '+all.length+' tasks':all.length+' tasks · '+Object.keys(names).length+' benches';
 $('empty').hidden=matches.length!==0;
 $('featured').hidden=!picks.length;
 $('skip').hidden=!picks.length||!list.length;
 $('featured').querySelector('h2').textContent=picks.length===1?'Featured experiment':'Featured experiments';
 $('experiments').replaceChildren();
 for(const t of picks)card($('experiments'),t,true);

 const sections=document.createDocumentFragment();
 for(const name of groups){
  const items=list.filter(t=>t.group===name).sort((a,b)=>a.level-b.level);
  if(!items.length)continue;
  const section=add(sections,'section');
  add(section,'h2',name);
  const rows=add(section,'div',null,'rows');
  for(const t of items)card(rows,t);
 }
 $('skills').replaceChildren(sections);
}

function update(){
 const query=new URLSearchParams();
 if(current)query.set('seed',current);
 for(const k of fields)if($(k).value.trim())query.set(k,$(k).value.trim());
 history.replaceState(null,'',location.pathname+(query.size?'?'+query:''));
 // Keep the first match in view if the toolbar was pinned while browsing.
 if($('directory').getBoundingClientRect().top<0)$('directory').scrollIntoView();
 render();
}
for(const k of fields)$(k).oninput=update;
$('clear').onclick=$('reset').onclick=()=>{
 for(const k of fields)$(k).value='';
 update();
 $('q').focus();
};
seed.oninput=()=>{
 if(!seed.validity.valid)return;
 current=seed.valueAsNumber;
 all=tasks(current);
 update();
};
seed.onblur=()=>{seed.value=current;};
render();
