if(location.origin==="http://127.0.0.1:38769")window.addEventListener("DOMContentLoaded",async()=>{
 const get=s=>document.querySelector(s);
 const wait=async (test,label)=>{
 for(let i=0;i<140;i++){if(test())return;await new Promise(r=>setTimeout(r,200))}
 throw Error(label+" "+(get('[role=alert],.chooseVersion,.toast')?.innerText||""))
 };
 try{
 localStorage.discordEnabled="off";
 if(!sessionStorage.imported){
 await wait(()=>get("textarea"),"import screen");
 const area=get("textarea");
 Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(area,"https://soundcloud.com/porter-robinson/something-comforting");
 area.dispatchEvent(new Event("input",{bubbles:true}));
 await wait(()=>get(".submit:not(:disabled)"),"form");
 get(".submit").click();
 await wait(()=>get(".track"),"import");
 sessionStorage.imported="1";location.reload();return;
 }
 await wait(()=>get(".track"),"persist");
 get(".track").click();
 await wait(()=>get(".scrub span")?.textContent.match(/0:0[1-9]/),"playback");
 get(".identity").click();
 await wait(()=>get(".words button"),"lyrics");
 get(".words button").click();
 window.ipc.postMessage("smoke: OK import, reload, playback, lyrics and line click");
 }catch(e){window.ipc.postMessage("smoke: FAIL "+e.message)}
});
