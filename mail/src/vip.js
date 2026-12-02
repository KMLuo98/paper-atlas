export function vipAvatarHTML(avatar,vip=false){
 return '<span class="vip-profile-avatar'+(vip?' is-vip':'')+'"'+(vip?' title="VIP · GPT"':'')+'>'+avatar+(vip?'<svg class="vip-avatar-diamond" viewBox="0 0 24 20" aria-hidden="true"><path d="M5 2h14l4 5-11 11L1 7Z" fill="#fffdf5" stroke="#fffdf5" stroke-width="2" stroke-linejoin="round"/><path d="M6 3h12l4 4-10 10L2 7Z" fill="#c89d45"/><path d="M6 3h12l-3 4H9Z" fill="#edca75"/><path d="m9 7 3 10 3-10M2 7h20" fill="none" stroke="#fff0bd" stroke-width="1.1" stroke-linejoin="round"/></svg>':'')+'</span>';
}
