import test from 'node:test'
import assert from 'node:assert/strict'
import {assess,track} from '../docs/score.mjs'

const opts={side:'far',hand:'left',aspect:1}
function sample(i,active=true,x=.5){
  const k=i%16
  const up=active && k===5
  const p=[[x,.2],[x+.06,.32],[x-.06,.32],
    [x+.11,up ? .22:.405],[x-.12,.39],[x+.15,up ? .10:k===6&&active ? .50:.35],
    [x-.12,.46],[x+.04,.48],[x-.04,.48],[x+.075,.63],[x-.075,.63],
    [x+.11,.8],[x-.11,.8]]
  return p.map(([a,b])=>[a,b,.98])
}
function rows(n,active=true){
  return Array.from({length:n},(_,i)=>({t:i/8,people:[sample(i,active)]}))
}
test('no pose or short clip cannot produce a grade',()=>{
  assert.equal(assess([],opts).level,null)
  assert.equal(assess(rows(80),opts).level,null)
  assert.equal(assess(rows(200).map(r=>({...r,people:[]})),opts).level,null)
})
test('static player is never graded just for standing',()=>{
  const r=assess(rows(300,false),opts)
  assert.equal(r.valid,300)
  assert.equal(r.level,null)
  assert.equal(r.events,0)
})
test('skip ambiguous candidates and allow tile duplicates',()=>{
  assert.equal(track([{t:0,people:[sample(1),sample(1)]}],opts).frames.length,1)
  assert.equal(track([{t:0,people:[sample(1,true,.25),sample(1,true,.75)]}],opts).ambiguous,1)
})
test('hand choice and manual review affect the result',()=>{
  const input=rows(256)
  const r=assess(input,opts)
  assert.ok(r.level>=1 && r.level<=4)
  assert.equal(r.events,16)
  assert.equal(assess(input,{...opts,hand:'right'}).level,null)
  const dropped=assess(input,{...opts,excluded:r.highlights.map(x=>x.id)})
  assert.equal(dropped.events,0)
  assert.equal(dropped.level,null)
})
test('foot occlusion is not treated as poor performance',()=>{
  const input=rows(256)
  input.forEach(({people:[p]})=>{p[11][2]=p[12][2]=.1})
  assert.equal(assess(input,opts).valid,0)
  assert.equal(assess(input,opts).level,null)
})
