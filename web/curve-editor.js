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
// Raccords sans déformation des tracés existants.
const samePoint=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<1e-8;
const newNode=p=>({x:p.x,y:p.y,in:null,out:null});
function orientedNodes(path,reverse=false){
  const n=clonePaths([path])[0].nodes;
  if(reverse){n.reverse();for(const p of n)[p.in,p.out]=[p.out,p.in];}
  n[0].in=null;n.at(-1).out=null;return n;
}
function appendConnection(a,b){
  if(samePoint(a.at(-1),b[0])){a.at(-1).out=b[0].out;return a.concat(b.slice(1));}
  return a.concat(b);
}
function closeConnection(nodes){
  if(nodes.length>2&&samePoint(nodes[0],nodes.at(-1)))nodes[0].in=nodes.pop().in;
  return {nodes,closed:true};
}
function replaceJoined(paths,i,j,model){
  const lo=Math.min(i,j),hi=Math.max(i,j);
  paths.splice(hi,1);paths.splice(lo,1,model);return lo;
}
function joinBothEnds(paths,i,j){
  if(i===j||!paths[i]||!paths[j]||paths[i].closed||paths[j].closed)return -1;
  const a=orientedNodes(paths[i]),b=orientedNodes(paths[j]);
  const d=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
  const direct=d(a.at(-1),b[0])+d(b.at(-1),a[0]);
  const reverse=d(a.at(-1),b.at(-1))+d(b[0],a[0]);
  const joined=closeConnection(appendConnection(a,reverse<direct?orientedNodes(paths[j],true):b));
  if(joined.nodes.length<3)return -1;
  return replaceJoined(paths,i,j,joined);
}
function connectOneSegment(paths,a,b){
  const endpoint=p=>{
    const model=paths[p.path];
    return !!model&&!model.closed&&(p.node===0||p.node===model.nodes.length-1);
  };
  const ae=endpoint(a),be=endpoint(b);
  if(ae&&be&&a.path===b.path){
    if(a.node===b.node||paths[a.path].nodes.length<3)return -1;
    paths[a.path]=closeConnection(orientedNodes(paths[a.path]));return a.path;
  }
  if(ae&&be){
    const an=orientedNodes(paths[a.path],a.node===0),bn=orientedNodes(paths[b.path],b.node!==0);
    return replaceJoined(paths,a.path,b.path,{closed:false,nodes:appendConnection(an,bn)});
  }
  if(samePoint(a,b))return -1;
  if(ae||be){
    const end=ae?a:b,free=ae?b:a,nodes=orientedNodes(paths[end.path],end.node===0);
    nodes.push(newNode(free));paths[end.path]={closed:false,nodes};return end.path;
  }
  paths.push({closed:false,nodes:[newNode(a),newNode(b)]});return paths.length-1;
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
  let drawMode=false,joinMode=false,drawStart=null,drawHover=null,joinFirst=-1;
  function clearConnectionTools(){drawMode=false;joinMode=false;drawStart=null;drawHover=null;joinFirst=-1;}

  function state(){
    onState({enabled,selected,node:selectedNode,cutMode,addMode,drawMode,joinMode,drawStarted:!!drawStart,joinFirst,undo:history.length>0,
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
    sourceSvg=svg;original=clonePaths(paths);history=[];selected=-1;selectedNode=-1;cutMode=false;addMode=false;clearConnectionTools();
    return paths.length>0;
  }
  function render(){
    if(!enabled)return;
    const svg=getSvg();if(!svg)return;
    if(overlay)overlay.remove();
    overlay=el('g',{'class':'curve-editor-overlay'});
    const scale=svgScale(), width=Math.max(.1,14/scale),r=Math.max(.15,5/scale);
    paths.forEach((model,i)=>{
      if(drawMode)return;
      if(cutMode||addMode){
        for(let j=0;j<segmentCount(model);j++){
          overlay.append(el('path',{d:segmentData(model,j),class:addMode?'curve-editor-segment is-inserting':'curve-editor-segment',
            'stroke-width':Math.max(.05,8/scale),'data-edit-kind':'segment','data-path':i,'data-segment':j}));
        }
        return;
      }
      if(i===selected||i===joinFirst){
        overlay.append(el('path',{d:pathData(model),class:'curve-editor-highlight',
          'stroke-width':Math.max(.1,2.5/scale),'vector-effect':'non-scaling-stroke'}));
      }
      overlay.append(el('path',{d:pathData(model),class:'curve-editor-hit',
        'stroke-width':width,'data-edit-kind':'path','data-path':i}));
    });
    if(!cutMode&&!addMode&&!drawMode&&!joinMode&&joinFirst<0&&selected>=0){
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
    if(drawMode){
      paths.forEach(model=>{if(!model.closed){for(const p of [model.nodes[0],model.nodes.at(-1)])overlay.append(el('circle',{cx:p.x,cy:p.y,r:r*.85,class:'curve-editor-endpoint','stroke-width':1.5/scale}));}});
      if(drawStart)overlay.append(el('circle',{cx:drawStart.x,cy:drawStart.y,r:r*1.1,class:'curve-editor-draw-start','stroke-width':1.5/scale}));
      overlay.append(el('line',{class:'curve-editor-draw-preview','stroke-width':2/scale}));
      overlay.append(el('circle',{class:'curve-editor-snap-preview',r:r*1.4,'stroke-width':2/scale}));
      paintDrawPreview();
    }
    svg.append(overlay);
    state();
  }
  function snapPoint(e){
    const p=coord(e,getSvg());if(!p)return null;
    let best=null,dist=12/svgScale();
    paths.forEach((model,path)=>model.nodes.forEach((n,node)=>{
      const d=Math.hypot(n.x-p.x,n.y-p.y);
      if(d<dist){dist=d;best={x:n.x,y:n.y,path,node};}
    }));
    return best||p;
  }
  function paintDrawPreview(){
    const line=overlay?.querySelector('.curve-editor-draw-preview'),marker=overlay?.querySelector('.curve-editor-snap-preview');
    if(!line||!marker)return;
    const p=drawHover;
    line.style.display=drawStart&&p?'':'none';
    if(drawStart&&p)for(const [k,v] of Object.entries({x1:drawStart.x,y1:drawStart.y,x2:p.x,y2:p.y}))line.setAttribute(k,v);
    marker.style.display=p&&p.path!==undefined?'':'none';
    if(p){marker.setAttribute('cx',p.x);marker.setAttribute('cy',p.y);}
  }
  function toggleDrawMode(){
    if(!enabled)return;
    const next=!drawMode;clearConnectionTools();cutMode=false;addMode=false;drawMode=next;selected=-1;selectedNode=-1;render();
  }
  function toggleJoinMode(){
    if(!enabled)return;
    const next=!joinMode;clearConnectionTools();cutMode=false;addMode=false;joinMode=next;selected=-1;selectedNode=-1;render();
  }
  function chooseJoin(i){
    if(!paths[i]||paths[i].closed){onMessage('Choisissez un tracé ouvert : un contour fermé ne peut pas être raccordé automatiquement.');return;}
    if(joinFirst<0){joinFirst=i;selected=i;selectedNode=-1;render();return;}
    if(i===joinFirst){joinFirst=-1;selected=-1;render();return;}
    const snapshot=clonePaths(paths),result=joinBothEnds(paths,joinFirst,i);
    if(result<0){onMessage('Raccord impossible : choisissez deux tracés ouverts distincts formant un contour.');return;}
    history.push(snapshot);if(history.length>35)history.shift();
    clearConnectionTools();selected=result;selectedNode=-1;sync(true);
    onMessage('Tracés raccordés aux deux extrémités : contour fermé. Ctrl+Z pour annuler.');
  }
  function drawClick(e){
    const p=snapPoint(e);if(!p)return;
    if(!drawStart){drawStart=p;drawHover=p;render();return;}
    const snapshot=clonePaths(paths),result=connectOneSegment(paths,drawStart,p);
    if(result<0){onMessage('Choisissez une autre extrémité pour créer un segment valide.');return;}
    history.push(snapshot);if(history.length>35)history.shift();
    drawStart=null;drawHover=null;sync(true);
    onMessage('Segment ajouté. Cliquez pour tracer un nouveau segment ou Échap pour quitter. Ctrl+Z : annuler.');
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
    if(!next){drag=null;cutMode=false;addMode=false;clearConnectionTools();overlay?.remove();overlay=null;}
    else render();
    state();
    return enabled;
  }
  function toggleCutMode(){
    if(!enabled)return;
    cutMode=!cutMode;addMode=false;clearConnectionTools();selected=-1;selectedNode=-1;render();
  }
  function toggleAddMode(){
    if(!enabled)return;
    addMode=!addMode;cutMode=false;clearConnectionTools();selected=-1;selectedNode=-1;render();
  }
  function exitTool(){
    if(!enabled||(!cutMode&&!addMode&&!drawMode&&!joinMode&&joinFirst<0))return false;
    cutMode=false;addMode=false;clearConnectionTools();selected=-1;selectedNode=-1;render();return true;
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
    if(drawMode){drawClick(e);return true;}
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
      const i=Number(t.dataset.path);
      if(joinMode||e.ctrlKey||e.metaKey){
        if(!joinMode&&joinFirst<0&&selected>=0&&selected!==i&&!paths[selected].closed)joinFirst=selected;
        chooseJoin(i);return true;
      }
      joinFirst=-1;selectPath(i);return true;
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
    if(enabled&&drawMode){drawHover=snapPoint(e);paintDrawPreview();return true;}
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
    paths=history.pop();selectedNode=-1;clearConnectionTools();cutMode=false;addMode=false;
    if(selected>=paths.length)selected=paths.length-1;
    sync(true);
    onMessage('Dernière modification annulée.');
  }
  function reset(){
    if(!enabled||!original)return;
    before();paths=clonePaths(original);selected=-1;selectedNode=-1;clearConnectionTools();cutMode=false;addMode=false;sync(true);
    onMessage('Courbes rétablies à leur état avant l’édition.');
  }
  function close(){enable(false);paths=[];sourceSvg=null;history=[];original=null;selected=-1;selectedNode=-1;cutMode=false;addMode=false;clearConnectionTools();}
  return {enable,close,refresh:render,pointerDown,pointerMove,pointerUp,
    smoothSelected,reduceSelected,smoothSelectedNode,cornerSelectedNode,deleteSelectedNode,toggleCutMode,toggleAddMode,toggleDrawMode,toggleJoinMode,exitTool,deselectPath,escape,undo,reset};
}
