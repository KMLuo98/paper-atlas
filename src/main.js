import {publisherKey} from './paper-publisher.js';
import {duplicatePaperGroups} from './paper-duplicates.js';
import {mountMobileRail} from './mobile-rail.js';
import publisherIcons from './publisher-icons.json';
import {protectWorkspaceEntry,restoreWorkspaceEntry,pushWorkspacePage} from './workspace-history.js';
import {createLibraryIntro} from './library-intro.js';
import {bindDOIMatch} from './doi-editor.js';
import {normalizeDOI} from '../supabase/functions/_shared/publication.js';
import {annotationStore,clearAnnotationDrafts} from './pdf-annotation-store.js';
import {createReaderExchange} from './reader-exchange.js';
import './pdf-editor.css';
import {referencesMarkup,openReferencesEditor,mountPaperSupplements} from './paper-extras.js';
import {installHelpTooltips} from './help-tooltips.js';
import {createAuthorDirectory} from './author-directory.js';
import {cachedAuthorPhotos,restoreCachedAvatars} from './author-photo-cache.js';
import {getLanguage,installI18n} from './i18n.js';
import {renderAdmin} from './admin.js';
import {mergePaperPDFs} from './paper-downloads.js';
import {createLibraryActions,applyPaperMetadata} from './library-actions.js';
import {renderProfile} from './profile.js';
import {mountResponsivePDF} from './continuous-pdf.js';
import {mountReaderSplit} from './reader-layout.js';
import {filterMarkup,bindFilters,filterPapers} from './filters.js';
import {networkPage} from './network-page.js';
import {createChatUI} from './chat.js';
import {renderLiteratureSearchPage} from './literature-search.js';
import {renderSummary} from './summary.js';
import {openKeywordEditor} from './keyword-editor.js';
import {sortPapers} from './paper-sort.js';
import './style.css';
import './features.css';
import './desktop-refinements.css';
import './panel-layout.css';
import './settings.css';
import './vip.css';
import {settingsText,settingsPageHeading,settingsSectionHeading} from './settings-view.js';
import {mountAdaptiveToolbars} from './adaptive-toolbar.js';
import {createDeviceFilesPanel} from './device-files-panel.js';
import {installOfflineLibrary} from './offline-library.js';
import {renderTrafficUsage} from './traffic-usage.js';
import './traffic-usage.css';
import { createIcons, Languages, ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, Braces, ChevronRight, CircleHelp, CircleUserRound, Clock3, Cloud, CloudUpload, Copy, Database, Download, ExternalLink, Files, FileText, FolderOpen, Image, Info, KeyRound, LibraryBig, Lightbulb, List, ListChecks, LogOut, MailCheck, Maximize, MoveUpRight, Plus, Quote, RefreshCw, RotateCcw, Scan, Search, SearchX, Settings2, ShieldCheck, Sparkles, SquarePen, Star, Tags, Trash2, Type, UsersRound, Waypoints, X, Ellipsis, LayoutGrid } from 'lucide';
import { db, configured, cloudConfig, usesHostedProject, api, deviceLibrary, forgetDeviceLibrary, libraryChanged, savedSessionUser, updatePaper, ensureStorageSpace, rememberSession } from './cloud.js';
import {authErrorMessage} from './auth-request.js';
import { escapeHTML as e, filename, searchPapers, exportCitations, authorNetwork, citationNetwork, safeURL, journalFull, journalShort, normalizeKeywordPairs, keywordFields } from './core.js';
import { drawNetwork } from './network.js';

const app=document.querySelector('#app');
installHelpTooltips(document);
const state={user:null,profile:null,papers:[],authorProfiles:null,demo:false,query:'',tab:'all',journal:'',journals:null,years:null,groupSize:2,sort:null,sortDirection:'desc',view:'list',selected:new Set(),tag:'',scope:null,loading:false,authMode:'login',avatarURL:null,batchBusy:false,isAdmin:false,adminMustChange:false,isVip:null};
const vipModelName='ChatGPT';
const vipDescription='VIP · '+vipModelName;
function currentModelName() {
  if(state.isVip===null)return '';
  return state.isVip?vipModelName:'DeepSeek';
}
const icon=(name,extra='')=>`<i data-lucide="${name}" class="icon ${extra}" aria-hidden="true"></i>`;
const uiIcons=()=>createIcons({icons:{Languages,ArrowLeft,ArrowRight,ArrowUpRight,Bookmark,Braces,ChevronRight,CircleHelp,CircleUserRound,Clock3,Cloud,CloudUpload,Copy,Database,Download,ExternalLink,Files,FileText,FolderOpen,Image,Info,KeyRound,LibraryBig,Lightbulb,List,ListChecks,LogOut,MailCheck,Maximize,MoveUpRight,Plus,Quote,RefreshCw,RotateCcw,Scan,Search,SearchX,Settings2,ShieldCheck,Sparkles,SquarePen,Star,Tags,Trash2,Type,UsersRound,Waypoints,X,Ellipsis,LayoutGrid},attrs:{'aria-hidden':'true'}});
let graphCleanup=null,readerCleanup=null,readerObjectURL=null,renderVersion=0;
let librarySnapshot, syncTimer;
const chatUI=createChatUI({user:()=>state.user,modelName:currentModelName,toast,go});
const authorUI=createAuthorDirectory({state,shell,icon,modal,busy,toast,go,goBack,uiIcons,syncMetadata:syncDeviceLibrary});
const deviceFiles=createDeviceFilesPanel({
  owner:()=>state.user?.id, project:cloudConfig.url, papers:()=>state.papers, authors:()=>state.authorProfiles || [], profile:()=>state.profile,
  deviceFor:deviceLibrary, icon, thumbnails:(owner,paths)=>cachedAuthorPhotos(db,owner,paths)
});
const {uploadDialog,analyzePaper,batchAnalyze}=createLibraryActions({state,modal,icon,busy,toast,refresh,render,go,uiIcons});
function avatarMarkup(){return state.avatarURL&&!state.demo?'<img src="'+e(state.avatarURL)+'" alt="个人头像">':state.demo?'DE':e(personName().slice(0,2).toUpperCase());}

function workspaceAvatar(header=false) {
  const label=getLanguage()==='en'?'Personal settings':'个人设置';
  return `<span class="workspace-avatar-frame" ${state.isVip?`data-vip-avatar title="${vipDescription}"`:''}>
    <button type="button" class="avatar${header?' header-avatar':''}" data-nav="profile" data-workspace-avatar aria-label="${label}" ${state.isVip?`aria-description="${vipDescription}"`:''}>${avatarMarkup()}</button>
    <span class="workspace-vip-badge" aria-hidden="true"></span>
  </span>`;
}
function updateVipStatus(enabled) {
  const isVip=enabled===true;
  if(state.isVip===isVip)return;
  state.isVip=isVip;
  app.querySelectorAll('.workspace-avatar-frame').forEach(frame=>{
    frame.toggleAttribute('data-vip-avatar',state.isVip);
    const button=frame.querySelector('button');
    if(state.isVip){
      frame.title=vipDescription;
      button.setAttribute('aria-description',vipDescription);
    }else{
      frame.removeAttribute('title');
      button.removeAttribute('aria-description');
    }
  });
  chatUI.updateModelLabels();
  syncModelSettings();
}
function publicationLabel(p){return journalFull(p)||(p.publication_status==='unpublished'?'未发表':'待识别');}
function keywordBadges(p,limit=window.matchMedia('(max-width:700px)').matches?2:6){const pairs=normalizeKeywordPairs(p.keyword_pairs);const words=pairs.length?pairs:(p.keywords||[]).filter(k=>/[\p{Script=Han}]/u.test(k)).map(zh=>({zh,en:''}));if(!words.length)return '<span class="muted">中文关键词待整理</span>';const badge=(k,i)=>'<span class="badge keyword-chip '+(i%3===1?'warm':'')+'" title="'+e(k.en)+'">'+e(getLanguage()==='en'&&k.en?k.en:k.zh)+'</span>';return words.slice(0,limit).map(badge).join('')+(words.length>limit?'<details class="keyword-more"><summary>+'+(words.length-limit)+'</summary><div class="keyword-popover">'+words.slice(limit).map(badge).join('')+'</div></details>':'');}

function toast(message){const el=document.querySelector('#toast');el.textContent=message;el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),5000);}
const fail=err=>toast(err.message||String(err));
async function busy(button,fn){if(button?.disabled)return;const html=button?.innerHTML;if(button){button.disabled=true;button.innerHTML='<span class="spinner"></span> 处理中';}try{return await fn();}catch(err){fail(err);}finally{if(button?.isConnected){button.disabled=false;button.innerHTML=html;uiIcons();}}}
function go(route,{replace=false}={}){
  const destination='#/'+route;
  if(replace)history.replaceState(history.state,'',destination);
  else if(location.hash!==destination)pushWorkspacePage(history,location.hash,destination,!!state.user);
  return render().catch(fail);
}
const route=()=>location.hash.replace(/^#\/?/,'').split('?')[0]||'library';
function activePapers(){return state.papers.filter(p=>!p.deleted_at);}
const librarySort=()=>state.sort??(state.query?'relevance':'recent');
function visiblePapers(){
  let papers=activePapers();
  if(state.tab==='favorites')papers=papers.filter(p=>p.favorite);
  if(state.tab==='pending')papers=papers.filter(p=>p.status!=='ready');
  if(state.tag)papers=papers.filter(p=>(p.tags||[]).includes(state.tag));
  papers=filterPapers(papers,{journals:state.journals,years:state.years});
  if(state.semanticQuery===state.query&&state.semanticIds){
    const byID=new Map(papers.map(p=>[p.id,p]));
    papers=state.semanticIds.map(id=>byID.get(id)).filter(Boolean);
  }else papers=searchPapers(papers,state.query);
  const sort=librarySort();
  if(sort==='relevance'&&state.query)return papers;
  return sortPapers(papers,sort==='relevance'?'recent':sort,state.sortDirection);
}
function personName(){return state.profile?.display_name||state.profile?.username||state.user?.user_metadata?.username||'研究者';}
function brand(){return '<img class="brand-logo" src="./logo.png" alt=""><span class="brand-name">Paper Atlas</span><sup>BETA</sup>';}
function orbit(){return `<svg viewBox="0 0 280 210" fill="none" aria-hidden="true"><ellipse cx="143" cy="107" rx="91" ry="64" transform="rotate(-32 143 107)" stroke="#7eaa80" stroke-dasharray="3 5"/><ellipse cx="143" cy="107" rx="66" ry="91" transform="rotate(-32 143 107)" stroke="#6b9874"/><path d="M60 137 143 107 220 62M143 107 170 181M143 107 83 42M143 107 221 141M83 42 220 62 221 141 170 181 60 137 83 42" stroke="#75a27a" stroke-width=".8"/><circle cx="143" cy="107" r="23" fill="#cfe5b3"/><path d="M133 115V97h11a6 6 0 0 1 0 12h-11m0-6h11" stroke="#30563a" stroke-width="2"/><circle cx="83" cy="42" r="8" fill="#a2be8d"/><circle cx="220" cy="62" r="12" fill="#8bab7d"/><circle cx="221" cy="141" r="7" fill="#c8ddab"/><circle cx="170" cy="181" r="10" fill="#7b9f70"/><circle cx="60" cy="137" r="12" fill="#b3cc98"/><circle cx="38" cy="60" r="3" fill="#71926e"/><circle cx="248" cy="178" r="3" fill="#92b183"/><circle cx="173" cy="18" r="3" fill="#92b183"/></svg>`;}
function shell(title,body){const r=route(),papers=activePapers(),tags=[...new Set(papers.flatMap(p=>p.tags||[]))].slice(0,5);const used=state.storage?.used_bytes??state.papers.reduce((n,p)=>n+(p.file_size||0),0),quota=state.storage?.quota_bytes??268435456;
  const storagePercent=quota?Math.min(100,Math.max(0,used/quota*100)):0;
  app.innerHTML=`<div class="shell"><aside class="sidebar" id="workspace-sidebar"><a class="brand" href="#/library" aria-label="Paper Atlas 首页">${brand()}</a><div class="workspace-label">YOUR WORKSPACE</div><nav aria-label="主导航">${[['library','library-big','全部文献',papers.length],['favorites','bookmark','我的收藏',papers.filter(p=>p.favorite).length],['author-directory','users-round','作者库'],['citations','waypoints','引文网络'],['research','sparkles','研究方向网络'],['authors','users-round','作者网络'],['literature-search','search','文献检索'],['chat','sparkles','AI 对话分析']].map(([id,ic,label,count])=>`<button class="nav-link ${(r===id||(id==='library'&&r.startsWith('paper/'))||(id==='author-directory'&&r.startsWith('author/')))?'active':''}" data-nav="${id}">${icon(ic)}<span class="nav-label">${label}</span>${count!==undefined?`<span class="count">${count}</span>`:''}</button>`).join('')}</nav><hr class="nav-rule">${tags.map(t=>`<button class="tag-nav ${state.tag===t?'active':''}" data-tag="${e(t)}"><span class="dot"></span><span class="nav-label">${e(t)}</span></button>`).join('')}<div class="sidebar-bottom">${state.isAdmin?'<button class="nav-link" data-nav="admin">'+icon('shield-check')+'<span class="nav-label">用户管理</span></button>':''}<button class="nav-link ${['profile','device-cache','settings','api','traffic'].includes(r)?'active':''}" data-nav="profile">${icon('users-round')}<span class="nav-label">个人设置</span></button><button class="nav-link ${r==='trash'?'active':''}" data-nav="trash">${icon('trash-2')}<span class="nav-label">回收站</span></button><div class="storage-box"><div class="row"><span>云端文献空间</span>${icon('cloud')}</div><svg class="mobile-storage-ring" viewBox="0 0 36 36" role="img" aria-label="${getLanguage()==='en'?'Cloud storage used':'云端文献空间已用'} ${Math.round(storagePercent)}%"><circle cx="18" cy="18" r="13"/><circle class="mobile-storage-used" cx="18" cy="18" r="13" pathLength="100" stroke-dasharray="${storagePercent} 100" transform="rotate(-90 18 18)"/><text x="18" y="18" dominant-baseline="central" text-anchor="middle" aria-hidden="true">${Math.round(storagePercent)}%</text></svg><div class="storage-track"><div class="storage-fill" style="width:${Math.min(100,(quota?used/quota*100:100))}%"></div></div><small>${state.demo?'演示模式 · 文件未上传':`${(used/1024/1024).toFixed(1)} MB / ${quota<1073741824?(quota/1048576).toFixed(0)+' MB':(quota/1073741824).toFixed(2)+' GB'}`}</small></div><div class="profile">${workspaceAvatar()}<div><strong>${state.demo?'演示工作台':e(personName())}</strong><small>${state.demo?'Explore your next idea':'Personal workspace'}</small></div><button class="icon ghost" id="logout" title="${state.demo?'返回登录':'退出登录'}">${icon('log-out')}</button></div></div></aside><button type="button" class="panel-collapse workspace-sidebar-toggle" data-panel-control aria-controls="workspace-sidebar">${icon('chevron-right')}</button><button class="mobile-sidebar-scrim" type="button" aria-label="关闭侧栏" hidden></button><main class="main"><header class="topbar"><button class="mobile-sidebar-toggle icon ghost" type="button" aria-label="切换侧栏" aria-expanded="false">${icon('list')}</button><div class="breadcrumb"><span class="workspace-crumb">工作空间 ${icon('chevron-right')}</span> <b>${e(title)}</b></div><div class="top-actions"><button id="ai-assistant" class="ghost" aria-label="AI 助手" title="AI 助手">${icon('sparkles')}</button><button class="language-toggle" data-language-toggle type="button" aria-label="切换语言">English</button><span class="language-switch" data-language-control><button type="button" data-language-choice="zh" lang="zh-CN">中文</button><button type="button" data-language-choice="en" lang="en">EN</button></span><span class="cloud-status"><span class="dot"></span>${state.demo?'演示模式':configured?'云端已连接':'等待连接'}</span><button class="ghost mini-link" id="help">${icon('circle-help')} 使用指南</button>${workspaceAvatar(true)}</div></header>${body}</main></div>`;
  const sidebarToggle=app.querySelector('.mobile-sidebar-toggle'),scrim=app.querySelector('.mobile-sidebar-scrim'),shellRoot=app.querySelector('.shell');
  sidebarToggle.setAttribute('aria-controls','workspace-sidebar');
  const desktopToggle=app.querySelector('.workspace-sidebar-toggle');
  const setSidebarCollapsed=collapsed=>{
    shellRoot.toggleAttribute('data-sidebar-collapsed',collapsed);
    desktopToggle.setAttribute('aria-expanded',String(!collapsed));
    const en=getLanguage()==='en';
    desktopToggle.title=collapsed?(en?'Expand sidebar':'展开侧栏'):(en?'Collapse sidebar':'收起侧栏');
    desktopToggle.setAttribute('aria-label',desktopToggle.title);
  };
  setSidebarCollapsed(localStorage.getItem('pa-sidebar')==='collapsed');
  desktopToggle.onclick=()=>{
    const collapsed=!shellRoot.hasAttribute('data-sidebar-collapsed');
    localStorage.setItem('pa-sidebar',collapsed?'collapsed':'expanded');
    setSidebarCollapsed(collapsed);
  };
  const clearRail=mountMobileRail(app.querySelector('.sidebar'),shellRoot,()=>window.matchMedia('(max-width:700px)').matches&&shellRoot.classList.contains('sidebar-open'));
  const showSidebar=open=>{shellRoot.classList.toggle('sidebar-open',open);sidebarToggle.setAttribute('aria-expanded',String(open));scrim.hidden=!open;if(!open)clearRail();};
  sidebarToggle.onclick=()=>showSidebar(!shellRoot.classList.contains('sidebar-open'));
  scrim.onclick=()=>{showSidebar(false);sidebarToggle.focus();};
  shellRoot.addEventListener('keydown',event=>{if(event.key==='Escape'&&shellRoot.classList.contains('sidebar-open')){showSidebar(false);sidebarToggle.focus();}});
  app.querySelector('.sidebar').addEventListener('click',event=>{if(event.target.closest('[data-nav],[data-tag],#logout'))showSidebar(false);});
  app.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>{state.tag='';state.query='';state.tab=b.dataset.nav==='favorites'?'favorites':'all';go(b.dataset.nav);});
  app.querySelectorAll('[data-tag]').forEach(b=>b.onclick=()=>{state.tag=state.tag===b.dataset.tag?'':b.dataset.tag;state.tab='all';go('library');});
  document.querySelector('#logout').onclick=async()=>{if(state.demo){state.demo=false;state.papers=[];sessionStorage.removeItem('pa-demo');go('login');}else{await busy(document.querySelector('#logout'),async()=>{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;await go('login');});}};
  app.querySelectorAll('.nav-link,.tag-nav').forEach(button=>{
    const label=button.querySelector('.nav-label')?.textContent||button.textContent;
    button.setAttribute('aria-label',label);
    button.title=label;
  });
  document.querySelector('#help').onclick=helpDialog;document.querySelector('#ai-assistant').onclick=()=>chatUI.toggle().catch(fail);chatUI.paint();uiIcons();
}
function modal(title,body,{wide=false,help=''}={}){document.querySelector('.dialog-backdrop')?.remove();const backdrop=document.createElement('div');backdrop.className='dialog-backdrop';backdrop.innerHTML=`<section class="dialog ${wide?'wide':''}" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div class="dialog-head"><h2 id="dialog-title">${e(title)}${help? ` <span class="help-tooltip" role="note" tabindex="0" aria-label="${e(help)}">?<span role="tooltip">${e(help)}</span></span>`: ''}</h2><button class="icon ghost" id="close-dialog" aria-label="关闭">${icon('x')}</button></div>${body}</section>`;document.body.append(backdrop);const priorFocus=document.activeElement;function close(){backdrop.remove();document.removeEventListener('keydown',keyHandler);priorFocus?.focus();}function keyHandler(event){if(event.key==='Escape')close();if(event.key==='Tab'){const focusable=[...backdrop.querySelectorAll('button,input,select,textarea,a[href]')].filter(el=>!el.disabled&&!el.hidden&&el.offsetParent!==null);if(!focusable.length)return;if(event.shiftKey&&document.activeElement===focusable[0]){event.preventDefault();focusable.at(-1).focus();}else if(!event.shiftKey&&document.activeElement===focusable.at(-1)){event.preventDefault();focusable[0].focus();}}}backdrop.querySelector('#close-dialog').onclick=close;backdrop.onclick=event=>{if(event.target===backdrop)close();};document.addEventListener('keydown',keyHandler);backdrop.querySelector('input,select,button')?.focus();uiIcons();return {el:backdrop,close};}
function helpDialog(){modal('让文献彼此连接',`<p>从一篇论文开始，构建属于自己的知识地图。</p><ol class="help-steps"><li>在「云端设置」连接 Supabase，并完成数据库与函数部署。</li><li>注册账号后登录，上传 PDF，文件和分析结果保存到云端。</li><li>打开论文，在左侧阅读全文，右侧查看或修订元数据、关键词和 AI 总结。</li><li>勾选文献导出引用；打开引文或作者网络，默认包含整个文献库。</li><li>在「API 与集成」创建可撤销的访问令牌，供外部程序访问你的文献。</li></ol><div class="notice">AI 结果应对照原文核验；扫描件需要先做 OCR。GB/T 与 APA 提供常用文本格式，正式投稿建议导出 BibTeX / CSL 后使用期刊样式排版。</div>`);}

function renderAuth(){const mode=state.authMode;app.innerHTML=`<div class="auth-wrap"><button class="language-toggle auth-language" data-language-toggle type="button" aria-label="切换语言">English</button><span class="language-switch" data-language-control><button type="button" data-language-choice="zh" lang="zh-CN">中文</button><button type="button" data-language-choice="en" lang="en">EN</button></span><aside class="auth-art"><a class="brand" href="#/login">${brand()}</a><div><div class="eyebrow" style="color:#a7c091">A HOME FOR YOUR RESEARCH</div><h1>Good research starts<br>with <em>connected ideas.</em></h1></div><div class="orbit">${orbit()}</div><small>READ DEEPLY. CONNECT FREELY.</small></aside><main class="auth-form-wrap"><div class="auth-form"><div class="eyebrow">WELCOME TO PAPER ATLAS</div><h2>${({login:'回到你的研究现场',register:'开启你的知识地图',forgot:'找回密码',reset:'设置新密码'})[mode]}</h2><p class="subtitle">${mode==='register'?'建立专属云端文献库，让灵感持续积累。':mode==='forgot'?'我们会向你的邮箱发送密码重置链接。':mode==='reset'?'设置完成后，请使用新密码登录。':'你的文献、笔记和新发现，都在这里。'}</p>${['login','register'].includes(mode)?`<div class="auth-tabs"><button data-mode="login" class="${mode==='login'?'active':''}">登录</button><button data-mode="register" class="${mode==='register'?'active':''}">注册账号</button></div>`:''}<form id="auth-form">${mode==='register'?'<label for="username">用户名</label><input id="username" name="username" autocomplete="username" placeholder="3–24 位字母、数字或下划线" pattern="[A-Za-z0-9_]{3,24}" minlength="3" maxlength="24" required><div class="form-hint" id="username-hint">用户名不区分大小写</div>':''}${mode!=='reset'?`<label for="identity">${mode==='login'?'用户名或邮箱':'邮箱地址'}</label><input id="identity" name="identity" type="${mode==='login'?'text':'email'}" autocomplete="${mode==='login'?'username':'email'}" placeholder="${mode==='login'?'输入用户名或邮箱':'you@university.edu'}" required>`:''}${mode!=='forgot'?`<label for="password">密码</label><input id="password" name="password" type="password" minlength="8" autocomplete="${mode==='login'?'current-password':'new-password'}" placeholder="${mode==='login'?'输入密码':'至少 8 位字符'}" required>`:''}${mode==='login'?'<div class="auth-options"><label class="remember"><input type="checkbox" name="remember" checked autocomplete="off">下次自动登录</label><button type="button" class="text-button" data-mode="forgot">忘记密码？</button></div>':''}<div class="form-error" id="auth-error" role="alert"></div><button type="submit" class="primary full-width" style="margin-top:20px">${({login:'登录工作台',register:'注册账号',forgot:'发送重置链接',reset:'保存新密码'})[mode]} ${icon('arrow-right')}</button></form>${!['login','register'].includes(mode)?'<button class="text-button" style="margin-top:20px" data-mode="login">返回登录</button>':''}${!configured?'<div class="notice warn">尚未连接云端。登录、注册及文件保存将在连接后启用。<button class="text-button" id="auth-config" style="display:block;margin-top:7px">配置云端服务 →</button></div>':''}<p class="auth-bottom">${icon('shield-check')} 论文按用户隔离存储，API 密钥仅保存在服务端。<br><button class="text-button" id="auth-help">了解 Paper Atlas</button></p></div></main></div>`;
  app.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{state.authMode=b.dataset.mode;renderAuth();});
  document.querySelector('#auth-config')?.addEventListener('click',()=>settingsDialog());document.querySelector('#auth-help').onclick=helpDialog;
  let checkTimer;document.querySelector('#username')?.addEventListener('input',event=>{clearTimeout(checkTimer);const username=event.target.value;const hint=document.querySelector('#username-hint');hint.textContent='用户名不区分大小写';if(configured&&/^[A-Za-z0-9_]{3,24}$/.test(username))checkTimer=setTimeout(async()=>{const {data,error}=await db.rpc('username_available',{candidate:username});if(document.querySelector('#username')?.value===username)hint.textContent=error?'暂时无法检测，注册时将再次验证':data?'✓ 这个用户名可以使用':'此用户名已存在，请换一个';},450);});
  document.querySelector('#auth-form').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget,fields=new FormData(form),errorEl=document.querySelector('#auth-error');errorEl.textContent='';errorEl.style.color='';if(!configured){errorEl.textContent='请先配置云端服务。';return;}await busy(form.querySelector('[type=submit]'),async()=>{const intro=['login','register'].includes(mode)?createLibraryIntro(getLanguage(),'login'):null;try{const identity=String(fields.get('identity')||'').trim(),password=String(fields.get('password')||'');const redirectTo=location.origin+location.pathname;if(mode==='forgot'){const {error}=await db.auth.resetPasswordForEmail(identity,{redirectTo});if(error)throw error;errorEl.style.color='#6f8c56';errorEl.textContent='如果该邮箱已注册，你将收到重置邮件。请检查收件箱与垃圾邮件。';return;}if(mode==='reset'){const {error}=await db.auth.updateUser({password});if(error)throw error;await db.auth.signOut();state.user=null;state.authMode='login';renderAuth();toast('密码已更新，请重新登录');return;}if(mode==='register'){const username=String(fields.get('username')).trim();rememberSession(true);const result=await api('register',{username,email:identity,password});if(result.session){const {data,error}=await db.auth.setSession(result.session);if(error)throw error;state.user=data.session.user;state.demo=false;await enterLibrary(intro);}else{state.authMode='login';renderAuth();toast('注册成功，请登录');}return;}
    rememberSession(fields.has('remember'));let session;if(identity.includes('@')){const {data,error}=await db.auth.signInWithPassword({email:identity,password});if(error)throw error;session=data.session;}else{const result=await api('login',{username:identity,password});const {data,error}=await db.auth.setSession(result.session);if(error)throw error;session=data.session;}state.user=session.user;state.demo=false;sessionStorage.removeItem('pa-demo');await enterLibrary(intro);}catch(err){errorEl.textContent=authErrorMessage(err,getLanguage());}finally{intro?.destroy();}});async function enterLibrary(intro){await restoreDeviceLibrary();const synced=await refresh();const destination=state.isAdmin?'admin':'library';protectWorkspaceEntry(history,'#/'+destination);if(location.hash!=='#/'+destination)history.replaceState(history.state,'','#/'+destination);await render();await intro?.ready();if(synced&&!state.isAdmin)repairLibrary().catch(fail);}};uiIcons();}

function renderLibrary(){const papers=visiblePapers(),all=activePapers(),authors=new Set(all.flatMap(p=>(p.authors||[]).map(a=>a.name))).size,ready=all.filter(p=>p.status==='ready').length;
  const title=state.tag|| (state.tab==='favorites'?'我的收藏':'全部文献');
  shell(title,`<div class="content"><div class="row page-head"><div><h1 class="page-title">${e(title)}<span style="font-family:Georgia;color:#a8b598;font-weight:400">.</span></h1></div><div class="actions"><button class="primary" id="upload-top">${icon('plus')} 上传论文</button></div></div><section class="library-section"><div class="library-heading row"><h2>我的文献库 <span class="muted" style="font-weight:400;font-size:calc(13px + var(--interface-font-step, 1pt));margin-left:7px">${all.length} 篇文献</span></h2><span class="muted">${state.demo?'Sample collection':'Private library'}</span></div><div class="library-controls"><form class="search-wrap library-search" role="search">${icon('search')}<input type="search" id="search" aria-label="搜索文献" placeholder="搜索标题、作者、关键词… 支持中英文" value="${e(state.query)}"></form>${filterMarkup(all,state)}<span class="mobile-sort-wrap"><span class="mobile-filter-icon" aria-hidden="true">⇅</span><select class="filter-select" id="sort" aria-label="排序"><option value="relevance" ${librarySort()==='relevance'?'selected':''}>相关度</option><option value="recent" ${librarySort()==='recent'?'selected':''}>最近添加</option><option value="date" ${librarySort()==='date'?'selected':''}>发表时间</option><option value="citations" ${librarySort()==='citations'?'selected':''}>被引用</option><option value="title" ${librarySort()==='title'?'selected':''}>标题排序</option></select></span><button id="sort-direction" ${librarySort()==='relevance'?'disabled':''} data-mobile-icon class="sort-direction" aria-label="升序或降序" aria-pressed="${state.sortDirection==='asc'}">${state.sortDirection==='asc'?'↑':'↓'}<span class="mobile-control-label">${state.sortDirection==='asc'?'升序':'降序'}</span></button><div class="view-switch"><button id="list-view" aria-pressed="${state.view==='list'}" class="${state.view==='list'?'active':''}" title="列表视图">${icon('list')}</button><button id="grid-view" aria-pressed="${state.view==='grid'}" class="${state.view==='grid'?'active':''}" title="卡片视图">${icon('layout-grid')}</button></div></div><div class="tabbar">${[['all','全部文献'],['favorites','我的收藏'],['pending','待解析']].map(([id,label])=>`<button data-tab="${id}" class="${state.tab===id?'active':''}">${label} <span style="font-size:calc(11px + var(--interface-font-step, 1pt));margin-left:4px">${id==='all'?all.length:id==='favorites'?all.filter(p=>p.favorite).length:all.length-ready}</span></button>`).join('')}<span class="tab-spacer"></span><button id="select-all-link" data-mobile-icon aria-label="批量管理">${icon('list-checks')} <span class="mobile-control-label">批量管理</span></button><div class="mobile-paper-sort"></div></div><div id="paper-results">${renderPaperResults(papers)}</div></section>${state.demo?'<p class="demo-note">'+icon('info')+' 演示数据为虚构记录，仅用于体验。登录并上传论文后，将建立你的私人云端文献库。</p>':''}<div class="bottom-tip">${icon('lightbulb')} 小提示：尝试用中文关键词搜索英文论文，或从作者网络发现新的合作关系。<span class="right">MADE FOR CURIOUS MINDS ↗</span></div></div>`);
  bindLibraryEvents();bindAISearch();
}
function cardPublisher(paper){
  const source=publisherKey(paper),image=publisherIcons[source];
  const label={nature:'Nature Portfolio',cell:'Cell Press',science:'AAAS',pnas:'PNAS',aps:'APS',wiley:'Wiley',elsevier:'Elsevier',
    aip:'AIP Publishing',ieee:'IEEE',iop:'IOP Publishing',springer:'Springer',taylor:'Taylor & Francis',siam:'SIAM',ams:'AMS',
    oup:'Oxford University Press',plos:'PLOS',cps:'Chinese Physical Society',arxiv:'arXiv',worldscientific:'World Scientific'}[source];
  return image?`<img class="card-publisher-icon" src="${image}" alt="${e(label)}" title="${e(label)}">`:'';
}
function renderPaperResults(papers){const selected=[...state.selected].filter(id=>activePapers().some(p=>p.id===id));return `${selected.length?`<div class="selection-bar"><input id="select-selection" aria-label="选择全部当前结果" type="checkbox" ${papers.length&&papers.every(p=>state.selected.has(p.id))?'checked':''}><span>已选 ${selected.length} 篇</span><details class="download-menu"><summary>${icon('download')} 下载 ▾</summary><div class="download-options"><button id="download-merged">打包下载（合并为一个 PDF）</button><button id="download-individual">逐个下载 PDF</button></div></details><button id="export-selected">${icon('quote')} 导出引文</button><button id="graph-selected">${icon('waypoints')} 构建网络</button><button id="analyze-selected">${icon('sparkles')} 分析所选</button><button id="deduplicate-selected">${icon('files')} 删除重复论文</button><button id="trash-selected">${icon('trash-2')} 移入回收站</button><button id="clear-selection" class="ghost push">取消</button></div>`:''}${papers.length?(state.view==='grid'?`<div class="grid-view">${papers.map((p,i)=>`<article class="paper-card"><div class="row"><input type="checkbox" class="paper-select" data-id="${e(p.id)}" aria-label="选择 ${e(p.title)}" ${state.selected.has(p.id)?'checked':''}><span class="card-publication"><span data-user-content>${e(publicationLabel(p))}</span><small>${e(p.published_at?.slice(0,7)||'日期待补充')}</small></span>${cardPublisher(p)}</div><button class="paper-title" data-open="${e(p.id)}">${e(p.title)}</button><div class="paper-authors">${e((p.authors||[]).map(a=>a.name).join(', ')||'作者待识别')}</div><div class="paper-citations">${citationBadge(p)}</div><div class="keywords">${keywordBadges(p)}</div><div class="row card-foot"><button class="icon ghost favorite ${p.favorite?'starred':''}" data-id="${e(p.id)}" aria-label="收藏 ${e(p.title)}" aria-pressed="${!!p.favorite}">${icon('star')}</button><span class="status">${p.status==='ready'?'✧ 已解析':'◷ 待解析'}</span></div></article>`).join('')}</div>`:`<div class="table-scroll"><table><thead><tr><th><input type="checkbox" id="select-visible" aria-label="选择当前结果" ${papers.every(p=>state.selected.has(p.id))?'checked':''}></th><th>文献标题 / 作者</th><th class="journal-col">期刊 / 发表时间</th><th class="keywords-col">关键词</th><th class="status-col">AI 状态</th><th style="text-align:right">操作</th></tr></thead><tbody>${papers.map((p,i)=>`<tr class="${state.selected.has(p.id)?'selected':''}"><td><input type="checkbox" class="paper-select" data-id="${e(p.id)}" aria-label="选择 ${e(p.title)}" ${state.selected.has(p.id)?'checked':''}></td><td><div class="paper-cell"><div><button class="paper-title" data-open="${e(p.id)}">${e(p.title)}</button><div class="paper-authors">${e((p.authors||[]).slice(0,3).map(a=>a.name).join(', ')||'作者待识别')}${p.authors?.length>3?' et al.':''} ${citationBadge(p)}</div></div></div></td><td class="journal-col"><div class="journal">${e(publicationLabel(p))}</div>${e(p.published_at?.slice(0,7).replace('-','.')||'日期待补充')}</td><td class="keywords-col"><div class="keywords">${keywordBadges(p)}</div></td><td class="status-col"><span class="status ${p.status!=='ready'?'pending':''}">${icon(p.status==='ready'?'sparkles':'clock-3')}${p.status==='ready'?'已解析':p.status==='error'?'解析失败':'待解析'}</span></td><td><div class="paper-tools"><button class="icon ghost favorite ${p.favorite?'starred':''}" data-id="${e(p.id)}" aria-label="收藏 ${e(p.title)}" aria-pressed="${!!p.favorite}">${icon('star')}</button><button class="icon ghost" data-edit="${e(p.id)}" title="编辑元数据">${icon('ellipsis')}</button></div></td></tr>`).join('')}</tbody></table></div>`):`<div class="empty">${icon(state.query?'search-x':'folder-open')}<h3>${state.query?'没有找到相关文献':'为你的下一次发现，留一个位置'}</h3><p>${state.query?'试试更短的关键词，或切换中英文搜索。':'上传第一篇 PDF，AI 会帮你整理元数据、关键词与摘要。'}</p><button id="empty-upload" class="primary">${icon('plus')} 上传论文</button></div>`}<div class="table-foot"><span>显示 ${papers.length?'1':'0'}–${papers.length} 条，共 ${papers.length} 篇文献${state.query?' · 本地模糊与双语关键词匹配':''}</span><span>${state.selected.size?`已选择 ${state.selected.size} 篇`:'所有记录均已显示'}</span></div>`;}
function placePaperSort(){
 const controls=document.querySelector('.library-controls'),mobileSlot=document.querySelector('.mobile-paper-sort');
 if(!controls||!mobileSlot)return;
 const sort=document.querySelector('.mobile-sort-wrap'),direction=document.querySelector('#sort-direction');
 if(window.matchMedia('(max-width:700px)').matches){mobileSlot.append(sort,direction);}
 else controls.querySelector('.view-switch').before(sort,direction);
}
function refreshResults(){
  const results=document.querySelector('#paper-results');
  if(!results)return;
  const select=document.querySelector('#sort'),key=librarySort();
  const option=[...select.options].find(item=>item.value===key);
  if(option&&select.value!==key)option.selected=true;
  document.querySelector('#sort-direction').disabled=key==='relevance';
  results.innerHTML=renderPaperResults(visiblePapers());
  bindPaperEvents();uiIcons();
}
function bindAISearch(){
 const search=document.querySelector('.library-search'),input=search?.querySelector('#search');
 if(!input)return;
 const button=document.createElement('button');
 button.id='ai-search';button.type='button';button.dataset.mobileIcon='';
 button.setAttribute('aria-label','AI 跨语种');
 button.innerHTML=icon('languages')+' <span class="mobile-control-label">AI 跨语种</span>';
 button.title='使用大模型扩展中英文检索词（调用模型 API）';
 search.append(button);placePaperSort();
 let requestVersion=0;
 function submitQuery(){
  requestVersion++;
  state.query=input.value.trim();state.semanticQuery=null;state.semanticIds=null;
  refreshResults();
 }
 search.onsubmit=event=>{event.preventDefault();submitQuery();};
 button.onclick=()=>busy(button,async()=>{
  const query=input.value.trim();
  if(!query)throw new Error('请先输入搜索词');
  if(state.demo)throw new Error('演示库支持内置双语词表；任意 AI 跨语种查询需要连接云端');
  submitQuery();
  const version=requestVersion;
  const result=await api('expand_search',{query});
  if(version!==requestVersion||state.query!==query||!search.isConnected)return;
  state.semanticQuery=query;state.semanticIds=result.paper_ids;
  refreshResults();toast('双语扩展：'+result.terms.join(' · '));
 });
 uiIcons();
}
function bindLibraryEvents(){document.querySelector('#upload-top').onclick=uploadDialog;bindFilters(document.querySelector('[data-filters=library]'),state,refreshResults);document.querySelector('#sort').onchange=event=>{state.sort=event.target.value;refreshResults();};document.querySelector('#sort-direction').onclick=()=>{state.sortDirection=state.sortDirection==='asc'?'desc':'asc';renderLibrary();};const viewButtons=[document.querySelector('#list-view'),document.querySelector('#grid-view')];viewButtons.forEach((button,index)=>button.onclick=()=>{const view=index===0?'list':'grid';if(state.view===view)return;state.view=view;for(const candidate of viewButtons){candidate.classList.toggle('active',candidate===button);candidate.setAttribute('aria-pressed',String(candidate===button));}refreshResults();});app.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;renderLibrary();});document.querySelector('#select-all-link').onclick=()=>{visiblePapers().forEach(p=>state.selected.add(p.id));refreshResults();};bindPaperEvents();}
function bindPaperEvents(){document.querySelector('#download-merged')?.addEventListener('click',event=>downloadSelected(event.currentTarget,true));document.querySelector('#download-individual')?.addEventListener('click',event=>downloadSelected(event.currentTarget,false));document.querySelector('#analyze-selected')?.addEventListener('click',()=>batchAnalyze(activePapers().filter(p=>state.selected.has(p.id))));app.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>go(`paper/${b.dataset.open}`));app.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editDialog(state.papers.find(p=>p.id===b.dataset.edit)));app.querySelectorAll('.favorite').forEach(b=>b.onclick=()=>busy(b,async()=>{const p=state.papers.find(p=>p.id===b.dataset.id);if(state.demo)p.favorite=!p.favorite;else Object.assign(p,await updatePaper(p.id,{favorite:!p.favorite}));renderLibrary();}));app.querySelectorAll('.paper-select').forEach(b=>b.onchange=()=>{b.checked?state.selected.add(b.dataset.id):state.selected.delete(b.dataset.id);refreshResults();});app.querySelectorAll('#select-visible,#select-selection').forEach(b=>b.onchange=()=>{visiblePapers().forEach(p=>b.checked?state.selected.add(p.id):state.selected.delete(p.id));refreshResults();});document.querySelector('#export-selected')?.addEventListener('click',()=>exportDialog());document.querySelector('#clear-selection')?.addEventListener('click',()=>{state.selected.clear();refreshResults();});document.querySelector('#graph-selected')?.addEventListener('click',()=>{const selected=[...state.selected];sessionStorage.setItem('pa-network-scope',JSON.stringify(selected));window.open(location.pathname+'#/citations?scope=selected','_blank');});document.querySelector('#deduplicate-selected')?.addEventListener('click',reviewDuplicates);document.querySelector('#trash-selected')?.addEventListener('click',()=>trashPapers([...state.selected]));document.querySelector('#empty-upload')?.addEventListener('click',uploadDialog);}
function download(content,name,type='text/plain'){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

async function downloadSelected(button,merged){return busy(button,async()=>{const papers=activePapers().filter(p=>state.selected.has(p.id));if(!papers.length)throw new Error('请先选择论文');async function getPDF(p){if(state.demo)throw new Error('请选择真实上传的论文');const file=await deviceLibrary(state.user?.id).file(p.file_path);return new Uint8Array(await file.arrayBuffer());}if(merged){const result=await mergePaperPDFs(papers,getPDF,(i,n)=>{if(button.isConnected)button.textContent='合并 '+i+'/'+n;});download(result.bytes,'Paper-Atlas-文献合集.pdf','application/pdf');toast('已合并 '+result.pages+' 页'+(result.failures.length?'，'+result.failures.length+' 篇无法合并，可逐篇下载':''));}else{let count=0;for(const p of papers){try{download(await getPDF(p),filename(p),'application/pdf');count++;}catch(err){toast(p.title+'：'+err.message);}}toast('已请求下载 '+count+' 篇 PDF；如被浏览器拦截，请允许此网站多文件下载');}});}
function exportDialog(){const selected=activePapers().filter(p=>state.selected.has(p.id)),papers=selected.length?selected:visiblePapers();if(!papers.length){toast('请先添加或选择文献');return;}const d=modal('导出参考文献',`<p>将导出 ${papers.length} 篇${selected.length?'已选文献':'当前筛选结果'}。缺少的卷、期、页码可在文献详情中补充。</p><label for="export-format">参考文献格式</label><select id="export-format"><option value="bibtex">BibTeX · LaTeX / Overleaf</option><option value="ris">RIS · Zotero / EndNote</option><option value="csl">CSL JSON · 通用引用数据</option><option value="gbt">GB/T 7714 · 常用顺序编码文本</option><option value="apa">APA · 常用作者年份文本</option></select><pre class="api-code" id="export-preview" style="max-height:230px;overflow:auto"></pre><div class="actions"><button id="copy-citations">${icon('copy')} 复制</button><button class="primary" id="download-citations">${icon('download')} 下载文件</button></div>`);const format=d.el.querySelector('#export-format'),preview=d.el.querySelector('#export-preview');const content=()=>exportCitations(papers,format.value);const update=()=>{preview.textContent=content();};format.onchange=update;update();d.el.querySelector('#copy-citations').onclick=()=>busy(d.el.querySelector('#copy-citations'),async()=>{await navigator.clipboard.writeText(content());toast('已复制参考文献');});d.el.querySelector('#download-citations').onclick=()=>{download(content(),`references.${({bibtex:'bib',ris:'ris',csl:'json',gbt:'txt',apa:'txt'})[format.value]}`);toast(`已导出 ${papers.length} 篇文献`);};}

function editDialog(p){if(!p)return;const d=modal('修订文献信息',`<form id="edit-form"><label>论文标题<input name="title" value="${e(p.title)}" required maxlength="500"></label><label>发表状态<select name="publication_status"><option value="unknown" ${p.publication_status==='unknown'||!p.publication_status?'selected':''}>待确认</option><option value="published" ${p.publication_status==='published'?'selected':''}>已发表</option><option value="unpublished" ${p.publication_status==='unpublished'?'selected':''}>未发表 / 预印本</option></select></label><div class="field-grid"><label>期刊全称<input name="journal" value="${e(p.journal||'')}"></label><label>期刊简写<input name="journal_abbr" value="${e(p.journal_abbr||'')}"></label><label>发表日期<input name="published_at" type="date" value="${e(p.published_at||'')}"></label><label>DOI<span class="doi-match-controls"><input name="doi" value="${e(p.doi||'')}"><button type="button" class="ghost" data-doi-match>${getLanguage()==='en'?'Match':'自动匹配'}</button></span><small data-doi-status role="status"></small></label><label>卷 / 期<input name="volume_issue" value="${e([p.volume||'',p.issue||''].join(' / '))}"></label><label>页码或文章编号<input name="pages" value="${e(p.pages||'')}"></label></div><label>作者信息<textarea name="authors" rows="4">${e((p.authors||[]).map(a=>[a.name,a.institution||'',a.email||'',a.orcid||''].join(' | ')).join('\n'))}</textarea></label><p class="form-hint">研究关键词请在阅读页点击“编辑关键词”调整。</p><label>自定义标签（以逗号分隔）<input name="tags" value="${e((p.tags||[]).join(', '))}"></label><label>引用列表（JSON，格式：[{"title":"标题","doi":"DOI"}]）<textarea name="references" rows="3">${e(JSON.stringify(p.references||[],null,2))}</textarea></label><label>AI 总结 / 手动笔记<textarea name="summary" rows="5">${e(p.summary||'')}</textarea></label><div class="actions"><button class="primary" type="submit">保存更改</button></div></form>`,{wide:true,help:getLanguage()==='en'?'Changes apply to this paper. Enter one author per line as Name | Affiliation | Email | ORCID.':'手动修订会保存到当前论文。每行一位作者，使用「姓名 | 机构 | 邮箱 | ORCID」格式。'});let doiMatched=null;bindDOIMatch(d.el.querySelector('#edit-form'),{lookup:doi=>api('lookup_doi',{paper_id:p.id,doi}),onMatch:metadata=>{doiMatched=metadata;}});d.el.querySelector('#edit-form').onsubmit=event=>{event.preventDefault();busy(event.currentTarget.querySelector('[type=submit]'),async()=>{const f=new FormData(event.currentTarget);const split=s=>String(s).split(/[,，]/).map(s=>s.trim()).filter(Boolean);const refs=JSON.parse(String(f.get('references')));if(!Array.isArray(refs)||refs.some(r=>!r||typeof r!=='object'||(!r.title&&!r.doi)))throw new Error('引用列表必须是包含 title 或 doi 的 JSON 数组');const [volume='',issue='']=String(f.get('volume_issue')).split('/').map(s=>s.trim());const patch={publication_status:String(f.get('publication_status')),title:String(f.get('title')).trim(),journal:String(f.get('journal')).trim(),journal_abbr:String(f.get('journal_abbr')).trim(),published_at:String(f.get('published_at'))||null,doi:String(f.get('doi')).trim(),volume,issue,pages:String(f.get('pages')).trim(),authors:String(f.get('authors')).split('\n').filter(s=>s.trim()).map(line=>{const [name,institution='',email='',orcid='']=line.split('|').map(s=>s.trim());const prior=(p.authors||[]).find(a=>(orcid&&a.orcid===orcid)||a.name===name);return {name,institution,email,orcid,aliases:prior?.aliases||[]};}),tags:split(f.get('tags')),references:refs,summary:String(f.get('summary'))};if(doiMatched&&normalizeDOI(doiMatched.doi).toLowerCase()===normalizeDOI(patch.doi).toLowerCase())for(const key of ['arxiv_id','arxiv_date','preprint_url','citation_count','citation_source','citation_url','citation_checked_at'])if(key in doiMatched)patch[key]=doiMatched[key];if(patch.publication_status==='unpublished'&&!p.arxiv_id&&!/^arxiv$/i.test(patch.journal)){patch.published_at=null;patch.journal='';patch.journal_abbr='';}if(!patch.title)throw new Error('论文标题不能为空');if(state.demo)Object.assign(p,patch);else applyPaperMetadata(p,await updatePaper(p.id,patch));d.close();render();toast(state.demo?'演示更改已生效，退出后不保留':'文献信息已保存到云端');});};}

async function renderReader(id,version){const p=state.papers.find(p=>p.id===id&&!p.deleted_at);if(!p){shell('文献阅读','<div class="empty"><h3>找不到这篇文献</h3><p>可能已移入回收站，或你无权访问。</p><button id="back-library">返回上一页</button></div>');document.querySelector('#back-library').onclick=()=>goBack('library');return;}const immersiveLabel=getLanguage()==='en'?'Immersive reading':'沉浸式阅读';shell('文献阅读',`<div class="reader-shell"><section class="pdf-panel"><div class="reader-toolbar"><button class="icon ghost" id="reader-back" title="返回上一页">${icon('arrow-left')}</button><span class="title"><span class="pdf-section-heading">论文原文</span>${e(filename(p))}</span><button type="button" class="reader-immersive-toggle" data-panel-control aria-pressed="false" aria-label="${immersiveLabel}">${icon('maximize')} <span>${immersiveLabel}</span></button><button id="download-pdf" title="下载规范命名的 PDF">${icon('download')} PDF</button></div><div id="reader-main-slot" class="reader-document-slot"><div id="pdf-content" class="loading"><span class="spinner"></span></div></div></section><div class="reader-split"><div class="reader-divider" role="separator" tabindex="0" aria-orientation="vertical" aria-label="调整原文与信息比例" aria-controls="reader-info-panel" aria-valuemin="45" aria-valuemax="85" aria-valuenow="70"></div><button type="button" class="panel-collapse reader-info-toggle" data-panel-control aria-controls="reader-info-panel">${icon('chevron-right')}</button></div><aside class="reader-info" id="reader-info-panel"><button class="mobile-reader-back ghost" id="reader-info-back">${icon('arrow-left')} 返回上一页</button><div class="eyebrow">PAPER INSIGHTS<button class="icon ghost" id="edit-paper" title="编辑信息">${icon('square-pen')}</button></div><span class="badge">${e(publicationLabel(p))} · ${e(p.published_at?.slice(0,7)||'日期待识别')}</span><h2>${e(p.title)}</h2><dl class="info-list"><dt>作者与机构</dt><dd id="reader-authors"></dd><dt>期刊</dt><dd>${e(publicationLabel(p))}</dd><dt>${p.arxiv_id&&p.publication_status!=='published'?'预印本提交日期 / DOI':'发表日期 / DOI'}</dt><dd>${e(p.published_at||p.arxiv_date||'日期待识别')}<br>${p.doi?`<a href="https://doi.org/${encodeURIComponent(normalizeDOI(p.doi))}" target="_blank" rel="noopener noreferrer">${e(p.doi)} ↗</a>`:'DOI 待补充'}</dd></dl><p id="reader-citations">${citationBadge(p)}</p><button id="refresh-publication" data-mobile-icon aria-label="检索发表信息与引用" class="text-button">${icon('refresh-cw')} <span class="mobile-control-label">检索发表信息与引用</span></button><div class="row keyword-section-heading"><h3>研究关键词</h3><button type="button" class="text-button" id="edit-keywords">编辑关键词</button></div><div class="keywords" data-research-keywords>${keywordBadges(p,10)}</div><h3>我的标签</h3><div class="keywords">${(p.tags||[]).map(t=>`<span class="badge blue">${e(t)}</span>`).join('')}<button class="text-button" id="add-tag">+ 管理标签</button></div><h3>${getLanguage()==='en'?'Supplementary material':'补充材料'}</h3><div class="keywords" data-sm-list></div><button class="text-button" data-sm-add>+ ${getLanguage()==='en'?'Add supplementary material':'添加补充材料'}</button><input type="file" multiple hidden data-sm-input accept=".pdf,.zip,.txt,.csv,.md,.docx,.xlsx,.png,.jpg,.jpeg,.webp,.mp4"><h3>${getLanguage()==='en'?'References':'参考文献'}</h3><small data-references-count>${(p.references||[]).length} ${getLanguage()==='en'?'records':'条记录'}</small><button class="text-button" id="edit-references">+ ${getLanguage()==='en'?'Manage references':'管理参考文献'}</button><div class="row"><h3>${icon('sparkles')} AI 研究总结</h3><button class="text-button" id="reanalyze">${icon('refresh-cw')} ${p.status==='ready'?'重新解析':'重试解析'}</button></div><div class="summary">${renderSummary(p.summary,'尚未生成 AI 总结。请配置服务端模型密钥后点击解析。')}</div>${p.analysis_error?`<div class="notice warn">${e(p.analysis_error)}</div>`:''}<p class="meta-note">${p.analysis_coverage?e(p.analysis_coverage)+'<br>':''}AI 生成内容请对照原文核验。原文未给出的机构和邮箱不会自动补全。</p><div class="actions"><button id="reader-export">${icon('quote')} 导出引用</button><button id="reader-trash" class="danger">${icon('trash-2')} 回收站</button></div></aside></div>`);
  const authorCleanup=authorUI.mountPaperAuthors?.(document.querySelector('#reader-authors'),p,()=>version===renderVersion);
  const container=document.querySelector('#pdf-content');let mainPDFCleanup=null,pdfURL='',supplements;const mainDoc={node:container,name:filename(p),format:'PDF',url:'',controller:()=>mainPDFCleanup};const exchange=createReaderExchange(document.querySelector('#reader-main-slot'),mainDoc,entry=>{const title=document.querySelector('.reader-toolbar .title');if(title)title.innerHTML='<span class="pdf-section-heading">'+(entry===mainDoc?(getLanguage()==='en'?'Main paper':'论文原文'):(getLanguage()==='en'?'Supplementary material':'补充材料'))+'</span>'+e(entry.name);const b=document.querySelector('#download-pdf');if(b)b.innerHTML=icon('download')+' '+entry.format;supplements?.refreshTitles();uiIcons();});
  const cleanupLayout=mountReaderSplit(document.querySelector('.reader-shell'),getLanguage(),()=>exchange.current().controller?.());
  document.querySelector('#refresh-publication').onclick=event=>busy(event.currentTarget,async()=>{const result=await api('refresh_publication',{paper_id:p.id});applyPaperMetadata(p,result.paper);await render();toast(result.note||'发表信息与引用已更新');});document.querySelector('#reader-back').onclick=()=>goBack('library');document.querySelector('#reader-info-back').onclick=()=>goBack('library');document.querySelector('#edit-paper').onclick=()=>editDialog(p);document.querySelector('#edit-keywords').onclick=()=>openKeywordEditor(p,{modal,save:async(id,patch)=>state.demo?Object.assign(p,patch):updatePaper(id,patch),afterSave:()=>{const host=document.querySelector('[data-research-keywords]');if(host)host.innerHTML=keywordBadges(p,10);toast('研究关键词已保存');}});document.querySelector('#add-tag').onclick=()=>editDialog(p);document.querySelector('#reader-export').onclick=()=>{state.selected=new Set([p.id]);exportDialog();};document.querySelector('#reader-trash').onclick=()=>trashPapers([p.id]);
  document.querySelector('#edit-references').onclick=()=>openReferencesEditor(p,{modal,save:async(id,patch)=>state.demo?Object.assign(p,patch):updatePaper(id,patch),afterSave:()=>{const host=document.querySelector('[data-references-count]');if(host)host.textContent=String(p.references.length);toast(getLanguage()==='en'?'References saved':'参考文献已保存');}});
  const device=deviceLibrary(state.user?.id);
  supplements=mountPaperSupplements(document.querySelector('.reader-info'),p,{db,userId:state.user?.id,device,ensureStorageSpace,download,toast,exchange,afterSave:()=>{libraryChanged();const host=document.querySelector('#reader-citations');if(host)host.innerHTML=citationBadge(p);}});
  document.querySelector('#reanalyze').onclick=event=>busy(event.currentTarget,async()=>{if(state.demo)throw new Error('请登录后分析真实论文');await analyzePaper(p);await render();toast('论文分析已更新');});
  readerCleanup=()=>{cleanupLayout();authorCleanup?.();supplements?.destroy();exchange.destroy();mainPDFCleanup?.();};document.querySelector('#download-pdf').onclick=event=>busy(event.currentTarget,async()=>{if(state.demo)throw new Error('这是一条演示记录，没有原始 PDF');const entry=exchange.current();let blob;if(entry.controller?.()?.exportPDF)blob=await entry.controller().exportPDF();else if(entry.url){const res=await fetch(entry.url);if(!res.ok)throw new Error('文件下载失败');blob=await res.blob();}else blob=await device.file(p.file_path);download(blob,entry.name,entry.format==='PDF'?'application/pdf':'application/octet-stream');});
  if(state.demo){container.className='reader-demo';container.innerHTML=`<div class="fake-paper"><div class="eyebrow">FICTIONAL DEMO · NO ORIGINAL PDF</div><h2>${e(p.title)}</h2><div class="fake-authors">${e(p.authors.map(a=>a.name).join(' · '))}</div><hr style="border:0;border-top:1px solid #ccc"><p>这是一条用于体验文献阅读布局的虚构记录，左侧没有真实论文。正式上传 PDF 后，此区域会显示可缩放、搜索和翻页的完整 PDF；右侧保留文献信息与 AI 分析。</p><p>${e(p.summary)}</p></div>`;return;}
  try{const file=await device.file(p.file_path);if(version!==renderVersion)return;pdfURL=readerObjectURL=URL.createObjectURL(file);mainDoc.url=pdfURL;mainPDFCleanup=mountResponsivePDF(container,pdfURL,p.title,{store:annotationStore(db,state.user?.id,p.file_path,device),filename:filename(p),compact:exchange.current()!==mainDoc,download,toast});exchange.refresh();}catch(err){if(version!==renderVersion)return;container.className='empty';container.innerHTML=`<div><p>${e(err.message)}</p><button id="retry-pdf">重新加载</button></div>`;document.querySelector('#retry-pdf').onclick=render;}
}

function renderNetwork(kind,authorProfiles=[]){graphCleanup=networkPage(kind,{state,shell,icon,modal,busy,toast,go,render,download,uiIcons,authorProfiles});}

function reviewDuplicates(){
 const english=getLanguage()==='en',groups=duplicatePaperGroups(activePapers().filter(p=>state.selected.has(p.id)));
 if(!groups.length){toast(english?'No duplicates among the selected papers.':'所选文献中没有发现重复论文。');return;}
 const dialog=modal(english?'Review duplicate papers':'删除重复论文',`<p>${english?'Choose one paper to keep in each group. The other copies will move to Trash.':'每组默认保留一篇，可更改保留项。其余副本将移入回收站。'}</p><form id="duplicate-review">${groups.map((group,index)=>`<fieldset class="duplicate-group"><legend>${e(group[0].title)}</legend>${group.map((paper,i)=>`<label><input type="radio" name="keep-${index}" value="${e(paper.id)}" ${i===0?'checked':''}><span data-user-content>${e(paper.title)}<small>${e(publicationLabel(paper))} · ${e((paper.created_at||'').slice(0,10))}${paper.favorite?' · ★':''}</small></span></label>`).join('')}</fieldset>`).join('')}<div class="actions"><button type="submit" class="primary">${english?'Move duplicates to Trash':'将重复副本移入回收站'}</button></div></form>`,{wide:true});
 dialog.el.querySelector('form').onsubmit=event=>{
  event.preventDefault();
  const form=event.currentTarget,fields=new FormData(form);
  const ids=groups.flatMap((group,index)=>{
   const keep=fields.get('keep-'+index);
   return group.some(p=>p.id===keep)?group.filter(p=>p.id!==keep).map(p=>p.id):[];
  });
  if(ids.length)busy(form.querySelector('[type=submit]'),async()=>{
   await movePapersToTrash(ids);
   dialog.close();renderLibrary();
   toast(english?'Duplicate copies moved to Trash.':'重复副本已移入回收站。');
  });
 };
}
async function movePapersToTrash(ids){
 for(const id of ids){
  const paper=state.papers.find(p=>p.id===id&&!p.deleted_at);
  if(!paper)continue;
  const patch={deleted_at:new Date().toISOString()};
  Object.assign(paper,state.demo?patch:await updatePaper(id,patch));
  state.selected.delete(id);
 }
}
async function trashPapers(ids){const d=modal('移入回收站',`<p>将 ${ids.length} 篇文献移入回收站？PDF 与元数据仍保留，可随时恢复。</p><div class="actions"><button id="confirm-trash" class="primary">移入回收站</button></div>`);d.el.querySelector('#confirm-trash').onclick=event=>busy(event.currentTarget,async()=>{await movePapersToTrash(ids);d.close();go('library');toast('已移入回收站，可随时恢复');});}
function renderTrash(){const deleted=state.papers.filter(p=>p.deleted_at);shell('回收站',`<div class="content"><div class="eyebrow">YOUR RESEARCH, KEPT SAFE</div><h1 class="page-title">回收站.</h1><p class="subtitle">移除的文献仍保留原始文件和分析，恢复后可继续使用。</p><button id="empty-trash" class="danger" data-mobile-icon aria-label="永久清空回收站" title="永久清空回收站" ${deleted.length?'':'disabled'}>${icon('trash-2')} <span class="mobile-control-label">永久清空回收站</span></button><div class="settings-card">${deleted.length?deleted.map(p=>`<div class="api-key-row trash-row"><span>${e(p.title)}</span><button data-restore="${e(p.id)}" data-mobile-icon aria-label="恢复" title="恢复">${icon('rotate-ccw')} <span class="mobile-control-label">恢复</span></button><button data-purge="${e(p.id)}" class="danger" data-mobile-icon aria-label="永久清除" title="永久清除">${icon('trash-2')} <span class="mobile-control-label">永久清除</span></button></div>`).join(''):'<div class="empty">'+icon('trash-2')+'<h3>回收站是空的</h3></div>'}</div></div>`);document.querySelector('#empty-trash').onclick=()=>purgeTrash();app.querySelectorAll('[data-purge]').forEach(b=>b.onclick=()=>purgeTrash([b.dataset.purge]));app.querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>busy(b,async()=>{const p=state.papers.find(p=>p.id===b.dataset.restore);if(state.demo)p.deleted_at=null;else Object.assign(p,await updatePaper(p.id,{deleted_at:null}));renderTrash();toast('文献已恢复');}));}
function settingsBody(){
  const t = settingsText;
  return `<form id="cloud-form" class="settings-form">
    <div class="settings-field-grid">
      <label for="cloud-url">Supabase Project URL
        <input id="cloud-url" name="url" type="url" placeholder="https://your-project.supabase.co" value="${e(cloudConfig.url)}" required>
      </label>
      <label for="cloud-key">${t('浏览器公钥', 'Publishable key')}
        <input id="cloud-key" name="key" placeholder="sb_publishable_… / anon JWT" value="${e(cloudConfig.key)}" required autocomplete="off" spellcheck="false">
      </label>
    </div>
    <p class="form-hint">${t('这里填写项目地址与浏览器公钥。服务端密钥和模型 API Key 请保存在 Supabase Secrets。', 'Enter the project URL and its public browser key. Store server-side and model keys in Supabase Secrets.')}</p>
    <div class="settings-actions">
      <button class="settings-control primary" type="submit">${icon('cloud')} ${t('检查并保存连接', 'Check and save connection')}</button>
      <div id="cloud-feedback" role="status"></div>
    </div>
  </form>`;
}

function bindSettings(root){root.querySelector('#cloud-form').onsubmit=event=>{event.preventDefault();const form=event.currentTarget;busy(form.querySelector('[type=submit]'),async()=>{const fields=new FormData(form),url=String(fields.get('url')).trim().replace(/\/$/,''),key=String(fields.get('key')).trim();const parsed=new URL(url);if(parsed.protocol!=='https:'||(!parsed.hostname.endsWith('.supabase.co')&&!parsed.hostname.endsWith('.supabase.in')))throw new Error('请填写有效的 Supabase HTTPS 项目地址');if(key.startsWith('sb_secret_'))throw new Error('这是服务端密钥，不能保存到浏览器');if(key.split('.').length===3){try{const role=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role;if(role==='service_role')throw new Error('禁止将 service_role 密钥放到网页');}catch(err){if(err.message.includes('service_role'))throw err;}}const res=await fetch(url+'/auth/v1/health',{headers:{apikey:key}});if(!res.ok)throw new Error('连接失败：请检查项目地址与公钥');localStorage.setItem('pa-cloud',JSON.stringify({url,key}));toast('连接已保存，正在重新加载');setTimeout(()=>location.reload(),700);});};}

function settingsBackButton() {
  const title = settingsText('返回', 'Back');
  return `<button type="button" class="settings-control settings-back" data-settings-back aria-label="${e(title)}" title="${e(title)}">${icon('arrow-left')}</button>`;
}

function bindSettingsBack() {
  app.querySelector('[data-settings-back]').onclick = () => goBack(state.user ? 'profile' : 'login');
}

function settingsDialog(){
  const dialog = modal(settingsText('连接云端文献库', 'Connect your library'), settingsBody());
  dialog.el.classList.add('settings-dialog');
  bindSettings(dialog.el);
}

function syncModelSettings() {
  const settings=app.querySelector('[data-model-settings]');
  if(!settings)return;
  const t = settingsText;
  const name=currentModelName();
  const modelService=app.querySelector('[data-model-service]');
  if(state.isVip){
    modelService.textContent=t('当前账号优先使用 ChatGPT。模型请求由服务端发出。','This account uses ChatGPT first. Model requests run on the server.');
  }else{
    modelService.textContent=name
      ? t(`当前账号使用 ${name}。模型请求由服务端发出。`,`This account uses ${name}. Model requests run on the server.`)
      : t('模型请求由服务端发出，支持 OpenAI 兼容的 Chat Completions API。','Model requests run on the server using an OpenAI-compatible Chat Completions API.');
  }
  const showSettings=Boolean(name)||!state.user;
  settings.parentElement.hidden=!showSettings;
  if(!showSettings){
    settings.textContent='';
    return;
  }
  const model=t('你的模型名称', 'YOUR_MODEL_NAME');
  const secret=t('在 Supabase Secrets 填写', 'SET_IN_SUPABASE_SECRETS');
  const variables=state.isVip
    ? ['OPENAI_MODEL='+model, 'OPENAI_API_KEY='+secret]
    : ['LLM_BASE_URL=https://api.deepseek.com', 'LLM_MODEL='+model, 'LLM_API_KEY='+secret];
  settings.textContent=[...variables,'ALLOWED_ORIGINS=https://kmluo98.github.io'].join('\n');
}

function renderSettings(){
  const t = settingsText;
  const title = t('云端设置', 'Cloud settings');
  shell(title, `<div class="content settings-page">
    ${settingsPageHeading(title, {back:settingsBackButton()})}
    <div class="settings-grid">
      <section class="settings-card settings-panel settings-span">
        <div class="settings-panel-heading">
          ${settingsSectionHeading(icon, 'database', t('数据库连接', 'Database connection'))}
          <span class="settings-connection-status" data-configured="${configured}">${configured ? t('已配置', 'Configured') : t('待配置', 'Not configured')}</span>
        </div>
        ${settingsBody()}
      </section>
      <section class="settings-card settings-panel">
        ${settingsSectionHeading(icon, 'sparkles', t('大模型服务', 'Model service'))}
        <p data-model-service></p>
        <pre class="api-code" hidden><code data-model-settings></code></pre>
      </section>
      <section class="settings-card settings-panel">
        ${settingsSectionHeading(icon, 'mail-check', t('邮箱与账号', 'Email and accounts'))}
        <p>${t('邮箱用于找回密码。请在 Supabase 保持自定义 SMTP 和回跳网址有效。', 'Password recovery uses email. Keep your custom SMTP and redirect URL configured in Supabase.')}</p>
        <p>${t('用户名全库唯一，字母大小写视为相同。', 'Usernames must be unique and are case-insensitive.')}</p>
      </section>
    </div>
  </div>`);
  syncModelSettings();
  bindSettings(app);
  bindSettingsBack();
}

function renderDeviceCache() {
  const title = settingsText('设备缓存', 'Device cache');
  shell(title, `<div class="content settings-page">
    ${settingsPageHeading(title, {back:settingsBackButton()})}
    <div class="settings-grid">
      <section class="settings-card settings-panel settings-device-panel settings-span" data-device-cache></section>
    </div>
  </div>`);
  bindSettingsBack();
  deviceFiles.mount(app.querySelector('[data-device-cache]'));
  uiIcons();
}

async function renderAPI(version){
  const t = settingsText;
  const title = t('API 与集成', 'API and integrations');
  shell(title, `<div class="content settings-page">
    ${settingsPageHeading(title, {back:settingsBackButton()})}
    <div class="settings-grid">
      <section class="settings-card settings-panel settings-span">
        <div class="settings-panel-heading">
          ${settingsSectionHeading(icon, 'key-round', t('我的访问令牌', 'My access tokens'))}
          <button id="new-key" type="button" class="settings-control primary">${icon('plus')} ${t('创建访问令牌', 'Create access token')}</button>
        </div>
        <p>${t('令牌允许外部应用读取你的文献库。创建后只显示一次，默认 90 天后到期，可随时撤销。', 'Access tokens allow external apps to read your library. They are shown once, expire after 90 days, and can be revoked.')}</p>
        <div id="key-list" class="settings-token-list" aria-live="polite">
          <p>${state.demo ? t('请登录后创建访问令牌。', 'Sign in to create access tokens.') : t('正在读取令牌…', 'Loading access tokens…')}</p>
        </div>
      </section>
      <section class="settings-card settings-panel settings-span">
        <div class="settings-panel-heading">
          ${settingsSectionHeading(icon, 'braces', t('调用方式', 'Making a request'))}
          <a class="settings-control settings-link" href="./openapi.json" target="_blank" rel="noopener">${t('OpenAPI 文档', 'OpenAPI documentation')} ${icon('arrow-up-right')}</a>
        </div>
        <p>${t('外部接口返回 JSON，使用 Bearer 访问令牌鉴权。', 'The API returns JSON and authenticates with a Bearer token.')}</p>
        <pre class="api-code"><code id="api-example"></code></pre>
        <p>${t('支持列表与搜索、单篇文献资料、限时 PDF 地址、引文导出及网络数据。', 'Read and search paper records, retrieve temporary PDF URLs, and export citations and network data.')}</p>
      </section>
    </div>
  </div>`);

  bindSettingsBack();
  const endpoint = (cloudConfig.url || 'https://YOUR_PROJECT.supabase.co') + '/functions/v1/library-api';
  app.querySelector('#api-example').textContent = [
    "curl -X POST '"+endpoint+"'",
    "  -H 'Authorization: Bearer pa_YOUR_TOKEN'",
    "  -H 'Content-Type: application/json'",
    "  -d '{\"action\":\"list\",\"limit\":20,\"offset\":0}'"
  ].join(' \\\n');

  app.querySelector('#new-key').onclick = () => {
    if (state.demo) {toast(t('请登录后创建访问令牌', 'Sign in to create access tokens')); return;}
    const dialog = modal(t('创建只读访问令牌', 'Create a read-only access token'), `<form id="new-key-form" class="settings-form">
      <label>${t('令牌名称', 'Token name')}<input name="name" placeholder="${t('例如 Zotero 脚本', 'For example, Zotero script')}" maxlength="60" required></label>
      <div class="settings-actions"><button type="submit" class="settings-control primary">${t('创建令牌', 'Create token')}</button></div>
    </form>`);
    dialog.el.classList.add('settings-dialog');
    const form = dialog.el.querySelector('#new-key-form');
    form.onsubmit = event => {
      event.preventDefault();
      const name = new FormData(form).get('name');
      busy(form.querySelector('button'), async () => {
        const result = await api('create_key', {name});
        form.innerHTML = `<p class="notice">${t('此令牌只显示一次，请现在复制并妥善保存。', 'Copy and store this token now. It is shown only once.')}</p>
          <div class="key-once" id="created-token"></div>
          <div class="settings-actions"><button id="copy-token" class="settings-control primary" type="button">${t('复制令牌', 'Copy token')}</button></div>`;
        form.querySelector('#created-token').textContent = result.token;
        const copy = form.querySelector('#copy-token');
        copy.onclick = () => busy(copy, async () => {
          await navigator.clipboard.writeText(result.token);
          toast(t('令牌已复制', 'Token copied'));
        });
        await updateKeys();
      });
    };
  };

  async function updateKeys(){
    if (!db || state.demo) return;
    const {data,error} = await db.from('api_keys').select('id,name,prefix,created_at,expires_at').order('created_at',{ascending:false});
    const target = app.querySelector('#key-list');
    if (version !== renderVersion || !target) return;
    if (error) {target.textContent = error.message; return;}
    target.innerHTML = data.length ? data.map(key => {
      const date = new Date(key.expires_at).toLocaleDateString(getLanguage() === 'en' ? 'en' : 'zh-CN');
      return `<div class="api-key-row settings-token-row">
        <div><strong data-user-content>${e(key.name)}</strong><small>${e(key.prefix)}… · ${e(date)} ${t('到期', 'expires')}</small></div>
        <button type="button" class="settings-control danger" data-revoke="${e(key.id)}">${t('撤销', 'Revoke')}</button>
      </div>`;
    }).join('') : `<p>${t('尚无访问令牌。', 'No access tokens yet.')}</p>`;
    target.querySelectorAll('[data-revoke]').forEach(button => {
      button.onclick = () => busy(button, async () => {
        await api('revoke_key', {key_id:button.dataset.revoke});
        await updateKeys();
        toast(t('访问令牌已撤销', 'Access token revoked'));
      });
    });
  }

  await updateKeys();
  uiIcons();
}

function applyLibrarySnapshot(owner, snapshot) {
  if (!snapshot || state.user?.id !== owner || snapshot === librarySnapshot) return false;
  const previous = librarySnapshot;
  librarySnapshot = snapshot;
  if (snapshot.papers !== previous?.papers) state.papers = structuredClone(snapshot.papers);
  state.authorProfiles = snapshot.authors;
  if (snapshot.profile !== previous?.profile) {
    state.profile = snapshot.profile;
    const path = snapshot.profile?.avatar_path;
    if (path !== previous?.profile?.avatar_path) state.avatarURL = null;
    if (path && !state.avatarURL) {
      cachedAuthorPhotos(db, owner, [path]).then(photos => {
        if (state.user?.id !== owner || state.profile?.avatar_path !== path) return;
        state.avatarURL = photos.get(path) || null;
        app.querySelectorAll('[data-workspace-avatar]').forEach(node => {node.innerHTML = avatarMarkup();});
      }).catch(() => {});
    }
  }
  return snapshot.papers !== previous?.papers || snapshot.authors !== previous?.authors || snapshot.profile !== previous?.profile;
}

async function syncDeviceLibrary() {
  const owner = state.user?.id, device = deviceLibrary(owner);
  if (!device) return false;
  const snapshot = await device.sync();
  const changed = applyLibrarySnapshot(owner, snapshot);
  if (snapshot && usesHostedProject && state.user?.id === owner) {
    const paths = [snapshot.profile?.avatar_path, ...snapshot.authors.map(author => author.photo_path)];
    restoreCachedAvatars(db, owner, paths, {active:()=>state.user?.id === owner}).catch(() => {});
  }
  if (state.user?.id === owner && !state.batchBusy) deviceFiles.sync();
  return changed;
}

async function refresh() {
  const owner = state.user?.id;
  if (!db || !owner) return false;
  const management = api('admin_status').then(result => {
    if (state.user?.id !== owner) return;
    state.isAdmin = result.is_admin;
    state.adminMustChange = result.must_change_password;
    updateVipStatus(result.is_vip);
  });
  const [library, storage] = await Promise.allSettled([syncDeviceLibrary(), api('storage_status'), management]);
  if (state.user?.id !== owner) return false;
  if (storage.status === 'fulfilled') state.storage = storage.value;
  if (library.status === 'rejected') {
    if (!librarySnapshot) throw library.reason;
    return false;
  }
  if (library.value) authorUI.scheduleAutomatic?.();
  return true;
}

let lastSyncCheck = 0;
function scheduleDeviceSync(delay = 800) {
  clearTimeout(syncTimer);
  const owner = state.user?.id;
  if (!owner || state.batchBusy || globalThis.navigator?.onLine === false) return;
  syncTimer = setTimeout(async () => {
    if (state.user?.id !== owner) return;
    lastSyncCheck = Date.now();
    try {
      if (await syncDeviceLibrary()) {
        if (['library', 'favorites'].includes(route())) refreshResults();
        authorUI.scheduleAutomatic?.();
      }
    } catch { /* The current device snapshot remains available. */ }
  }, delay);
}
document.addEventListener('pa-library-write', () => scheduleDeviceSync());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - lastSyncCheck > 30000) scheduleDeviceSync();
});
window.addEventListener('online', () => scheduleDeviceSync(0));
async function render(){const version=++renderVersion;authorUI.stopWatchingPhotos?.();graphCleanup?.destroy();graphCleanup=null;readerCleanup?.();readerCleanup=null;if(readerObjectURL){URL.revokeObjectURL(readerObjectURL);readerObjectURL=null;}const r=route();if(state.user&&state.isAdmin&&state.adminMustChange&&r!=='admin'){go('admin');return;}if(r==='login'||(!state.user&&!state.demo&&r!=='settings')){renderAuth();return;}if(r==='settings'){renderSettings();return;}if(r==='admin'){await renderAdmin({state,shell,modal,busy,toast,go,render,updateVipStatus});return;}if(r==='profile'){renderProfile({state,shell,icon,busy,modal,toast,refresh,render,go});uiIcons();return;}if(r==='device-cache'){renderDeviceCache();return;}if(r==='api'){await renderAPI(version);return;}if(r==='traffic'){renderTrafficUsage({shell,api,back:settingsBackButton()});bindSettingsBack();uiIcons();return;}if(r==='trash'){renderTrash();return;}if(r==='author-directory'){await authorUI.renderList(()=>version===renderVersion);return;}if(r.startsWith('author/')){await authorUI.renderDetail(decodeURIComponent(r.slice(7)),()=>version===renderVersion);return;}if(r==='chat'){shell('AI 对话分析','<div class="content chat-page"><div id="chat-page-root"></div></div>');await chatUI.mount(document.querySelector('#chat-page-root'));return;}if(r==='literature-search'){renderLiteratureSearch();return;}if(r==='citations'||r==='authors'||r==='research'){if(location.hash.includes('scope=selected')&&state.scope===null){try{state.scope=JSON.parse(sessionStorage.getItem('pa-network-scope')||'null');}catch{state.scope=null;}}const profiles=r==='authors'?await authorUI.networkProfiles().catch(err=>{fail(err);return [];}):[];if(version===renderVersion)renderNetwork(r,profiles);return;}if(r.startsWith('paper/')){await renderReader(decodeURIComponent(r.slice(6)),version);return;}if(r==='favorites')state.tab='favorites';renderLibrary();}
function goBack(fallback){
  if(history.state?.paFrom)history.back();else go(fallback);
}
document.addEventListener('click',event=>{
 const menus=document.querySelectorAll('details[open]:is(.journal-multi,.publication-filter,.download-menu)');
 for(const menu of menus)if(!menu.contains(event.target))menu.open=false;
});
document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button>0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest?.('a[href^="#/"]');
  if(!link||link.hasAttribute('target')||link.hasAttribute('download'))return;
  event.preventDefault();
  go(link.getAttribute('href').slice(2));
});
window.addEventListener('popstate',event=>restoreWorkspaceEntry(history,event.state,!!state.user));
window.addEventListener('hashchange',event=>{
  const previous=new URL(event.oldURL),next=new URL(event.newURL);
  if(!history.state?.paVisited&&state.user&&route()!=='login'&&previous.origin===next.origin&&previous.pathname===next.pathname&&(previous.hash===''||/^#\/(?!login(?:$|[?]))/.test(previous.hash)))history.replaceState({...history.state,paVisited:true,paWorkspace:'page',paFrom:previous.hash||'#/library'},'');
  else if(!history.state?.paVisited)history.replaceState({...history.state,paVisited:true},'');
  render().catch(fail);
});document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='k'){event.preventDefault();document.querySelector('#search')?.focus();}});
window.addEventListener('storage',event=>{if(state.user&&event.key?.startsWith('sb-'))refresh().then(render).catch(fail);});
async function restoreDeviceLibrary() {
  const owner = state.user?.id, device = deviceLibrary(owner);
  return device ? applyLibrarySnapshot(owner, await device.readSnapshot()) : false;
}
function leaveWorkspace() {
  const owner = state.user?.id;
  clearTimeout(syncTimer);
  if (owner) {
    clearAnnotationDrafts(owner);
    forgetDeviceLibrary(owner);
  }
  authorUI.reset?.();
  chatUI.reset();
  librarySnapshot = undefined;
  Object.assign(state, {user:null, papers:[], authorProfiles:null, isAdmin:false, adminMustChange:false, isVip:null, profile:null, avatarURL:null});
  state.selected.clear();
}
async function init() {
  history.replaceState({...history.state,paVisited:true},'');
  sessionStorage.removeItem('pa-demo');
  if (!db) {await render(); return;}
  let recovery=false;
  db.auth.onAuthStateChange((event,session)=>{
    if (event==='PASSWORD_RECOVERY') {
      recovery=true;state.user=session?.user;state.authMode='reset';go('login');
    }
    if (event==='SIGNED_OUT') {
      const wasSignedIn = Boolean(state.user);
      leaveWorkspace();
      if (wasSignedIn) go('login',{replace:true});
    }
  });
  const offlineUser = globalThis.navigator?.onLine === false ? savedSessionUser() : null;
  const {data,error}=offlineUser ? {data:{session:null},error:null} : await db.auth.getSession();
  if (error) toast(authErrorMessage(error,getLanguage()));
  const user = data.session?.user || offlineUser;
  if (!user || recovery) {await render(); return;}
  state.user=user;
  state.demo=false;
  const cached = await restoreDeviceLibrary();
  const initialDestination = route() === 'login' ? 'library' : null;
  if (initialDestination) history.replaceState(history.state,'','#/'+initialDestination);
  protectWorkspaceEntry(history,location.href);
  if (cached) {
    await render();
    libraryIntro.ready();
  }
  const shownVersion = renderVersion, shownSnapshot = librarySnapshot, shownIsAdmin = state.isAdmin;
  let synced = false;
  if (!offlineUser) {
    try {synced = await refresh();} catch (error) {toast('读取云端文献失败：'+error.message);}
  }
  if (state.user?.id !== user.id) return;
  if (state.isAdmin && state.adminMustChange && route() !== 'admin') {
    await go('admin',{replace:true});
  } else if (!cached || (shownVersion === renderVersion && (shownIsAdmin !== state.isAdmin || (synced && shownSnapshot !== librarySnapshot && ['library','favorites','author-directory'].includes(route()))))) {
    await render();
  }
  if (synced) repairLibrary().catch(fail);
}
async function repairLibrary(){
  if(state.batchBusy||state.isAdmin)return;
  const broken=activePapers().filter(p=>p.status==='error'&&(/^(unsupported Unicode escape sequence|请先登录|登录已失效，请退出后重新登录)$/.test(p.analysis_error||'')||(/模型返回的 JSON 无效|模型返回被长度限制截断/.test(p.analysis_error||'')&&!localStorage.getItem('pa-json-repair-v1:'+state.user.id+':'+p.id))));
  if(broken.length){broken.forEach(p=>localStorage.setItem('pa-json-repair-v1:'+state.user.id+':'+p.id,'1'));await batchAnalyze(broken,false,true);}
  const legacy=activePapers().filter(p=>p.status==='ready'&&!p.keyword_pairs?.length&&!p.keywords_edited_at);
  if(legacy.length)await batchAnalyze(legacy,true,true);
  await refreshMetadata();
}
window.matchMedia('(max-width:700px)').addEventListener('change',()=>{if(document.querySelector('#paper-results')){placePaperSort();refreshResults();}});
installI18n();document.addEventListener('pa-language-change',()=>{
  const hadFocus=document.activeElement?.matches('[data-language-choice]');
  render().then(()=>{if(hadFocus)document.querySelector(`[data-language-choice="${getLanguage()}"]`)?.focus({preventScroll:true});}).catch(fail);
});
mountAdaptiveToolbars(app);
installOfflineLibrary();
const libraryIntro=createLibraryIntro(getLanguage());
init().catch(err=>{renderAuth();fail(err);}).finally(libraryIntro.ready);

function citationBadge(p){const count=p.citation_count;return '<span class="citation-badge" title="'+e((p.citation_source||'Crossref')+' · '+(p.citation_checked_at?.slice(0,10)||'待查询'))+'">'+(getLanguage()==='en'?'Cited by ':'被引 ')+(Number.isInteger(count)?count:'—')+'</span>'+((p.supplementary_files||[]).length?'<span class="citation-badge sm-badge" title="Supplementary material">SM</span>':'');}
let metadataBusy=false;
async function refreshMetadata(){if(metadataBusy)return;metadataBusy=true;try{const pending=activePapers().filter(p=>p.status==='ready'&&(!p.publication_lookup_at||Date.now()-Date.parse(p.publication_lookup_at)>7*86400000));for(let i=0;i<pending.length;i+=8){if(!state.user||state.isAdmin)return;try{const result=await api('refresh_publications',{paper_ids:pending.slice(i,i+8).map(p=>p.id)});for(const updated of result.papers){const paper=state.papers.find(p=>p.id===updated.id);if(paper)applyPaperMetadata(paper,updated);}if(['library','favorites'].includes(route()))refreshResults();}catch{/* Metadata outages do not block reading or analysis. */}}}finally{metadataBusy=false;}}

function purgeTrash(ids){const d=modal('永久清除',`<p>永久删除选中的回收站论文与 PDF，无法恢复。请输入 DELETE 确认。</p><form id="purge-form"><input name="confirmation" required pattern="DELETE" autocomplete="off"><button type="submit" class="danger">永久清除</button></form>`);d.el.querySelector('form').onsubmit=event=>{event.preventDefault();busy(event.currentTarget.querySelector('button'),async()=>{await api('purge_trash',{paper_ids:ids,confirmation:new FormData(event.currentTarget).get('confirmation')});d.close();await refresh();renderTrash();toast('回收站已清除');});};}
function renderLiteratureSearch(){renderLiteratureSearchPage({state,shell,api});}
