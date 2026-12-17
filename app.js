'use strict';
const $=id=>document.getElementById(id);
const icons={
  cube:'M3 7 12 2 21 7 21 17 12 22 3 17Z M3 7 12 12 21 7 M12 12V22',
  plan:'M3 3H21V21H3Z M3 10H12V3 M12 21V15 M12 10H17',
  split:'M12 2V22 M8 5H3V19H8 M16 5H21V19H16',
  download:'M12 3V15 M7 10 12 15 17 10 M4 15V21H20V15',
  reset:'M4 10A8 8 0 1 1 5 17 M4 4V10H10',
  expand:'M9 3H3V9 M15 3H21V9 M3 15V21H9 M21 15V21H15',
  door:'M4 21H20 M6 21V4H18V21 M14 13H15',
  window:'M3 4H21V20H3Z M12 4V20 M3 12H21',
  post:'M5 3H19V7H5Z M8 7V18H16V7 M5 18H19V21H5Z',
  wall:'M4 5H20V19H4Z M4 12H20 M10 5V12 M15 12V19'
};
function icon(el,key){
  el.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>';
}
document.querySelectorAll('i[data-icon]').forEach(i=>icon(i,i.dataset.icon));
const fixes=[
  ['window','Merge the window panes','Treat each bedroom and kitchen window as one opening.'],
  ['door','Restore the bathroom door','Extend the partition and place the missing door.'],
  ['wall','Reconnect the balcony','Trace the railing and replace two windows with a sliding door.']
];
const metrics=[
  ['Wall footprint IoU','83.20%','84.61%','90%'],['Wall segment F1','77.14%','78.04%','85%'],
  ['Wall length F1','96.14%','96.18%','98%'],['Column F1','88.89%','100.00%','95%'],
  ['Opening F1','87.83%','92.13%','95%'],['Special opening F1','66.67%','82.35%','85%'],
  ['Room F1','91.08%','92.08%','96%'],['Geometry errors','2','1','0'],['Geometry warnings','15','15','≤ 5']
];
for(const row of metrics){
  const tr=$('metrics').insertRow();
  for(const value of row)tr.insertCell().textContent=value;
}
for(const [title,text] of [
  ['Read the plan','Extract CAD entities or use computer vision and a multimodal model to identify candidate walls, openings and symbols.'],
  ['Establish scale','Convert image coordinates to millimetres using measured spans and dimensions. Flag conflicting scale estimates for manual calibration.'],
  ['Rebuild the geometry','Align wall faces, trace column outlines and attach openings to their host walls. Recompute the spaces enclosed by the geometry.'],
  ['Check against the drawing','Project the model onto the drawing. Score agreement with visible edges and reject proposals that introduce geometry errors.'],
  ['Review and export','Inspect a correction, switch it off to see its effect, then download the current geometry as JSON or a GLB model.']
]){
  const li=document.createElement('li');
  li.innerHTML='<h2>'+title+'</h2><p>'+text+'</p>';$('steps').append(li);
}
let mask=0, mode='model',viewer,highlight=[],messageTimer;
let studying=false,selection=COMPARISON.astra?'astra':'actual';
const option=()=>studying?(selection==='astra'?COMPARISON.astra:APARTMENT[selection==='truth'?'reference':'prediction']):EDITS.variants[mask];
const initial=()=>({x:0,y:0,zoom:1,angle:.51,tilt:.91});
let view=initial();
const stage=$('stage'),display=$('display');
function bounds(m){
  const points=m.walls.flatMap(w=>[w.start,w.end]);
  const extrema=i=>[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))];
  const [l,r]=extrema(0),[b,t]=extrema(1);
  return {x:(l+r)/2,y:(t+b)/2,w:r-l,h:t-b};
}
function plan(m,box){
  const walls=Object.fromEntries(m.walls.map(w=>[w.id,w]));
  const tint=(obj,color)=>highlight.includes(obj.id)?'#fa833d':color;
  const line=(a,b,color,width)=>'<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" stroke="'+color+'" stroke-width="'+width+'"/>';
  let s='<g transform="scale(1 -1)">';
  for(const r of m.rooms){
    const poly=r.polygon_mm;
    s+='<path fill="#fffefa" fill-rule="evenodd" d="'+[poly.exterior,...poly.holes].map(ring=>'M'+ring.join('L')+'Z').join(' ')+'"/>';
  }
  for(const w of m.walls)s+=line(w.start,w.end,tint(w,'#344e54'),w.thickness_mm);
  for(const c of m.columns)s+='<polygon points="'+c.outline_mm.join(' ')+'" fill="'+tint(c,'#d07329')+'"/>';
  for(const o of m.openings){
    const w=walls[o.wall_id],d=w.end.map((z,i)=>z-w.start[i]);
    const at=t=>w.start.map((z,i)=>z+d[i]*t/Math.hypot(...d));
    const a=at(o.offset_mm-o.width_mm/2),b=at(o.offset_mm+o.width_mm/2);
    s+=line(a,b,'#fff',w.thickness_mm+5);
    s+=line(a,b,tint(o,o.kind==='door'?'#008676':'#4388c3'),Math.max(65,w.thickness_mm*.75));
  }
  return '<svg aria-hidden="true" viewBox="'+box.join(' ')+'">'+s+'</g></svg>';
}
function compare(){
  const pos=$('split').value+'%';
  $('divider').style.left=pos;
  const overlay=$('drawing').children[1];
  if(overlay)overlay.style.clipPath='inset(0 0 0 '+pos+')';
}
function draw(){
  if(!studying&&$('explorer').hidden)return;
  if(mode==='model'&&viewer){viewer.draw(view);return}
  const m=option().model,b=bounds(studying?m:APARTMENT.reference.model),w=display.clientWidth,h=display.clientHeight;
  if(!w||!h)return;
  const k=Math.max(b.w/w,b.h/h)*1.15/view.zoom;
  const box=[b.x-(w/2+view.x)*k,-b.y-(h/2+view.y)*k,w*k,h*k];
  $('drawing').innerHTML=(mode==='compare'?plan(EDITS.variants[0].model,box):'')+plan(m,box);
  if(mode==='compare'){
    $('drawing').lastChild.style.background='#f2f6f5';
    compare();
  }
}
function notice(text){
  clearTimeout(messageTimer);$('notice').textContent=text;$('notice').hidden=false;
  messageTimer=setTimeout(()=>$('notice').hidden=true,4000);
}
function unavailable(){
  viewer=null;
  document.querySelector('[data-mode=model]').disabled=true;
  setMode('plan');
  notice('3D needs WebGL 2 and a current browser. You can still inspect plans and download the GLB.');
}
function updateView(){
  const three=mode==='model'&&!!viewer;
  $('scene').hidden=!three;$('drawing').hidden=three;
  for(const id of ['captions','divider','split'])$(id).hidden=mode!=='compare';
  $('hint').textContent=mode==='compare'?'Slide to reveal changes':three?'Drag to orbit  ·  Scroll to zoom':'Drag to pan  ·  Scroll to zoom';
  if(three)viewer.load(option(),view,highlight).catch(unavailable);
  else draw();
}
function setMode(value){
  mode=value;view=initial();highlight=[];
  for(const btn of $('views').children)btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode));
  updateView();
}
function render(){
  const {model:m,glb,f1}=option();
  const baseline=(EDITS.variants[0].f1*100).toFixed(2);
  const refined=(f1*100).toFixed(2);
  $('stats').innerHTML=['Rooms','Walls','Openings'].map(x=>'<div><b>'+m[x.toLowerCase()].length+'</b>'+x+'</div>').join('');
  $('bars').innerHTML=[baseline,refined].map((n,i)=>'<div>'+(i?'Edited':'Local CV')+'<i><span style="width:'+n+'%"></span></i><b>'+n+'%</b></div>').join('');
  $('toggle').textContent=mask===7?'Undo all':'Apply all';
  $('current').textContent=mask===0?'No edits':'Your edits';
  $('fixes').replaceChildren();
  fixes.forEach(([key,title,detail],i)=>{
    const row=document.createElement('div');row.className='fix';
    row.innerHTML='<button class="locate"><i></i><span>'+title+'<small>'+detail+'</small></span></button><button class="switch" role="switch" aria-label="'+title+'" aria-checked="'+Boolean(mask&(1<<i))+'"></button>';
    icon(row.querySelector('i'),key);
    row.firstChild.onclick=()=>{
      setMode('compare');highlight=EDITS.ids[i];$('split').value=50;draw();
      notice('Orange marks the selected geometry. Drag the divider to inspect it.');
      stage.scrollIntoView({block:'nearest'});
    };
    row.lastChild.onclick=()=>{
      mask^=1<<i;highlight=[];$('notice').hidden=true;render();
      $('fixes').children[i].lastChild.focus({preventScroll:true});
    };
    $('fixes').append(row);
  });
  for(const [key,data,mime] of [['glb',decode64(glb),'model/gltf-binary'],['json',JSON.stringify(m,null,2),'application/json']]){
    const a=$(key);
    if(a.href)URL.revokeObjectURL(a.href);
    a.href=URL.createObjectURL(new Blob([data],{type:mime}));
    a.download='Apartment-edits-'+mask+'.'+key;
  }
  updateView();
}
$('toggle').onclick=()=>{mask=mask===7?0:7;highlight=[];render()};
for(const btn of $('views').children)btn.onclick=()=>setMode(btn.dataset.mode);
$('split').oninput=compare;
function zoom(f){
  const next=Math.max(.45,Math.min(6,view.zoom*f));
  view.x*=next/view.zoom;view.y*=next/view.zoom;view.zoom=next;draw();
}
$('plus').onclick=()=>zoom(1.25);$('minus').onclick=()=>zoom(.8);
$('reset').onclick=()=>{view=initial();highlight=[];$('split').value=50;updateView()};
$('expand').onclick=()=>{
  const expanded=stage.classList.toggle('expanded');
  $('expand').title=expanded?'Exit expanded view':'Expand viewer';
  $('expand').setAttribute('aria-label',$('expand').title);draw();
};
function drag(dx,dy,pan){
  if(mode==='model'&&!pan){
    view.angle-=dx*.008;view.tilt=Math.max(.1,Math.min(1.55,view.tilt+dy*.007));
  }else{view.x+=dx;view.y+=dy}
  draw();
}
let last;
display.onpointerdown=e=>{
  if(e.target===$('split'))return;
  display.setPointerCapture(e.pointerId);last=[e.clientX,e.clientY];
};
display.onpointermove=e=>{
  if(!last||!display.hasPointerCapture(e.pointerId))return;
  drag(e.clientX-last[0],e.clientY-last[1],e.shiftKey);last=[e.clientX,e.clientY];
};
display.onpointercancel=display.onpointerup=()=>last=null;
display.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015))},{passive:false});
display.onkeydown=e=>{
  if(e.target!==display)return;
  const move={ArrowLeft:[-25,0],ArrowRight:[25,0],ArrowUp:[0,25],ArrowDown:[0,-25]}[e.key];
  if(move)drag(...move,e.shiftKey);
  else if(['=','+','-'].includes(e.key))zoom(e.key==='-'?.8:1.25);
  else return;
  e.preventDefault();
};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&stage.classList.contains('expanded'))$('expand').click()});
$('film').onclick=()=>{$('movie').showModal();$('video').play().catch(()=>{})};
$('close').onclick=()=>$('movie').close();
$('movie').onclose=()=>$('video').pause();
$('sheet').src=$('sourceLink').href=APARTMENT.image;
const labels={actual:'Local CV',astra:'Astra',truth:'Ground Truth'};
$('availability').hidden=!!COMPARISON.astra;
$('astra').disabled=!COMPARISON.astra;
const percent=n=>n==null?'—':(100*n).toFixed(2)+'%';
function resultRow(target,key,values){
  const row=$(target).insertRow();
  row.dataset.engine=key;
  for(const value of [labels[key],...values])row.insertCell().textContent=value;
}
for(const [key,item] of [['astra',COMPARISON.astra],['actual',COMPARISON.local]]){
  const s=item?.score,c=item?.checks;
  resultRow('scores',key,item?[item.seconds.toFixed(2)+' s','$'+item.usd.toFixed(4),
    ...[Math.abs(item.scale/5-1),s.wall_iou,s.wall_f1,s.door_f1,s.window_f1,s.opening_f1,s.rooms.f1].map(percent)]:Array(9).fill('—'));
  const hit=v=>v?'Matched':'Missed';
  resultRow('checks',key,c?[hit(c.balcony),hit(c.slider),c.windows+' / 3',hit(c.bathroom),hit(c.bathDoor)]:Array(5).fill('—'));
}
function showRun(key){
  if(key==='astra'&&!COMPARISON.astra)return;
  selection=key;
  for(const id of Object.keys(labels))$(id).setAttribute('aria-pressed',String(id===key));
  for(const row of document.querySelectorAll('[data-engine]'))row.classList.toggle('selected',row.dataset.engine===key);
  const {model:m,glb}=option();
  const name=labels[key];
  $('summary').textContent=name+' · '+m.walls.length+' wall runs · '+m.openings.length+' openings · '+m.rooms.length+' rooms';
  for(const [id,data,type,ext] of [['shell',decode64(glb),'model/gltf-binary','glb'],['structure',JSON.stringify(m,null,2),'application/json','json']]){
    const link=$(id);
    if(link.href)URL.revokeObjectURL(link.href);
    link.href=URL.createObjectURL(new Blob([data],{type}));
    link.download='Apartment-'+key+'.'+ext;
  }
  updateView();
}
for(const id of Object.keys(labels))$(id).onclick=()=>showRun(id);
function route(){
  const sections=['apartment','explorer','evaluation','pipeline'];
  const active=sections.includes(location.hash.slice(1))?location.hash.slice(1):'apartment';
  for(const key of sections)$(key).hidden=key!==active;
  for(const a of document.querySelectorAll('nav a')){
    if(a.hash==='#'+active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  if(stage.classList.contains('expanded'))$('expand').click();
  studying=active==='apartment';
  $('views').lastElementChild.hidden=studying;
  (studying?$('dock'):$('explorer')).prepend(stage);
  $('notice').hidden=true;
  if(studying||active==='explorer'){
    mode=$('views').firstElementChild.disabled?'plan':'model';
    view=initial();highlight=[];
    if(studying){view.angle=.24;showRun(selection)}
    else render();
    for(const b of $('views').children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  }
  window.scrollTo(0,0);draw();
}
window.addEventListener('hashchange',route);
new ResizeObserver(draw).observe(display);
route();
startViewer($('scene')).then(v=>{viewer=v;updateView()}).catch(unavailable);
