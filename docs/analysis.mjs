// Video clock in seconds. World coordinates in metres, origin at far-left singles corner.
export const COURT = {width:5.18, length:13.40, net:6.70, service:1.98}
const round=(n,d=2)=>Number(n.toFixed(d))
const median=arr=>[...arr].sort((a,b)=>a-b)[Math.floor(arr.length/2)]
export const clock=t=>Math.floor(Math.round(t*1000)/60000)+':'+((Math.round(t*1000)%60000)/1000).toFixed(3).padStart(6,'0')

export function flight({a,b,hz,margin=.5}){
  if(![a?.t,b?.t,hz,margin].every(Number.isFinite)||a.t<0||b.t<=a.t)
    throw Error('按先后顺序标出出拍和接球或落地时刻。')
  if(hz<1||hz>480||margin<0||margin>3)throw Error('请检查帧率与位置误差。')
  for(const p of [a,b]){
    if(![p.x,p.y,p.z].every(Number.isFinite)||p.z<0||p.z>5||p.x<0||p.x>COURT.width||p.y<0||p.y>COURT.length)
      throw Error('请在单打场内标记两个落地投影，并检查高度。')
  }
  if((a.y-COURT.net)*(b.y-COURT.net)>=0)throw Error('两点须分居球网两侧。')
  const dt=b.t-a.t, delta=2/hz
  if(dt*hz<4.999)throw Error('两次标记之间不足 5 个帧间隔，时间误差太大。')
  const ground=Math.hypot(a.x-b.x,a.y-b.y)
  const length=Math.hypot(ground,a.z-b.z)
  if(length<=2*margin)throw Error('估计距离相对标注误差太小，请重新定位。')
  const speed=length*3.6/dt
  // Triangle inequality for independent endpoint errors; one frame per endpoint.
  return {distance:round(length),ground:round(ground),seconds:round(dt,4),
    intervals:round(dt*hz,1),kmh:Math.round(speed),
    range:[Math.floor(3.6*(length-2*margin)/(dt+delta)),
           Math.ceil(3.6*(length+2*margin)/(dt-delta))]}
}

// Rectification of four floor intersections. Never apply directly to an airborne shuttle.
export function projection(corners,full=false){
  if(corners.length!==4||corners.some(p=>!p.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))
    throw Error('请按顺序在画面上选四个交点。')
  const [a,b,c,d]=corners
  if(a[0]>=b[0]||d[0]>=c[0]||a[1]>=d[1]||b[1]>=c[1])
    throw Error('请按远左、远右、近右、近左顺序重选。')
  const length=full?COURT.length:COURT.net+COURT.service
  const dest=[[0,0],[COURT.width,0],[COURT.width,length],[0,length]]
  const m=[]
  for(let i=0;i<4;i++){
    const [x,y]=corners[i],[X,Y]=dest[i],q=corners[(i+1)%4],r=corners[(i+2)%4]
    if((q[0]-x)*(r[1]-y)-(q[1]-y)*(r[0]-x)<.002)
      throw Error('标定区域太小或交点顺序不正确，请重选。')
    m.push([x,y,1,0,0,0,-X*x,-X*y,X],[0,0,0,x,y,1,-Y*x,-Y*y,Y])
  }
  for(let k=0;k<8;k++){
    let pivot=k
    for(let i=k+1;i<8;i++)if(Math.abs(m[i][k])>Math.abs(m[pivot][k]))pivot=i
    ;[m[k],m[pivot]]=[m[pivot],m[k]]
    const div=m[k][k]
    if(Math.abs(div)<1e-9)throw Error('请重新标定。')
    m[k]=m[k].map(v=>v/div)
    for(let i=0;i<8;i++)if(i!==k)m[i]=m[i].map((v,j)=>v-m[i][k]*m[k][j])
  }
  const h=m.map(r=>r[8])
  return ([x,y])=>{
    const z=h[6]*x+h[7]*y+1
    const X=(h[0]*x+h[1]*y+h[2])/z,Y=(h[3]*x+h[4]*y+h[5])/z
    if(!Number.isFinite(X+Y)||X< -1e-7||Y< -1e-7||X>COURT.width+1e-7||Y>COURT.length+1e-7)
      throw Error('投影落在单打界外，请核对标定点或直接点小球场。')
    return {x:round(X)||0,y:round(Y)||0}
  }
}

// Independent of the level rules. Missing body parts stay missing.
function pose(f){
  if(!f)return null
  const legs=[7,8,9,10,11,12].every(k=>f.raw[k][2]>=.55)
  return {t:f.t,elbow:f.reliable&&f.elbow>=25?Math.round(f.elbow):null,
    wrist:f.reliable?round(f.reach):null,lean:Math.round(Math.asin(Math.min(1,f.tilt))*180/Math.PI),
    stance:legs?round(f.span):null,bend:legs?Math.round(f.bend):null,points:f.raw}
}
export function describe(frames,t){
  let idx=0,end=frames.length
  while(idx<end){
    const mid=(idx+end)>>>1
    if(frames[mid].t<t-.001)idx=mid+1
    else end=mid
  }
  if(idx===frames.length||Math.abs(frames[idx].t-t)>.002)return null
  const peak=frames[idx]
  const local=[peak]
  for(const dir of [-1,1]){
    for(let j=idx+dir;j>=0&&j<frames.length;j+=dir){
      const f=frames[j]
      if(Math.abs(f.t-t)>1.18||Math.abs(f.t-frames[j-dir].t)>.28)break
      local.push(f)
    }
  }
  local.sort((a,b)=>a.t-b.t)
  const closest=(time,tolerance)=>local.filter(f=>Math.abs(f.t-time)<=tolerance)
    .sort((a,b)=>Math.abs(a.t-time)-Math.abs(b.t-time))[0]
  const pre=pose(closest(t-.36,.14)),strike=pose(peak),post=pose(closest(t+.56,.18))
  const after=local.filter(f=>f.t>=t+.3&&f.t<=t+1.05)
  const ready=after.find((f,i)=>{
    const ok=x=>x?.reliable&&x.reach>=-.52&&x.tilt<.38&&x.span>.55&&
      Math.min(x.raw[11][2],x.raw[12][2])>.55
    return ok(f)&&ok(after[i+1])&&after[i+1].t-f.t<=.20
  })
  const speed=[]
  for(let i=1;i<local.length;i++){
    const f=local[i],p=local[i-1],dt=f.t-p.t
    if(f.reliable&&p.reliable&&dt>.01&&dt<.21&&Math.abs(f.t-t)<=.27)
      speed.push(Math.hypot(f.relative[0]-p.relative[0],f.relative[1]-p.relative[1])/(median([f.scale,p.scale])*dt))
  }
  const high=strike.wrist!==null&&strike.wrist>.38
  const tips=[]
  if(high)tips.push(strike.elbow===null?'肘角投影不清，请结合慢放看持拍臂的伸展过程。':strike.elbow>=145?'高位样本中持拍臂较伸展。对照慢放，确认球在身体前上方还是身后。':'抬腕较高，但画面中肘部仍弯曲。查看紧接着的几帧，确认是不是还在引拍。')
  else if(strike.wrist!==null)tips.push('这一帧没有明显的高位抬腕。先确认是平抽、网前处理，还是没有采到最高点。')
  if(strike.lean>=25)tips.push('躯干在画面中偏斜较大。结合来球方向检查侧向伸展后能否及时站稳。')
  if(post?.stance!=null&&post.stance<.55)tips.push('随后的画面中双脚横向间距较小。检查是否正处在并步过渡，下一拍前有没有重新分开。')
  if(pre?.wrist!=null&&pre.wrist<-.8)tips.push('候选动作前持拍手位置较低，可以对比同类回合的举拍时机。')
  if(ready)tips.push('后续连续两帧出现举拍、分腿并保持躯干较直的姿态，可回看这一段衔接。')
  if(!post||!pre)tips.push('动作前后存在跟踪缺口，缺失阶段不作评价。')
  if(!tips.length)tips.push('对照慢放检查出拍后的第一步和下一拍的准备位置。')
  return {pre,strike,post,pattern:high?'高位挥拍':strike.wrist==null?'持拍手不清':strike.wrist<-.55?'低位处理':'肩部附近挥拍',
    ready:ready?round(ready.t-t,3):null,wristRate:speed.length?round(Math.max(...speed),1):null,tips}
}

// Inspect only MP4/MOV metadata boxes. Never read mdat into memory.
export async function frameRate(file){
  const view=async (pos,len)=>new DataView(await file.slice(pos,pos+len).arrayBuffer())
  async function find(start,end,name){
    let pos=start
    const out=[]
    for(let n=0;pos+8<=end&&n<512;n++){
      const h=await view(pos,16)
      let size=h.getUint32(0),header=8
      if(size===1){size=Number(h.getBigUint64(8));header=16}
      if(!size)size=end-pos
      if(size<header||pos+size>end)break
      if(String.fromCharCode(...new Uint8Array(h.buffer,4,4))===name)out.push([pos+header,pos+size])
      pos+=size
    }
    return out
  }
  const one=async (box,key)=>(await find(...box,key))[0]
  try{
    const moov=await one([0,file.size],'moov')
    for(const tr of await find(...moov,'trak')){
      const mdia=await one(tr,'mdia'),hdlr=await one(mdia,'hdlr')
      if((await view(hdlr[0]+8,4)).getUint32(0)!==0x76696465)continue
      const md=await view((await one(mdia,'mdhd'))[0],32)
      const scale=md.getUint32(md.getUint8(0)===1?20:12)
      const st=await one(await one(await one(mdia,'minf'),'stbl'),'stts')
      const count=(await view(st[0]+4,4)).getUint32(0)
      if(!count||count>100000||st[0]+8+count*8>st[1])return null
      const table=await view(st[0]+8,count*8)
      let ticks=0,frames=0,min=Infinity,max=0
      for(let i=0;i<count;i++){
        const n=table.getUint32(i*8),d=table.getUint32(i*8+4)
        ticks+=n*d;frames+=n;min=Math.min(min,d);max=Math.max(max,d)
      }
      const hz=scale*frames/ticks
      if(hz>=1&&hz<=480)return {hz:round(hz,4),variable:max-min>Math.max(1,min*.02)}
    }
  }catch{}
  return null
}
