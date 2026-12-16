// Normalized 2D landmarks: nose, left/right shoulder, elbow, wrist, hip, knee, ankle.
// All distances use crop-height units. These rules are exploratory, not fitted probabilities.
export const RULES = '0.3.0'
const mean = xs => xs.reduce((a,b)=>a+b,0)/xs.length
const clamp = x => Math.max(0,Math.min(1,x))
const norm = (x,a,b) => clamp((x-a)/(b-a))
const med = xs => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const dist = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1])
const mid = (a,b) => [(a[0]+b[0])/2,(a[1]+b[1])/2]
function angle(a,b,c){
  const ab=dist(a,b),bc=dist(b,c)
  if(ab*bc<.00001)return 0
  return Math.acos(Math.min(1,Math.max(-1,(ab*ab+bc*bc-dist(a,c)**2)/(2*ab*bc))))*180/Math.PI
}
function candidate(raw,aspect,side,hand,t){
  const p=raw.map(([x,y,v])=>[x*aspect,y,v])
  const sh=mid(p[1],p[2]),hip=mid(p[7],p[8]),foot=mid(p[11],p[12])
  const h=dist(sh,hip),width=dist(p[1],p[2]),scale=Math.max(h,width*1.15)
  const torso=mean([1,2,7,8].map(k=>p[k][2]))
  const feet=mean([11,12].map(k=>p[k][2]))
  const far=side==='far'
  if(torso<.73 || feet<.40 || h<.07 || h>(far ? .24:.42) || sh[1]<.02 ||
     foot[1]<.40 || foot[1]>1.045 || foot[1]-hip[1]<h*.52 || hip[1]<sh[1] ||
     hip[0]<0 || hip[0]>aspect || scale>h*2.3)return null
  const j=hand==='left'?1:2
  const wrist=p[j+4],arm=mid(p[j],p[j+2])
  const reliable=Math.min(p[j][2],p[j+2][2],wrist[2])>.38 &&
      dist(wrist,p[j])<2.25*scale && wrist[1]>-.04 && wrist[1]<1.04
  const span=Math.abs(p[11][0]-p[12][0])/scale
  const bend=180-mean([angle(p[7],p[9],p[11]),angle(p[8],p[10],p[12])])
  const tilt=Math.abs(sh[0]-hip[0])/h
  const quality=.36*torso+.33*feet+.16*(1-clamp(Math.abs(h-(far ? .155:.215))/.14))
                 +.15*(1-clamp(Math.abs(foot[1]-.80)/.42))
  return {t,raw,hip,h,scale,sh,wrist,arm,reliable,span,bend,tilt,quality,
          relative:[wrist[0]-sh[0],wrist[1]-sh[1]],
          reach:(sh[1]-wrist[1])/scale, elbow:angle(p[j],p[j+2],wrist)}
}
// The court divider is the floor under the net, NOT the visible top tape.
// Skip rather than fill a gap with the opponent.
export function inHalf(raw,{side,net,rect}){
  if(!net||!rect)return true // legacy records without a court reference
  const [l,t,r,b]=rect
  if(!['near','far'].includes(side))return false
  const feet=[raw[11],raw[12]].filter(p=>p[2]>=.50)
  if(!feet.length)return false
  return feet.every(([u,v])=>{
    if(u<0||u>1||v<=0||v>1)return false
    const x=l+(r-l)*u,y=t+(b-t)*v
    const line=net[0]*(1-x)+net[1]*x
    return side==='far'?y<line-.013:y>line+.013
  })
}
// A mirror exchanges anatomical labels. Keep pixel positions and court coordinates intact.
const mirrorOrder=[0,2,1,4,3,6,5,8,7,10,9,12,11]
export function anatomical(points,mirrored){
  return mirrored?mirrorOrder.map(i=>points[i]):points
}
export function track(rows,config){
  const {aspect,side,hand}=config
  let prev=null,ambiguous=0,wrongSide=0
  const frames=[]
  for(const {t,people} of rows){
    const eligible=people.filter(p=>inHalf(p,config))
    if(people.length&&!eligible.length)wrongSide++
    const list=eligible.map(p=>candidate(anatomical(p,config.mirrored),aspect,side,hand,t)).filter(Boolean)
    const recent=prev && t-prev.t<.48
    for(const f of list){
      f.fit=f.quality
      if(recent){
        const gap=dist(f.hip,prev.hip)/prev.scale
        if(gap>1.05+3.0*(t-prev.t) || f.h/prev.h>1.85 || f.h/prev.h<.54)f.fit=-1
        else f.fit-=.16*gap+.2*Math.abs(Math.log(f.scale/prev.scale))
      }
    }
    list.sort((a,b)=>b.fit-a.fit)
    const f=list[0]
    if(!f || f.fit<.44)continue
    // Duplicate detections from overlapping tiles are fine, multiple distinct players are not.
    if(list.some(g=>g.quality>.70 && dist(g.hip,f.hip)>f.scale*.85 && g.fit>f.fit-.20)){
      ambiguous++; continue
    }
    frames.push(f);prev=f
  }
  return {frames,ambiguous,wrongSide}
}
const percent = x=>Math.round(100*x)
function metric(name,values,explanation,advice){
  return {name,n:values.length,value:values.length?percent(mean(values)):null,explanation,advice}
}
// A track is immutable for one review. Changing a hand, net or side creates a new track.
const motionByTrack=new WeakMap()
function extract(F){
  if(motionByTrack.has(F))return motionByTrack.get(F)
  let events=[]
  const center=med(F.map(f=>f.hip[0]))
  // A wrist-speed peak with a visible arm and a coherent movement in the adjacent sample.
  for(let i=1;i<F.length-1;i++){
    const a=F[i-1],b=F[i],c=F[i+1]
    if(!a.reliable||!b.reliable||!c.reliable||b.t-a.t>.20||c.t-b.t>.20)continue
    const h=med([a.scale,b.scale,c.scale])
    const jump=dist(a.relative,b.relative)/h, next=dist(c.relative,b.relative)/h
    const speed=jump/(b.t-a.t)
    if(speed<4.2 || jump>2.8 || next<.14 || dist(a.hip,b.hip)>h*.74 ||
       b.tilt>.78 || Math.max(a.reach,b.reach,c.reach)<-.36 || dist(a.arm,c.arm)<.075*h)continue
    const peak=[a,b,c].sort((u,v)=>v.reach-u.reach)[0]
    const event={i,t:b.t,speed,peak}
    if(events.length && b.t-events.at(-1).t<.66){
      if(speed>events.at(-1).speed && b.t-events.at(-1).t<.32)events[events.length-1]=event
    }else events.push(event)
  }
  const features={center,allEvents:events}
  motionByTrack.set(F,features)
  return features
}
export function assess(rows,config,tracked=track(rows,config)){
  const {frames:F,ambiguous,wrongSide}=tracked, N=rows.length
  const cover=F.length/Math.max(1,N)
  const dur=N?rows.at(-1).t-rows[0].t:0
  const {center,allEvents}=extract(F)
  const excluded=new Set(config.excluded)
  const events=allEvents.filter(e=>!excluded.has(e.t))
  const high=[],back=[],base=[],guard=[]
  for(const e of events){
    const b=F[e.i],r=e.peak
    const after=[]
    for(let k=e.i+1;k<F.length && F[k].t-b.t<1.28;k++){
      if(F[k].t-F[k-1].t>.28)break
      if(F[k].t-b.t>=.35)after.push(F[k])
    }
    // Overhead sample. High contact point and elbow extension are 2D proxies.
    if(r.reach>.38)high.push(.55*norm(r.elbow,95,166)+.45*norm(r.reach,.42,1.38))
    if(after.length>=3){
      const prepared=after.filter(f=>f.t-b.t<=.98)
      if(prepared.length>=2){
        base.push(mean(prepared.map(f=>.50*norm(f.span,.42,1.25)+.5*norm(f.bend,4,30))))
        const arm=prepared.filter(f=>f.reliable)
        if(arm.length>=2)guard.push(mean(arm.map(f=>.65*norm(f.reach,-1.08,-.12)+.35*(1-norm(f.tilt,.15,.68)))))
      }
      const offset=Math.abs(b.hip[0]-center)/b.scale
      if(offset>.52){
        const late=after.slice(-3).map(f=>Math.abs(f.hip[0]-center)/b.scale)
        back.push(norm((offset-med(late))/offset,-.04,.73))
      }
    }
  }
  const metrics=[
    metric('高位伸展',high,'高位挥拍时的抬腕高度和肘部伸展。','回看高位球，观察是否在身体前上方充分伸展。'),
    metric('准备姿态',base,'挥拍后两脚间距与膝部弯曲的组合。','回看出拍后的站距和屈膝，观察下一步能否向两侧启动。'),
    metric('持拍复位',guard,'挥拍后持拍手相对肩部的高度和躯干侧倾。','观察出拍后是否及时收拍，减少长时间垂臂。'),
    metric('横向回位',back,'偏离常用站位后，横向距离缩小的程度。','回看边线救球后的第一步，注意下一拍的站位选择。')
  ]
  const usable=metrics.filter(m=>m.n>=3)
  const windows=new Set(events.map(e=>Math.floor((e.t-rows[0].t)/5))).size
  const issues=[]
  if(dur<11.8)issues.push('片段过短，请选至少 12 秒，建议包含多个完整回合。')
  if(cover<.22||F.length<65)issues.push('全身跟踪不足，请调小选区并保留头、脚及移动空间。')
  if(ambiguous>Math.max(8,N*.12))issues.push('多人重叠较多，请把选区缩到一名球员。')
  if(events.length<6||windows<3)issues.push('连续挥拍样本太少，请确认持拍手或换一段多拍对抗。')
  if(usable.length<3)issues.push('可观察的技术维度不足，请保留挥拍后约一秒的移动。')
  const highlights=allEvents.map(e=>({t:e.peak.t,id:e.t,points:e.peak.raw,label:e.peak.reach>.38?'高位挥拍候选':'挥拍候选'}))
  if(!highlights.length && F.length)for(const frac of [.2,.5,.8]){
    const f=F[Math.floor(frac*F.length)]
    highlights.push({t:f.t,points:f.raw,label:'跟踪抽样'})
  }
  const result={version:RULES,level:null,range:null,issues,metrics,highlights:highlights.sort((a,b)=>a.t-b.t),
    frames:N,valid:F.length,coverage:percent(cover),ambiguous,wrongSide,events:events.length,windows,
    duration:Math.round(dur),quality:'不足',config}
  if(issues.length)return result
  // Deliberately broad bands. Benchmarks must be replaced with coach-labelled data.
  const weights=[.30,.25,.25,.20]
  let sum=0,total=0
  metrics.forEach((m,i)=>{if(m.n>=3){sum+=weights[i]*m.value; total+=weights[i]}})
  const score=sum/total
  let level=1+[26,40,55,69,82].filter(v=>score>=v).length
  const limited=cover<.50||events.length<14||windows<5||usable.length<4
  if(limited)level=Math.min(level,4)
  else if(high.length<8 || back.length<6 || events.length<25)level=Math.min(level,5)
  const lo=Math.max(1,level-1),hi=Math.min(6,level+1)
  Object.assign(result,{level,range:[lo,hi],score:Math.round(score*10)/10,quality:limited?'有限':'较多'})
  return result
}
