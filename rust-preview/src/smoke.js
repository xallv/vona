if(location.origin==="http://127.0.0.1:38769")window.addEventListener("DOMContentLoaded",async()=>{
 const get=s=>document.querySelector(s);
 const wait=async (test,label)=>{
 for(let i=0;i<140;i++){if(test())return;await new Promise(r=>setTimeout(r,200))}
 throw Error(label+" "+(get('[role=alert],.chooseVersion,.toast')?.innerText||""))
 };
 try{
 localStorage.discordEnabled="off";
 localStorage.vonaGlass="on";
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
 get("dialog .close").click();
 window.ipc.postMessage("test-pause");
 await wait(()=>get('.toggle[aria-label="Играть"]'),"media pause");
 window.ipc.postMessage("test-pause");
 await wait(()=>get('.toggle[aria-label="Пауза"]'),"media resume");
 get(".identity").click();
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
 await wait(()=>!rows[2].style.translate && !blur(rows[1]),"lyric settled");
 words.dispatchEvent(new WheelEvent("wheel",{bubbles:true,deltaY:90}));
 await wait(()=>words.classList.contains("browsing") && !blur(rows[5]),"manual reading");
 rows[2].click();
 await wait(()=>!words.classList.contains("browsing") && rows[2].classList.contains("lit"),"resume lyrics");
 window.ipc.postMessage("smoke: OK playback, HyperGlass, media keys, lyric depth, transition, browsing and seek");
 }catch(e){window.ipc.postMessage("smoke: FAIL "+e.message)}
});
