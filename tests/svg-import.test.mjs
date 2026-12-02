import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePath} from '../web/svg-import.js';
import {parsePathData,pathData} from '../web/bezier-model.js';
test('réouverture d’un tracé fermé produit par l’application',()=>{
 const d='M 0 0 L 10 0 L 10 10 Z';assert.deepEqual(normalizePath(d),[d]);assert.equal(pathData(parsePathData(d)),d);
});
test('séparation des sous-chemins relatifs et absolus',()=>{
 assert.deepEqual(normalizePath('M 10 10 l 10 0 z m 30 20 l 5 0'),['M 10 10 L 20 10 Z','M 40 30 L 45 30']);
});
test('transformations affines et commandes horizontales/verticales',()=>{
 assert.deepEqual(normalizePath('M 0 0 H 10 V 20',[2,0,0,3,5,7]),['M 5 7 L 25 7 L 25 67']);
});
test('courbes quadratiques et tangentes réfléchies',()=>{
 const d=normalizePath('M 0 0 Q 3 6 6 0 T 12 0')[0];assert.equal(d,'M 0 0 C 2 4 4 4 6 0 C 8 -4 10 -4 12 0');
});
test('arc avec drapeaux compacts, éditable comme courbes cubiques',()=>{
 const d=normalizePath('M 10 0 A 10 10 0 0110 20')[0];assert.match(d,/ C /);const p=parsePathData(d);assert.equal(p.nodes.at(-1).x,10);assert.equal(p.nodes.at(-1).y,20);
});
test('erreur sur une commande invalide ou incomplète',()=>{
 assert.throws(()=>normalizePath('M 0 0 L 4'));assert.throws(()=>normalizePath('L 0 1'));assert.throws(()=>normalizePath('M 0 0 X 1 1'));
});
