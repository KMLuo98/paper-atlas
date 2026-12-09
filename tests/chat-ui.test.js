import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {parseHTML} from 'linkedom';import {escapeHTML} from '../src/core.js';
test('floating and full chat share persistent tasks and first-message file uploads without resetting on collapse',async()=>{
 const {document}=parseHTML('<html><body><main id="full"></main></body></html>');const tables={conversations:[],chat_messages:[]},uploads=[],calls=[],errors=[];let tick=0;
 const uid='12345678-1234-1234-1234-123456789012';
 class Query{constructor(table){this.table=table;this.filters=[];}select(){return this;}order(){return this;}limit(){return this;}eq(key,value){this.filters.push([key,value]);return this;}insert(row){this.insertRow=row;return this;}update(patch){this.patch=patch;return this;}async run(){if(this.insertRow){const row={id:crypto.randomUUID(),updated_at:String(++tick),...this.insertRow};tables[this.table].unshift(row);this.insertRow=null;return {data:row};}const rows=tables[this.table].filter(r=>this.filters.every(([key,v])=>r[key]===v));if(this.patch)rows.forEach(r=>Object.assign(r,this.patch));return {data:rows};}async single(){return this.run();}then(resolve,reject){return this.run().then(resolve,reject);}}
 const db={from:table=>new Query(table),storage:{from:bucket=>({async upload(path,blob){assert.equal(bucket,'chat-files');uploads.push({path,blob});return {};}})}};
 let aiRemaining=10;let unblock;const answerGate=new Promise(resolve=>unblock=resolve);const api=async(action,body)=>{if(action==='storage_status')return {ai_questions_remaining:aiRemaining};assert.equal(action,'chat');calls.push(body);await answerGate;aiRemaining--;tables.chat_messages.push({id:crypto.randomUUID(),conversation_id:body.conversation_id,role:'user',content:body.message,attachments:body.attachments},{id:crypto.randomUUID(),conversation_id:body.conversation_id,role:'assistant',content:'Answer: '+body.message,attachments:[]});return {message:{content:'Answer'}};};
 let modelName='',language='zh',exported;
 const urls={createObjectURL(blob){exported=blob;return 'blob:chat';},revokeObjectURL(){}};
 const source=fs.readFileSync(new URL('../src/chat.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export function','function');const context={document,db,api,ensureStorageSpace:async()=>{},e:escapeHTML,getLanguage:()=>language,crypto,Blob,File,URL:urls,setTimeout:callback=>callback(),console};vm.createContext(context);vm.runInContext(source,context);const ui=context.createChatUI({user:()=>({id:uid}),modelName:()=>modelName,toast:message=>errors.push(message),go(){}});
 const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
 await ui.toggle();let root=document.querySelector('#ai-floating');assert.equal(root.hidden,false);const picker=root.querySelector('[data-chat-files]');picker.files=[new File(['The answer is 42'],'notes.txt',{type:'text/plain'})];await picker.onchange();let input=root.querySelector('[data-chat-input]');input.value='Read my attachment';input.oninput({target:input});root.querySelector('form').onsubmit({preventDefault(){}});assert.equal(root.querySelectorAll(".chat-message.user").length,1);assert.match(root.querySelector(".chat-message.user").textContent,/Read my attachment/);assert.equal(root.querySelectorAll(".chat-message.assistant").length,0);assert(root.querySelector(".chat-generating"));unblock();await settle();assert.deepEqual(errors,[]);assert.equal(uploads.length,1);assert.equal(calls[0].attachments[0].name,'notes.txt');assert.equal(calls[0].attachments[0].text,'The answer is 42');assert.equal(root.querySelectorAll('.chat-message').length,2);assert.match(root.querySelector('.chat-allowance').textContent,/9/);
 await ui.toggle();assert(root.hidden);await ui.toggle();assert.equal(root.querySelectorAll('.chat-message').length,2);await ui.mount(document.querySelector('#full'));assert.equal(document.querySelector('#full').querySelectorAll('.chat-message').length,2);
 const full=document.querySelector('#full');
 const activeInput=full.querySelector('[data-chat-input]');
 activeInput.value='Keep this draft';
 activeInput.oninput({target:activeInput});
 assert.equal(full.querySelector('.chat-message.assistant strong').textContent,'AI 助手');
 assert.doesNotMatch(full.textContent,/DeepSeek/);
 modelName='ChatGPT';
 ui.updateModelLabels();
 for(const chat of [full,root]){
  assert.equal(chat.querySelector('.chat-message.assistant strong').textContent,'ChatGPT');
  assert.equal(chat.querySelector('[data-chat-input]').getAttribute('placeholder'),'向 ChatGPT 提问…');
  assert.match(chat.querySelector('.chat-note').textContent,/ChatGPT/);
  assert.doesNotMatch(chat.textContent,/DeepSeek/);
 }
 assert.equal(full.querySelector('[data-chat-input]'),activeInput);
 assert.equal(activeInput.value,'Keep this draft');
 full.querySelector('[data-chat-export]').onclick();
 assert.match(await exported.text(),/^## ChatGPT$/m);
 language='en';
 ui.updateModelLabels();
 assert.equal(activeInput.getAttribute('placeholder'),'Ask ChatGPT…');
 language='zh';
 modelName='DeepSeek';
 ui.updateModelLabels();
 assert.match(full.querySelector('.chat-note').textContent,/DeepSeek/);
 assert.equal(full.querySelector('.chat-message.assistant strong').textContent,'DeepSeek');
 const savedReply=tables.chat_messages.find(message=>message.role==='assistant');
 savedReply.model_provider='deepseek';
 modelName='ChatGPT';
 ui.paint();
 ui.updateModelLabels();
 for(const chat of [full,root]){
  assert.equal(chat.querySelector('.chat-message.assistant strong').textContent,'DeepSeek');
  assert.equal(chat.querySelector('[data-chat-input]').getAttribute('placeholder'),'向 ChatGPT 提问…');
 }
 full.querySelector('[data-chat-export]').onclick();
 assert.match(await exported.text(),/^## DeepSeek$/m);
 await document.querySelector('#full [data-chat-new]').onclick();assert.equal(tables.conversations.length,2);assert.equal(document.querySelector('#full').querySelectorAll('.chat-message').length,0);const first=[...document.querySelectorAll('#full [data-chat-task]')].find(b=>b.dataset.chatTask===calls[0].conversation_id);await first.onclick();assert.equal(document.querySelector('#full').querySelectorAll('.chat-message').length,2);assert(document.querySelector('#full [data-chat-camera]'));assert(document.querySelector('#full [data-chat-export]'));assert(document.querySelector('#full [data-chat-library]'));
});
