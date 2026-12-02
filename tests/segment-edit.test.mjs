import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Exercise the exact helpers shipped in the deployed app, not copies.
const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
const geom=source.slice(source.indexOf('const {parsePathData,'),source.indexOf('const {vectorizeCut,'));
const helper=source.slice(source.indexOf('// V10.2 : édition topologique'),source.indexOf('const {createCurveEditor}'));
const {parsePathData,pathData,removeSegment,segmentCount,segmentData}=new Function(geom+helper+';return {parsePathData,pathData,removeSegment,segmentCount,segmentData};')();
const p=parsePathData;
test('closed contour opens with no replacement segment',()=>{
  const a=p('M 0 0 L 10 0 L 10 10 L 0 10 Z');
  const [b]=removeSegment(a,1);
  assert.equal(pathData(b),'M 10 10 L 0 10 L 0 0 L 10 0');
  assert.equal(a.closed,true);assert.equal(segmentCount(a),4);
});
test('closing segment can be removed',()=>{
  const [b]=removeSegment(p('M 0 0 L 10 0 L 10 10 Z'),2);
  assert.equal(pathData(b),'M 0 0 L 10 0 L 10 10');
});
test('open path splits into two independent paths',()=>{
  assert.deepEqual(removeSegment(p('M 0 0 L 10 0 L 20 0 L 30 0'),1).map(pathData),['M 0 0 L 10 0','M 20 0 L 30 0']);
});
test('first, last and sole segment',()=>{
  const a=p('M 0 0 L 10 0 L 20 0');
  assert.deepEqual(removeSegment(a,0).map(pathData),['M 10 0 L 20 0']);
  assert.deepEqual(removeSegment(a,1).map(pathData),['M 0 0 L 10 0']);
  assert.deepEqual(removeSegment(p('M 0 0 L 10 0'),0),[]);
});
test('remaining cubic handles are preserved',()=>{
  const a=p('M 0 0 C 1 4 9 4 10 0 C 11 4 19 4 20 0 C 21 4 29 4 30 0');
  const b=removeSegment(a,1);
  assert.deepEqual(b.map(pathData),['M 0 0 C 1 4 9 4 10 0','M 20 0 C 21 4 29 4 30 0']);
  assert.equal(b[0].nodes.at(-1).out,null);assert.equal(b[1].nodes[0].in,null);
  assert.equal(segmentData(a,1),'M 10 0 C 11 4 19 4 20 0');
});
test('explicit cubic closure has no duplicate endpoint',()=>{
  const a=p('M 0 0 L 10 0 L 10 10 C 6 10 0 5 0 0 Z');
  assert.equal(segmentCount(a),3);
  assert.equal(segmentData(a,2),'M 10 10 C 6 10 0 5 0 0');
  assert.equal(pathData(a),'M 0 0 L 10 0 L 10 10 C 6 10 0 5 0 0 Z');
});
test('invalid indices do not modify geometry',()=>{
  const a=p('M 0 0 L 10 0');assert.equal(removeSegment(a,-1),null);assert.equal(removeSegment(a,1),null);
});
