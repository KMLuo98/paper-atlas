export function responseBytes(value){return new TextEncoder().encode(JSON.stringify(value)).byteLength;}
export function recordResponse(service,project,value){
 const task=Promise.resolve(service.rpc('mail_record_egress',{p_project:project,p_bytes:responseBytes(value),p_receipt:crypto.randomUUID()})).then(result=>{if(result.error)console.warn('mail_transfer_meter_unavailable');}).catch(()=>{});
 if(globalThis.EdgeRuntime?.waitUntil)globalThis.EdgeRuntime.waitUntil(task);
 return task;
}
