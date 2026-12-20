(function(root){
    'use strict';
    const endpoint=root.FLOWHUB_CALENDAR_URL;
    if(!endpoint || !/^https:\/\//.test(endpoint)) return;
    const $=id=>document.getElementById(id);
    const dialog=$('google-dialog'),open=$('google-open');
    const modes={google:'Chỉ Google Calendar',flowhub:'Chỉ FlowHub',both:'Cả hai',off:'Tắt thông báo'};
    const messages={busy:'Đang đồng bộ. Hãy thử lại sau.',disabled:'Chưa bật dịch vụ cho tài khoản này.',
        conflict:'Hai bên cùng chỉnh sửa',missing:'Đã mất sự kiện trên Google',ownership:'Không khớp tài khoản hoặc liên kết',
        reminder:'Cần kiểm tra lịch nhắc hoặc giờ hoãn trước khi đổi giờ',reauth:'Cần kết nối lại Google',
        scope:'Chưa cấp đủ quyền',partial:'Một số việc cần kiểm tra',invalid:'Hãy chọn đủ ngày và giờ hợp lệ',
        unsupported:'Sự kiện không hỗ trợ đồng bộ',stale:'Dữ liệu vừa thay đổi. Hãy tải lại.',
        duplicate:'ID trùng hoặc đã liên kết',calendar:'Cần kiểm tra lịch FlowHub trên Google',
        push:'Chưa cập nhật được nhắc nền',limit:'Đã đạt giới hạn thử nghiệm',pending:'Đang chờ đồng bộ'};
    const el=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n;};
    function button(text,click) {
        const b=el('button',text);b.type='button';b.onclick=click;return b;
    }
    function preview(t) {
        let start=t.startDate,end=t.endDate;
        if(t.calendarAuto && !start && end?.length===10) start=end;
        if(!t.calendarBlock && start?.endsWith('T00:00') && end?.endsWith('T23:59')) {
            start=start.slice(0,10);end=end.slice(0,10);
        }
        if(!start || !end || start.length!==end.length || start>end || (start===end && start.length!==10)) return null;
        return {text:t.text,range:{start,end}};
    }
    const describe=p=>p.text+' · '+p.range.start.replace('T',' ')+' → '+p.range.end.replace('T',' ');
    const signature=t=>JSON.stringify([t.id,t.startDate,t.endDate,t.reminder?.datetime,t.reminder?.leadMinutes??5,
        t.reminder?.frequency,!!t.reminder?.enabled,!!t.completed,!!t.reminder?.completed,!!t.reminder?.dismissed]);
    let current;
    const needsLogin=s=>s.data.needsUpgrade || (s.data.sessionOnly && !s.access) || s.data.error==='reauth';
    function waitForGoogle(s,login,until=Date.now()+600000) {
        setTimeout(async()=>{
            const waiting=()=>current===s && s.login===login && !login.email && dialog.open;
            if(!waiting() || Date.now()>until) return;
            if(!s.busy && !document.hidden) {
                try {
                    const result=await call(s,'verify',login);
                    if(!waiting() || s.busy) return;
                    if(result.email) {
                        login.email=result.email;
                        s.popup?.close();
                        return show(s);
                    }
                } catch(e) {
                    if(e.message==='stale' && waiting() && !s.busy) {
                        s.login=null;
                        return show(s,messages.stale);
                    }
                }
            }
            if(waiting()) waitForGoogle(s,login,until);
        },2500);
    }
    async function call(s,action,fields={}) {
        const token=await s.user.getIdToken();
        if(current!==s) throw Error('stale');
        const response=await fetch(endpoint,{method:'POST',cache:'no-store',redirect:'error',
            headers:{Authorization:'Bearer '+token,...(s.access?{'X-Calendar-Session':s.access}:{}),'Content-Type':'application/json'},
            body:JSON.stringify({action,generation:s.data.generation,...fields}),signal:AbortSignal.timeout(145000)});
        const json=await response.json();
        if(!response.ok) throw Error(json.errorCode);
        return json;
    }
    function range(s,first,last) {
        const key=[s.data.generation,s.source,first,last].join('|');
        if(needsLogin(s) || s.range===key || s.data.paused || !s.data.connected || !s.data.generation || s.data.error==='reauth') return;
        s.range=key;s.period={first,last};
        s.overlay=[];
        const sources=s.source?['',s.source]:[''];
        Promise.all(sources.map(source=>call(s,'overlay',{source,first,last}))).then(results=>{
            if(current!==s || s.range!==key || !s.data.connected) return;
            s.overlay=results.flatMap(r=>r.events||[]);
            s.rangeError=false;
            if(s.todo.planner.ready) s.todo._render();
        }).catch(()=>{ if(current===s && s.range===key) s.rangeError=true; });
    }
    function apply(s,data) {
        if(s!==current) return;
        const changed=JSON.stringify([s.data.links,s.data.events])!==JSON.stringify([data.links,data.events]);
        if(data.paused || !data.connected || data.generation!==s.data.generation) {
            s.range=null;s.overlay=[];s.sources=null;s.source='';
        }
        if(!data.connected || !data.sessionOnly) s.access=null;
        s.data=data;s.updated=Date.now();
        if(data.pending && !data.error && !data.paused && (!data.sessionOnly || s.access)) schedule();
        if(s.period && data.connected) {
            s.range=null;
            range(s,s.period.first,s.period.last);
        }
        try {
            if(data.connected) localStorage.setItem(s.key,'1');
            else localStorage.removeItem(s.key);
        } catch {}
        if(changed && s.todo.planner.ready) {
            $('cal-detail')?.close();
            s.todo._render();
        }
        s.todo._scheduleNextTimer();
        s.todo._syncRemindersToWorker();
    }
    async function run(s,action,fields={},quiet=false) {
        if(s!==current || s.busy) return;
        s.busy=true;
        if(!quiet) show(s,'Đang xử lý…');
        let message='';
        try {
            const result=await call(s,action,fields);
            if(s!==current) return;
            if(action==='sources') s.sources=result.sources;
            else if(action==='connect' && result.interactive) {
                s.login={email:result.email,readOnly:fields.readOnly};
            }
            else if(action==='connect') {
                const target=new URL(result.url);
                if(target.origin!=='https://accounts.google.com') throw Error('provider');
                s.login={session:result.session,key:result.key};
                s.popup.location.replace(target.href);
                waitForGoogle(s,s.login);
            } else if(action==='verify') {
                if(result.email) {s.login.email=result.email;s.popup?.close();}
                else message='Hoàn tất cấp quyền ở cửa sổ Google rồi thử lại.';
            } else {
                s.login=null;
                apply(s,result);
                if(action==='status' && result.connected && !result.sessionOnly && !needsLogin(s) && !result.paused && !s.restored) {
                    s.restored=true;
                    schedule();
                }
                if(result.revokeFailed) message='Hãy thu hồi quyền thủ công trong tài khoản Google.';
            }
        } catch(e) {
            if(s!==current) return;
            message=messages[e.message]||'Chưa đồng bộ được. Kiểm tra kết nối và thử lại.';
            if(action==='connect') s.popup?.close();
            if(e.message==='reauth' || action==='connect') s.access=null;
            if(action==='confirm' || (action==='verify' && e.message==='stale')) s.login=null;
            if(action==='status' && s.data.connected) {
                s.updated=0;
                s.todo._scheduleNextTimer();
            }
        } finally {
            s.busy=false;
            if(current===s && s.again) {s.again=false;schedule();}
            if(current===s && dialog.open && !quiet) show(s,message);
        }
    }
    function show(s,message='') {
        if(!s || s!==current) return;
        const data=s.data;
        const row=(...nodes)=>{const r=el('div');r.append(...nodes);dialog.append(r);};
        dialog.replaceChildren();
        row(el('h2','Google Calendar'),button('Đóng',()=>dialog.close()));
        if(message) {
            const status=el('p',message);status.setAttribute('role','status');dialog.append(status);
        }
        if(!dialog.open) dialog.showModal();
        if(s.busy) return;
        const connectButton=(label,readOnly=false)=>button(label,async()=>{
            if(data.sessionOnly) {
                if(!s.user.providerData?.some(p=>p.providerId==='google.com'))
                    return show(s,'Để dùng kết nối theo phiên, cần tài khoản FlowHub đã liên kết đăng nhập Google.');
                const provider=new root.firebase.auth.GoogleAuthProvider();
                provider.setCustomParameters({prompt:'consent',login_hint:s.user.email});
                provider.addScope('https://www.googleapis.com/auth/calendar.app.created');
                if(readOnly) for(const suffix of ['calendar.calendarlist.readonly','calendar.events.readonly'])
                    provider.addScope('https://www.googleapis.com/auth/'+suffix);
                try {
                    const auth=await s.user.reauthenticateWithPopup(provider);
                    if(current!==s || !dialog.open) return;
                    if(!auth.credential?.accessToken) throw Error();
                    s.access=auth.credential.accessToken;
                    return run(s,'connect',{readOnly});
                } catch(e) {
                    return show(s,e.code==='auth/popup-blocked'?'Hãy cho phép cửa sổ bật lên.':
                        'Chưa cấp quyền lịch. Hãy chọn đúng tài khoản Google đang đăng nhập FlowHub.');
                }
            }
            s.popup=root.open('about:blank','_blank','popup,width=530,height=700');
            if(!s.popup) return show(s,'Cần cho phép cửa sổ bật lên để kết nối.');
            s.popup.opener=null;
            run(s,'connect',{readOnly});
        });
        if(data.sessionOnly) dialog.append(el('p','Đồng bộ khi mở FlowHub bằng cùng tài khoản Google. Khi phiên hết hạn hoặc tải lại trang, hãy kết nối lại. Google vẫn giữ các nhắc đã đồng bộ.'));
        if(data.needsUpgrade) dialog.append(el('p','Cấp quyền một lần bằng tài khoản bên dưới để tự đồng bộ sau khi tải lại trang. Các liên kết cũ được giữ nguyên.'));
        else if(data.sessionOnly===false && !data.error) dialog.append(el('p',data.connected?'Đã lưu kết nối Google. FlowHub tự gia hạn khi cần.':'FlowHub sẽ lưu quyền truy cập đã mã hóa để tự kết nối lại khi mở ứng dụng.'));
        const connect=connectButton(data.needsUpgrade?'Bật kết nối lâu dài':'Kết nối Google',!!data.readOnly);
        if(s.login) {
            dialog.append(el('p',s.login.email?'Dùng '+s.login.email+' cho lịch riêng FlowHub, giờ Việt Nam. Việc mới có lịch sẽ tự đồng bộ nếu bạn giữ dấu chọn.':'Hoàn tất đăng nhập ở cửa sổ Google.'));
            row(button('Hủy',()=>{s.login=null;s.access=null;show(s);}),s.login.email?
                button('Xác nhận kết nối',()=>run(s,'confirm',s.login)):button('Kiểm tra cấp quyền',()=>run(s,'verify',s.login)));
            return;
        }
        if(!data.connected) {
            dialog.append(el('p','Cho phép FlowHub tạo và quản lý lịch riêng FlowHub trên Google, theo giờ Việt Nam. Mặc định đồng bộ tên và thời gian của To-do mới có lịch. Bạn có thể bỏ chọn khi tạo. Việc cũ vẫn cần chọn thủ công. Mặc định dùng thông báo Google cho việc đã liên kết có giờ nhắc phù hợp.'));
            row(connect,button('Kiểm tra kết nối',()=>run(s,'status')));
            return;
        }
        if(needsLogin(s)) {
            row(el('strong',data.email),connect);
        } else if(data.paused) {
            row(el('strong',data.email),button('Tiếp tục đồng bộ',()=>run(s,'resume')));
            dialog.append(el('p','Đang tạm dừng. Lịch Google giữ các thông báo đã đặt. FlowHub có thể nhắc trùng.'));
        } else {
            row(el('strong',data.email),button('Tạm dừng',()=>{
                if(confirm('Tạm dừng cả hai chiều? Các thông báo đã đặt trên Google có thể trùng với FlowHub.')) run(s,'pause');
            }),button('Đồng bộ ngay',()=>run(s,'sync')));
            dialog.append(el('p','FlowHub · UTC+7 · '+(data.last?'Lần cuối '+new Date(data.last).toLocaleString('vi-VN'):'Chưa hoàn tất đồng bộ')));
            if(data.autoKey) {
                const auto=el('input');auto.type='checkbox';auto.checked=data.autoNew!==false;
                const label=el('label',' Tự đồng bộ To-do mới có lịch');
                label.prepend(auto);
                auto.onchange=()=>run(s,'preferences',{autoNew:auto.checked});
                row(label);
                dialog.append(el('p','Chỉ áp dụng khi tạo việc. Việc cũ, mẫu lặp và Freedom không tự xuất.'));
            }
            if(data.error) row(el('p',messages[data.error]||'Lỗi kết nối'),connect);
            if(s.rangeError) dialog.append(el('p','Chưa đọc được các lần lặp hoặc lịch chỉ xem. Hãy đồng bộ lại.'));
            if(!data.readOnly) {
                dialog.append(el('p','Tùy chọn xem lịch khác cần thêm quyền đọc danh sách lịch và sự kiện. Không nhập các sự kiện này vào To-do.'));
                row(connectButton('Cấp quyền xem lịch khác',true));
            } else if(!s.sources) row(button('Chọn lịch chỉ xem',()=>run(s,'sources')));
            else {
                const source=el('select');
                source.add(new Option('Chỉ lịch FlowHub',''));
                for(const option of s.sources) source.add(new Option(option.summary,option.id));
                source.value=s.source||'';
                source.onchange=()=>{
                    s.source=source.value;s.range=null;s.overlay=[];
                    s.todo._render();
                };
                row(el('strong','Chỉ xem trong phiên này'),source);
            }
            const select=el('select');
            for(const [key,name] of Object.entries(modes)) select.add(new Option(name,key));
            select.value=data.mode;
            select.setAttribute('aria-label','Nguồn thông báo');
            select.onchange=()=>run(s,'mode',{mode:select.value});
            row(el('strong','Nguồn thông báo'),select);
            dialog.append(el('p',data.mode==='both'?'Có thể nhận hai thông báo.':data.mode==='off'?
                'Tắt nhắc cho việc đã liên kết.':'Google nhắc trước và đúng giờ bắt đầu. Nhắc theo hạn khác giờ bắt đầu, nhắc lặp hoặc đã hoãn vẫn dùng FlowHub. Kiểm tra quyền thông báo trên thiết bị.'));
            dialog.append(el('h3','Việc đã liên kết · '+data.links.length));
            for(const l of data.links) {
                const t=s.todo.tasks.find(t=>t.id===l.taskId);
                const box=el('section');
                box.append(el('strong',t?.text||'Không tìm thấy việc'),el('p',l.status==='ok'?'Đã đồng bộ':messages[l.status]||'Cần kiểm tra'));
                if(l.status==='conflict') {
                    const {here,there,etag}=l.conflict;
                    for(const [choice,label,value] of [['local','FlowHub',here],['google','Google',there]]) {
                        box.append(el('p',describe(value)),button('Giữ '+label,()=>run(s,'resolve',{taskId:l.taskId,choice,here,etag})));
                    }
                }
                box.append(button('Gỡ liên kết',()=>{
                    if(confirm('Giữ cả việc và sự kiện trên Google? Các nhắc đã đặt trên Google có thể tiếp tục.')) run(s,'unlink',{taskId:l.taskId});
                }));
                dialog.append(box);
            }
            dialog.append(el('h3','Chọn việc để đưa lên Google'));
            const pick=el('select');pick.add(new Option('Chọn việc có đủ ngày bắt đầu và kết thúc',''));
            for(const t of s.todo.tasks) if(!t.completed && preview(t) && !data.links.some(l=>l.taskId===t.id))
                pick.add(new Option(t.text,t.id));
            const info=el('p'),send=button('Xuất việc',()=>run(s,'export',{taskId:pick.value,preview:s.preview}));
            send.disabled=true;
            pick.onchange=()=>{
                const task=s.todo.tasks.find(t=>t.id===pick.value);
                s.preview=task && preview(task);
                info.textContent=s.preview?describe(s.preview):'';
                send.disabled=!s.preview;
            };
            row(pick,send);dialog.append(info);
            dialog.append(el('h3','Sự kiện chưa liên kết · '+data.events.length));
            for(const e of data.events) {
                row(el('span',describe(e)),button('Tạo To-do',()=>{
                    if(confirm('Tạo việc liên kết? Nhắc Google hiện có của sự kiện này sẽ tắt cho đến khi bạn bật nhắc trong To-do.'))
                        run(s,'import',{eventId:e.id,etag:e.etag});
                }),button('Ghép với việc đã chọn',()=>{
                    if(!pick.value || !s.preview) return show(s,'Chọn việc có sẵn ở phía trên trước khi ghép.');
                    if(confirm('Thay tên, giờ và thông báo Google bằng thông tin việc này?\n'+describe(s.preview)+'\n→ '+describe(e)))
                        run(s,'link',{eventId:e.id,etag:e.etag,taskId:pick.value,preview:s.preview});
                }));
            }
        }
        const revoke=el('input');revoke.type='checkbox';
        const label=el('label',' Thu hồi quyền Google');label.prepend(revoke);
        row(data.sessionOnly?'':label,button('Ngắt kết nối',()=>{
            if(confirm('Giữ việc, lịch sử và sự kiện. FlowHub sẽ nhắc lại theo cài đặt cũ. Nhắc còn trên Google có thể trùng.')) run(s,'disconnect',{revoke:revoke.checked});
        }));
    }
    let timer;
    function schedule() {
        clearTimeout(timer);
        timer=setTimeout(refresh,800);
    }
    function options() {
        const a=current?.data;
        if(!a?.connected || !a.autoKey || a.paused) return null;
        return {key:a.autoKey,checked:a.autoNew!==false,needsLogin:needsLogin(current)};
    }
    function badge(t) {
        const data=current?.data;
        if(!t || !data?.connected) return '';
        const link=data.links.find(l=>l.taskId===t.id);
        if(link?.status==='ok') return 'Đã liên kết Google Calendar';
        if(link && link.status!=='pending') return messages[link.status]||'Cần kiểm tra Google Calendar';
        if(link || (t.calendarAuto && t.calendarAuto===data.autoKey && !data.excluded?.includes(t.id) && !t.completed))
            return needsLogin(current)?'Kết nối lại Google để đồng bộ':'Đang chờ Google Calendar';
        return '';
    }
    function refresh() {
        const s=current;
        if(s?.busy) {s.again=true;return;}
        if(s?.data.connected && !needsLogin(s) && !s.data.paused && !s.busy && !s.login && !s.data.error?.includes('reauth'))
            run(s,'auto',{},true);
    }
    open.onclick=()=>{if(current) {show(current);if(!current.busy && !current.login) run(current,'status');}};
    root.__calendar={
        account(user,todo) {
            dialog.close();dialog.replaceChildren();
            clearTimeout(timer);current=null;open.hidden=!user;
            if(!user) return;
            const s=current={user,todo,key:'flowhub_calendar_connected:'+user.uid,data:{}};
            if(location.hash==='#calendar') {
                history.replaceState(null,'',location.pathname+location.search);
                queueMicrotask(()=>{if(current===s) open.click();});
                return;
            }
            try { if(localStorage.getItem(s.key)) run(s,'status',{},true); } catch {}
        },
        changed() { if(current?.data.connected) schedule(); },
        options,badge,
        editor(task,creating) {
            const host=$('calendar-task-option');
            host.replaceChildren();host.hidden=true;
            const opt=options(),state=badge(task);
            if(state) {
                host.hidden=false;
                host.append(el('span',state));
            } else if(opt && !current.data.excluded?.includes(task.id) && !task.completed) {
                const check=el('input');check.type='checkbox';check.id='calendar-task-check';
                check.checked=creating && opt.checked;
                check.dataset.key=opt.key;
                const label=el('label',opt.needsLogin?' Đồng bộ khi kết nối lại Google':' Đồng bộ Google Calendar');
                label.prepend(check);
                host.hidden=false;host.append(label);
            }
        },
        mark(task) {
            const check=$('calendar-task-check');
            if(!check?.checked || check.dataset.key!==options()?.key || task.completed) return;
            if(preview(task) || (!task.startDate && task.endDate?.length===10)) task.calendarAuto=check.dataset.key;
        },
        muted(t) {
            const s=current;
            return !!(s?.data.connected && (s.data.mode==='off' || Date.now()-s.updated<180000) &&
                s.data.links.some(l=>l.mute===signature(t) || (s.data.mode==='off' && l.taskId===t.id && l.status!=='missing')));
        },
        events(first,last){
            if(!current?.data.connected || current.data.paused) return [];
            if(first && last) range(current,first,last);
            return [...current.data.events,...(current.overlay||[])];
        },
        show(){show(current);}
    };
    setInterval(()=>{if(!dialog.open && !document.hidden) refresh();},60000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
})(window);
