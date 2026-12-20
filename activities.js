(function(root) {
    'use strict';
    const C=root.ActivityCore;
    const $=id=>document.getElementById(id);
    const kinds={check:'Thói quen',repeat:'Việc lặp lại',minutes:'Phút tập trung',amount:'Số lượng',avoid:'Cần tránh'};
    const schedules={daily:'Hằng ngày',weekly:'Hằng tuần · cùng thứ',monthly:'Hằng tháng · cùng ngày',days:'Chọn thứ',interval:'Cách N ngày',week:'X ngày mỗi tuần',month:'X ngày mỗi tháng'};
    const format=day=>day.split('-').reverse().join('/');
    const pct=n=>n==null?'—':n+'%';
    function node(tag,cls,...children) {
        const e=document.createElement(tag);
        if(cls) e.className=cls;
        e.append(...children);
        return e;
    }
    const box=(...children)=>node('div','act-stack',...children);
    const row=(...children)=>node('div','act-line',...children);
    const muted=text=>node('span','act-muted',text);
    const label=(name,input)=>node('label','act-field',name,input);
    const option=(name,value)=>new Option(name,value);
    function input(type,value,min,max) {
        const e=node('input');
        e.type=type;
        e.value=value;
        if(min!=null) e.min=min;
        if(max!=null) e.max=max;
        return e;
    }
    function select(values,value) {
        const e=node('select');
        for(const [id,name] of Object.entries(values)) e.add(option(name,id));
        e.value=value;
        return e;
    }
    function button(title,fn,style='') {
        const b=node('button','act-btn '+style,title);
        b.type='button';
        b.onclick=fn;
        return b;
    }
    function summary(items) {
        return node('div','act-metrics',...items.map(([name,value])=>box(node('strong','',String(value)),muted(name))));
    }
    function grid(end,getDay,description) {
        const cells=node('div','act-grid');
        cells.setAttribute('aria-label',description);
        for(let i=83;i>=0;i--) {
            const d=C.shift(end,-i);
            const ratio=getDay(d);
            const cell=node('span');
            cell.title=format(d)+' · '+(ratio==null?'Không có lịch':Math.round(ratio*100)+'%');
            cell.dataset.level=ratio==null?'none':ratio>=1?'full':ratio>0?'some':'empty';
            cells.append(cell);
        }
        return box(muted(description+' · 84 ngày đến '+format(end)),cells);
    }
    class Activities {
        constructor(db,todo,freedom,notify) {
            this.todo=todo;
            this.freedom=freedom;
            this.notify=notify;
            this.store=new root.ActivityStore(db,notify,()=>this.refresh());
            this.dialog=$('activities-dialog');
            this.focus=$('activity-focus');
            this.manage=$('activity-open');
            this.manage.onclick=()=>this.library();
            this.manage.hidden=false;
            this.focus.onchange=()=>this.focusHint();
            this.pick=$('activity-kind');
            this.pick.onchange=()=>todo._render();
            this.destination=$('activity-goal');
            this.destination.onchange=()=>todo._render();
            $('activity-new').onclick=()=>{
                const title=$('modal-task-title-input').value;
                todo.closeDateModal();
                this.edit(null,title);
            };
            $('activity-bind').onclick=()=>{
                const task=todo.tasks.find(t=>t.id===todo.editingDateTaskId);
                if (task) this.bind('task_'+task.id,task.text);
            };
            this.watch=setInterval(()=>this.checkTime(),30000);
        }
        account(user) {
            this.dialog.close();
            this.dialog.replaceChildren();
            this.pick.value='all';
            this.destination.replaceChildren();
            this.destination.hidden=true;
            this.focus.replaceChildren(option('Tập trung tự do',''));
            this.focusHint();
            this.store.setUser(user?.uid);
            this.freedomChanged();
        }
        freedomChanged() {
            const previous=this.store.workspace;
            this.store.connect(this.freedom);
            if(previous && this.store.workspace!==previous) {
                this.dialog.close();
                this.dialog.replaceChildren();
            }
            this.filters();
            this.editorButtons();
            if(previous!==this.store.workspace && this.todo.planner.ready) this.todo._render();
        }
        refresh() {
            this.filters();
            this.focusOptions();
            this.editorButtons();
            this.todo._render();
            if (this.freedom?.loaded && this.freedom.uid===this.store.uid) this.freedom.render();
            if (this.dialog.open && this.redraw && !this.dialog.querySelector('input:focus,select:focus,textarea:focus')) this.redraw();
        }
        filters() {
            const s=this.store;
            const value=this.destination.value;
            this.destination.replaceChildren(option('Mọi mục tiêu',''));
            if(s.linksReady) {
                const active=new Set([...s.links.keys()].map(k=>s.link(k)?.target));
                for(const [id,title] of s.goals()) if(active.has(id)) this.destination.add(option(title,id));
            }
            this.destination.value=value;
            if(this.destination.selectedIndex<0) this.destination.selectedIndex=0;
            this.destination.hidden=this.destination.options.length<=1 || this.todo.planner.view!=='list';
        }
        editorButtons() {
            const id=this.todo.editingDateTaskId;
            $('activity-new').hidden=!this.todo.newTask;
            const task=this.todo.tasks.find(t=>t.id===id);
            $('activity-bind').hidden=!task || !this.store.linksReady || this.todo.tasks.filter(t=>t.id===id).length!==1;
            $('activity-bind').textContent=this.store.link('task_'+id)?.label||'Liên kết mục tiêu Freedom';
            $('activity-task-focus').hidden=!task || task.completed;
            $('activity-task-focus').onclick=()=>{
                this.todo.closeDateModal();
                this.begin('task_'+id);
            };
        }
        async run(fn,then) {
            const user=this.store.user;
            const dialog=this.dialog;
            if(dialog.hasAttribute('aria-busy')) return;
            dialog.setAttribute('aria-busy','true');
            try {
                await fn();
                if(user===this.store.user && dialog.open) then?.();
            } catch(error) {
                if(user!==this.store.user) return;
                const message=error.code?'Chưa lưu được. Kiểm tra kết nối hoặc quyền truy cập.':error.message;
                if(dialog.open) this.warning.textContent=message;
                else this.notify(message);
            } finally {
                dialog.removeAttribute('aria-busy');
            }
        }
        show(title,body,redraw=null) {
            this.redraw=redraw;
            this.warning=node('div','act-error');
            this.warning.setAttribute('role','alert');
            const close=button('×',()=>this.dialog.close(),'act-close');
            close.setAttribute('aria-label','Đóng');
            this.dialog.replaceChildren(node('header','act-header',node('h2','',title),close),this.warning,body);
            if(!this.dialog.open) this.dialog.showModal();
            this.dialog.scrollTop=0;
        }
        library(archived=false) {
            const s=this.store;
            const list=box();
            const day=C.dayKey();
            for(const t of s.templates.values()) {
                const rule=C.version(t,day)||t.versions[0];
                if(!!rule.archived!==archived) continue;
                const state=C.state(t,s.entries,day);
                const status=state.rest?'Ngày nghỉ':state.failed?'Đã tái phạm':state.done?'Đã xong':
                    state.due?state.amount+'/'+rule.target+' '+rule.unit:'Ngoài lịch';
                const item=button('',()=>this.detail(t.id,day),'act-tile');
                item.append(box(node('strong','',rule.title),muted(kinds[rule.kind]+' · '+schedules[rule.schedule])),muted(status));
                list.append(item);
            }
            if(!list.childElementCount) list.append(muted(s.error?'Không tải được dữ liệu.':!s.ready?'Đang tải…':
                archived?'Chưa có mục lưu trữ.':'Tạo thói quen đầu tiên để theo dõi trong Hôm nay.'));
            const create=button('＋ Tạo mới',()=>this.edit(null),'act-primary');
            create.disabled=!s.ready;
            this.show(archived?'Đã lưu trữ':'Thói quen & việc lặp',box(
                row(create,button(archived?'Đang theo dõi':'Đã lưu trữ',()=>this.library(!archived)),button('Tổng kết tuần',()=>this.review())),
                list,button('Xuất dữ liệu thói quen',()=>this.run(()=>s.exportData())),
                button(s.workspace?'Sao lưu To-do, Focus và Freedom':'Sao lưu To-do và Focus',()=>this.run(()=>s.exportData(true))),
                muted('Tệp JSON lưu trên máy, gồm cả lịch sử cá nhân. Giữ tệp ở nơi riêng tư.')),()=>this.library(archived));
        }
        edit(template,name='',preset={}) {
            const now=C.dayKey();
            const prev=template?.versions.at(-1);
            const title=input('text',prev?.title||name);
            title.maxLength=160;
            title.required=true;
            title.placeholder='Ví dụ: Đọc sách';
            const kind=select(kinds,prev?.kind||preset.kind||'check');
            const schedule=select(schedules,prev?.schedule||preset.schedule||'daily');
            const every=input('number',prev?.every||2,1,365);
            const count=label('Số ngày',every);
            const goal=input('number',prev?.target||1,.001,1000000);
            goal.step='0.001';
            const unit=input('text',prev?.kind==='amount'?prev.unit:'trang');
            unit.maxLength=24;
            const unitLabel=label('Đơn vị',unit);
            const target=row(label('Mục tiêu mỗi ngày',goal),unitLabel);
            const week=row();
            const checks=[1,2,3,4,5,6,0].map(d=>{
                const check=input('checkbox','');
                check.checked=prev?.days?.includes(d)??(d!==0 && d!==6);
                week.append(node('label','',check,d?' T'+(d+1):' CN'));
                return [d,check];
            });
            const earliest=prev ? C.nextPeriod(C.version(template,now)||prev,now):now;
            const start=input('date',prev?.from>now?prev.from:preset.from||earliest,earliest);
            start.required=true;
            const reminder=input('time',prev?.reminder||preset.reminder||'');
            const until=input('date',prev?.until||'');
            const time=input('time',prev?.time||preset.time||'');
            const finish=input('time',prev?.finish||preset.finish||'');
            const desc=node('textarea');
            desc.value=prev?.description||preset.description||'';
            const repeatFields=box(row(label('Từ giờ',time),label('Đến giờ',finish)),
                label('Lặp đến ngày (để trống nếu không giới hạn)',until),label('Mô tả',desc));
            const hint=muted('');
            const originalStart=start.value;
            const anchor=()=>prev && start.value===originalStart && prev.schedule===schedule.value && ['weekly','monthly'].includes(schedule.value) ?
                prev.anchor || prev.from : start.value;
            const update=()=>{
                repeatFields.hidden=kind.value!=='repeat';
                until.min=start.value;
                const base=anchor();
                hint.textContent=!base?'':schedule.value==='weekly'?
                    'Mỗi '+['Chủ nhật','thứ Hai','thứ Ba','thứ Tư','thứ Năm','thứ Sáu','thứ Bảy'][C.weekday(base)]:
                    schedule.value==='monthly'?'Ngày '+Number(base.slice(8))+' mỗi tháng. Tháng ngắn dùng ngày cuối tháng.':'';
                target.hidden=!['amount','minutes'].includes(kind.value);
                unitLabel.hidden=kind.value!=='amount';
                week.hidden=schedule.value!=='days';
                count.hidden=!['interval','week','month'].includes(schedule.value);
                every.max=schedule.value==='week'?7:schedule.value==='month'?28:365;
                count.firstChild.textContent=schedule.value==='interval'?'Cách bao nhiêu ngày':'Số ngày mỗi kỳ';
                if(kind.value==='minutes' && goal.value==='1') goal.value='25';
            };
            start.onchange=kind.onchange=schedule.onchange=update;
            update();
            const save=button('Lưu',()=>{
                if(!title.reportValidity() || !start.reportValidity() || (!count.hidden&&!every.reportValidity()) ||
                    (!target.hidden&&!goal.reportValidity())) return;
                const days=checks.filter(([,c])=>c.checked).map(([d])=>d);
                const rule={from:start.value,anchor:anchor(),title:title.value.trim(),kind:kind.value,schedule:schedule.value,
                    days,every:count.hidden?1:Number(every.value),target:target.hidden?1:Number(goal.value),
                    unit:kind.value==='minutes'?'phút':kind.value==='amount'?unit.value.trim():'lần',reminder:reminder.value,archived:false};
                if(rule.kind==='repeat') {
                    if(!until.reportValidity()) return;
                    if(finish.value && (!time.value || finish.value<=time.value)) {
                        this.warning.textContent='Chọn giờ bắt đầu và giờ kết thúc muộn hơn.';return;
                    }
                    Object.assign(rule,{until:until.value,time:time.value,finish:finish.value,
                        description:desc.value,topicId:prev?.topicId||preset.topicId||''});
                }
                if(!rule.title || !rule.unit || !rule.every || !rule.target || (!week.hidden&&!days.length)) {
                    this.warning.textContent='Nhập đủ tên, chỉ tiêu và lịch thực hiện.';return;
                }
                let saved;
                this.run(async()=>{saved=await this.store.saveTemplate(template,rule);},()=>{
                    this.store.templates.set(saved.id,saved);
                    this.detail(saved.id,now);
                });
            },'act-primary');
            this.show(prev?'Chỉnh sửa lịch':'Tạo thói quen hoặc việc lặp',box(label('Tên',title),row(label('Loại',kind),label('Tần suất',schedule)),
                target,week,count,row(label(prev?'Áp dụng từ kỳ sau':'Bắt đầu',start),label('Nhắc khi mở ứng dụng',reminder)),hint,repeatFields,
                muted('Giờ Việt Nam · Lịch đã qua được giữ nguyên.'),row(button('Quay lại',()=>this.library()),save)));
            title.focus();
        }
        bind(source,title) {
            const s=this.store;
            if(!s.linksReady) return;
            const old=s.links.get(source)?.versions.at(-1);
            const from=input('date',old?.from>C.dayKey()?old.from:C.dayKey(),C.dayKey());
            const goal=select({'':'Không liên kết',...Object.fromEntries(s.goals())},old?.target||'');
            const points=input('number',old?.xp||0,0,1000);
            const preview=muted('');
            const update=()=>{
                points.disabled=!goal.value||goal.value.startsWith('quest_');
                preview.textContent=!goal.value?'Ngắt liên kết từ ngày đã chọn. Dữ liệu đã ghi vẫn được giữ.':
                    goal.value.startsWith('quest_')?'Đánh dấu nhiệm vụ gốc khi hoàn thành. Không cộng XP lần hai.':
                    'Thêm vào '+goal.selectedOptions[0].text+' · +'+points.value+' XP khi hoàn thành từ '+format(from.value)+'.';
            };
            goal.onchange=points.oninput=from.onchange=update;
            update();
            this.show('Liên kết Freedom',box(node('strong','',title),muted('Chỉ tính các lần hoàn thành sau khi liên kết.'),
                label('Mục tiêu hoặc nhiệm vụ',goal),
                row(label('Áp dụng từ',from),label('XP bổ sung',points)),preview,
                button('Lưu liên kết',()=>{
                    if(!from.value || !from.reportValidity() || !points.reportValidity()) return;
                    this.run(()=>s.bind(source,title,goal.value,points.disabled?0:Number(points.value),from.value),()=>this.dialog.close());
                },'act-primary')));
        }
        detail(id,day) {
            const s=this.store, t=s.templates.get(id);
            if(!t) return this.library();
            const now=C.dayKey(),state=C.state(t,s.entries,day);
            const rule=state.rule||t.versions[0];
            const summaryStats=C.stats(t,s.entries,now,[C.shift(now,-399),t.versions[0].from].sort().at(-1));
            const date=input('date',day,C.shift(now,-399),now);
            date.onchange=()=>{ if(date.value && date.checkValidity()) this.detail(id,date.value); };
            const reload=()=>this.detail(id,day);
            const action=change=>this.run(()=>s.record(id,day,{...change,rev:state.entry?.rev||0}),reload);
            const body=box(row(button('‹ Tất cả',()=>this.library()),date),muted(kinds[rule.kind]+' · '+schedules[rule.schedule]+' · '+rule.target+' '+rule.unit),
                summary([['Chuỗi',summaryStats.streak],['Kỷ lục',summaryStats.best],['Hoàn thành',pct(summaryStats.rate)],['Sức bền',pct(summaryStats.strength)]]));
            if(t.versions[0].from<C.shift(now,-399)) body.append(muted('Thống kê trong 400 ngày gần nhất.'));
            const future=t.versions.at(-1);
            if(future.from>now) body.append(muted('Từ '+format(future.from)+' · '+(future.archived?'Lưu trữ':future.title+' · '+schedules[future.schedule])));
            if(rule.description) body.append(muted(rule.description));
            if(rule.until) body.append(muted('Đến hết '+format(rule.until)));
            if(C.scheduled(state.rule,day)) {
                const progress=node('progress');
                progress.max=1;progress.value=state.ratio;
                const period=C.quota(t,s.entries,day);
                body.append(row(node('strong','',state.rest?'Ngày nghỉ':state.failed?'Đã tái phạm':
                    state.amount+' / '+state.goal+' '+rule.unit),muted(period?period.count+'/'+period.goal+' ngày trong kỳ':'')),progress);
                const actions=row();
                if(!state.rest) {
                    if(['amount','minutes'].includes(rule.kind)) {
                        const delta=input('number',1,.001,1000000);
                        delta.step='0.001';
                        delta.setAttribute('aria-label','Số lượng thêm');
                        actions.append(delta,button('＋ Ghi nhận',()=>{if(delta.reportValidity()) action({type:'add',amount:Number(delta.value)});},'act-primary'));
                        if(rule.kind==='minutes' && day===now) actions.append(button('Tập trung',()=>this.begin('habit_'+id)));
                    }
                    actions.append(button(state.done?'Mở lại':rule.kind==='avoid'?'Đã giữ mục tiêu':'Hoàn thành',()=>action({type:'check',checked:!state.done})));
                    if(rule.kind==='avoid') actions.append(button(state.failed?'Hủy tái phạm':'Đã tái phạm',()=>action({type:'fail',checked:!state.failed})));
                }
                actions.append(button(state.rest?'Bỏ nghỉ':'Nghỉ ngày này',()=>action({type:'rest',checked:!state.rest})));
                body.append(actions);
                for (const c of state.entry?.changes||[]) if (!c.voided) {
                    body.append(row(muted((c.focus?'Focus Room':'Thủ công')+' · +'+c.amount+' '+rule.unit),
                        button('Hoàn tác',()=>action({type:'undo',source:c.id}))));
                }
                const note=input('text',state.entry?.note||'');
                note.placeholder='Ghi chú ngày này';
                note.maxLength=500;
                note.setAttribute('aria-label','Ghi chú ngày này');
                body.append(row(note,button('Lưu ghi chú',()=>action({type:'note',text:note.value}))));
            } else body.append(muted('Không có lịch trong ngày này.'));
            body.append(grid(day,d=>{const v=C.state(t,s.entries,d);return v.due?v.ratio:null;},'Lịch sử'));
            const tools=row(button('Sửa lịch',()=>this.edit(t)));
            if(s.linksReady) tools.append(button(s.link('habit_'+id)?.label||'Liên kết Freedom',()=>this.bind('habit_'+id,rule.title)));
            tools.append(button(future.archived?'Theo dõi lại':'Lưu trữ',()=>{
                const from=C.shift(now,1);
                if(!confirm((future.archived?'Theo dõi lại':'Lưu trữ')+' từ '+format(from)+'? Lịch cũ vẫn được giữ.')) return;
                this.run(()=>s.saveTemplate(t,{...future,from,archived:!future.archived}),()=>this.library());
            }));
            body.append(tools);
            this.show(rule.title,body,reload);
        }
        review(linked=false) {
            const s=this.store,day=C.dayKey(),first=C.shift(day,-6);
            const templates=[...s.templates.values()].filter(t=>!linked||s.link('habit_'+t.id));
            let good=0,logged=0;
            const lines=[];
            for(let n=0;n<7;n++){
                const perfect=C.perfect(templates,s.entries,C.shift(first,n));
                if(perfect!=null) logged++;
                if(perfect) good++;
            }
            const body=box(summary([['Ngày hoàn hảo',good+'/'+logged],['Đang theo dõi',templates.filter(t=>!C.version(t,day)?.archived).length]]));
            for (const t of templates) {
                const rule=C.version(t,day);
                if(!rule) continue;
                const stats=C.stats(t,s.entries,day,linked?[first,s.link('habit_'+t.id).from].sort().at(-1):first);
                if(!stats.total) continue;
                const line=rule.title+' · '+stats.count+'/'+stats.total+(C.flexible(rule)?' kỳ':' ngày');
                lines.push(line);
                body.append(button(line,()=>this.detail(t.id,day),'act-tile'));
            }
            if(!lines.length) body.append(muted('Chưa có lịch trong 7 ngày qua.'));
            const text=['Tổng kết '+format(first)+' – '+format(day),'Ngày hoàn hảo '+good+'/'+logged,...lines].join('\n');
            body.append(muted('Chỉ đưa tên và tiến độ trên vào bản nháp. Bạn kiểm tra trước khi gửi.'),button('Nhờ trợ lý nhận xét',()=>{
                const a=root.__assistantApp;
                if(!a || !a.user || a.user.uid!==s.uid) return;
                if(a.ui.prompt.value.trim() && !confirm('Thay thế nội dung đang soạn trong trợ lý?')) return;
                this.dialog.close();
                a.open();a.show('chat');a.clearAttachment();
                a.ui.prompt.value=('Phân tích tuần qua và đề xuất một điều chỉnh khả thi.\n'+text).slice(0,2000);
                a.ui.prompt.dispatchEvent(new Event('input'));
                a.ui.prompt.focus();
            },'act-primary'));
            this.show('7 ngày gần nhất',body);
        }
        rows(view,freedom) {
            const s=this.store,day=C.dayKey(),list=[];
            if(!s.ready) return list;
            for(const t of s.templates.values()) {
                const v=C.state(t,s.entries,day);
                const rule=v.rule||t.versions[0];
                if(rule.archived || (view==='today'&&!C.activeOn(t,s.entries,day))) continue;
                if(view==='list' && !['all',rule.kind].includes(this.pick.value)) continue;
                const link=s.link('habit_'+t.id);
                if(view==='list' && this.destination.value && link?.target!==this.destination.value) continue;
                const quest=freedom?.tasks.find(q=>link?.target==='quest_'+q.index);
                list.push({activity:t,rule,state:v,text:rule.title,completed:v.done,endDate:v.due?day:'',link,linkedQuest:quest});
            }
            return list;
        }
        activityRow(t) {
            const {rule,state,activity,link}=t,day=C.dayKey();
            const tick=button(state.done?'✓':'',async()=>{
                if(!state.due) return;
                if(!state.done && ['amount','minutes','avoid'].includes(rule.kind)) return this.detail(activity.id,day);
                tick.disabled=true;
                try { await this.store.record(activity.id,day,{type:'check',checked:!state.done,rev:state.entry?.rev||0}); }
                catch(e) { this.notify(e.code?'Không lưu được tiến độ.':e.message); }
                finally { tick.disabled=false; }
            },'act-check');
            tick.disabled=!state.due;
            tick.setAttribute('aria-label',(state.done?'Mở lại ':'Ghi nhận ')+t.text);
            tick.setAttribute('aria-pressed',String(state.done));
            const status=state.failed?'Đã tái phạm':state.rest?'Nghỉ':state.due?state.amount+'/'+state.goal+' '+rule.unit:'Ngoài lịch';
            const name=button('',()=>this.detail(activity.id,day),'act-title');
            name.append(node('strong','',t.text),muted([rule.kind==='repeat'?schedules[rule.schedule]:kinds[rule.kind],rule.time,status,link?.label].filter(Boolean).join(' · ')));
            const item=node('div','act-entry',tick,name);
            if(rule.kind==='minutes' && state.due && !state.done) item.append(button('Tập trung',()=>this.begin('habit_'+activity.id)));
            return item;
        }
        focusOptions() {
            const s=this.store,day=C.dayKey();
            const selected=this.focus.value;
            this.focus.replaceChildren(option('Tập trung tự do',''));
            for (const t of s.templates.values()) {
                const v=C.state(t,s.entries,day);
                if (v.due && v.rule.kind==='minutes' && !v.done && C.activeOn(t,s.entries,day))
                    this.focus.add(option(v.rule.title+' · còn '+Math.max(0,v.goal-v.amount)+' phút','habit_'+t.id));
            }
            for (const t of this.todo.tasks) if (!t.completed && t.id) this.focus.add(option(t.text,'task_'+t.id));
            this.focus.value=selected;
            if(this.focus.selectedIndex<0) this.focus.selectedIndex=0;
            this.focus.hidden=this.focus.options.length<=1;
            this.focusHint();
        }
        focusHint() {
            const hint=$('activity-focus-hint');
            hint.hidden=!this.focus.value;
            hint.textContent=this.focus.value.startsWith('habit_')?'Cộng phút vào ngày kết thúc theo giờ Việt Nam.':'Ghi thời gian vào lịch sử, không tự đóng công việc.';
        }
        begin(source) {
            if(root.__pomodoroApp?.state.session) return this.notify('Đang có phiên tập trung.');
            this.focusOptions();
            this.focus.value=source;
            if(!this.focus.value) return;
            this.dialog.close();
            $('tab-pomodoro').click();$('garden-subnav-focus').click();
            this.focusHint();
            $('room-duration').focus();
        }
        focusTarget(uid) {
            if (!this.focus.value || uid!==this.store.uid) return null;
            const source=this.focus.value;
            const title=source.startsWith('habit_') ? C.version(this.store.templates.get(source.slice(6)),C.dayKey())?.title :
                this.todo.tasks.find(t=>'task_'+t.id===source)?.text;
            return title ? {source,title} : null;
        }
        async finishFocus(uid,session) {
            if(!session.activity?.source.startsWith('habit_')) return;
            if(uid!==this.store.uid) throw Error('Tài khoản đã thay đổi.');
            await this.store.record(session.activity.source.slice(6),C.dayKey(session.endsAt),
                {type:'add',amount:session.minutes,id:'focus-'+session.id,focus:true,at:session.endsAt});
        }
        checkTime() {
            const day=C.dayKey(),s=this.store;
            if(!s.ready) return;
            s.retryCredits();
            if (day!==this.lastDay) {
                this.lastDay=day;
                this.refresh();
            }
            const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}).format(new Date());
            for(const t of s.templates.values()) {
                const v=C.state(t,s.entries,day);
                if(!v.done && v.rule?.reminder===time && C.activeOn(t,s.entries,day)) {
                    const key='flowhub_nudge_'+s.uid+'_'+t.id;
                    try {
                        if(localStorage.getItem(key)===day) continue;
                        localStorage.setItem(key,day);
                    } catch { continue; }
                    this.notify('Đến giờ · '+v.rule.title);
                }
            }
        }
        tasksLoaded() {
            this.focusOptions();
        }
        tasksSaved(items,changed) {
            const now=C.dayKey();
            for(const t of items) {
                if(changed.has(t.id)) {
                    this.store.credit('task_'+t.id,now,!!t.completed,t.text);
                }
            }
            this.focusOptions();
        }
        dashboard(day,host) {
            const s=this.store;
            if(!s.linksReady || !s.ready) {
                if(s.linkError) host.append(muted('Chưa có quyền tải liên kết. Kế hoạch gốc vẫn hoạt động.'));
                return;
            }
            const templates=[...s.templates.values()].filter(t=>s.link('habit_'+t.id,day));
            const linked=[...s.links.keys()].filter(k=>s.link(k,day));
            const credits=[...s.credits.values()].filter(c=>c.day===day && !c.target.startsWith('quest_'));
            if(!linked.length&&!credits.length) return;
            const earned=credits.reduce((n,c)=>n+(c.done?c.xp:0),0);
            let available=0;
            const list=box();
            for(const source of linked) {
                const link=s.link(source,day);
                const t=s.templates.get(source.slice(6));
                const task=this.todo.tasks.find(item=>'task_'+item.id===source);
                const credit=s.credits.get(t?C.key(source,day):source);
                if(link.target.startsWith('quest_')) {
                    if(t) {
                        const progress=C.state(t,s.entries,day);
                        if(progress.due) list.append(button(progress.rule.title+' · '+progress.amount+'/'+progress.goal+' '+progress.rule.unit,
                            ()=>this.detail(t.id,day),'act-tile'));
                    } else if(!task) {
                        list.append(button(link.title+' · Nguồn đã xóa',()=>this.bind(source,link.title)));
                    }
                    continue;
                }
                if(t && !C.activeOn(t,s.entries,day) && !credit) continue;
                if(!t && credit && credit.day!==day) continue;
                if(!t && !credit && day!==C.dayKey()) continue;
                const done=!!credit?.done;
                const title=credit?.title||C.version(t,day)?.title||task?.text||link.title;
                available+=credit?.xp??link.xp;
                const stats=t?C.stats(t,s.entries,day,[link.from,C.shift(day,-399)].sort().at(-1)):null;
                const line=button('',()=>{
                    if(t) this.detail(t.id,day);
                    else if(task) { $('tab-todo').click();this.todo.openDateModal(task.id); }
                    else this.bind(source,title);
                },'act-tile');
                line.append(box(node('strong','',(done?'✓ ':'')+title),muted(link.label+(t||task?'':' · Nguồn đã xóa'))),
                    muted(stats?'Chuỗi '+stats.streak+' · '+pct(stats.strength):'+'+link.xp+' XP'));
                list.append(line);
            }
            for(const c of credits) if(!linked.includes(c.source)) {
                available+=c.xp;
                list.append(muted((c.done?'✓ ':'')+c.title+' · '+c.label));
            }
            const panel=node('section','act-dashboard act-stack',row(node('h3','','Mục tiêu liên kết'),
                node('strong','',earned+'/'+available+' XP bổ sung')),list);
            if(templates.length) {
                const result=d=>{
                    const due=templates.filter(t=>s.link('habit_'+t.id,d) && C.activeOn(t,s.entries,d));
                    return due.length?due.filter(t=>s.credits.get(C.key('habit_'+t.id,d))?.done).length/due.length:null;
                };
                let perfect=0;
                for(let i=0;i<84;i++) if(result(C.shift(day,-i))===1) perfect++;
                panel.append(grid(day,result,'Thói quen · '+perfect+' ngày hoàn hảo'),button('Tổng kết tuần',()=>this.review(true)));
            }
            host.append(panel);
        }
    }
    root.FlowActivities=Activities;
})(globalThis);
