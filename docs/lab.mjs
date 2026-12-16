import {flight,projection,clock,COURT} from './analysis.mjs'

const el=id=>document.getElementById(id)
const half=s=>s==='near'?'近场':'远场'
const color={a:'#d2ff64',b:'#ffab64'}
const bones=[[1,2],[1,3],[3,5],[2,4],[4,6],[1,7],[2,8],[7,8],[7,9],[9,11],[8,10],[10,12]]
const num=id=>el(id).valueAsNumber
const label=(v,unit='')=>v==null?'—':v+unit
const sec=t=>clock(t).slice(0,-2)
const validHz=h=>Number.isFinite(h)&&h>=1&&h<=480
const pointNames=['远端底线左交点','远端底线右交点','近端右交点','近端左交点']

export function createLab(close){
  const v=el('lens'),canvas=el('overlay'),g=canvas.getContext('2d'),map=el('map')
  let data,current,mode,active='a',a={},b={},corners=[],project,marking=false,loaded=false
  let target=0,answer,viewTime=0,repeatEnd=null
  const error=s=>el('labErr').textContent=s
  const fps=()=>num('hz')
  function setTime(t){
    target=Math.max(0,t);repeatEnd=null;v.pause()
    if(loaded)v.currentTime=Math.min(target,Math.max(0,v.duration-.001))
    else update()
  }
  function stamp(){
    const t=loaded?v.currentTime:target
    return validHz(fps())?Math.floor(t*fps()+1e-5)/fps():t
  }
  function step(n){
    if(!validHz(fps()))return error('请先填写原视频的帧率。')
    error('');setTime((Math.floor(v.currentTime*fps()+1e-5)+n+.25)/fps())
  }
  function update(){
    viewTime=loaded?v.currentTime:target
    el('watch').textContent=clock(viewTime)
    el('scrub').value=viewTime
    if(repeatEnd!=null&&viewTime>=repeatEnd){v.pause();repeatEnd=null}
    paint()
  }
  function paint(){
    if(!loaded||!data)return
    const W=canvas.width,H=canvas.height
    g.clearRect(0,0,W,H)
    const radius=Math.max(W/110,6)
    function spot(x,y,name,c){
      g.fillStyle=c;g.beginPath();g.arc(x*W,y*H,radius,0,Math.PI*2);g.fill()
      g.fillStyle='#103c33';g.font='bold '+radius*1.4+'px sans-serif';g.textAlign='center'
      g.fillText(name,x*W,y*H+radius*.48)
    }
    if(mode==='speed'){
      if(corners.length){
        g.strokeStyle='#cbff76';g.lineWidth=2;g.beginPath()
        corners.forEach(([x,y])=>g.lineTo(x*W,y*H))
        if(corners.length===4)g.closePath()
        g.stroke()
        corners.forEach(([x,y],i)=>spot(x,y,i+1,'#cbff76'))
      }
      for(const [k,p] of [['a',a],['b',b]])if(p.pixel)spot(...p.pixel,k.toUpperCase(),color[k])
    }else{
      const [l,t,r,bottom]=data.rect
      const ny=data.net[0]*H
      g.strokeStyle='#ffb770';g.lineWidth=2;g.setLineDash([14,10])
      g.beginPath();g.moveTo(0,ny);g.lineTo(W,data.net[1]*H);g.stroke();g.setLineDash([])
      const sample=['strike','pre','post'].map(k=>current?.analysis?.[k]).find(f=>f&&Math.abs(f.t-viewTime)<.045)
      if(!sample)return
      const xy=i=>[(l+sample.points[i][0]*(r-l))*W,(t+sample.points[i][1]*(bottom-t))*H]
      for(const [u,w] of bones){
        if(Math.min(sample.points[u][2],sample.points[w][2])<.45)continue
        g.lineWidth=Math.max(2,W/560);g.strokeStyle='#c8ff6b'
        g.beginPath();g.moveTo(...xy(u));g.lineTo(...xy(w));g.stroke()
      }
      const wrist=data.hand==='right'?6:5
      if(sample.points[wrist][2]>.43){
        g.fillStyle='#ff893d';g.strokeStyle='#fff';g.lineWidth=1.5
        g.beginPath();g.arc(...xy(wrist),radius*.75,0,Math.PI*2);g.fill();g.stroke()
      }
    }
  }
  function videoStatus(){
    el('movie').hidden=el('deck').hidden=!loaded
    el('loop').disabled=!loaded
    el('markA').disabled=el('markB').disabled=!loaded
    el('calibrate').disabled=!loaded
  }
  v.onloadedmetadata=()=>{
    if(!data)return
    if(!Number.isFinite(v.duration)||!v.videoWidth)return error('无法读取视频。')
    if(data.duration&&Math.abs(v.duration-data.duration)>1){
      loaded=false;videoStatus();error('片长与报告不一致，请重新选择同一段原片。');return
    }
    loaded=true;videoStatus();error('');data.connected?.()
    canvas.width=v.videoWidth;canvas.height=v.videoHeight
    el('movie').style.maxWidth=(480*v.videoWidth/v.videoHeight)+'px'
    el('scrub').max=v.duration;v.playbackRate=numRate()
    setTime(target);update()
  }
  v.onerror=()=>{loaded=false;videoStatus();error('视频未加载，请选择浏览器可读的原片。')}
  function numRate(){return Number(el('rate').value)}
  el('rate').onchange=()=>v.playbackRate=numRate()
  el('prevFrame').onclick=()=>step(-1)
  el('nextFrame').onclick=()=>step(1)
  el('scrub').oninput=e=>setTime(+e.target.value)
  v.ontimeupdate=v.onseeked=update
  v.onplay=()=>el('toggle').textContent='暂停'
  v.onpause=()=>{el('toggle').textContent='播放';update()}
  el('toggle').onclick=()=>{repeatEnd=null;if(v.paused)v.play().catch(()=>error('请先载入视频。'));else v.pause()}
  el('loop').onclick=()=>{
    if(!current||!loaded)return
    setTime(current.t-1.1);repeatEnd=current.t+1.25
    v.play().catch(()=>error('无法播放，请检查视频格式。'))
  }
  el('leaveLab').onclick=()=>{v.pause();close()}
  el('hz').onchange=()=>{a.t=undefined;b.t=undefined;error('帧率已变更，请重新标记两个时刻。');calculate()}
  el('techTab').onclick=()=>tab('tech')
  el('speedTab').onclick=()=>tab('speed')
  el('measureShot').onclick=()=>{tab('speed');if(current)setTime(current.t)}
  function tab(name){
    mode=name
    if(name==='tech'&&current&&data.preview)data.preview(current.analysis.strike)
    for(const k of ['tech','speed']){
      el(k+'Tab').classList.toggle('on',k===name)
      el(k+'View').hidden=k!==name
    }
    el('focusHint').textContent=name==='tech'?'橙线为网下地面参考。橙点为持拍腕。点三个阶段查看姿态。':'测出拍到接球或落地的平均时速。固定机位可标定场线，短片也能测。'
    error('');paint()
  }
  function select(shot){
    current=shot;setTime(shot.t);comparisons();data.preview?.(shot.analysis.strike)
    const m=shot.analysis
    el('pattern').textContent=half(data.side)+' · '+(shot.id==null?'跟踪抽样':m.pattern)+' · '+sec(shot.t)
    el('phases').replaceChildren()
    for(const [name,key] of [['动作前','pre'],['候选帧','strike'],['动作后','post']]){
      const f=m[key],btn=document.createElement('button')
      btn.disabled=!f
      btn.innerHTML='<b>'+name+'</b><span>'+(f?sec(f.t):'未跟到')+'</span><small>肘角 '+label(f?.elbow,'°')+'</small>'
      if(f)btn.onclick=()=>{setTime(f.t);data.preview?.(f);for(const n of el('phases').children)n.classList.toggle('chosen',n===btn)}
      if(key==='strike')btn.className='chosen'
      el('phases').append(btn)
    }
    const stats=[['持拍肘角',label(m.strike.elbow,'°')],['躯干偏斜',label(m.strike.lean,'°')],
      ['腕高 / 躯干',label(m.strike.wrist)],['站距 / 躯干',label(m.strike.stance)],
      ['手腕相对速度',label(m.wristRate,' 倍躯干/秒')],['再次准备',label(m.ready,' 秒')]]
    el('indicators').innerHTML=stats.map(([name,value])=>'<div><small>'+name+'</small><b>'+value+'</b></div>').join('')
    el('observations').innerHTML=m.tips.map(p=>'<p>'+p+'</p>').join('')
    for(const btn of el('jumpers').children)btn.classList.toggle('on',Number(btn.dataset.time)===shot.t)
    paint()
  }
  function moveShot(direction){
    const index=data.shots.indexOf(current)
    const next=data.shots[index+direction]
    if(!next)return
    select(next)
    if(mode==='speed')error('已换拍。如需重新测速，请清空本拍并重新标记。')
  }
  el('earlier').onclick=()=>moveShot(-1)
  el('later').onclick=()=>moveShot(1)
  document.addEventListener('keydown',e=>{
    if(!data||el('lab').hidden||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
      /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return
    if(e.code==='Space'&&loaded&&e.target.tagName!=='BUTTON')el('toggle').click()
    else if(e.key==='ArrowLeft'&&loaded)step(-1)
    else if(e.key==='ArrowRight'&&loaded)step(1)
    else if(e.code==='KeyJ')moveShot(-1)
    else if(e.code==='KeyK')moveShot(1)
    else return
    e.preventDefault()
  })
  function comparisons(){
    const index=data.shots.indexOf(current)
    el('earlier').disabled=index<=0
    el('later').disabled=index>=data.shots.length-1
    const menu=el('compare'),prev=menu.value
    menu.replaceChildren(new Option('选择候选动作…',''))
    data.shots.forEach((s,i)=>{
      if(i!==index&&s.id!=null&&!data.excluded.includes(s.id))
        menu.add(new Option(sec(s.t)+' · '+s.analysis.pattern+(s.kind?' · '+s.kind:''),String(i)))
    })
    el('compareBlock').hidden=menu.options.length<2||current.id==null
    menu.value=prev
    if(menu.selectedIndex<0)menu.selectedIndex=0
    menu.onchange=()=>{
      const other=menu.value===''?null:data.shots[Number(menu.value)]
      const panel=el('comparison')
      panel.replaceChildren()
      if(!other)return
      const a=current.analysis,b=other.analysis
      const rows=[['候选时刻',sec(current.t),sec(other.t)],['持拍肘角',label(a.strike.elbow,'°'),label(b.strike.elbow,'°')],
        ['躯干偏斜',label(a.strike.lean,'°'),label(b.strike.lean,'°')],['站距 / 躯干',label(a.strike.stance),label(b.strike.stance)],
        ['再次准备',label(a.ready,' s'),label(b.ready,' s')]]
      panel.innerHTML='<table><thead><tr><th>观察项</th><th>本拍</th><th>对照拍</th></tr></thead><tbody>'+
        rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
    }
    menu.onchange()
  }
  function list(){
    el('jumpers').replaceChildren()
    for(const shot of data.shots){
      const btn=document.createElement('button')
      btn.textContent=(shot.kind?shot.kind+' ':'')+(shot.analysis.pattern==='高位挥拍'?'↑ ':'')+sec(shot.t)
      btn.classList.toggle('out',data.excluded.includes(shot.id))
      btn.dataset.time=shot.t
      btn.onclick=()=>{select(shot);if(mode==='speed')error('已跳转到候选时间。请按实际触球帧标记 A 和 B。')}
      el('jumpers').append(btn)
    }
  }
  function put(pos,pixel){
    const far=pos.y<COURT.net
    if(Math.abs(pos.y-COURT.net)<.025||far!==((data.side==='far')===(active==='a'))){
      error('位置与目标不符。A 放在'+half(data.side)+'，B 放在另一侧。');return
    }
    Object.assign(active==='a'?a:b,pos,{pixel})
    active=active==='a'?'b':'a';error('');calculate()
  }
  map.onclick=e=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(map.getScreenCTM().inverse())
    if(p.x<0||p.y<0||p.x>259||p.y>670)return error('请点深绿色单打场内。')
    put({x:Math.round(p.x*2)/100,y:Math.round(p.y*2)/100})
  }
  function resetCal(){
    corners=[];project=null;marking=false
    if(a.pixel){delete a.x;delete a.y;delete a.pixel}
    if(b.pixel){delete b.x;delete b.y;delete b.pixel}
    el('calStep').textContent='';el('videoNote').textContent=metadataNote()
    calculate()
  }
  function instruction(){
    const msg='依次点单打边线交点　'+(corners.length+1)+'/4 · '+pointNames[corners.length]
    el('calStep').textContent=el('videoNote').textContent=msg
  }
  el('layout').onchange=el('unmap').onclick=resetCal
  el('calibrate').onclick=()=>{v.pause();resetCal();marking=true;instruction()}
  canvas.onclick=e=>{
    if(mode!=='speed')return
    const rect=canvas.getBoundingClientRect()
    const p=[(e.clientX-rect.x)/rect.width,(e.clientY-rect.y)/rect.height]
    if(marking){
      corners.push(p);paint()
      if(corners.length<4){instruction();return}
      try{project=projection(corners,el('layout').value==='full')}
      catch(err){resetCal();return error(err.message)}
      marking=false;error('')
      el('calStep').textContent=el('videoNote').textContent='已标定。在视频内点触球点正下方的地面，或直接用小球场。'
    }else if(project){
      try{put(project(p),p)}catch(err){error(err.message)}
    }else error('请点右侧小球场。若要点原片，请先展开“在视频上标定场线”。')
  }
  function mark(k){
    v.pause()
    if(!validHz(fps()))return error('请先输入原视频帧率。')
    const p=k==='a'?a:b
    if(p.t!=null&&Math.abs(p.t-stamp())>.5){delete p.pixel;delete p.x;delete p.y}
    p.t=stamp();active=k;error('');calculate()
  }
  el('markA').onclick=()=>mark('a')
  el('markB').onclick=()=>mark('b')
  el('changePoint').onclick=()=>{active=active==='a'?'b':'a';calculate()}
  for(const k of ['heightA','heightB','margin','kind'])el(k).oninput=calculate
  function calculate(){
    let svg=''
    if(a.x!=null&&b.x!=null)svg='<path stroke="#fffa" stroke-width="4" stroke-dasharray="10 7" d="M'+a.x*50+' '+a.y*50+'L'+b.x*50+' '+b.y*50+'"/>'
    for(const [k,p] of [['A',a],['B',b]]){
      p.z=num('height'+k)
      el('row'+k).classList.toggle('active',active===k.toLowerCase())
      el('val'+k).textContent=(p.t!=null?clock(p.t):'未标时间')+' · '+(p.x!=null?'已定位':'待定位')
      if(p.x!=null)svg+='<g transform="translate('+p.x*50+' '+p.y*50+')"><circle r="19" fill="'+color[k.toLowerCase()]+'"/><text y="9" text-anchor="middle" font-weight="bold" font-size="26" fill="#13352c">'+k+'</text></g>'
    }
    el('markers').innerHTML=svg
    el('placement').textContent=active==='a'?'当前标 A · '+half(data.side)+'球员出拍位置':'当前标 B · 对面接球或落地位置'
    answer=null;el('saveShot').disabled=true;paint()
    let missing=[]
    if(a.t==null||b.t==null)missing.push('两个触球时刻')
    if(a.x==null||b.x==null)missing.push('两处地面投影')
    if(missing.length){el('answer').textContent='请补全'+missing.join('和')+'。';return}
    try{
      const result=flight({a,b,hz:fps(),margin:num('margin')})
      const detail=result.distance+' m　/　'+result.seconds+' s　·　'+result.intervals+' 个帧间隔'
      el('answer').innerHTML='<b>约 '+result.kmh+' km/h</b><span>误差示意 '+result.range.join('–')+' km/h</span><small>'+detail+'</small>'
      answer={type:el('kind').value,side:data.side,a:{...a},b:{...b},hz:fps(),margin:num('margin'),
        corners:corners.slice(),layout:el('layout').value,result}
      el('saveShot').disabled=false
    }catch(err){el('answer').textContent=err.message}
  }
  function clear(){
    a={};b={};active='a';el('kind').selectedIndex=0
    el('heightA').value='2.6';el('heightB').value='0'
    error('');calculate()
  }
  el('clear').onclick=clear
  function records(){
    el('records').hidden=!data.sessions.length;el('savedShots').replaceChildren()
    for(const item of data.sessions){
      const row=document.createElement('div'),btn=document.createElement('button'),del=document.createElement('button')
      btn.textContent=half(item.side)+' · '+item.type+'　'+clock(item.a.t)+' → '+clock(item.b.t)+'　约 '+item.result.kmh+' km/h'
      btn.onclick=()=>{
        if(item.side!==data.side)return error('请先返回并选择'+half(item.side)+'球员。')
        tab('speed');setTime(item.a.t);data.speedPreview?.(item)
        a={...item.a};b={...item.b};active='a';corners=item.corners.slice()
        marking=false;el('layout').value=item.layout
        project=corners.length===4?projection(corners,item.layout==='full'):null
        el('hz').value=item.hz;el('kind').value=item.type
        el('heightA').value=a.z;el('heightB').value=b.z;el('margin').value=item.margin
        calculate();el('lab').scrollIntoView()
      }
      del.textContent='移除';del.onclick=()=>{data.sessions.splice(data.sessions.indexOf(item),1);records()}
      row.append(btn,del);el('savedShots').append(row)
    }
  }
  el('saveShot').onclick=()=>{
    if(!answer)return
    const old=data.sessions.findIndex(m=>m.side===answer.side&&m.a.t===a.t)
    if(old<0)data.sessions.push(answer);else data.sessions[old]=answer
    records();error('本次均速已保存到下方记录。请在关闭页面前导出。')
  }
  el('labDownload').onclick=()=>{
    const a=document.createElement('a')
    a.download='rallygrade-shots.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify({version:'0.3.0',side:data.side,hand:data.hand,mirrored:!!data.mirrored,
      excluded:data.excluded,shots:data.shots,measurements:data.sessions},null,2)],{type:'application/json'}))
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }
  function metadataNote(){
    if(data.fpsInfo?.variable)return '检测到可变帧率。步进只作定位，请使用原速恒帧率文件核对。'
    return data.fpsInfo?'已读取视频帧率。逐帧按钮按名义帧间隔步进。':'未读到帧率，请按原片信息填写。'
  }
  function attach(url){
    loaded=false;videoStatus()
    v.src=url;v.load()
  }
  function open(options){
    v.pause();data=options;current=null;target=options.t;loaded=false
    el('target').textContent=half(data.side)+'球员 · '+(data.hand==='left'?'左手':'右手')+'持拍'+(data.mirrored?' · 镜像校正':'')
    el('hz').value=data.fpsInfo?.hz??''
    el('margin').value='.75';el('layout').value='part'
    el('shotNav').hidden=el('techTab').disabled=!data.shots.length
    el('connect').hidden=!!data.url;videoStatus()
    tab(data.mode);clear();resetCal();list();records()
    if(data.shots.length)select(data.shots.find(s=>s.t===data.t)||data.shots[0])
    setTime(options.t)
    if(data.url)attach(data.url)
    update()
  }
  function release(){
    v.pause();loaded=false;data=null;current=null
    v.removeAttribute('src');v.load()
    el('savedShots').replaceChildren();el('phases').replaceChildren();el('compare').onchange=null
  }
  return {open,pause:()=>v.pause(),attach,release}
}
