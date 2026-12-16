// GitHub Pages path. Only the runtime and model are downloaded; file bytes stay here.
let detector
async function init(){
  const root='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14'
  const {FilesetResolver,PoseLandmarker}=await import(root+'/vision_bundle.mjs')
  const files=await FilesetResolver.forVisionTasks(root+'/wasm')
  const modelAssetPath='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
  return PoseLandmarker.createFromOptions(files,{
    baseOptions:{modelAssetPath,delegate:'CPU'},runningMode:'IMAGE',
    numPoses:3,minPoseDetectionConfidence:.30,minPosePresenceConfidence:.36
  })
}
export function seek(video,t,signal){
  if(Math.abs(video.currentTime-t)<.001 && video.readyState>=2 && !video.seeking)return Promise.resolve()
  return new Promise((resolve,reject)=>{
    let timeout
    const done=()=>{
      clearTimeout(timeout)
      video.removeEventListener('seeked',ok)
      signal?.removeEventListener('abort',abort)
    }
    const ok=()=>{done();resolve()}
    const abort=()=>{done();reject(new Error('视频定位中断，请改用 H.264 MP4。'))}
    timeout=setTimeout(abort,12000)
    video.addEventListener('seeked',ok,{once:true})
    signal?.addEventListener('abort',abort,{once:true})
    video.currentTime=t
  })
}
export async function scan(video,opts,signal,onFrame){
  try{detector??=await init()}catch{
    throw Error('浏览器未能加载 MediaPipe。请检查 jsDelivr 和 Google 模型地址能否访问，或使用仓库的本机版。')
  }
  const [a,b,c,d]=opts.rect
  const W=video.videoWidth,H=video.videoHeight
  const ratio=opts.tiles ? .54:1
  const w=W*(c-a)*ratio,h=H*(d-b)
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,800/Math.max(w,h))
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
  const ctx=canvas.getContext('2d')
  for(let k=0;k<opts.duration*8;k++){
    signal.throwIfAborted()
    const t=opts.start+k/8
    await seek(video,t,signal)
    const people=[]
    for(const offset of (opts.tiles?[0,.23,.46]:[0])){
      ctx.drawImage(video,(a+offset*(c-a))*W,b*H,w,h,0,0,canvas.width,canvas.height)
      const result=detector.detect(canvas)
      for(const p of result.landmarks)people.push([0,11,12,13,14,15,16,23,24,25,26,27,28].map(i=>[offset+p[i].x*ratio,p[i].y,p[i].visibility??0]))
    }
    onFrame({t,people})
  }
}
