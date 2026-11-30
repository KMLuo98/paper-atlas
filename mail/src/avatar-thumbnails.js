let observer;const pending=new Map(),queue=[];let active=0;
function run(){while(active<3&&queue.length){active++;const task=queue.shift();task().finally(()=>{active--;run();});}}
function fetchThumbnail(api,id,source){
 const key=id+':'+source;if(pending.has(key))return pending.get(key);
 const promise=new Promise((resolve,reject)=>{queue.push(async()=>{try{resolve(await api('avatar_thumbnail',{id,source}));}catch(error){reject(error);}});run();});
 pending.set(key,promise);promise.finally(()=>pending.delete(key)).catch(()=>{});return promise;
}
export function installAvatarThumbnails(api){
 observer?.disconnect();const nodes=[...document.querySelectorAll('.avatar[data-avatar-source]:not([data-avatar-ready])')];
 const load=async node=>{observer?.unobserve(node);const {avatarId:id,avatarSource:source}=node.dataset;
  try{const result=await fetchThumbnail(api,id,source);if(!node.isConnected||node.dataset.avatarSource!==source||result.source!==source||!result.content)return;
   const img=new Image();img.alt=node.getAttribute('data-avatar-name')||'';img.decoding='async';img.onload=()=>{if(node.isConnected&&node.dataset.avatarSource===source){node.replaceChildren(img);node.dataset.avatarReady='true';}};img.src='data:image/jpeg;base64,'+result.content;
  }catch{node.dataset.avatarReady='failed';}
 };
 if(typeof IntersectionObserver==='function'){observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting)load(entry.target);},{rootMargin:'160px'});for(const node of nodes)observer.observe(node);}
 else nodes.forEach(load);
}
