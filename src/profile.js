import {currentAppearance,setAppearance,glassTransparency,setGlassTransparency} from './appearance.js';
import {getLanguage} from './i18n.js';
import {db, api,ensureStorageSpace} from './cloud.js';
import {escapeHTML as e} from './core.js';
import {passwordError} from '../supabase/functions/_shared/password.js';
import {avatarThumbnailPath} from '../supabase/functions/_shared/avatar-files.js';
import {cachedAuthorPhotos,cacheUploadedAuthorPhoto} from './author-photo-cache.js';
import {settingsText,settingsPageHeading,settingsSectionHeading} from './settings-view.js';

function option(icon, symbol, title, {id = '', route = '', detail = ''} = {}) {
  const attributes = id ? `id="${id}"` : `data-profile-nav="${route}"`;
  return `<button type="button" class="settings-option" ${attributes}>
    ${icon(symbol)}
    <span><strong>${e(title)}</strong>${detail ? `<small>${e(detail)}</small>` : ''}</span>
    ${icon('chevron-right', 'settings-option-chevron')}
  </button>`;
}

export function renderProfile({state, shell, icon, busy, modal, toast, refresh, render, go}) {
  const t = settingsText;
  const english = getLanguage() === 'en';
  const appearance = currentAppearance();
  const transparency = glassTransparency();
  const title = t('个人设置', 'Personal settings');
  const name = state.profile?.display_name || state.profile?.username || state.user?.email?.split('@')[0] || t('我的账户', 'My account');
  const email = state.user?.email || '';
  const portrait = state.avatarURL
    ? `<img src="${e(state.avatarURL)}" alt="">`
    : e(name.slice(0, 2).toUpperCase());
  const account = `<div class="settings-identity">
    <span class="avatar settings-identity-avatar" aria-hidden="true" data-workspace-avatar>${portrait}</span>
    <div data-user-content><strong>${e(name)}</strong>${email ? `<small>${e(email)}</small>` : ''}</div>
  </div>`;

  shell(title, `<div class="content settings-page">
    ${settingsPageHeading(title, {account})}
    <div class="settings-grid">
      <section class="settings-card settings-panel">
        ${settingsSectionHeading(icon, 'shield-check', t('账户与安全', 'Account and security'))}
        <div class="settings-options">
          ${option(icon, 'circle-user-round', t('头像与资料', 'Photo and profile'), {id:'open-profile-details'})}
          ${option(icon, 'key-round', t('修改密码', 'Change password'), {id:'open-password'})}
        </div>
      </section>
      <section class="settings-card settings-panel settings-appearance-panel">
        ${settingsSectionHeading(icon, 'settings-2', t('界面风格', 'Appearance'))}
        <div class="appearance-options" role="group" aria-label="${e(t('界面风格', 'Appearance'))}" data-selected="${appearance}">
          <button type="button" data-appearance-choice="classic" aria-pressed="${appearance==='classic'}">
            ${icon('layout-grid')}<span>${t('经典', 'Classic')}</span>
          </button>
          <button type="button" data-appearance-choice="glass" aria-pressed="${appearance==='glass'}">
            ${icon('sparkles')}<span>${t('液态玻璃', 'Liquid Glass')}</span>
          </button>
        </div>
        <div class="glass-settings" ${appearance==='glass'?'':'hidden'}>
          <div class="settings-range-heading">
            <label for="glass-transparency">${t('透明度', 'Transparency')}</label>
            <output for="glass-transparency">${transparency}%</output>
          </div>
          <input type="range" id="glass-transparency" min="0" max="100" value="${transparency}">
        </div>
      </section>
      <section class="settings-card settings-panel settings-span">
        ${settingsSectionHeading(icon, 'cloud', t('设备与连接', 'Device and connections'))}
        <div class="settings-options">
          ${option(icon, 'files', t('设备缓存', 'Device cache'), {route:'device-cache', detail:t('离线阅读与本地 PDF 导入', 'Offline reading and local PDF import')})}
          ${option(icon, 'braces', t('API 与集成', 'API and integrations'), {route:'api', detail:t('访问令牌与接口文档', 'Access tokens and API documentation')})}
          ${option(icon, 'database', t('云端设置', 'Cloud settings'), {route:'settings', detail:t('Supabase 连接、模型与邮箱', 'Supabase connection, models and email')})}
          ${option(icon, 'info', t('流量统计', 'Data transfer'), {route:'traffic', detail:t('查看云端流量、额度与重置时间', 'Cloud transfer, quotas and reset dates')})}
        </div>
      </section>
      <section class="settings-card settings-panel settings-danger settings-span">
        ${settingsSectionHeading(icon, 'trash-2', t('注销账户', 'Delete account'), t('注销会永久删除账户及所有云端资料，包含回收站中的文献。', 'Permanently deletes your account and all cloud data, including papers in the trash.'))}
        <button id="delete-account" type="button" class="settings-control danger">${t('注销我的账户', 'Delete my account')}</button>
      </section>
    </div>
  </div>`);

  const page = document.querySelector('.settings-page');
  const options = page.querySelector('.appearance-options');
  const glassSettings = page.querySelector('.glass-settings');
  const slider = glassSettings.querySelector('input');
  const output = glassSettings.querySelector('output');
  slider.oninput = () => {
    setGlassTransparency(slider.value);
    output.textContent = slider.value + '%';
  };
  const appearanceButtons = [...options.querySelectorAll('[data-appearance-choice]')];
  for (const button of appearanceButtons) button.onclick = () => {
    const value = button.dataset.appearanceChoice;
    setAppearance(value);
    options.dataset.selected = value;
    glassSettings.hidden = value !== 'glass';
    for (const choice of appearanceButtons) choice.setAttribute('aria-pressed', String(choice === button));
  };
  page.querySelectorAll('[data-profile-nav]').forEach(button => {
    button.onclick = () => go(button.dataset.profileNav);
  });
  document.querySelector('#open-password').onclick = () => {
    const dialog = modal(t('修改密码', 'Change password'), `<form id="password-form" class="settings-form">
      <label>${t('当前密码', 'Current password')}<input name="current" type="password" autocomplete="current-password" required></label>
      <label>${t('新密码', 'New password')}<input name="next" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
      <label>${t('确认新密码', 'Confirm new password')}<input name="confirmation" type="password" autocomplete="new-password" required></label>
      <p class="form-hint">${t('8–128 位，包含字母和数字。修改后需要重新登录。', 'Use 8–128 characters, including letters and numbers. You will need to sign in again.')}</p>
      <div id="password-error" class="form-error" role="alert"></div>
      <div class="settings-actions"><button type="submit" class="settings-control primary">${t('保存新密码', 'Save new password')}</button></div>
    </form>`);
    dialog.el.classList.add('settings-dialog');
    dialog.el.querySelector('#password-form').onsubmit=event=>{event.preventDefault();const form=event.currentTarget,f=new FormData(form),current=f.get('current'),next=f.get('next'),confirmation=f.get('confirmation'),error=dialog.el.querySelector('#password-error');error.textContent=passwordError(current,next,confirmation);if(error.textContent)return;busy(form.querySelector('button'),async()=>{try{await api('change_password',{current_password:current,new_password:next,confirmation});form.reset();await db.auth.signOut({scope:'local'});state.user=null;state.profile=null;state.papers=[];dialog.close();go('login');toast('密码已更新，请重新登录');}catch(err){error.textContent=err.message;}});};
  };
  const requireUser = () => {if (state.demo) throw new Error('请登录后管理个人资料，演示模式不会修改真实账户');};
  document.querySelector('#open-profile-details').onclick = () => {
    const hasPhoto = Boolean(state.profile?.avatar_path);
    const dialog = modal(t('头像与资料', 'Photo and profile'), `<div class="settings-photo-panel">
      <div class="avatar large-avatar" aria-hidden="true">${portrait}</div>
      <div>
        <div class="settings-actions settings-photo-actions">
          <button id="choose-avatar" type="button" class="settings-control">${icon('cloud-upload')} ${t('上传头像', 'Upload photo')}</button>
          ${hasPhoto ? `<button id="view-avatar-original" type="button" class="settings-control">${t('查看大图', 'View full image')}</button>
          <button id="remove-avatar" type="button" class="settings-control danger">${t('移除头像', 'Remove photo')}</button>` : ''}
        </div>
        <p>${t('JPG、PNG 或 WebP，最大 5 MB。', 'JPG, PNG or WebP up to 5 MB.')}</p>
      </div>
    </div>
    <input id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp" hidden>
    <form id="profile-form" class="settings-form">
      <label>${t('显示名称', 'Display name')}<input name="display_name" maxlength="60" value="${e(state.profile?.display_name || '')}" autocomplete="nickname"></label>
      <div class="settings-field-grid">
        <label>${t('用户名', 'Username')}<input value="${e(state.profile?.username || '')}" readonly></label>
        <label>${t('邮箱', 'Email')}<input value="${e(email)}" readonly></label>
      </div>
      <div class="settings-actions"><button type="submit" class="settings-control primary">${t('保存资料', 'Save profile')}</button></div>
    </form>`);
    dialog.el.classList.add('settings-dialog');
    const viewOriginal=dialog.el.querySelector('#view-avatar-original');
    if(viewOriginal)viewOriginal.onclick=async()=>{
      const id=state.user?.id,path=state.profile?.avatar_path;
      if(!id||!path)return;
      const preview=modal(english?'Profile photo':'个人头像','<div data-avatar-original role="status">'+(english?'Loading full image…':'正在加载大图…')+'</div>',{wide:true});
      preview.el.classList.add('settings-dialog');
      const originals=await cachedAuthorPhotos(db,id,[path],{variant:'original'});
      if(state.user?.id!==id||!preview.el.isConnected)return;
      const target=preview.el.querySelector('[data-avatar-original]'),url=originals.get(path);
      if(url)target.innerHTML='<img class="author-photo-full" src="'+e(url)+'" alt="'+(english?'Profile photo':'个人头像')+'">';
      else target.textContent=english?'The full image is currently unavailable.':'大图暂时无法读取。';
    };
    dialog.el.querySelector('#choose-avatar').onclick = () => {
      if (state.demo) {toast('请登录后设置头像'); return;}
      dialog.el.querySelector('#avatar-file').click();
    };
    dialog.el.querySelector('#avatar-file').onchange = event => busy(dialog.el.querySelector('#choose-avatar'), async () => {
      requireUser(); const file = event.target.files[0]; if (!file) return;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('请选择 5 MB 以内的 JPG、PNG 或 WebP 图片');
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
      const side = Math.min(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256); bitmap.close();
      const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.88));
      if (!image) throw new Error('头像处理失败，请更换图片');
      const path = `${state.user.id}/${crypto.randomUUID()}.webp`, oldPath = state.profile?.avatar_path;
      await ensureStorageSpace(image.size);const {error} = await db.storage.from('avatars').upload(path, image, {contentType: 'image/webp', upsert: false}); if (error) throw error;
      const updated = await db.from('profiles').update({avatar_path: path}).eq('id', state.user.id).select().single();
      if (updated.error) {await db.storage.from('avatars').remove([path]); throw updated.error;}
      cacheUploadedAuthorPhoto(state.user.id,path,image);
      if (oldPath) await db.storage.from('avatars').remove([oldPath,avatarThumbnailPath(oldPath)]);
      await refresh(); dialog.close(); render(); toast('头像已保存到云端');
    });
    const removeAvatar = dialog.el.querySelector('#remove-avatar');
    if (removeAvatar) removeAvatar.onclick = event => busy(event.currentTarget, async () => {
      requireUser(); const path = state.profile?.avatar_path; if (!path) return;
      const {error} = await db.from('profiles').update({avatar_path: null}).eq('id', state.user.id); if (error) throw error;
      await db.storage.from('avatars').remove([path,avatarThumbnailPath(path)]); await refresh(); dialog.close(); render(); toast('头像已移除');
    });
    dialog.el.querySelector('#profile-form').onsubmit = event => {
      event.preventDefault(); const form = event.currentTarget;
      busy(form.querySelector('[type=submit]'), async () => {
        requireUser(); const display_name = String(new FormData(form).get('display_name')).trim();
        const {error} = await db.from('profiles').update({display_name}).eq('id', state.user.id); if (error) throw error;
        await refresh(); dialog.close(); render(); toast('个人资料已保存');
      });
    };
  };
  document.querySelector('#delete-account').onclick = () => {
    if (state.demo) {toast('演示模式没有可注销的真实账户'); return;}
    const d = modal('永久注销账户', `<p>这将永久删除账户与全部云端文献，无法恢复。此操作与“退出登录”不同。</p><form id="delete-form" class="settings-form"><label>当前密码<input name="password" type="password" autocomplete="current-password" required></label><label>输入 DELETE 确认<input name="confirmation" autocomplete="off" required pattern="DELETE" placeholder="DELETE"></label><div class="form-error" id="delete-error" role="alert"></div><div class="settings-actions"><button type="button" class="settings-control" id="cancel-delete">取消</button><button type="submit" class="settings-control danger">永久注销并删除全部数据</button></div></form>`);
    d.el.classList.add('settings-dialog');
    d.el.querySelector('#cancel-delete').onclick = d.close;
    d.el.querySelector('#delete-form').onsubmit = event => {
      event.preventDefault(); const form = event.currentTarget;
      busy(form.querySelector('[type=submit]'), async () => {
        const fields = new FormData(form);
        try {
          await api('delete_account', {password: fields.get('password'), confirmation: fields.get('confirmation')});
          await db.auth.signOut({scope: 'local'}); state.user = null; state.profile = null; state.avatarURL = null; state.papers = []; state.selected.clear();
          d.close(); go('login'); toast('账户及云端数据已注销删除');
        } catch (error) {d.el.querySelector('#delete-error').textContent = error.message;}
        form.reset();
      });
    };
  };
}
