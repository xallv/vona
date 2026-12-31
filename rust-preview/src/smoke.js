if(location.origin==="http://127.0.0.1:38769")window.addEventListener("DOMContentLoaded",async()=>{
 const get=s=>document.querySelector(s);
 const wait=async (test,label)=>{
 for(let i=0;i<140;i++){if(test())return;await new Promise(r=>setTimeout(r,200))}
 throw Error(label+" "+(get('[role=alert],.chooseVersion,.toast')?.innerText||""))
 };
 try{
 // Exercise the real UI and retry timers without publishing the smoke track.
 const originalFetch=window.fetch, requests=[];
 window.fetch=async (url,options)=>{
   if(url!=="/presence")return originalFetch(url,options);
   const data=JSON.parse(options.body);
   requests.push(data);
   if(requests.length===1)return Response.json({error:"Нет связи"});
   return Response.json({status:data.label==="music"?"Слушает музыку":"Слушает Vona"});
 };
 localStorage.discordEnabled="off";
 localStorage.vonaGlass="on";
 localStorage.background="cover";
 if(!sessionStorage.imported){
 await wait(()=>get("textarea"),"import screen");
 const area=get("textarea");
 Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(area,"https://soundcloud.com/porter-robinson/something-comforting");
 area.dispatchEvent(new Event("input",{bubbles:true}));
 await wait(()=>get(".submit:not(:disabled)"),"form");
 get(".submit").click();
 await wait(()=>get(".track"),"import");
 // Insert an unavailable recording in this disposable profile to exercise automatic skip.
 await new Promise((resolve,reject)=>{
   const open=indexedDB.open("vona");
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
     const tx=open.result.transaction("library","readwrite");
     const store=tx.objectStore("library"), read=store.get("songs");
     read.onsuccess=()=>store.put([{...read.result[0],url:"test-missing",alternate:{source:"YouTube Music",id:"invalid"}},...read.result],"songs");
     tx.oncomplete=resolve;
     tx.onabort=()=>reject(tx.error);
   };
 });
 sessionStorage.imported="1";location.reload();return;
 }
 await wait(()=>get(".track"),"persist");
 get(".track").click();
 await wait(()=>JSON.parse(localStorage.vonaFailures||"[]").length===1 && get(".track + .track.chosen"),"history and auto skip");
 await wait(()=>get(".scrub span")?.textContent.match(/0:0[1-9]/),"playback");
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 async function checkCover(selector) {
   await wait(()=>document.querySelectorAll(selector+" .coverField canvas").length===3,"cover layers "+selector);
   const tile=get(selector+" canvas");
   const initial=getComputedStyle(tile).transform;
   if(!reduced) await wait(()=>getComputedStyle(tile).transform!==initial,"cover motion "+selector);
 }
 await checkCover(".wallpaper.cover");
 await wait(()=>get("html.liquid footer") && getComputedStyle(get("footer")).backdropFilter.includes("lens") && get("feImage[href]"),"HyperGlass");
 get("nav .preferences").click();
 await wait(()=>get(".glassOptions summary"),"glass settings");
 get(".glassOptions summary").click();
 await wait(()=>get(".glassSample > div")?.style.getPropertyValue("--lens"),"glass sample");
 get('[data-mode="dock"]').click();
 await wait(()=>get("html.dockGlass") && !get("nav").style.getPropertyValue("--lens") && get("footer").style.getPropertyValue("--lens"),"dock only");
 const range=get(".glassOptions input");
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(range,"0");
 range.dispatchEvent(new Event("input",{bubbles:true}));
 await wait(()=>JSON.parse(localStorage.vonaGlassSettings).frost===0 && getComputedStyle(get("footer")).backdropFilter.includes("blur(0px)"),"live blur");
 get(".glassOptions .link").click();
 await wait(()=>range.value==="52","glass reset");
 get('[data-mode="off"]').click();
 await wait(()=>!get("footer").style.getPropertyValue("--lens"),"glass off");
 get('[data-mode="all"]').click();
 await wait(()=>get("html.liquid nav")?.style.getPropertyValue("--lens"),"glass on");
 get(".discordRow").click();
 await wait(()=>get(".rpcLabel"),"Discord controls");
 get("dialog .actions .primary").click();
 await wait(()=>get('dialog [role="status"]').textContent.includes("Повтор"),"Discord error");
 await wait(()=>get('dialog [role="status"]').textContent==="Слушает музыку","Discord retry");
 get(".rpcLabel button:last-child").click();
 await wait(()=>requests.at(-1)?.label==="vona" && localStorage.discordLabel==="vona","Discord label");
 const count=requests.length;
 window.dispatchEvent(new Event("discord-disconnected"));
 await wait(()=>requests.length>count && requests.at(-1)?.label==="vona","Discord reconnect");
 get("dialog .close").click();
 window.ipc.postMessage("test-pause");
 await wait(()=>get('.toggle[aria-label="Играть"]'),"media pause");
 await wait(()=>requests.at(-1)?.id && !requests.at(-1).title,"Discord pause");
 window.ipc.postMessage("test-pause");
 await wait(()=>get('.toggle[aria-label="Пауза"]'),"media resume");
 await wait(()=>requests.at(-1)?.title,"Discord resume");
 get(".identity").click();
 await wait(()=>get(".focus .bigArt img")?.naturalWidth,"expanded player artwork");
 await checkCover(".ambient");
 if(!reduced && getComputedStyle(get(".wallpaper.cover canvas")).animationPlayState!=="paused") throw Error("hidden cover running");
 await wait(()=>get(".words button"),"lyrics");
 const words=get(".words"), rows=words.querySelectorAll("button");
 if(words.classList.contains("plain") || rows.length < 6) throw Error("need synced lyrics");
 rows[0].click();
 await wait(()=>rows[0].classList.contains("lit"),"first lyric");
 await new Promise(resolve=>setTimeout(resolve,500));
 const blur=row=>parseFloat(getComputedStyle(row).filter.match(/blur\(([\d.]+)/)?.[1]||0);
 if(blur(rows[0]) || !(blur(rows[1]) < blur(rows[2]) && blur(rows[2]) < blur(rows[4]))) throw Error("lyric depth");
 const before=words.scrollTop;
 rows[1].click();
 await wait(()=>rows[1].classList.contains("lit") && words.scrollTop>before,"lyric advance");
 const sheet=get(".lyricSheet");
 if(!reduced && !sheet.getAnimations().length) throw Error("lyric motion missing");
 await wait(()=>!sheet.getAnimations().length && !blur(rows[1]),"lyric settled");
 const offset=rows[1].getBoundingClientRect().top-words.getBoundingClientRect().top;
 if(Math.abs(offset-(words.clientHeight-rows[1].offsetHeight)*.38)>3) throw Error("lyric alignment");
 words.dispatchEvent(new WheelEvent("wheel",{bubbles:true,deltaY:90}));
 await wait(()=>words.classList.contains("browsing") && !blur(rows[5]),"manual reading");
 rows[2].click();
 await wait(()=>!words.classList.contains("browsing") && rows[2].classList.contains("lit"),"resume lyrics");
 window.ipc.postMessage("smoke: OK Discord label, retries, reconnect, pause/resume, playback, animated covers, HyperGlass, media keys and lyrics");
 }catch(e){window.ipc.postMessage("smoke: FAIL "+e.message)}
});
