import {parsePathData,pathData,clonePaths,smoothPath,smoothNode,makeCorner,reducePathNodes} from './bezier-model.js';

// V10.2 : édition topologique des segments, sans recréer de liaison.
function segmentCount(path) {
  return path.nodes.length - (path.closed ? 0 : 1);
}
function segmentData(path, index) {
  const a=path.nodes[index], b=path.nodes[(index+1)%path.nodes.length];
  return pathData({closed:false,nodes:[a,b]});
}
// Subdivision de Bézier (De Casteljau) : conserve la géométrie du tracé.
const mixPoint=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
function segmentControls(path,index){
  const a=path.nodes[index],b=path.nodes[(index+1)%path.nodes.length];
  return [a,a.out||mixPoint(a,b,1/3),b.in||mixPoint(a,b,2/3),b];
}
function nearestSegmentT(path,index,p){
  const [a,b,c,d]=segmentControls(path,index);
  const dist=t=>{
    const q=mixPoint(mixPoint(mixPoint(a,b,t),mixPoint(b,c,t),t),mixPoint(mixPoint(b,c,t),mixPoint(c,d,t),t),t);
    return (q.x-p.x)**2+(q.y-p.y)**2;
  };
  // Rechercher chaque minimum local échantillonné, puis affiner.
  const n=64,values=Array.from({length:n+1},(_,i)=>dist(i/n));
  let best=values[0]<=values[n]?0:1,score=dist(best);
  for(let i=1;i<n;i++){
    if(values[i]>values[i-1]||values[i]>values[i+1])continue;
    let lo=(i-1)/n,hi=(i+1)/n;
    for(let k=0;k<32;k++){
      const u=lo+(hi-lo)/3,v=hi-(hi-lo)/3;
      if(dist(u)<dist(v))hi=v;else lo=u;
    }
    const t=(lo+hi)/2,s=dist(t);
    if(s<score){score=s;best=t;}
  }
  // Inclure les minima très proches des extrémités.
  for(const [left,right] of [[0,1/n],[1-1/n,1]]){
    let lo=left,hi=right;
    for(let k=0;k<32;k++){
      const u=lo+(hi-lo)/3,v=hi-(hi-lo)/3;
      if(dist(u)<dist(v))hi=v;else lo=u;
    }
    const t=(lo+hi)/2,s=dist(t);if(s<score){score=s;best=t;}
  }
  return best;
}
function insertSegmentNode(path,index,t){
  if(!Number.isInteger(index)||index<0||index>=segmentCount(path)||!Number.isFinite(t)||t<=0||t>=1)return -1;
  const [a,b,c,d]=segmentControls(path,index);
  const ab=mixPoint(a,b,t),bc=mixPoint(b,c,t),cd=mixPoint(c,d,t);
  const abc=mixPoint(ab,bc,t),bcd=mixPoint(bc,cd,t),p=mixPoint(abc,bcd,t);
  const curved=!!(a.out||d.in);
  if(curved){a.out=ab;d.in=cd;}
  path.nodes.splice(index+1,0,{...p,in:curved?abc:null,out:curved?bcd:null});
  return index+1;
}
function removeSegment(path, index) {
  if(!Number.isInteger(index)||index<0||index>=segmentCount(path)) return null;
  const nodes=clonePaths([path])[0].nodes;
  const n=nodes.length;
  const open=part=>{
    if(part.length<2)return null;
    part[0].in=null;
    part.at(-1).out=null;
    return {closed:false,nodes:part};
  };
  if(path.closed) return [open([...nodes.slice(index+1),...nodes.slice(0,index+1)])].filter(Boolean);
  return [open(nodes.slice(0,index+1)),open(nodes.slice(index+1,n))].filter(Boolean);
}
// Tous les chemins émis par les trois vectoriseurs partagent le même groupe.
// Ne pas toucher aux calques de l'éditeur, ni exporter leurs repères.
function syncPathElements(svg, ds) {
  if(!svg) return;
  const old=[...svg.querySelectorAll('path')].filter(p=>!p.closest('.curve-editor-overlay'));
  const parent=old[0]?.parentNode || svg.querySelector('g:not(.curve-editor-overlay)') || svg;
  const template=old[0];
  for(let i=0;i<ds.length;i++) {
    let p=old[i];
    if(!p) {
      p=template?template.cloneNode(false):svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg','path');
      p.removeAttribute('id');
      parent.appendChild(p);
    }
    p.setAttribute('d',ds[i]);
  }
  old.slice(ds.length).forEach(p=>p.remove());
}

const NS='http://www.w3.org/2000/svg';
const el=(tag,attributes={})=>{
  const e=document.createElementNS(NS,tag);
  for(const [k,v] of Object.entries(attributes))e.setAttribute(k,String(v));
  return e;
};
const coord=(e,svg)=>{
  const m=svg?.getScreenCTM();
  if(!m)return null;
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());
  return {x:p.x,y:p.y};
};

export function createCurveEditor({stage,getSvg,onCommit,onState,onMessage,getIntensity,isLinked}){
  let enabled=false,paths=[],sourceSvg=null,overlay=null,cutMode=false,addMode=false;
  let selected=-1,selectedNode=-1,drag=null,history=[],original=null;

  function state(){
    onState({enabled,selected,node:selectedNode,cutMode,addMode,undo:history.length>0,
      nodeCount:selected>=0?paths[selected].nodes.length:0,pathCount:paths.length});
  }
  function before(){history.push(clonePaths(paths));if(history.length>35)history.shift();}
  function svgScale(){
    const m=getSvg()?.getScreenCTM();
    return m?Math.max(.00001,Math.hypot(m.a,m.b)):1;
  }
  function setSourcePaths(){
    const svg=getSvg();if(!svg)return false;
    const sourceNodes=Array.from(svg.querySelectorAll('path')).filter(e=>!e.closest('.curve-editor-overlay'));
    try {paths=sourceNodes.map(node=>parsePathData(node.getAttribute('d')||''));}
    catch(err){onMessage('Impossible d’éditer ce chemin SVG : '+err.message);return false;}
    sourceSvg=svg;original=clonePaths(paths);history=[];selected=-1;selectedNode=-1;cutMode=false;addMode=false;
    return paths.length>0;
  }
  function render(){
    if(!enabled)return;
    const svg=getSvg();if(!svg)return;
    if(overlay)overlay.remove();
    overlay=el('g',{'class':'curve-editor-overlay'});
    const scale=svgScale(), width=Math.max(.1,14/scale),r=Math.max(.15,5/scale);
    paths.forEach((model,i)=>{
      if(cutMode||addMode){
        for(let j=0;j<segmentCount(model);j++){
          overlay.append(el('path',{d:segmentData(model,j),class:addMode?'curve-editor-segment is-inserting':'curve-editor-segment',
            'stroke-width':Math.max(.05,8/scale),'data-edit-kind':'segment','data-path':i,'data-segment':j}));
        }
        return;
      }
      if(i===selected){
        overlay.append(el('path',{d:pathData(model),class:'curve-editor-highlight',
          'stroke-width':Math.max(.1,2.5/scale),'vector-effect':'non-scaling-stroke'}));
      }
      overlay.append(el('path',{d:pathData(model),class:'curve-editor-hit',
        'stroke-width':width,'data-edit-kind':'path','data-path':i}));
    });
    if(!cutMode&&!addMode&&selected>=0){
      const nodes=paths[selected].nodes;
      const step=Math.max(1,Math.ceil(nodes.length/220));
      nodes.forEach((n,i)=>{
        if(i%step!==0 && i!==selectedNode)return;
        if(i===selectedNode){
          for(const type of ['in','out'])if(n[type]){
            overlay.append(el('line',{x1:n.x,y1:n.y,x2:n[type].x,y2:n[type].y,
              class:'curve-editor-tangent','stroke-width':Math.max(.1,1/scale)}));
            overlay.append(el('circle',{cx:n[type].x,cy:n[type].y,r:r*.9,
              class:'curve-editor-handle','data-edit-kind':type,'data-node':i}));
          }
        }
        overlay.append(el('circle',{cx:n.x,cy:n.y,r:i===selectedNode?r*1.2:r,
          class:i===selectedNode?'curve-editor-node is-selected':'curve-editor-node',
          'data-edit-kind':'node','data-node':i}));
      });
    }
    svg.append(overlay);
    state();
  }
  function sync(commit=true){
    const ds=paths.map(pathData);
    syncPathElements(getSvg(),ds);
    if(commit)onCommit(ds);
    render();
  }
  function selectPath(i){
    if(i<0||i>=paths.length)return;
    selected=i;selectedNode=-1;render();
  }
  function enable(next){
    if(enabled===next)return enabled;
    if(next&&sourceSvg!==getSvg()){if(!setSourcePaths()){onMessage('Aucun chemin éditable dans cet aperçu.');return false;}}
    enabled=next;
    if(!next){drag=null;cutMode=false;addMode=false;overlay?.remove();overlay=null;}
    else render();
    state();
    return enabled;
  }
  function toggleCutMode(){
    if(!enabled)return;
    cutMode=!cutMode;addMode=false;selected=-1;selectedNode=-1;render();
  }
  function toggleAddMode(){
    if(!enabled)return;
    addMode=!addMode;cutMode=false;selected=-1;selectedNode=-1;render();
  }
  function exitTool(){
    if(!enabled||(!cutMode&&!addMode))return false;
    cutMode=false;addMode=false;render();return true;
  }
  // Quitter uniquement la courbe : conserver les modifications et l’éditeur actif.
  function deselectPath(){
    if(!enabled||selected<0)return false;
    if(drag)pointerUp({pointerId:drag.id});
    selected=-1;selectedNode=-1;render();return true;
  }
  function escape(){
    return exitTool()||deselectPath();
  }
  function addPoint(i,j,e){
    if(!enabled||!addMode||!paths[i]||!Number.isInteger(j)||j<0||j>=segmentCount(paths[i]))return;
    const p=coord(e,getSvg());if(!p)return;
    const path=paths[i],t=nearestSegmentT(path,j,p);
    if(t<.001||t>.999){onMessage('Cliquez entre deux points existants, un peu plus loin de leur extrémité. Échap : quitter.');return;}
    before();selectedNode=insertSegmentNode(path,j,t);selected=i;addMode=false;sync(true);
    onMessage('Point ajouté sans déformer le tracé. Déplacez le point bleu ou ses poignées vertes. Ctrl+Z : annuler.');
  }
  function cutSegment(i,j){
    if(!enabled||!cutMode||!paths[i])return;
    const wasClosed=paths[i].closed;
    const parts=removeSegment(paths[i],j);
    if(!parts)return;
    before();paths.splice(i,1,...parts);selected=-1;selectedNode=-1;sync(true);
    onMessage(wasClosed?'Segment supprimé : le contour est maintenant ouvert. Vérifiez le parcours laser. (Ctrl+Z pour annuler)':'Segment supprimé. Ctrl+Z pour annuler.');
  }
  function pointerDown(e){
    if(!enabled||e.button!==0)return false;
    const t=e.target.closest?.('[data-edit-kind]');
    if(!t)return false;
    const kind=t.dataset.editKind;
    if(addMode){
      if(kind==='segment'){addPoint(Number(t.dataset.path),Number(t.dataset.segment),e);return true;}
      return false;
    }
    if(cutMode){
      if(kind==='segment'){cutSegment(Number(t.dataset.path),Number(t.dataset.segment));return true;}
      return false;
    }
    if(kind==='path'){
      selectPath(Number(t.dataset.path));
      return true;
    }
    if(selected<0)return false;
    const index=Number(t.dataset.node);
    if(!Number.isInteger(index)||index<0||index>=paths[selected].nodes.length)return false;
    selectedNode=index;
    const start=coord(e,getSvg());if(!start)return false;
    drag={id:e.pointerId,kind,index,start,initial:clonePaths(paths),moved:false};
    stage.setPointerCapture(e.pointerId);render();state();return true;
  }
  function pointerMove(e){
    if(!drag||!enabled||drag.id!==e.pointerId)return false;
    const p=coord(e,getSvg());if(!p)return true;
    const delta={x:p.x-drag.start.x,y:p.y-drag.start.y};
    if(Math.abs(delta.x)+Math.abs(delta.y)>0.001)drag.moved=true;
    const initial=drag.initial[selected].nodes[drag.index];
    const node=paths[selected].nodes[drag.index];
    if(drag.kind==='node'){
      node.x=initial.x+delta.x;node.y=initial.y+delta.y;
      node.in=initial.in?{x:initial.in.x+delta.x,y:initial.in.y+delta.y}:null;
      node.out=initial.out?{x:initial.out.x+delta.x,y:initial.out.y+delta.y}:null;
    }else {
      node[drag.kind]={x:initial[drag.kind].x+delta.x,y:initial[drag.kind].y+delta.y};
      if(isLinked()){
        const opposite=drag.kind==='in'?'out':'in';
        node[opposite]={x:2*node.x-node[drag.kind].x,y:2*node.y-node[drag.kind].y};
      }
    }
    sync(false);return true;
  }
  function pointerUp(e){
    if(!drag||drag.id!==e.pointerId)return false;
    if(stage.hasPointerCapture(e.pointerId))stage.releasePointerCapture(e.pointerId);
    const finished=drag;drag=null;
    if(finished.moved){history.push(finished.initial);if(history.length>35)history.shift();sync(true);}
    else render();
    return true;
  }
  function action(fn,message){
    if(!enabled||selected<0)return;
    before();fn(paths[selected]);selectedNode=-1;sync(true);
    if(message)onMessage(message);
  }
  function smoothSelected(){
    action(path=>smoothPath(path,getIntensity()),'Courbes de Bézier créées. Les pointes marquées sont conservées.');
  }
  function reduceSelected(){
    action(path=>{
      reducePathNodes(path,Math.max(.3,getIntensity()*5));
      smoothPath(path,getIntensity());
    },'Points rapprochés simplifiés, puis courbes de Bézier lissées.');
  }
  function smoothSelectedNode(){
    if(selectedNode<0)return;
    const i=selectedNode;
    before();smoothNode(paths[selected],i,getIntensity());sync(true);
    onMessage('Nœud lissé : les poignées de Bézier sont visibles et déplaçables.');
  }
  function cornerSelectedNode(){
    if(selectedNode<0)return;
    const i=selectedNode;
    before();makeCorner(paths[selected],i);sync(true);
    onMessage('Nœud transformé en angle.');
  }
  function deleteSelectedNode(){
    if(selectedNode<0)return;
    const path=paths[selected];
    if(path.nodes.length<=(path.closed?3:2)){onMessage('Pas assez de nœuds pour supprimer ce point.');return;}
    before();path.nodes.splice(selectedNode,1);selectedNode=-1;sync(true);
    onMessage('Nœud supprimé.');
  }
  function undo(){
    if(!enabled||!history.length)return;
    paths=history.pop();selectedNode=-1;
    if(selected>=paths.length)selected=paths.length-1;
    sync(true);
    onMessage('Dernière modification annulée.');
  }
  function reset(){
    if(!enabled||!original)return;
    before();paths=clonePaths(original);selected=-1;selectedNode=-1;sync(true);
    onMessage('Courbes rétablies à leur état avant l’édition.');
  }
  function close(){enable(false);paths=[];sourceSvg=null;history=[];original=null;selected=-1;selectedNode=-1;cutMode=false;addMode=false;}
  return {enable,close,refresh:render,pointerDown,pointerMove,pointerUp,
    smoothSelected,reduceSelected,smoothSelectedNode,cornerSelectedNode,deleteSelectedNode,toggleCutMode,toggleAddMode,exitTool,deselectPath,escape,undo,reset};
}
