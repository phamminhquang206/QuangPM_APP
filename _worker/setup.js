// Run locally from _worker. Only the public URL is written to the web app.
import { createECDH } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { execFileSync } from 'node:child_process';

const ask = createInterface({ input:process.stdin, output:process.stdout });
const prompt = async (label, pattern, fallback = '') => {
    for (;;) {
        const value = (await ask.question(label + (fallback ? ' [' + fallback + ']' : '') + ' > ')).trim() || fallback;
        if (pattern.test(value)) return value;
        console.log('Giá trị chưa hợp lệ, hãy kiểm tra lại.');
    }
};
const run = (...args) => execFileSync('wrangler',args,{stdio:'inherit'});
try {
    const file = 'wrangler.jsonc';
    const config = JSON.parse(readFileSync(existsSync(file) ? file : 'wrangler.example.jsonc','utf8'));
    const vars = config.vars;
    const previous = value => value.includes('REPLACE_') ? '' : value;
    const binding = config.d1_databases[0];
    binding.database_id = await prompt('UUID của D1',/^[a-f0-9-]{36}$/i,previous(binding.database_id));
    vars.ALLOWED_UIDS = await prompt('Firebase UID (nhiều UID cách nhau bằng dấu phẩy)',/^[\w-]+(,[\w-]+)*$/,previous(vars.ALLOWED_UIDS));
    vars.VAPID_SUBJECT = 'mailto:' + await prompt('Email liên hệ Web Push',/^[^@\s]+@[^@\s]+\.[^@\s]+$/,previous(vars.VAPID_SUBJECT.slice(7)));
    vars.APP_ORIGIN = new URL(await prompt('URL web FlowHub',/^https:\/\/[^\s]+$/,vars.APP_ORIGIN)).origin;
    const dir = join(homedir(),'.flowhub');
    mkdirSync(dir,{recursive:true,mode:0o700});
    const secrets = join(dir,'reminders.json');
    if (!existsSync(secrets)) {
        if (previous(vars.VAPID_PUBLIC)) throw Error('Thiếu bản sao khóa trong ~/.flowhub/reminders.json. Hãy khôi phục trước khi chạy tiếp.');
        const pair = createECDH('prime256v1');
        pair.generateKeys();
        const key = pair.getPrivateKey().toString('hex').padStart(64,'0');
        const apiKey = readFileSync('../firebase-config.js','utf8').match(/apiKey:\s*["']([^"']+)/)[1];
        writeFileSync(secrets,JSON.stringify({VAPID_PRIVATE:Buffer.from(key,'hex').toString('base64url'), FIREBASE_API_KEY:apiKey}),{mode:0o600,flag:'wx'});
    }
    const pair = createECDH('prime256v1');
    pair.setPrivateKey(Buffer.from(JSON.parse(readFileSync(secrets,'utf8')).VAPID_PRIVATE,'base64url'));
    vars.VAPID_PUBLIC = pair.getPublicKey().toString('base64url');
    writeFileSync(file,JSON.stringify(config,null,2)+'\n');
    run('d1','execute',binding.database_name,'--remote','--file=schema.sql','--yes');
    run('deploy','--secrets-file',secrets);
    const worker = await prompt('URL Worker vừa deploy (https://...workers.dev)',/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/?$/i);
    const url = new URL(worker).origin;
    const response = await fetch(url + '/key',{headers:{Origin:vars.APP_ORIGIN},redirect:'error'});
    if (!response.ok || (await response.json()).key !== vars.VAPID_PUBLIC) throw Error('Chưa xác minh được Worker, hãy kiểm tra URL và chạy lại setup.');
    writeFileSync('../push-config.js', '// Public Worker URL only. Set by _worker/setup.js after deployment.\nwindow.FLOWHUB_PUSH_URL = ' + JSON.stringify(url) + ';\n');
    console.log('Đã xác minh khóa công khai. Hãy cập nhật website với push-config.js mới.');
} finally { ask.close(); }
