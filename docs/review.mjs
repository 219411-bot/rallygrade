// Only the last two complete scans of this File are held in memory.
// A crop can be rescored for either hand, or a different floor line, without inference.
export class ScanCache {
  #entries=[]
  clear(){this.#entries=[]}
  read(file,cfg){
    const start=cfg.start,end=start+cfg.duration
    const entry=this.#entries.find(x=>x.file===file&&x.key===scanKey(cfg)&&
      start>=x.start&&end<=x.end+1e-6)
    if(!entry)return null
    if(entry.start===start&&entry.end===end)return entry.rows
    return entry.rows.filter(f=>f.t>=start&&f.t<end)
  }
  save(file,cfg,rows){
    if(!rows.length)return
    this.#entries.unshift({file,key:scanKey(cfg),start:cfg.start,end:cfg.start+cfg.duration,rows})
    this.#entries.length=Math.min(2,this.#entries.length)
  }
}
const scanKey=c=>JSON.stringify([c.rect,c.tiles,c.aspect])
export const reviewKey=c=>JSON.stringify([scanKey(c),c.net,c.side,c.hand,c.mirrored,c.start,c.duration])
export const kinds=['未分类','杀球','吊球','高远球','平抽','挑球','网前球','发球','其他']

// Convert two post bases into the floor-line heights at the left/right image edges.
export function netThrough(p,q){
  const [[x,y],[u,v]]=[p,q].sort((a,b)=>a[0]-b[0])
  if(![x,y,u,v].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||u-x<.12)
    throw Error('请点相隔较远的两根网柱底部。')
  const slope=(v-y)/(u-x)
  if(Math.abs(slope)>.4)throw Error('两点高差过大，请确认点击的是同一球网两端的地面。')
  return [y-slope*x,y+slope*(1-x)]
}
export function breakdown(rows,tracking,cfg,highlights){
  const {start,duration}=cfg
  const excluded=new Set(cfg.excluded)
  const count=Math.max(1,Math.min(48,Math.ceil(duration/3)))
  const bins=Array.from({length:count},(_,i)=>({t:start+i*duration/count,total:0,valid:0,shots:[]}))
  const at=t=>bins[Math.min(count-1,Math.max(0,Math.floor((t-start)/duration*count)))]
  for(const r of rows)at(r.t).total++
  const horizontal=[0,0,0]
  for(const f of tracking.frames){
    at(f.t).valid++
    const x=f.hip[0]/cfg.aspect
    horizontal[Math.min(2,Math.max(0,Math.floor(x*3)))]++
  }
  const kept=highlights.filter(s=>s.id!=null&&!excluded.has(s.id))
  const counts={}
  const latency=[]
  let high=0,complete=0
  for(const s of kept){
    const m=s.analysis
    at(s.t).shots.push(s)
    if(m?.pattern==='高位挥拍')high++
    if(m?.pre&&m.post)complete++
    if(Number.isFinite(m?.ready))latency.push(m.ready)
    const type=s.kind||kinds[0]
    counts[type]=(counts[type]||0)+1
  }
  latency.sort((a,b)=>a-b)
  const n=latency.length
  const ready=n?Number(((latency[Math.floor(n/2)]+latency[Math.floor((n-1)/2)])/2).toFixed(2)):null
  const noPose=rows.reduce((n,f)=>n+Number(!f.people.length),0)
  const rejected=rows.length-noPose-tracking.wrongSide-tracking.ambiguous-tracking.frames.length
  return {bins,horizontal,high,complete,counts,ready,readySamples:n,noPose,rejected}
}

export function sheet(report,measurements){
  const c=report.config
  const header=['时间(秒)','半场','本人持拍手','镜像校正','计入估级','手标球路','动作候选','持拍肘角(度)','画面躯干偏斜(度)','站距/躯干','再次准备(秒)','终点时间(秒)','区间均速(km/h)','估计下界','估计上界']
  const identity=[c.side==='far'?'远场':'近场',c.hand==='right'?'右手':'左手',c.mirrored?'是':'否']
  const rows=report.highlights.filter(h=>h.id!=null).map(h=>{
    const m=h.analysis
    return [h.t,...identity,c.excluded.includes(h.id)?'否':'是',h.kind||kinds[0],m?.pattern,
      m?.strike?.elbow,m?.strike?.lean,m?.strike?.stance,m?.ready,'','','','']
  })
  for(const m of measurements)if(m.side===c.side)rows.push([m.a.t,...identity,'测速记录',m.type,'','','','','',m.b.t,m.result.kmh,...m.result.range])
  rows.sort((a,b)=>a[0]-b[0])
  return '\uFEFF'+[header,...rows].map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
}
