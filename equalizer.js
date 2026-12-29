const {Cam,fit,proj,facing,prism,rings,spring,stepS,solid,put,register,pointer,disposer,clamp}=HL;
function mount({stage,svg,read},value){
 const bag=disposer(),C=Cam(45,0.5,2);
 fit(C,[[-50,50,0],[50,-50,0],[0,0,124]],200,164);
 const P=proj(C),front=facing(C);
 const bars=[54,52,40,52,56].map((h,i)=>{
  const x=(i-2)*20,z=Math.abs(i-2)*16+(i>2?4:0);
  const [ring,inner]=rings(x-9,-x-9,x+9,-x+9,8,1.4);
  return {x,z,h,ring,inner,sp:spring(h,{eps:0.03}),el:solid(svg),last:-1};
 });
 const loop=register(stage,dt=>{
  let busy=false;
  for(const b of bars){
   if(stepS(b.sp,dt))busy=true;
   if(b.last===b.sp.x)continue;
   b.last=b.sp.x;
   put(b.el,prism(P,front,b.ring,b.inner,b.z,b.z+b.sp.x));
   b.el.sil.classList.toggle("hi",b.sp.x>b.h+6);
  }
  return busy;
 });
 bag.add(loop.unregister);
 let cursor=null;
 function aim(){
  for(const b of bars){
   const d=cursor===null?10:Math.abs(cursor-b.x/20);
   b.sp.t=b.h+value*Math.max(0,1-d/1.65)**2;
  }
  read.textContent=cursor===null?"rest":"band "+(Math.round(cursor)+3);
  loop.wake();
 }
 bag.add(pointer(stage,{move:p=>{cursor=clamp((p[0]-200)/56.57,-2,2);aim()},leave:()=>{cursor=null;aim()}}));
 bag.add(()=>svg.replaceChildren());
 aim();
 return {set:v=>{value=v;aim()},destroy:bag.dispose};
}
hairline({name:"equalizer",means:"Five equalizer bars rise in a wave beneath the pointer.",rules:[1,3,5,7,9],range:[12,26,38],tour:[[87,132],[200,204],[313,122],null],mount});
