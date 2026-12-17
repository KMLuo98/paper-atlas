import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import {createArchiveDownload,paperArchiveURL} from '../_shared/paper-archive.js';

const projectURL=(Deno.env.get('SUPABASE_URL')||'').replace(/\/$/,'');
if (projectURL!==paperArchiveURL) throw new Error('The paper archive function must run in the archive project.');
const service=createClient(projectURL,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',{
  auth:{persistSession:false,autoRefreshToken:false}
});
Deno.serve(createArchiveDownload({service}));
