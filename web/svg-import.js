/* Import local de géométrie SVG : reconstruction, jamais d'insertion du XML fourni. */
const NS='http://www.w3.org/2000/svg';
const NUM='[+-]?(?:\\d*\\.\\d+|\\d+\\.?\\d*)(?:[eE][+-]?\\d+)?';
const finite=n=>{if(!Number.isFinite(n)||Math.abs(n)>1e12)throw Error('Coordonnée SVG invalide.');return n;};
const fmt=n=>String(Number(finite(n).toFixed(6)));
function numbers(s){
  const parts=s.match(new RegExp(NUM,'g'))||[];
  if(s.replace(new RegExp(NUM,'g'),'').replace(/[\s,]/g,''))throw Error('Liste de coordonnées invalide.');
  return parts.map(v=>finite(Number(v)));
}
const identity=[1,0,0,1,0,0];
function multiply(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]].map(finite);}
function transform(s=''){
  let result=identity,rest=s.trim();
  while(rest){
    const m=/^([A-Za-z]+)\s*\(([^()]*)\)[\s,]*/.exec(rest);
    if(!m)throw Error('Transformation SVG non reconnue.');
    rest=rest.slice(m[0].length);const v=numbers(m[2]),[a,b,c]=v;let t;
    switch(m[1]){
      case 'matrix':if(v.length===6)t=v;break;
      case 'translate':if(v.length===1||v.length===2)t=[1,0,0,1,a,b??0];break;
      case 'scale':if(v.length===1||v.length===2)t=[a,0,0,b??a,0,0];break;
      case 'rotate':if(v.length===1||v.length===3){const q=a*Math.PI/180,co=Math.cos(q),si=Math.sin(q);t=[co,si,-si,co,0,0];if(v.length===3)t=multiply(multiply([1,0,0,1,b,c],t),[1,0,0,1,-b,-c]);}break;
      case 'skewX':if(v.length===1)t=[1,0,Math.tan(a*Math.PI/180),1,0,0];break;
      case 'skewY':if(v.length===1)t=[1,Math.tan(a*Math.PI/180),0,1,0,0];break;
    }
    if(!t)throw Error('Transformation SVG non prise en charge : '+m[1]);
    result=multiply(result,t);
  }
  return result;
}
const map=(m,x,y)=>[finite(m[0]*x+m[2]*y+m[4]),finite(m[1]*x+m[3]*y+m[5])];
// Conversion des arcs elliptiques en cubiques (portions de 90° maximum).
function arc(x,y,rx,ry,angle,large,sweep,X,Y){
  if(x===X&&y===Y)return [];
  rx=Math.abs(rx);ry=Math.abs(ry);if(!rx||!ry)return [['L',X,Y]];
  const phi=angle*Math.PI/180,co=Math.cos(phi),si=Math.sin(phi),dx=(x-X)/2,dy=(y-Y)/2;
  const xp=co*dx+si*dy,yp=-si*dx+co*dy;
  const scale=Math.hypot(xp/rx,yp/ry);if(scale>1){rx*=scale;ry*=scale;}
  const u=xp/rx,v=yp/ry,den=u*u+v*v;
  if(!den)return [['L',X,Y]];
  const k=(large===sweep?-1:1)*Math.sqrt(Math.max(0,(1-den)/den));
  const cxp=k*rx*v,cyp=-k*ry*u,cx=co*cxp-si*cyp+(x+X)/2,cy=si*cxp+co*cyp+(y+Y)/2;
  const start=Math.atan2((yp-cyp)/ry,(xp-cxp)/rx),end=Math.atan2((-yp-cyp)/ry,(-xp-cxp)/rx);
  let delta=end-start;if(sweep&&delta<0)delta+=2*Math.PI;if(!sweep&&delta>0)delta-=2*Math.PI;
  const count=Math.max(1,Math.ceil(Math.abs(delta)/(Math.PI/2))),step=delta/count;
  const pt=(a,b)=>[cx+co*rx*a-si*ry*b,cy+si*rx*a+co*ry*b];
  const out=[];for(let i=0;i<count;i++){
    const a=start+i*step,b=a+step,t=4/3*Math.tan(step/4);
    out.push(['C',...pt(Math.cos(a)-t*Math.sin(a),Math.sin(a)+t*Math.cos(a)),...pt(Math.cos(b)+t*Math.sin(b),Math.sin(b)-t*Math.cos(b)),...(i===count-1?[X,Y]:pt(Math.cos(b),Math.sin(b)))]);
  }return out;
}
// Tokenisation progressive : reconnaît aussi les drapeaux A concaténés (01).
export function normalizePath(d,m=identity){
  let rest=d.trim(),cmd='',x=0,y=0,sx=0,sy=0,last='',cubic=null,quad=null,current=[],parts=[],segments=0;
  const number=new RegExp('^'+NUM);
  const trim=()=>{rest=rest.replace(/^[\s,]+/,'');};
  const read=(flag=false)=>{trim();const match=(flag?/^[01]/:number).exec(rest);if(!match)throw Error('Commande SVG incomplète ou invalide.');rest=rest.slice(match[0].length);return finite(Number(match[0]));};
  const emit=(kind,...v)=>{const a=[];for(let i=0;i<v.length;i+=2)a.push(...map(m,v[i],v[i+1]));current.push(kind+(a.length?' '+a.map(fmt).join(' '):''));if(kind==='L'||kind==='C')segments++;};
  const flush=()=>{if(segments)parts.push(current.join(' '));current=[];segments=0;};
  while(rest){
    trim();if(!rest)break;
    if(/^[A-Za-z]/.test(rest)){cmd=rest[0];rest=rest.slice(1);}else if(!cmd)throw Error('Commande SVG manquante.');
    const type=cmd.toUpperCase(),rel=cmd!==type;
    const point=()=>{const a=read(),b=read();return [a+(rel?x:0),b+(rel?y:0)];};
    if(type==='M'){const p=point();flush();[x,y]=p;sx=x;sy=y;emit('M',x,y);cmd=rel?'l':'L';}
    else if(type==='Z'){if(!current.length)throw Error('Fermeture de chemin inattendue.');emit('Z');flush();x=sx;y=sy;cmd='';}
    else {
      if(!current.length){if(last!=='Z')throw Error('Un chemin doit commencer par M.');sx=x;sy=y;emit('M',x,y);}
      let p;
      switch(type){
        case 'L':p=point();emit('L',...p);break;
        case 'H':p=[read()+(rel?x:0),y];emit('L',...p);break;
        case 'V':p=[x,read()+(rel?y:0)];emit('L',...p);break;
        case 'C':{const a=point(),b=point();p=point();emit('C',...a,...b,...p);cubic=b;break;}
        case 'S':{const a=(last==='C'||last==='S')?[2*x-cubic[0],2*y-cubic[1]]:[x,y],b=point();p=point();emit('C',...a,...b,...p);cubic=b;break;}
        case 'Q':case 'T':{const q=type==='Q'?point():(last==='Q'||last==='T')?[2*x-quad[0],2*y-quad[1]]:[x,y];p=point();emit('C',x+2*(q[0]-x)/3,y+2*(q[1]-y)/3,p[0]+2*(q[0]-p[0])/3,p[1]+2*(q[1]-p[1])/3,...p);quad=q;break;}
        case 'A':{const rx=read(),ry=read(),angle=read(),large=read(true),sweep=read(true);p=point();for(const [kind,...v] of arc(x,y,rx,ry,angle,large,sweep,...p))emit(kind,...v);break;}
        default:throw Error('Commande SVG non prise en charge : '+type);
      }
      [x,y]=p;
    }
    last=type;
  }flush();return parts;
}
function shapeData(e){
  const get=(k,def=0)=>{const s=e.getAttribute(k);if(s==null)return def;const m=new RegExp('^\\s*('+NUM+')(?:px)?\\s*$').exec(s);if(!m)throw Error('Dimension de forme non prise en charge : '+k);return finite(Number(m[1]));};
  switch(e.localName){
    case 'path':return e.getAttribute('d')||'';
    case 'line':return `M ${get('x1')} ${get('y1')} L ${get('x2')} ${get('y2')}`;
    case 'polyline':case 'polygon':{const a=numbers(e.getAttribute('points')||'');if(a.length<4||a.length%2)throw Error('Polygone ou polyligne invalide.');return `M ${a.join(' ')}${e.localName==='polygon'?' Z':''}`;}
    case 'rect':{const x=get('x'),y=get('y'),w=get('width'),h=get('height');if(w<=0||h<=0)throw Error('Rectangle sans surface.');const rx=Math.min(w/2,Math.max(0,get('rx',get('ry')))),ry=Math.min(h/2,Math.max(0,get('ry',get('rx'))));if(!rx||!ry)return `M ${x} ${y} H ${x+w} V ${y+h} H ${x} Z`;return `M ${x+rx} ${y} H ${x+w-rx} A ${rx} ${ry} 0 0 1 ${x+w} ${y+ry} V ${y+h-ry} A ${rx} ${ry} 0 0 1 ${x+w-rx} ${y+h} H ${x+rx} A ${rx} ${ry} 0 0 1 ${x} ${y+h-ry} V ${y+ry} A ${rx} ${ry} 0 0 1 ${x+rx} ${y} Z`;}
    case 'circle':case 'ellipse':{const x=get('cx'),y=get('cy'),rx=e.localName==='circle'?get('r'):get('rx'),ry=e.localName==='circle'?rx:get('ry');if(rx<=0||ry<=0)throw Error('Ellipse sans surface.');return `M ${x+rx} ${y} A ${rx} ${ry} 0 0 1 ${x-rx} ${y} A ${rx} ${ry} 0 0 1 ${x+rx} ${y} Z`;}
    default:throw Error('Élément non pris en charge : '+e.localName+'. Convertissez-le en chemin SVG.');
  }
}
const units={px:1,mm:96/25.4,cm:96/2.54,in:96,pt:96/72,pc:16};
function dimension(s){if(s==null)return null;const m=new RegExp('^\\s*('+NUM+')(px|mm|cm|in|pt|pc)?\\s*$').exec(s);if(!m||Number(m[1])<=0)throw Error('Dimensions du SVG non prises en charge (utilisez des dimensions fixes).');return {text:m[1]+(m[2]||''),px:finite(Number(m[1])*(units[m[2]]||1))};}
export function importSvg(text){
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('Déclaration XML externe interdite.');
  const doc=new DOMParser().parseFromString(text,'image/svg+xml'),root=doc.documentElement;
  if(doc.querySelector('parsererror')||root.localName!=='svg'||root.namespaceURI!==NS)throw Error('Le fichier n’est pas un SVG valide.');
  const width=dimension(root.getAttribute('width')),height=dimension(root.getAttribute('height'));
  const view=root.hasAttribute('viewBox')?numbers(root.getAttribute('viewBox')):[0,0,width?.px??300,height?.px??150];
  if(view.length!==4||view[2]<=0||view[3]<=0)throw Error('viewBox SVG invalide.');
  const paths=[];
  function walk(e,parent,depth){
    if(depth>100)throw Error('SVG trop imbriqué.');
    if(e.namespaceURI!==NS)throw Error('Contenu externe ou non SVG non pris en charge.');
    if(['title','desc','metadata','defs'].includes(e.localName))return;
    const style=e.getAttribute('style')||'';
    if(e.getAttribute('display')==='none'||e.getAttribute('visibility')==='hidden'||e.getAttribute('opacity')==='0'||/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|\s*$))/i.test(style))return;
    if(['clip-path','mask','filter'].some(k=>e.hasAttribute(k)&&e.getAttribute(k)!=='none')||/(?:clip-path|mask|filter|transform)\s*:/i.test(style))throw Error('Effet ou transformation CSS non pris en charge. Convertissez le dessin en chemins simples.');
    const matrix=multiply(parent,transform(e.getAttribute('transform')||''));
    if(e===root||e.localName==='g'){for(const child of e.children)walk(child,matrix,depth+1);return;}
    paths.push(...normalizePath(shapeData(e),matrix));
    if(paths.length>20000)throw Error('Trop de chemins dans ce SVG.');
  }
  walk(root,identity,0);if(!paths.length)throw Error('Aucun tracé vectoriel éditable trouvé.');
  const w=width?.text??fmt(view[2]),h=height?.text??fmt(view[3]);
  // Les seules données réinsérées sont des nombres normalisés et des commandes géométriques.
  const svg=`<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="${view.map(fmt).join(' ')}"><g fill="none" stroke="#000000" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">${paths.map(d=>`<path d="${d}"/>`).join('')}</g></svg>`;
  return {svg,paths:paths.length,closed:paths.filter(d=>d.endsWith(' Z')).length};
}
