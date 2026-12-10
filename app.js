"use strict";
// The source UI stays exactly 765 x 1653; do not resize or redraw it.
// Spine bone and animation keyframe values are never changed here.
const SCREEN = {width:765,height:1653};
const STAGE = {left:0, top:250,width:765,height:956};
// Uniform camera framing only: crop below the thighs, preserving source proportions.
const SOURCE_VIEWPORT = {x:-353,y:432,width:850,height:1062};
const ANIMATIONS = {idle:"idle",face:"lian",chest:"xiongbu",belly:"duzi",thigh:"datui"};
const statusNode=document.getElementById('status');
const screen=document.getElementById('screen');
const stage=document.getElementById('spine-stage');
const hotspots={face:document.getElementById('hit-face'),chest:document.getElementById('hit-chest'),belly:document.getElementById('hit-belly'),thigh:document.getElementById('hit-thigh')};
const dataNode=document.getElementById('animation-data');
let player=null,busy=false,animationList=[];
let followBones=true;
const outfits=['original','alternate','third','character02','character03','character04','character04_original','character05'];
let characterIndex=0,lastOriginalOutfit=0,lastChar4Outfit=5;
const characterButton=document.getElementById('switch-character');
characterButton.addEventListener('click',()=>{if(characterButton.disabled)return;const nextChar=(characterIndex+1)%5;const next=nextChar===0?lastOriginalOutfit:(nextChar===1?3:(nextChar===2?4:(nextChar===3?lastChar4Outfit:7)));if(outfitPlayers[next])activateOutfit(next);else{outfitButton.disabled=true;characterButton.disabled=true;createPlayer(next);}});
const outfitPlayers=[];
let outfitIndex=0;
const outfitButton=document.getElementById('switch-outfit');
function activateOutfit(index){
  player=outfitPlayers[index];outfitIndex=index;busy=false;characterIndex=index<3?0:(index===3?1:(index===4?2:(index===7?4:3)));if(index<3)lastOriginalOutfit=index;if(index===5||index===6)lastChar4Outfit=index;characterButton.disabled=false;characterButton.textContent=`切换角色 ${characterIndex+1}/5`;
  stage.querySelectorAll('.outfit-player').forEach((node)=>node.style.display=Number(node.dataset.outfit)===index?'block':'none');
  animationList=player.skeleton.data.animations.map(a=>a.name);
  player.animationState.setAnimation(0,ANIMATIONS.idle,true);
  if(index<3){
    outfitButton.disabled=false;
    outfitButton.textContent=`一键换装 ${index+1}/3`;
    outfitButton.setAttribute('aria-pressed',String(index===1));
    debug(`角色 1/5 · 服装 ${index+1}/3 · idle 循环中`);
  }else if(index===5||index===6){
    outfitButton.disabled=false;
    outfitButton.textContent=index===5?'一键换装 1/2（蕾丝）':'一键换装 2/2（原版）';
    outfitButton.setAttribute('aria-pressed',String(index===6));
    debug(index===5?'角色 4/5 · 新皮肤（蕾丝白丝） · idle 循环中':'角色 4/5 · 原始皮肤备份 · idle 循环中');
  }else if(index===7){
    outfitButton.disabled=true;
    outfitButton.textContent='双子天使（待机版）';
    outfitButton.setAttribute('aria-pressed','false');
    debug('角色 5/5 · 双子天使（光/暗） · idle 循环中');
  }else{
    outfitButton.disabled=true;
    outfitButton.textContent='暂无其他服装';
    outfitButton.setAttribute('aria-pressed','false');
    debug(`角色 ${characterIndex+1}/5 · idle 循环中`);
  }
}
outfitButton.addEventListener('click',()=>{
  const next=outfitIndex<3?(outfitIndex+1)%3:(outfitIndex===5?6:5);
  if(outfitPlayers[next])activateOutfit(next);
  else {outfitButton.disabled=true;debug('正在加载换装…');createPlayer(next);}
});
const debug=(msg)=>{statusNode.textContent=msg;};

function fitPreview() {
  // Only the browser preview is scaled on small devices; internal authored pixel coordinates remain untouched.
  const scale=Math.min(1, window.innerWidth/SCREEN.width);
  const wrap=document.getElementById('scaled-wrap');
  screen.style.transform=`scale(${scale})`;
  wrap.style.width=`${SCREEN.width*scale}px`;
  wrap.style.height=`${SCREEN.height*scale}px`;
}
window.addEventListener('resize',fitPreview);fitPreview();
document.getElementById('show-hit').addEventListener('change',e=>screen.classList.toggle('debug-hits',e.target.checked));
document.getElementById('reset-idle').addEventListener('click',()=>returnToIdle());

// Uses the original Spine atlas slot geometry. No fixed CSS-scale edits are applied to the skeleton.
function regionWorldPoints(slot, attachment) {
  try {
    if(attachment && attachment.offset && typeof attachment.computeWorldVertices==='function') {
      const vertices=new Float32Array(8);
      attachment.computeWorldVertices(slot.bone,vertices,0,2);
      return vertices;
    }
    if(attachment && attachment.worldVerticesLength && typeof attachment.computeWorldVertices==='function') {
      const count=attachment.worldVerticesLength;
      const vertices=new Float32Array(count);
      attachment.computeWorldVertices(slot,0,count,vertices,0,2);
      return vertices;
    }
  } catch(err){/* Non-rendering or special attachments are not hit-test geometry. */}
  return null;
}
function worldToScreen(x,y) {
  const v=SOURCE_VIEWPORT;
  const scale=Math.min(STAGE.width/v.width,STAGE.height/v.height);
  const ox=(STAGE.width-v.width*scale)/2, oy=(STAGE.height-v.height*scale)/2;
  return {x:STAGE.left+ox+(x-v.x)*scale,y:STAGE.top+oy+(v.y+v.height-y)*scale};
}
function attachmentRect(skeleton,slotNames) {
  for(const name of slotNames) {
    const slot=skeleton.findSlot(name);
    if(!slot) continue;
    const attachment=slot.getAttachment();
    const vertices=regionWorldPoints(slot,attachment);
    if(!vertices || vertices.length<6) continue;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(let i=0;i<vertices.length;i+=2) {
      const p=worldToScreen(vertices[i],vertices[i+1]);
      minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);
    }
    if(maxX-minX<5 || maxY-minY<5 || !Number.isFinite(minX)) continue;
    return {x:minX,y:minY,width:maxX-minX,height:maxY-minY,name};
  }
  return null;
}
function setBox(element,box,part) {
  // Constrain interaction to the visible face / chest portion, rather than large transparent sprite bounds.
  const crop=part==='face'?{x:.18,y:.16,w:.64,h:.67}:part==='chest'?{x:.20,y:.12,w:.60,h:.29}:part==='belly'?{x:.28,y:.43,w:.42,h:.22}:part==='thigh'?{x:.18,y:.03,w:.64,h:.27}:{x:0,y:0,w:1,h:1};
  const x=box.x+box.width*crop.x,y=box.y+box.height*crop.y;
  const w=box.width*crop.w,h=box.height*crop.h;
  if(w<45||w>350||h<38||h>330||x<55||x+w>695||y<STAGE.top-35||y+h>STAGE.top+STAGE.height+15)return;
  Object.assign(element.style,{left:`${x}px`,top:`${y}px`,width:`${w}px`,height:`${h}px`});
}
function updateClickableRects(skeleton) {
  if(!followBones)return;
  // t* = head, st* = torso variants, xb = skirt (never a chest target).
  const f=attachmentRect(skeleton,['t','t0','t1','t2','t3']);
  if(f)setBox(hotspots.face,f,'face');
  const c=attachmentRect(skeleton,['st','st1','st2','st3']);
  if(c){setBox(hotspots.chest,c,'chest');setBox(hotspots.belly,c,'belly');}
  const left=attachmentRect(skeleton,['zt']);
  const right=attachmentRect(skeleton,['yt']);
  if(left && right) {
    const rect={x:Math.min(left.x,right.x),y:Math.min(left.y,right.y),width:Math.max(left.x+left.width,right.x+right.width)-Math.min(left.x,right.x),height:Math.max(left.y+left.height,right.y+right.height)-Math.min(left.y,right.y)};
    setBox(hotspots.thigh,rect,'thigh');
    // Keep the leg target below the abdomen, including while the pose changes.
    const thigh=hotspots.thigh;
    const top=parseFloat(thigh.style.top), height=parseFloat(thigh.style.height);
    const bellyBottom=parseFloat(hotspots.belly.style.top)+parseFloat(hotspots.belly.style.height);
    if(Number.isFinite(top+height+bellyBottom)){
      const clippedTop=Math.max(top,bellyBottom+8);
      thigh.style.top=clippedTop+'px';
      thigh.style.height=Math.max(0,Math.min(top+height,STAGE.top+STAGE.height)-clippedTop)+'px';
    }
  }
}
function returnToIdle() {
  if(!player)return;
  busy=false;
  player.animationState.setAnimation(0,ANIMATIONS.idle,true);
  debug('待机循环：idle');
}
function trigger(part){
  if(!player)return debug('Spine 动画尚未加载。');

  if(busy)return;
  const anim=ANIMATIONS[part];
  if(!animationList.includes(anim))return debug(`导出包中未找到动画：${anim}`);
  busy=true;
  const state=player.animationState;
  state.setAnimation(0,anim,false);
  state.addAnimation(0,ANIMATIONS.idle,true,0);
  debug(`正在播放：${anim}，结束后返回 idle`);
}
// Effects use authored screen coordinates, including when the page is scaled or scrolled.
const heartLayer=document.createElement('div');
heartLayer.className='heart-layer';
heartLayer.setAttribute('aria-hidden','true');
screen.appendChild(heartLayer);
function burstHearts(event,node) {
  if(!player)return;
  const bounds=screen.getBoundingClientRect();
  const target=node.getBoundingClientRect();
  const px=event.clientX || target.left+target.width/2;
  const py=event.clientY || target.top+target.height/2;
  const x=(px-bounds.left)*SCREEN.width/bounds.width;
  const y=(py-bounds.top)*SCREEN.height/bounds.height;
  // A small, deliberately spaced fan of chunky hearts.
  const rays=[[-132,-105,39,-24],[-76,-183,46,-14],[6,-215,53,8],[91,-171,43,23],[142,-84,38,32]];
  while(heartLayer.children.length>=25)heartLayer.firstElementChild.remove();
  rays.forEach(([dx,dy,size,rotation],i)=>{
    const heart=document.createElement('span');
    heart.className='burst-heart';
    heart.style.cssText=`left:${x}px;top:${y}px;width:${size}px;height:${size}px;--dx:${dx}px;--dy:${dy}px;--turn:${rotation}deg;animation-delay:${i*24}ms`;
    heart.innerHTML='<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M32 56C27 52 6 38 6 22C6 5 27 3 32 17C37 3 58 5 58 22C58 38 37 52 32 56Z" fill="#FF79AD" stroke="#A93969" stroke-width="3.5" stroke-linejoin="round"/><path d="M13 23C12 15 20 11 25 16" stroke="#FFF0F7" stroke-width="5" stroke-linecap="round"/><path d="M34 48C41 43 49 35 51 29" stroke="#F44F91" stroke-width="4" stroke-linecap="round"/></svg>';
    heart.addEventListener('animationend',()=>heart.remove(),{once:true});
    heartLayer.appendChild(heart);
  });
}
Object.entries(hotspots).forEach(([part,node])=>node.addEventListener('pointerdown',e=>{
  e.preventDefault();e.stopPropagation();
  if(part==='face'||part==='chest'||part==='belly'||part==='thigh')burstHearts(e,node);
  trigger(part);
}));

function createPlayer(index=0) {
  if(!window.spine || !spine.SpinePlayer){debug('Spine 4.0 Web Runtime 未加载，检查网络或安装 vendor 运行库。');return;}
  try{
    const host=document.createElement('div');host.className='outfit-player';host.dataset.outfit=String(index);host.style.display='none';stage.appendChild(host);
    const playerConfig={
      atlasUrl:index===7?'assets/character05/kbn_05.atlas':(index===6?'assets/character04_original/kbn_04.atlas':(index===5?'assets/character04/kbn_04.atlas':(index===4?'assets/character03/kbn_03.atlas':(index===3?'assets/character02/kbn_02.atlas':`assets/three-outfits-20261202/${outfits[index]}/kbn_01.atlas`)))),
      animation:ANIMATIONS.idle,
      showControls:false,
      interactive:false,
      alpha:true,
      backgroundColor:'#00000000',
      premultipliedAlpha:true,
      defaultMix:0.16,
      viewport:{x:SOURCE_VIEWPORT.x,y:SOURCE_VIEWPORT.y,width:SOURCE_VIEWPORT.width,height:SOURCE_VIEWPORT.height,
        padLeft:0,padRight:0,padTop:0,padBottom:0},
      success:p=>{
        outfitPlayers[index]=p;
        activateOutfit(index);
        const animations=p.skeleton.data.animations||[];
        animationList=animations.map(a=>a.name);
        dataNode.textContent=`Spine 4.0.64\n动画: ${animationList.join(', ')}\n源骨架范围: 1102 x 1635\n原界面: 765 x 1653\n图片比例和关键帧未修改。`;
        if(!animationList.includes(ANIMATIONS.idle))return debug('骨骼加载成功，但缺少 idle 动画。');
        p.animationState.data.defaultMix=0.16;
        p.animationState.setAnimation(0,ANIMATIONS.idle,true);
        p.animationState.addListener({complete:entry=>{
          if(p===player&&entry&&entry.animation&&(entry.animation.name===ANIMATIONS.face||entry.animation.name===ANIMATIONS.chest||entry.animation.name===ANIMATIONS.belly||entry.animation.name===ANIMATIONS.thigh)){
            busy=false;debug('交互动画结束，返回待机循环 idle');
          }
        }});
        debug('加载完成：idle 循环中。点击脸部 / 胸部 / 肚子 / 大腿测试。');
      },
      update:p=>{if(p===player&&p.skeleton)updateClickableRects(p.skeleton);},
      error:(_p,reason)=>{outfitButton.disabled=false;characterButton.disabled=false;host.remove();debug('Spine 资源加载失败：'+reason);}
    };
    if(index===7)playerConfig.jsonUrl='assets/character05/kbn_05.json';
    else if(index===6)playerConfig.jsonUrl='assets/character04_original/kbn_04.json';
    else if(index===5)playerConfig.jsonUrl='assets/character04/kbn_04.json';
    else playerConfig.binaryUrl=index===4?'assets/character03/kbn_03.skel':(index===3?'assets/character02/kbn_02.skel':`assets/three-outfits-20261202/${outfits[index]}/kbn_01.skel`);
    new spine.SpinePlayer(host, playerConfig);
  }catch(err){debug('Spine 播放器初始化失败：'+err.message);console.error(err);}
}
function loadScript(src) {
  return new Promise((resolve,reject)=>{
    const tag=document.createElement('script');tag.src=src;tag.async=true;tag.onload=resolve;tag.onerror=()=>reject(new Error(src));document.head.appendChild(tag);
  });
}
async function start(){
  const candidates=[
    'vendor/spine-player.js',
    'https://unpkg.com/@esotericsoftware/spine-player@4.0.*/dist/iife/spine-player.js',
    'https://cdn.jsdelivr.net/npm/@esotericsoftware/spine-player@4.0/dist/iife/spine-player.js'
  ];
  for(const src of candidates){
    try{await loadScript(src);if(window.spine&&window.spine.SpinePlayer){createPlayer();return;}}catch(_e){}
  }
  debug('缺少 Spine 4.0 运行库。请连接网络或运行「安装运行库.bat」。');
}
start();
