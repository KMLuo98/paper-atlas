export async function thumbnailBytes(bytes,Image){
 const image=await Image.decode(bytes,{maxPixels:6000000});
 const scale=Math.min(1,96/Math.max(image.width,image.height));
 image.resize(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
 let output=await image.encodeJPEG({quality:55,background:0xffffffff,gainMap:false,metadata:{}});
 if(output.length>8000)output=await image.encodeJPEG({quality:38,background:0xffffffff,gainMap:false,metadata:{}});
 return output;
}
export async function thumbnailPath(user,bucket,path){
 if(!path.startsWith(user+'/'))throw Error('无权访问照片');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(bucket+':'+path));
 const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 return user+'/avatar-thumbnails/v1/'+hash+'.jpg';
}
export async function restoreCachedThumbnail({service,user,bucket,path,bytes,Image}){
 const target=await thumbnailPath(user,bucket,path);
 if(bytes.length>16000||bytes[0]!==255||bytes[1]!==216)throw Error('无效的头像缓存');
 const image=await Image.decode(bytes,{maxPixels:96*96});if(image.width>96||image.height>96)throw Error('无效的头像尺寸');
 const existing=await service.storage.from('mail-files').download(target);if(existing.data)return;
 const saved=await service.storage.from('mail-files').upload(target,bytes,{contentType:'image/jpeg',cacheControl:'31536000',upsert:false});
 if(saved.error&&String(saved.error.statusCode)!=='409')throw Error('头像缓存恢复失败');
}
export async function storedThumbnail({service,user,bucket,path,Image}){
 const target=await thumbnailPath(user,bucket,path);
 const cached=await service.storage.from('mail-files').download(target);
 if(cached.data)return new Uint8Array(await cached.data.arrayBuffer());
 const original=await service.storage.from(bucket).download(path);if(original.error||!original.data)throw Error('原图暂时无法读取');
 if(original.data.size>2500000)throw Error('原图过大，暂时无法生成缩略图');
 const output=await thumbnailBytes(new Uint8Array(await original.data.arrayBuffer()),Image);
 const saved=await service.storage.from('mail-files').upload(target,output,{contentType:'image/jpeg',cacheControl:'31536000',upsert:true});
 if(saved.error)throw Error('缩略图保存失败');return output;
}
