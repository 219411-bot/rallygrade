import test from 'node:test'
import assert from 'node:assert/strict'
import {inHalf,track} from '../docs/score.mjs'
import {projection,describe,flight,frameRate,clock} from '../docs/analysis.mjs'
const cfg={side:'far',hand:'left',net:[.66,.66],rect:[0,0,1,1],aspect:1}
function player(t){
  return [[.5,0],[.45,.08],[.55,.08],[.4,.01],[.6,.17],[.35,-.06],[.62,.22],
    [.45,.23],[.55,.23],[.45,.33],[.55,.33],[.42,.43],[.58,.43]].map(([x,y])=>[x,t+y,.98])
}
const far=player(.1),near=player(.4)
test('同一帧中的两人按脚部位置分离，检测顺序不影响结果',()=>{
  for(const people of [[far,near],[near,far]]){
    for(const side of ['near','far']){
      const result=track([{t:0,people}],{...cfg,side})
      assert.equal(result.frames.length,1)
      assert.equal(result.frames[0].raw,side==='far'?far:near)
    }
  }
})
test('目标消失时不使用对手填补，切换半场双向验证',()=>{
  for(const side of ['near','far']){
    const opponent=side==='near'?far:near
    const out=track([{t:0,people:[far,near]},{t:2,people:[opponent]}],{...cfg,side})
    assert.equal(out.frames.length,1)
    assert.equal(out.wrongSide,1)
  }
})
test('还原裁剪坐标，遮挡、跨线或贴线时跳过',()=>{
  assert.ok(inHalf(near,{...cfg,rect:[.3,.3,.7,.65]}))
  const both=player(.1)
  both[11][1]=.71
  const hidden=player(.1)
  hidden[11][2]=hidden[12][2]=.25
  for(const p of [player(.23),hidden,both])for(const side of ['near','far'])
    assert.equal(inHalf(p,{...cfg,side}),false)
})
test('不跨过姿态断点计算挥拍后的动作',()=>{
  const F=track([0,.125,.25,.375,.5,1.125].map(t=>({t,people:[far]})),cfg).frames
  const m=describe(F,.5)
  assert.ok(m.pre)
  assert.equal(m.post,null)
  assert.equal(m.ready,null)
  assert.equal(describe(F,2),null)
})
test('全场与部分场地的透视校正',()=>{
  const c=[[.35,.2],[.65,.2],[.8,.8],[.2,.8]]
  assert.deepEqual(projection(c)(c[0]),{x:0,y:0})
  assert.deepEqual(projection(c)(c[2]),{x:5.18,y:8.68})
  assert.deepEqual(projection(c,true)(c[3]),{x:0,y:13.4})
  assert.throws(()=>projection(c)([0,0]))
  assert.throws(()=>projection(c.slice().reverse()))
  assert.throws(()=>projection([c[0],c[1],c[2],c[2]]))
})
test('区间均速包含高度差，范围随误差增大，反方向同速',()=>{
  const a={x:1,y:3,t:1,z:3},b={x:1,y:7,t:1.25,z:0}
  const input={a,b,hz:60,margin:.25}
  const out=flight(input)
  assert.equal(out.distance,5);assert.equal(out.kmh,72)
  assert.equal(flight({...input,a:{...b,t:1},b:{...a,t:1.25}}).kmh,72)
  const wide=flight({...input,margin:.75})
  assert.ok(wide.range[0]<out.range[0]&&wide.range[1]>out.range[1])
  for(const attrs of [{y:5},{t:1.04},{t:.9},{z:-1},{x:Infinity}])
    assert.throws(()=>flight({...input,b:{...b,...attrs}}))
})
test('异常帧率不猜测，时间四舍五入跨分钟',async()=>{
  assert.equal(await frameRate(new Blob(['bad'])),null)
  assert.equal(clock(59.99999),'1:00.000')
})

test('镜像录像按本人右手计算，球场远近及原始坐标不变',()=>{
  const frame={t:1,people:[near,far]}
  for(const side of ['far','near']){
    const p=side==='far'?far:near
    const get=(hand,mirrored)=>track([frame],{...cfg,hand,mirrored,side}).frames[0]
    const r=get('right',true)
    assert.deepEqual(r.wrist.slice(0,2),p[5].slice(0,2))
    assert.deepEqual(r.raw[6],p[5])
    assert.equal(r.elbow,get('left',false).elbow)
    assert.deepEqual(get('left',true).wrist,get('right',false).wrist)
    assert.notDeepEqual(r.wrist,get('right',false).wrist)
  }
})
