import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const geom=source.slice(source.indexOf('const {parsePathData,'),source.indexOf('const {vectorizeCut,'));
const helper=source.slice(source.indexOf('// V10.3 : édition topologique'),source.indexOf('const {createCurveEditor}'));
const {parsePathData:p,pathData,joinBothEnds,connectOneSegment}=new Function(geom+helper+';return {parsePathData,pathData,joinBothEnds,connectOneSegment};')();
test('parallel paths close without crossing',()=>{
 const a=[p('M 0 0 L 10 0'),p('M 0 5 L 10 5')];assert.equal(joinBothEnds(a,0,1),0);assert.equal(pathData(a[0]),'M 0 0 L 10 0 L 10 5 L 0 5 Z');assert.equal(a.length,1);
});
test('reversed cubic handles preserved',()=>{
 const a=[p('M 0 0 L 10 0'),p('M 0 5 C 2 7 8 7 10 5')];joinBothEnds(a,0,1);assert.equal(pathData(a[0]),'M 0 0 L 10 0 L 10 5 C 8 7 2 7 0 5 Z');
});
test('manual bridge merges paths',()=>{
 const a=[p('M 0 0 L 10 0'),p('M 20 0 L 30 0')];connectOneSegment(a,{x:10,y:0,path:0,node:1},{x:20,y:0,path:1,node:0});assert.equal(pathData(a[0]),'M 0 0 L 10 0 L 20 0 L 30 0');assert.equal(a.length,1);
});
test('manual extension and independent segment',()=>{
 const a=[p('M 0 0 L 10 0')];connectOneSegment(a,{x:0,y:0,path:0,node:0},{x:-5,y:0});assert.equal(pathData(a[0]),'M 10 0 L 0 0 L -5 0');connectOneSegment(a,{x:3,y:4},{x:5,y:6});assert.equal(pathData(a[1]),'M 3 4 L 5 6');
});
test('manual closure',()=>{
 const a=[p('M 0 0 L 10 0 L 10 10')];connectOneSegment(a,{x:0,y:0,path:0,node:0},{x:10,y:10,path:0,node:2});assert.equal(pathData(a[0]),'M 0 0 L 10 0 L 10 10 Z');
});
test('reject closed paths and zero-length free segment',()=>{
 const a=[p('M 0 0 L 10 0 L 10 10 Z'),p('M 0 5 L 10 5')];assert.equal(joinBothEnds(a,0,1),-1);assert.equal(connectOneSegment(a,{x:1,y:2},{x:1,y:2}),-1);assert.equal(a.length,2);
});
test('coincident endpoints merge without zero length segment',()=>{
 const a=[p('M 0 0 L 10 0'),p('M 10 0 L 20 0')];connectOneSegment(a,{x:10,y:0,path:0,node:1},{x:10,y:0,path:1,node:0});assert.equal(pathData(a[0]),'M 0 0 L 10 0 L 20 0');
});
