(() => {
    const url = window.FLOWHUB_PUSH_URL;
    const toggle = document.querySelector('#todo-push-toggle');
    const test = document.querySelector('#todo-push-test');
    const status = document.querySelector('#todo-push-status');
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const key = 'flowhub.push.uid';
    let user, subscription, busy = false, retry, backoff = 15000, synced = false;
    const active = () => !!(user && subscription && localStorage.getItem(key) === user.uid);
    function render(message) {
        toggle.disabled = busy || !url || !supported || !user;
        toggle.setAttribute('aria-checked', String(active()));
        test.hidden = !active();
        test.disabled = busy;
        status.textContent = message || (!url ? 'Chưa cấu hình Cloudflare.' :
            !supported ? 'Trên iPhone, thêm FlowHub vào Màn hình chính rồi mở từ biểu tượng.' :
            active() ? 'Đã bật trên thiết bị này.' :
            Notification.permission === 'denied' ? 'Hãy cho phép thông báo trong cài đặt thiết bị.' :
            'Bật để nhận nhắc việc khi đóng app. Tên việc và giờ nhắc sẽ lưu trên Cloudflare.');
    }
    async function api(account, path, body) {
        const token = await account.getIdToken();
        if (user !== account) throw Error('Tài khoản đã thay đổi.');
        const res = await fetch(url + path, {
            method:'POST', keepalive:true, redirect:'error', headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
            body:JSON.stringify(body), signal:AbortSignal.timeout(12000)
        });
        if (res.status === 403) throw Error('Tài khoản chưa được cấp quyền.');
        if (!res.ok) throw Error('Không kết nối được dịch vụ nhắc việc (' + res.status + ').');
        return res.json();
    }
    async function sync() {
        if (!url || !user) return;
        const account = user;
        clearTimeout(retry);
        try {
            const result = await api(account, '/sync', {});
            if (!result.active && user === account && active()) await api(account, '/enable', subscription);
            if (user !== account) return;
            synced = true;
            backoff = 15000;
            if (user === account && !busy) render();
        } catch (error) {
            if (user !== account) return;
            synced = false;
            render('Chưa đồng bộ lịch. ' + error.message);
            if (error.message.includes('cấp quyền')) return;
            retry = setTimeout(sync, backoff);
            backoff = Math.min(backoff * 2, 300000);
        }
    }
    async function disable() {
        if (!active()) return;
        const account = user, sub = subscription;
        await api(account, '/disable', {endpoint:sub.endpoint});
        localStorage.removeItem(key);
        subscription = null;
        await sub.unsubscribe().catch(() => {});
    }
    async function enable() {
        const account = user;
        if (await Notification.requestPermission() !== 'granted') throw Error('Chưa được phép gửi thông báo.');
        const reg = await navigator.serviceWorker.ready;
        const response = await fetch(url + '/key', {cache:'no-store'});
        if (!response.ok) throw Error('Không tải được khóa Web Push.');
        const publicKey = (await response.json()).key;
        const applicationServerKey = Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
        let sub = await reg.pushManager.getSubscription();
        if (sub && localStorage.getItem(key) !== account.uid) {
            await sub.unsubscribe();
            sub = null;
        }
        sub ||= await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey });
        try {
            await api(account, '/enable', sub);
            if (user !== account) throw Error('Tài khoản đã thay đổi.');
            synced = true;
            subscription = sub;
            localStorage.setItem(key, account.uid);
            navigator.serviceWorker.controller?.postMessage({type:'SYNC_REMINDERS',tasks:[]});
        } catch (e) {
            await sub.unsubscribe().catch(() => {});
            throw e;
        }
    }
    async function run(fn) {
        if (busy) return;
        busy = true;
        render('Đang xử lý…');
        let msg;
        try { msg = await fn(); } catch (error) { msg = error.message; }
        finally { busy = false; render(msg); }
    }
    toggle.onclick = () => run(active() ? disable : enable);
    test.onclick = () => run(async () => {
        await api(user, '/test', {endpoint:subscription.endpoint});
        return 'Đã gửi thử. Kiểm tra thông báo trên thiết bị.';
    });
    let restoring = null;
    function accountChanged(account) {
        const pending = restoreAccount(account);
        restoring = null;
        if (account && supported && url && localStorage.getItem(key) === account.uid) {
            const check = pending.catch(() => {}).finally(() => {
                if (restoring === check) restoring = null;
            });
            restoring = check;
        }
        return pending;
    }
    async function restoreAccount(account) {
        user = account;
        synced = false;
        subscription = null;
        clearTimeout(retry);
        render();
        if (!url) return;
        if (!account) {
            if (supported && localStorage.getItem(key)) {
                const reg = await navigator.serviceWorker.getRegistration();
                const sub = await reg?.pushManager?.getSubscription();
                if (!user) {
                    await sub?.unsubscribe().catch(() => {});
                    localStorage.removeItem(key);
                }
            }
            return;
        }
        if (supported && localStorage.getItem(key)) {
            try {
                const reg = await navigator.serviceWorker.ready;
                const sub = await reg.pushManager.getSubscription();
                if (user !== account) return;
                if (sub && localStorage.getItem(key) === account.uid && Notification.permission === 'granted') {
                    subscription = sub;
                    reg.active?.postMessage({type:'SYNC_REMINDERS',tasks:[]});
                    await api(account, '/enable', sub);
                    if (user !== account) return;
                    synced = true;
                    render();
                    return;
                }
                if (sub) await sub.unsubscribe();
                localStorage.removeItem(key);
            } catch { /* Try syncing again when online. */ }
        }
        if (user === account) { render(); sync(); }
    }
    window.addEventListener('online', sync);
    window.addEventListener('storage', e => { if (e.key === key) accountChanged(user); });
    window.todoPush = { active, restoring: () => restoring, ready: () => active() && synced && navigator.onLine, sync, accountChanged, async logout() {
        clearTimeout(retry);
        try { await disable(); }
        catch {
            await subscription?.unsubscribe().catch(() => {});
            localStorage.removeItem(key);
        }
    }};
    render();
})();
