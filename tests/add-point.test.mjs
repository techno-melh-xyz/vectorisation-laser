import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const geom=source.slice(source.indexOf('const {parsePathData,'),source.indexOf('const {vectorizeCut,'));
const helper=source.slice(source.indexOf('// V10.3 : édition topologique'),source.indexOf('const {createCurveEditor}'));
const {parsePathData,pathData,segmentControls,insertSegmentNode,nearestSegmentT}=new Function(geom+helper+';return {parsePathData,pathData,segmentControls,insertSegmentNode,nearestSegmentT};')();
const evaluate=(c,t)=>{const u=1-t;return {x:u**3*c[0].x+3*u*u*t*c[1].x+3*u*t*t*c[2].x+t**3*c[3].x,y:u**3*c[0].y+3*u*u*t*c[1].y+3*u*t*t*c[2].y+t**3*c[3].y};};
const near=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<1e-6);
test('insertion sur un segment droit au clic projeté',()=>{
 const p=parsePathData('M 0 0 L 10 0');const t=nearestSegmentT(p,0,{x:3,y:2});assert.ok(Math.abs(t-.3)<1e-6);assert.equal(insertSegmentNode(p,0,.3),1);assert.equal(pathData(p),'M 0 0 L 3 0 L 10 0');
});
test('subdivision cubique sans changement de forme, pour chaque paramètre',()=>{
 for(const t of [.1,.4,.85]){
  const p=parsePathData('M 0 0 C 0 20 20 -10 30 5');const c=segmentControls(p,0).map(v=>({...v}));
  const click=evaluate(c,t);assert.ok(Math.abs(nearestSegmentT(p,0,click)-t)<1e-6);
  assert.equal(insertSegmentNode(p,0,t),1);
  const left=segmentControls(p,0),right=segmentControls(p,1);
  for(let i=0;i<=100;i++){const u=i/100;near(evaluate(c,u),u<=t?evaluate(left,u/t):evaluate(right,(u-t)/(1-t)));}
 }
});
test('insertion sur la fermeture d’un contour',()=>{
 const p=parsePathData('M 0 0 L 10 0 L 10 10 Z');assert.equal(insertSegmentNode(p,2,.5),3);assert.equal(pathData(p),'M 0 0 L 10 0 L 10 10 L 5 5 Z');assert.equal(p.closed,true);
});
test('indices et paramètres invalides ignorés',()=>{
 const p=parsePathData('M 0 0 L 10 0');for(const [i,t] of [[-1,.5],[1,.5],[0,0],[0,1],[0,NaN]])assert.equal(insertSegmentNode(p,i,t),-1);assert.equal(p.nodes.length,2);
});
