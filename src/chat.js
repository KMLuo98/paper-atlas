import {db,api,ensureStorageSpace} from './cloud.js';
import {escapeHTML as e} from './core.js';
import {extractPDF} from './pdf-text.js';
import {getLanguage} from './i18n.js';
const l=(zh,en)=>getLanguage()==='en'?en:zh;
const providerNames=new Map([['openai','ChatGPT'],['deepseek','DeepSeek']]);

function messageAuthor(message, defaultName) {
 return message.role==='user'?l('你','You'):providerNames.get(message.model_provider)||defaultName;
}

export function createChatUI({user,modelName=()=>'',toast,go}){
 let owner='',conversations=[],messages=[],current=null,loading=false,sending=false,draft='',files=[],open=false,loaded=false,lastRequest=null,pending=null,allowance=null,deleting=null;
 const floating=document.createElement('section');floating.id='ai-floating';floating.hidden=true;document.body.append(floating);
 function modelLabels() {
  const name=modelName();
  const modelNote=name==='ChatGPT'
    ? l('发送内容优先交由 ChatGPT 分析。','Submitted content is sent to ChatGPT first.')
    : l(`发送内容交由 ${name||'AI'} 分析。`,`Submitted content is analyzed by ${name||'AI'}.`);
  return {
   speaker:name || l('AI 助手','AI assistant'),
   placeholder:name ? l(`向 ${name} 提问…`,`Ask ${name}…`) : l('输入问题…','Ask a question…'),
   note:l('对话与附件私密保存到云端。','Chats and files are saved privately in the cloud. ')+modelNote
  };
 }
 function updateModelLabels() {
  const {speaker,placeholder,note}=modelLabels();
  for(const root of document.querySelectorAll('[data-chat-mount], #ai-floating')){
   const input=root.querySelector('[data-chat-input]');
   if(!input)continue;
   input.setAttribute('placeholder',placeholder);
   root.querySelector('.chat-note').textContent=note;
   root.querySelectorAll('[data-default-chat-speaker]').forEach(label=>{label.textContent=speaker;});
  }
 }
 function reset(){owner=user()?.id||'';conversations=[];messages=[];current=null;loaded=false;draft='';files=[];lastRequest=null;pending=null;allowance=null;deleting=null;open=false;floating.hidden=true;floating.replaceChildren();}
 async function refreshAllowance(){const id=user()?.id,result=await api('storage_status');if(id!==user()?.id)throw Error(l('账号已切换，请重试','Account changed; please retry'));allowance=result;}
 async function load(){if(owner!==user()?.id)reset();if(!user())return;if(loading)return;loading=true;try{const result=await db.from('conversations').select('id,title,use_library,updated_at').order('updated_at',{ascending:false}).limit(200);if(result.error)throw result.error;conversations=result.data;await refreshAllowance().catch(()=>{allowance=null;});loaded=true;if(!current||!conversations.some(c=>c.id===current.id))current=conversations[0]||null;if(current)await loadMessages();else messages=[];}finally{loading=false;}paint();}
 async function loadMessages(){const id=current?.id;if(!id)return;const result=await db.from('chat_messages').select('id,role,content,attachments,request_id,created_at,model_provider').eq('conversation_id',id).order('created_at').order('id').limit(1000);if(result.error)throw result.error;if(current?.id===id)messages=result.data;}
 async function newConversation(internal=false){if((sending&&!internal)||deleting)throw Error(l('请等待回答完成','Wait for the current answer'));const result=await db.from('conversations').insert({user_id:user().id,title:l('新对话','New chat'),use_library:true}).select('id,title,use_library,updated_at').single();if(result.error)throw result.error;current=result.data;conversations.unshift(current);messages=[];if(!internal)pending=null;draft='';files=[];lastRequest=null;paint();}
 function markup(compact=false){const labels=modelLabels();const shown=pending&&!messages.some(m=>m.request_id===pending.request_id&&m.role==='user')?[...messages,pending]:messages;return `<div class="chat-container ${compact?'compact':''}"><div class="chat-heading"><strong>${l('AI 研究助手','AI research assistant')}</strong><div><button data-chat-new type="button" ${sending||deleting?'disabled':''}>${l('新对话','New chat')}</button>${compact?`<button data-chat-expand title="${l('完整页面','Full page')}">↗</button><button data-chat-close aria-label="${l('收起','Collapse')}">×</button>`:''}</div></div><div class="chat-workspace"><aside class="chat-tasks" aria-label="${l('对话任务','Conversations')}">${conversations.map(c=>`<div class="chat-task-row ${current?.id===c.id?'active':''}"><button data-chat-task="${e(c.id)}" class="${current?.id===c.id?'active':''}" ${sending||deleting?'disabled':''} data-user-content>${e(c.title)}</button><button type="button" class="chat-task-delete" data-chat-delete="${e(c.id)}" ${sending||deleting?'disabled':''} title="${l('删除对话','Delete conversation')}" aria-label="${l('删除对话','Delete conversation')}：${e(c.title)}">×</button></div>`).join('')||`<p>${l('开始新的研究对话','Start a research conversation')}</p>`}</aside><section class="chat-main"><div class="chat-options"><label><input type="checkbox" data-chat-library ${current?.use_library!==false?'checked':''} ${sending||deleting?'disabled':''}>${l('连接我的文献库','Connect my library')}</label><span class="chat-allowance" title="${l('累计额度，成功回答计1次，失败退回','Cumulative allowance; successful answers use one question, failures are refunded')}">${Number.isInteger(allowance?.ai_questions_remaining)?l('剩余提问 ','Questions left: ')+allowance.ai_questions_remaining:''}</span><button data-chat-export ${!messages.length?'disabled':''}>${l('导出问答','Export chat')}</button><button data-chat-clear ${!messages.length||sending||deleting?'disabled':''}>${l('清理对话','Clear chat')}</button></div><div class="chat-messages" role="log" aria-live="polite">${shown.map(m=>`<article class="chat-message ${m.role}"><strong ${m.role==='assistant'&&!providerNames.has(m.model_provider)?'data-default-chat-speaker':''}>${e(messageAuthor(m,labels.speaker))}</strong><div data-user-content>${e(m.content)}</div>${(m.attachments||[]).map(a=>`<button class="chat-attachment" data-chat-file="${e(a.path||'')}" ${!a.path?'disabled':''} data-user-content>${a.kind==='image'?'▧':'▤'} ${e(a.name)}</button>`).join('')}</article>`).join('')||`<div class="chat-welcome"><h3>${l('一起读懂你的文献','Explore your research')}</h3><p>${l('可以提问、比较论文，也可以添加文件或图片。','Ask questions, compare papers, or add files and images.')}</p></div>`}${pending?.failed?`<p class="chat-send-error">${l('发送失败，可在输入框重试；已保存的提问会自动去重。','Sending failed. Retry below; saved messages are deduplicated.')}</p>`:''}${sending?`<p class="chat-generating"><span class="spinner"></span> ${l('正在分析…','Analyzing…')}</p>`:''}</div><form class="chat-compose"><div class="chat-draft-files">${files.map((f,i)=>`<span>${e(f.name)} <button type="button" data-chat-remove="${i}" ${sending||deleting?'disabled':''} aria-label="${l('移除附件','Remove attachment')}">×</button></span>`).join('')}</div><label class="sr-only">${l('输入问题','Message')}</label><textarea data-chat-input data-localized-attributes ${sending||deleting?'disabled':''} rows="3" maxlength="20000" placeholder="${e(labels.placeholder)}">${e(draft)}</textarea><div class="chat-compose-actions"><button type="button" data-chat-add ${sending||deleting?'disabled':''}>${l('添加文件 / 图片','Add files / images')}</button><button type="button" data-chat-camera ${sending||deleting?'disabled':''}>${l('拍照','Camera')}</button><button type="submit" class="primary" ${sending||deleting?'disabled':''}>${l('发送','Send')}</button></div><input hidden type="file" multiple data-chat-files accept=".pdf,.txt,.md,.csv,.json,.docx,image/png,image/jpeg,image/webp"></form><p class="chat-note">${e(labels.note)}</p></section></div></div>`;}
 function paint(){if(owner!==user()?.id){reset();return;}document.querySelectorAll('[data-chat-mount]').forEach(root=>{root.innerHTML=markup(false);bind(root);});if(open){floating.innerHTML=markup(true);floating.hidden=false;bind(floating);}else floating.hidden=true;}
 function action(fn){return async()=>{try{await fn();}catch(error){toast(error.message);}};}
 function bind(root){
  root.querySelector('[data-chat-close]')?.addEventListener('click',()=>{open=false;paint();});root.querySelector('[data-chat-expand]')?.addEventListener('click',()=>{open=false;paint();go('chat');});root.querySelector('[data-chat-new]').onclick=action(newConversation);
  root.querySelectorAll('[data-chat-task]').forEach(b=>b.onclick=action(async()=>{if(sending||deleting)throw Error(l('请等待回答完成','Wait for the current answer'));pending=null;current=conversations.find(c=>c.id===b.dataset.chatTask);draft='';files=[];lastRequest=null;await loadMessages();paint();}));
  root.querySelectorAll('[data-chat-delete]').forEach(button=>button.onclick=action(()=>deleteConversation(button.dataset.chatDelete)));
  root.querySelector('[data-chat-library]').onchange=event=>{const checked=event.target.checked;action(async()=>{if(!current)await newConversation();const {error}=await db.from('conversations').update({use_library:checked}).eq('id',current.id);if(error)throw error;current.use_library=checked;paint();})();};
  root.querySelector('[data-chat-input]').oninput=event=>{draft=event.target.value;lastRequest=null;};
  root.querySelector('[data-chat-add]').onclick=()=>root.querySelector('[data-chat-files]').click();
  root.querySelector('[data-chat-files]').onchange=action(async()=>{const selected=[...root.querySelector('[data-chat-files]').files];if(files.length+selected.length>8)throw Error(l('每条消息最多 8 个附件','Up to 8 attachments per message'));for(const file of selected){if(file.size>30*1024*1024)throw Error(file.name+'：'+l('文件最大 30 MB','Maximum file size: 30 MB'));files.push(file);}lastRequest=null;paint();});
  root.querySelectorAll('[data-chat-remove]').forEach(b=>b.onclick=()=>{files.splice(+b.dataset.chatRemove,1);lastRequest=null;paint();});
  root.querySelector('[data-chat-camera]').onclick=action(camera);
  root.querySelector('form').onsubmit=event=>{event.preventDefault();action(send)();};
  root.querySelector('[data-chat-clear]').onclick=action(async()=>{if(!current||sending||deleting)return;if(!confirm(l('清空当前对话及其附件？此操作无法恢复。','Clear this conversation and its attachments? This cannot be undone.')))return;await api('clear_chat',{conversation_id:current.id});messages=[];lastRequest=null;paint();});
  root.querySelector('[data-chat-export]').onclick=()=>{const {speaker}=modelLabels();const text='# '+(current?.title||'Paper Atlas')+'\n\n'+messages.map(m=>'## '+messageAuthor(m,speaker)+'\n\n'+m.content+((m.attachments||[]).length?'\n\n'+m.attachments.map(a=>'附件: '+a.name).join('\n'):'')).join('\n\n');saveBlob(new Blob([text],{type:'text/markdown;charset=utf-8'}),'Paper-Atlas-chat.md');};
  root.querySelectorAll('[data-chat-file]').forEach(b=>b.onclick=action(async()=>{const {data,error}=await db.storage.from('chat-files').download(b.dataset.chatFile);if(error)throw error;saveBlob(data,b.textContent.slice(2).trim());}));
  const log=root.querySelector('.chat-messages');log.scrollTop=log.scrollHeight;
 }
 async function deleteConversation(id){
  if(sending||deleting)return;const target=conversations.find(c=>c.id===id);if(!target)return;
  if(!confirm(l('删除对话“','Delete conversation “')+target.title+l('”？对话记录和附件将永久删除。','”? Its messages and attachments will be permanently deleted.')))return;
  const ownerId=user()?.id;deleting=id;paint();
  try{
   await api('delete_chat',{conversation_id:id});if(ownerId!==user()?.id)return;
   conversations=conversations.filter(c=>c.id!==id);
   if(current?.id===id){current=conversations[0]||null;messages=[];pending=null;draft='';files=[];lastRequest=null;if(current)await loadMessages();}
   toast(l('对话已删除','Conversation deleted'));
  }finally{if(ownerId===user()?.id){deleting=null;paint();}}
 }
 function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function prepare(file){
  const uploadOwner=user()?.id;if(!uploadOwner)throw Error('请先登录');let blob=file,type=file.type,kind='text',text='',extension=file.name.split('.').pop().toLowerCase();
  if(['image/png','image/jpeg','image/webp'].includes(type)){
   kind='image';const bitmap=await createImageBitmap(file),scale=Math.min(1,1536/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.85));if(!blob)throw Error('图片处理失败');type='image/jpeg';extension='jpg';
  }else if(extension==='pdf'){text=await extractPDF(file);type='application/pdf';}
  else if(extension==='docx'){const {ZipReader,BlobReader,TextWriter}=await import('@zip.js/zip.js');const reader=new ZipReader(new BlobReader(file));try{const entry=(await reader.getEntries()).find(x=>x.filename==='word/document.xml');if(!entry||entry.uncompressedSize>3*1024*1024)throw Error('DOCX 文本过大或无效');const xml=await entry.getData(new TextWriter());text=new DOMParser().parseFromString(xml,'application/xml').documentElement.textContent;}finally{await reader.close();}type='application/vnd.openxmlformats-officedocument.wordprocessingml.document';}
  else if(['txt','md','csv','json'].includes(extension)){text=await file.text();type=extension==='json'?'application/json':extension==='csv'?'text/csv':extension==='md'?'text/markdown':'text/plain';}
  else throw Error(l('暂不支持此文件类型：','Unsupported file type: ')+file.name);
  if(user()?.id!==uploadOwner)throw Error('账号已切换，请重新添加附件');const path=uploadOwner+'/'+crypto.randomUUID()+'.'+extension;await ensureStorageSpace(blob.size);const {error}=await db.storage.from('chat-files').upload(path,blob,{contentType:type});if(error)throw error;
  return {path,name:file.name.slice(0,300),kind,type,...(kind==='text'?{text:text.slice(0,59000)+(text.length>59000?'\n[附件文本已截断]':'')}:{})};
 }
 async function send(){
  if(sending||deleting||(!draft.trim()&&!files.length))return;const ownerId=user()?.id;if(!ownerId)return;const text=draft.trim(),queuedFiles=[...files],requestId=lastRequest?.id||crypto.randomUUID();
  pending={id:'pending-'+requestId,request_id:requestId,role:'user',content:text,attachments:queuedFiles.map(f=>({name:f.name,kind:f.type.startsWith('image/')?'image':'text'}))};sending=true;draft='';files=[];paint();
  try{await refreshAllowance();if(!lastRequest&&allowance.ai_questions_remaining<=0)throw Error(l('AI 提问次数已用完，请联系管理员调整额度','No AI questions left; contact the administrator'));if(!current)await newConversation(true);const id=current.id;
   if(!lastRequest){const attachments=[];for(const file of queuedFiles)attachments.push(await prepare(file));lastRequest={id:requestId,text,attachments,conversation_id:id};}
   await api('chat',{conversation_id:id,message:lastRequest.text,attachments:lastRequest.attachments,request_id:lastRequest.id});lastRequest=null;await load();pending=null;
  }catch(error){if(ownerId===user()?.id){if(current)await loadMessages().catch(()=>{});await refreshAllowance().catch(()=>{});if(pending)pending.failed=true;draft=text;files=queuedFiles;}throw error;}finally{sending=false;if(ownerId===user()?.id)paint();}
 }
 async function camera(){
  if(!navigator.mediaDevices?.getUserMedia)throw Error(l('浏览器不支持摄像头，请使用添加图片','Camera unavailable; add an image instead'));
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false}),overlay=document.createElement('div');overlay.className='camera-overlay';overlay.innerHTML=`<div><video autoplay playsinline></video><div><button data-capture>${l('拍摄并添加','Capture')}</button><button data-cancel>${l('取消','Cancel')}</button></div></div>`;document.body.append(overlay);const video=overlay.querySelector('video');video.srcObject=stream;const stop=()=>{stream.getTracks().forEach(t=>t.stop());overlay.remove();};overlay.querySelector('[data-cancel]').onclick=stop;overlay.querySelector('[data-capture]').onclick=()=>{if(!video.videoWidth)return;const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);canvas.toBlob(blob=>{if(blob&&files.length<8)files.push(new File([blob],'camera-'+Date.now()+'.jpg',{type:'image/jpeg'}));stop();paint();},'image/jpeg',.9);};
 }
 return {async toggle(){if(owner!==user()?.id)reset();open=!open;if(open&&!loaded)await load();paint();},async mount(root){if(owner!==user()?.id)reset();root.dataset.chatMount='';paint();if(!loaded)await load();},reset,paint,updateModelLabels};
}
