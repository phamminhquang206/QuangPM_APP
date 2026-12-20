// Initial provisioning only. Credentials are never written to the checkout or passed as CLI arguments.
import {readFileSync,readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const dir=join(homedir(),'Downloads');
const redirect='https://flowhub-reminders.market-e57f35bd.workers.dev/calendar/callback';
function secret(command,input) {
    return execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','secret',command,'--name','flowhub-reminders'],{
        cwd:import.meta.dirname,env:{...process.env,WRANGLER_SEND_METRICS:'false'},encoding:'utf8',stdio:'pipe',input
    });
}
function list() {
    return JSON.parse(secret('list')).map(x=>x.name);
}
let stage='locating one Web client JSON in Downloads';
try {
    const files=readdirSync(dir).filter(name=>/^client_secret.*\.json$/i.test(name));
    if(files.length!==1) throw Error();
    stage='validating project and redirect URI';
    const web=JSON.parse(readFileSync(join(dir,files[0]),'utf8')).web;
    if(web?.project_id!=='qpm-productivity' || !web.redirect_uris?.includes(redirect)
        || !web.client_id?.endsWith('.apps.googleusercontent.com') || !web.client_secret) throw Error();
    stage='checking existing Worker secrets';
    const names=list();
    const values={CALENDAR_CLIENT_ID:web.client_id,CALENDAR_CLIENT_SECRET:web.client_secret,CALENDAR_KEY:randomBytes(32).toString('base64')};
    if(!names.includes('VAPID_PRIVATE') || !names.includes('FIREBASE_API_KEY') || Object.keys(values).some(k=>names.includes(k))) throw Error();
    stage='uploading Calendar secrets';
    secret('bulk',JSON.stringify(values));
    stage='checking deployed secret names';
    const updated=list();
    if(!names.concat(Object.keys(values)).every(k=>updated.includes(k))) throw Error();
    console.log('Calendar secrets configured. Existing bindings retained.');
} catch {
    console.error('Stopped while '+stage);
    process.exitCode=1;
}
