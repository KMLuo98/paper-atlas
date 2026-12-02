export async function verifyMailboxConnection(account,{credentials,graph,imap,smtp}){
 const secret=await credentials(account);
 if(account.provider==='outlook'){await graph(secret,'mailFolders/inbox?$select=id');return {ok:true,incoming:true,outgoing:true};}
 const incoming=await imap(account,secret);await incoming.logout();
 const outgoing=await smtp(account,secret);
 try{await outgoing.verify();}finally{outgoing.close();}
 return {ok:true,incoming:true,outgoing:true};
}
