import {createLab} from './lab.mjs'
import {describe,frameRate} from './analysis.mjs'
import {assess,track} from './score.mjs'
import {seek,scan} from './browser.mjs'
import {ScanCache,reviewKey,kinds,netThrough,breakdown,sheet} from './review.mjs'
const cache=new ScanCache(),reviews=new Map()
let tracking,study,motion,page=0,begin=0,netFit=null,posts=null
const $=id=>document.getElementById(id)
const local=document.documentElement.dataset.local==='1'
const clip=$('clip'),box=$('box'),ctx=box.getContext('2d')
const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const radio=name=>document.querySelector('input[name="'+name+'"]:checked').value
const choose=(name,value)=>document.querySelector('input[name="'+name+'"][value="'+value+'"]').checked=true
const presets={near:[.08,.20,.92,.995],far:[.31,.33,.72,.664],custom:[.02,.04,.98,.98]}
const labels={near:'近场',far:'远场',custom:'自选'}
let fpsInfo=null,analysed=[],sessions=[]
const players=new Map()
function measurements(side,hand,mirrored){
  const key=side+'-'+hand+'-'+mirrored
  if(!players.has(key))players.set(key,[])
  return players.get(key)
}
let url,file,rect=presets.far.slice(),drag=null,control,rows=[],cfg,report,renderId=0
$('mode').textContent=local?'本机处理':'浏览器处理'
$('methodPrivacy').textContent=local?'仅发送到本机 127.0.0.1。分析结束或取消后会清除临时副本，强制退出时可能残留。':'网页首次运行会联网加载 MediaPipe 和模型。视频仅在当前浏览器中处理。'
$('help').onclick=()=>$('method').showModal()
$('exit').hidden=!local
$('exit').onclick=async()=>{
  if(control&&!confirm('要取消分析并退出吗？'))return
  control?.abort()
  try{
    const r=await fetch('/api/quit',{method:'POST'})
    if(!r.ok)throw Error()
    clip.pause();lab.pause()
    document.body.innerHTML='<main class="wrap"><h1>羽阶已退出</h1><p>现在可以关闭这个页面。下次双击启动文件即可。</p></main>'
  }catch{alert('服务未连接，请重新启动。')}
}
function message(s=''){$('message').textContent=s}
function draw(){
  if(!clip.videoWidth)return
  box.width=clip.videoWidth;box.height=clip.videoHeight
  const w=box.width,h=box.height,[x,y,r,b]=rect
  ctx.fillStyle='rgba(3,23,18,.49)'
  ctx.fillRect(0,0,w,h)
  ctx.clearRect(x*w,y*h,(r-x)*w,(b-y)*h)
  ctx.strokeStyle='#cbff66';ctx.lineWidth=Math.max(2,w/450)
  ctx.strokeRect(x*w,y*h,(r-x)*w,(b-y)*h)
  ctx.save()
  const [y0,y1]=line(),ny=y0*h
  ctx.strokeStyle='#ffa44f';ctx.lineWidth=Math.max(2,w/380)
  ctx.setLineDash([w/46,w/90]);ctx.beginPath();ctx.moveTo(0,ny);ctx.lineTo(w,y1*h);ctx.stroke()
  if(posts?.length){
    ctx.fillStyle='#ffa44f'
    ctx.beginPath();ctx.arc(posts[0][0]*w,posts[0][1]*h,w/100,0,Math.PI*2);ctx.fill()
  }
  const far=radio('side')==='far'
  ctx.fillStyle='#112e27';const z=Math.max(12,w/42)
  const badge=Math.max(z*1.6,Math.min(h-z*1.6,ny))
  ctx.fillRect(0,far?badge-z*1.55:badge,z*4.9,z*1.55)
  ctx.font='bold '+z+'px sans-serif';ctx.fillStyle='#ffce93'
  ctx.fillText(far?'↑ 远场':'↓ 近场',z*.45,badge+(far?-.4:1.1)*z)
  ctx.restore()
  ctx.fillStyle=ctx.strokeStyle
  const k=Math.max(7,w/100)
  for(const a of [x,r])for(const z of [y,b])ctx.fillRect(a*w-k/2,z*h-k/2,k,k)
}
function point(e){
  const b=box.getBoundingClientRect()
  return [(e.clientX-b.x)/b.width,(e.clientY-b.y)/b.height].map(v=>Math.max(0,Math.min(1,v)))
}
box.onpointerdown=e=>{
  if(control)return
  clip.pause()
  if(posts){
    posts.push(point(e))
    if(posts.length===1){$('postTip').textContent='再点另一根网柱底部。';draw();return}
    try{
      netFit=netThrough(...posts)
      $('netValue').textContent='双点'
      endPosts('已按两根网柱校准。拖动滑块可改回水平线。')
    }catch(err){endPosts(err.message)}
    return
  }
  box.setPointerCapture(e.pointerId);drag=point(e)
}
box.onpointermove=e=>{
  if(!drag)return
  const [x,y]=point(e),[a,b]=drag
  if(Math.abs(x-a)<.08||Math.abs(y-b)<.1)return
  rect=[Math.min(a,x),Math.min(b,y),Math.max(a,x),Math.max(b,y)]
  draw()
  $('tip').textContent='绿框内仍按橙线区分远近。换边请分段。'
}
box.onpointerup=box.onpointercancel=()=>drag=null
function updateTarget(){
  $('run').textContent='分析'+labels[radio('side')]+' · '+(radio('hand')==='right'?'右手':'左手')+($('mirror').checked?' · 镜像校正':'')+'　→'
}
document.querySelectorAll('[name=hand],#mirror').forEach(x=>x.onchange=updateTarget)
updateTarget()
function preset(){
  const key=radio('side')
  rect=presets[key].slice()
  updateTarget()
  $('tiles').checked=key==='far'
  $('position').textContent={far:'远场会放大分区识别，分析耗时稍长。',near:'锁定靠近镜头的一侧，请避开相邻球场。',custom:'请在视频上拖框，只保留一名球员的移动区域。'}[key]
  if(file)$('tip').textContent='橙线对准球网正下方的地面，拖动画面重画绿框。按场地一侧跟踪，换边请分段。'
  draw()
}
document.querySelectorAll('[name=side]').forEach(el=>el.onclick=preset)
function endPosts(hint){
  posts=null
  $('posts').textContent='点两根网柱校准'
  $('postTip').textContent=hint
  draw()
}
$('posts').onclick=()=>{
  if(posts)return endPosts('已取消，本次沿用原网线。')
  posts=[];clip.pause();drag=null
  $('posts').textContent='取消校准'
  $('postTip').textContent='先点画面中一根网柱接触地面的位置。'
}
$('floor').oninput=()=>{netFit=null;endPosts('橙线对准网柱底部，倾斜机位可点两端。');$('netValue').textContent=$('floor').value+'%';draw()}
function line(){return netFit??[Number($('floor').value)/100,Number($('floor').value)/100]}
function all(){
  $('start').value=0
  $('end').value=file&&isFinite(clip.duration)?Math.ceil(Math.min(1200,clip.duration)):''
  if(clip.duration>1200)message('单次最多分析 20 分钟，修改起止秒数可分段处理。')
}
$('all').onclick=all
$('reset').onclick=()=>{choose('side','far');choose('hand','right');$('mirror').checked=true;$('floor').value=66;$('floor').oninput();preset();message();all()}
$('drop').onclick=$('change').onclick=()=>$('file').click()
$('file').onchange=e=>{load(e.target.files[0]);e.target.value=''}
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
$('drop').ondragleave=()=>$('drop').classList.remove('over')
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');load(e.dataTransfer.files[0])}
function load(f){
  if(!f||control)return
  if(!f.size||f.size>3*1024**3)return message('视频为空或大于 3 GB，请剪成小段。')
  if(url)URL.revokeObjectURL(url)
  cache.clear();reviews.clear();rows=[];motion=tracking=study=report=cfg=null
  $('cacheTip').hidden=true
  $('previews').replaceChildren();$('axis').replaceChildren();$('jumpers').replaceChildren()
  lab.release()
  file=f;url=URL.createObjectURL(f);players.clear();sessions=[];analysed=[];fpsInfo=null
  $('direct').disabled=true;$('floor').value=66;$('floor').oninput()
  frameRate(f).then(info=>{if(f===file){fpsInfo=info;if(info)$('filename').textContent+=' · '+info.hz+' fps'}})
  message();$('run').disabled=true
  clip.src=url
  $('filename').textContent=f.name+' · '+(f.size/1048576).toFixed(1)+' MB'
}
clip.onloadedmetadata=()=>{
  if(!isFinite(clip.duration)||!clip.videoHeight)return failed()
  $('editor').hidden=false;$('change').hidden=false;$('drop').hidden=true
  $('screen').style.maxWidth=Math.round(430*clip.videoWidth/clip.videoHeight)+'px'
  $('seek').max=clip.duration
  $('direct').disabled=false;$('run').disabled=false;all();preset()
  clip.currentTime=Math.min(clip.duration*.14,30)
}
function failed(){
  $('direct').disabled=true;$('run').disabled=true;$('editor').hidden=true;$('drop').hidden=false
  message('浏览器无法预览这个文件。请换用 H.264 编码的 MP4 视频。')
}
clip.onerror=failed
clip.ontimeupdate=()=>{
  $('clock').textContent=fmt(clip.currentTime)+' / '+fmt(clip.duration)
  $('seek').value=clip.currentTime
}
clip.onplay=()=>$('play').textContent='暂停'
clip.onpause=()=>$('play').textContent='播放'
$('play').onclick=()=>clip.paused?clip.play():clip.pause()
$('seek').oninput=e=>{clip.pause();clip.currentTime=+e.target.value}
function busy(flag){
  for(const id of ['settings','change','reset','play','seek','floor','posts','direct'])$(id).disabled=flag
  $('busy').hidden=!flag;$('run').hidden=flag
}
function onFrame(row){
  rows.push(row)
  if(rows.length%4===1){
    const done=Math.min(99,Math.round((row.t-cfg.start)/cfg.duration*100))
    const eta=(performance.now()-begin)/1000*(100-done)/Math.max(1,done)
    $('progress').textContent='识别 '+done+'% · '+fmt(row.t)+(done>=5?' · 预计还需 '+fmt(eta):'')
    document.querySelector('progress').value=done
    if(local && rows.length%24===1 && !clip.seeking)clip.currentTime=row.t
  }
}
async function upload(signal){
  const query=new URLSearchParams({rect:cfg.rect.join(','),start:cfg.start,duration:cfg.duration,tiles:cfg.tiles?1:0})
  const r=await fetch('/api/analyze?'+query,{method:'POST',body:file,signal})
  if(!r.ok)throw Error((await r.text()).slice(0,130))
  const reader=r.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest='',complete=false
  while(true){
    const {value,done}=await reader.read()
    if(done)break
    const lines=(rest+value).split('\n');rest=lines.pop()
    for(const line of lines){
      if(!line)continue
      const msg=JSON.parse(line)
      if(msg.error)throw Error(msg.error)
      if(msg.done)complete=true
      else if(msg.stage)$('progress').textContent='加载姿态模型…'
      else onFrame(msg)
    }
  }
  if(!complete)throw Error('与本机分析服务的连接中断，请重新启动。')
}
$('cancel').onclick=()=>control?.abort()
$('run').onclick=async()=>{
  if(!file||control)return
  const start=Number($('start').value),end=Math.min(Number($('end').value||clip.duration),clip.duration)
  if(!isFinite(end-start)||start<0||end-start<12||end-start>1200)return message('请选择 12 秒至 20 分钟的片段。')
  const [x,y,r,b]=rect
  const w=Math.round(clip.videoWidth*r)-Math.round(clip.videoWidth*x)
  const h=Math.round(clip.videoHeight*b)-Math.round(clip.videoHeight*y)
  if(Math.min(w,h)<40)return message('选区太小，请保留完整身体。')
  const net=line()
  if(posts)return message('请先点完两根网柱，或取消校准。')
  const ends=[x,r].map(u=>net[0]*(1-u)+net[1]*u)
  if(radio('side')==='far'?y>=Math.max(...ends)-.04:b<=Math.min(...ends)+.04)return message('绿框不在所选半场，请检查橙线和球员位置。')
  cfg={net,side:radio('side'),hand:radio('hand'),mirrored:$('mirror').checked,rect:[...rect],aspect:w/h,start,duration:end-start,tiles:$('tiles').checked,excluded:[]}
  const key=reviewKey(cfg)
  if(!reviews.has(key))reviews.set(key,{excluded:[],tags:new Map()})
  study=reviews.get(key)
  cfg.excluded=[...study.excluded]
  begin=performance.now()
  control=new AbortController()
  clip.pause();message();busy(true);rows=[]
  $('progress').textContent=local?'正在读取本机视频…':'正在加载浏览器模型…'
  document.querySelector('progress').value=0
  const signal=control.signal
  try{
    const previous=cache.read(file,cfg)
    if(previous)rows=previous
    else if(local)await upload(signal)
    else await scan(clip,cfg,signal,onFrame)
    signal.throwIfAborted()
    if(!rows.length)throw Error('视频没有可读取的画面，请改用标准 MP4。')
    if(!previous)cache.save(file,cfg,rows)
    $('cacheTip').hidden=false
    tracking=track(rows,cfg)
    analysed=tracking.frames
    motion=new Map()
    page=0;$('filter').value='all'
    summary()
    const elapsed=performance.now()-begin
    $('performance').textContent=(previous?'已复用当前视频的姿态，无需再次识别':'本次已完成姿态识别')+'　·　报告生成 '+(elapsed<1000?Math.round(elapsed)+' ms':(elapsed/1000).toFixed(1)+' 秒')+'（不含预览图）'
    $('setup').hidden=true;$('result').hidden=false;window.scrollTo(0,0)
    previews(++renderId)
  }catch(err){message(signal.aborted?'已取消。':err.message==='Failed to fetch'?'无法连接本机服务，请重新双击启动文件。':err.message)}
  finally{busy(false);control=null}
}
function summary(){
  sessions=measurements(cfg.side,cfg.hand,cfg.mirrored)
  study.excluded=[...cfg.excluded]
  report=assess(rows,cfg,tracking)
  for(const h of report.highlights){
    if(!motion.has(h.t))motion.set(h.t,describe(analysed,h.t))
    h.analysis=motion.get(h.t)
    h.kind=study.tags.get(h.id)||''
  }
  dashboard()
  $('labSide').textContent=labels[cfg.side]+'球员 · 逐拍复盘'
  $('techOpen').disabled=!report.highlights.length
  showSaved()
  const r=report
  $('details').textContent=labels[cfg.side]+'球员 · '+(cfg.hand==='left'?'左':'右')+'手持拍 · '+(cfg.mirrored?'已校正镜像':'未镜像')+' · '+fmt(cfg.start)+' – '+fmt(cfg.start+cfg.duration)+' · 排除 '+cfg.excluded.length+' 个候选'
  $('level').textContent=r.level?'约 '+r.level+' 级':'暂不估级'
  $('range').textContent=r.level?'参考区间 '+r.range.join('–')+' 级　/　可用样本'+r.quality:'有效证据不足'
  const sorted=r.metrics.filter(m=>m.n>=3).sort((a,b)=>b.value-a.value)
  $('reason').textContent=r.level?'动作观察分 '+r.score+' / 100。'+(r.quality==='有限'?'样本有限，估计最高取 4 级。':'')+'\n'+
    (sorted[0].value-sorted.at(-1).value>=8?sorted[0].name+'相对突出，建议复核'+sorted.at(-1).name+'。':'各项表现相近，建议再测几个回合。')+'\n等级来自未校准规则，仅供复盘。':r.issues.join('\n')
  $('counts').innerHTML=[[r.coverage+'%','跟踪覆盖'],[r.events,'挥拍候选'],[r.valid,'有效帧']].map(([v,t])=>'<div><b>'+v+'</b><span>'+t+'</span></div>').join('')
  $('metrics').innerHTML=r.metrics.map(m=>'<div class="metric"><div class="row"><strong>'+m.name+'</strong><span><small>'+m.n+' 个样本　</small>'+(m.n>=3?m.value:'样本少')+'</span></div><div class="track"><div style="width:'+(m.n>=3?m.value:0)+'%"></div></div><p>'+m.explanation+'</p></div>').join('')
  $('advice').textContent='共抽取 '+r.frames+' 帧，有 '+r.wrongSide+' 帧检测到人但无符合半场条件的脚部位置，跳过 '+r.ambiguous+' 帧多人歧义画面。'+(r.level?sorted.at(-1).advice:'可选取更多连续回合重新分析。')+' 分值为观察指标，不是命中率。'
}
function dashboard(){
  const d=breakdown(rows,tracking,cfg,report.highlights)
  const kept=report.events
  const triple=d.horizontal.map(n=>analysed.length?Math.round(n*100/analysed.length)+'%':'—')
  const stats=[['高位挥拍候选',d.high+' / '+kept,'高位样本不等同于杀球'],
    ['动作三阶段完整',d.complete+' / '+kept,'前后均有可用姿态'],
    ['再次准备中位数',d.ready==null?'—':d.ready+' 秒',d.readySamples+' 例符合连续准备条件'],
    ['画面左 / 中 / 右',triple.join(' · '),'按框内髋部位置统计，非实际场地分区']]
  $('stats').innerHTML=stats.map(([k,v,n])=>'<div><small>'+k+'</small><strong>'+v+'</strong><small>'+n+'</small></div>').join('')
  $('axisLabel').textContent=d.bins.length+' 段 · 每段约 '+(cfg.duration/d.bins.length).toFixed(1)+' 秒'
  $('axisStart').textContent=fmt(cfg.start)
  $('axisEnd').textContent=fmt(cfg.start+cfg.duration)
  $('axis').replaceChildren()
  for(const [i,bin] of d.bins.entries()){
    const button=document.createElement('button')
    const ratio=bin.total?Math.round(100*bin.valid/bin.total):0
    const notes=fmt(bin.t)+' – '+fmt(d.bins[i+1]?.t??cfg.start+cfg.duration)+'　跟踪 '+ratio+'% · '+bin.shots.length+' 个候选'
    button.setAttribute('aria-label',notes)
    button.title=notes
    button.innerHTML='<span style="height:'+ratio+'%"></span>'+(bin.shots.length?'<i></i>':'')
    button.onfocus=button.onmouseenter=()=>{$('bucket').textContent=notes}
    button.onclick=()=>{
      $('bucket').textContent=notes
      if(bin.shots.length)openLab('tech',bin.shots[0].t)
    }
    $('axis').append(button)
  }
  $('mix').textContent='已计入的球路　'+(Object.entries(d.counts).map(([name,n])=>name+' '+n).join('　·　')||'还没有挥拍候选')
  $('omitted').textContent='未检测到人 '+d.noPose+' 帧，脚部不符合所选半场 '+tracking.wrongSide+
    ' 帧，目标不明确 '+tracking.ambiguous+' 帧，姿态质量或连续性不足 '+d.rejected+' 帧。'
  $('bucket').textContent='悬停可看各段数据，点有橙点的时间段回看第一拍。'
}
function filtered(){
  const out=new Set(cfg.excluded)
  return report.highlights.filter(h=>{
    switch($('filter').value){
      case 'high':return h.id!=null&&h.analysis?.pattern==='高位挥拍'
      case 'complete':return h.id!=null&&h.analysis?.pre&&h.analysis?.post
      case 'out':return out.has(h.id)
      case 'tag':return !!h.kind
      default:return true
    }
  })
}
function reloadCards(){
  previews(++renderId)
}
$('filter').onchange=()=>{page=0;reloadCards()}
$('pagePrev').onclick=()=>{page--;reloadCards()}
$('pageNext').onclick=()=>{page++;reloadCards()}
$('csv').onclick=()=>{
  const a=document.createElement('a')
  a.download='rallygrade-'+cfg.side+'.csv'
  a.href=URL.createObjectURL(new Blob([sheet(report,inTime())],{type:'text/csv;charset=utf-8'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}

const bones=[[1,2],[1,3],[3,5],[2,4],[4,6],[1,7],[2,8],[7,8],[7,9],[9,11],[8,10],[10,12]]
async function previews(id){
  $('previews').replaceChildren()
  const matches=filtered(),pages=Math.max(1,Math.ceil(matches.length/6))
  page=Math.min(pages-1,Math.max(0,page))
  const items=matches.slice(page*6,page*6+6)
  $('pageInfo').textContent=matches.length+' 项 · 第 '+(page+1)+' / '+pages+' 页'
  $('pagePrev').disabled=!page;$('pageNext').disabled=page===pages-1
  $('review').hidden=!report.highlights.length
  if(!items.length)$('previews').textContent='没有符合筛选条件的动作。'
  $('print').disabled=true
  const [x,y,r,b]=cfg.rect
  const W=clip.videoWidth,H=clip.videoHeight
  for(const f of items){
    if(renderId!==id)return
    const node=document.createElement('div')
    node.className='preview'
    const btn=document.createElement('button');btn.className='evidence'
    const c=document.createElement('canvas');c.width=460;c.height=Math.round(460/cfg.aspect)
    const caption=document.createElement('span')
    caption.textContent='▶  '+fmt(f.t)+'.'+Math.floor(f.t%1*10)+'　'+f.label
    btn.append(c,caption)
    btn.onclick=()=>openLab('tech',f.t)
    node.append(btn)
    if(f.id!==undefined){
      const label=document.createElement('label'),check=document.createElement('input')
      check.type='checkbox';check.checked=true
      check.checked=!cfg.excluded.includes(f.id)
      node.classList.toggle('excluded',!check.checked)
      const tag=document.createElement('select')
      tag.setAttribute('aria-label',fmt(f.t)+' 手动标注球路')
      for(const name of kinds)tag.add(new Option(name,name))
      tag.value=study.tags.get(f.id)||kinds[0]
      tag.onchange=()=>{
        if(tag.value===kinds[0])study.tags.delete(f.id)
        else study.tags.set(f.id,tag.value)
        summary()
        if($('filter').value==='tag')reloadCards()
      }
      const tools=document.createElement('div')
      tools.className='tagTools'
      label.append(check,' 计入估级');tools.append(label,tag);node.append(tools)
      check.onchange=()=>{
        cfg.excluded=check.checked?cfg.excluded.filter(t=>t!==f.id):[...cfg.excluded,f.id]
        node.classList.toggle('excluded',!check.checked)
        summary()
        if($('filter').value==='out')reloadCards()
      }
    }
    $('previews').append(node)
    try{
      await seek(clip,f.t)
      if(renderId!==id)return
      const g=c.getContext('2d')
      g.drawImage(clip,x*W,y*H,(r-x)*W,(b-y)*H,0,0,c.width,c.height)
      g.lineWidth=2;g.strokeStyle='#baff51';g.fillStyle='#fff'
      const px=k=>[f.points[k][0]*c.width,f.points[k][1]*c.height]
      for(const [u,v] of bones){
        if(Math.min(f.points[u][2],f.points[v][2])<.43)continue
        g.beginPath();g.moveTo(...px(u));g.lineTo(...px(v));g.stroke()
      }
      f.points.forEach((p,k)=>{if(p[2]>.43){g.beginPath();g.arc(...px(k),2.3,0,Math.PI*2);g.fill()}})
      const wrist=cfg.hand==='right'?6:5
      if(f.points[wrist][2]>.43){
        g.fillStyle='#ff893d';g.strokeStyle='#fff';g.lineWidth=1.5
        g.beginPath();g.arc(...px(wrist),5,0,Math.PI*2);g.fill();g.stroke()
      }
    }catch{c.hidden=true}
  }
  if(renderId===id)$('print').disabled=false
}
$('print').onclick=()=>window.print()
$('json').onclick=()=>{
  const a=document.createElement('a')
  a.download='rallygrade-report.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...report,measurements:inTime()},null,2)],{type:'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
$('back').onclick=()=>{
  renderId++;lab.pause()
  $('result').hidden=true;$('setup').hidden=false
  clip.currentTime=cfg.start;window.scrollTo(0,0)
}

function inTime(){
  return sessions.filter(m=>m.a.t>=cfg.start&&m.a.t<cfg.start+cfg.duration)
}
function showSaved(){
  $('savedList').replaceChildren()
  if(!cfg)return
  for(const item of inTime()){
    const p=document.createElement('p')
    p.textContent=labels[item.side]+' · '+item.type+'　'+fmt(item.a.t)+'　区间均速约 '+item.result.kmh+' km/h　·　'+item.result.distance+' m / '+item.result.seconds+' s　·　估计范围 '+item.result.range.join('–')+' km/h'
    $('savedList').append(p)
  }
}
let origin='setup',scrollPosition=0
const lab=createLab(()=>{
  $('lab').hidden=true;$(origin).hidden=false;showSaved();window.scrollTo(0,scrollPosition)
})
function openLab(mode,t,direct=false){
  scrollPosition=window.scrollY
  origin=direct?'setup':'result'
  clip.pause()
  $(origin).hidden=true;$('lab').hidden=false
  const shots=direct?[]:report.highlights.filter(h=>h.analysis)
  const active=shots.filter(h=>!cfg?.excluded.includes(h.id))
  const best=active.find(h=>h.analysis?.pattern==='高位挥拍')||active[0]||shots[0]
  const side=direct?radio('side'):cfg.side
  const hand=direct?radio('hand'):cfg.hand
  const mirrored=direct?$('mirror').checked:cfg.mirrored
  sessions=measurements(side,hand,mirrored)
  lab.open({url,shots,side,hand,mirrored,sessions,fpsInfo,mode,
    excluded:direct?[]:cfg.excluded,t:t??best?.t??(direct?clip.currentTime:cfg.start),
    net:direct?line():cfg.net,rect:direct?rect:cfg.rect})
  window.scrollTo(0,0)
}
$('direct').onclick=()=>openLab('speed',clip.currentTime,true)
$('techOpen').onclick=()=>openLab('tech')
$('speedOpen').onclick=()=>openLab('speed')
