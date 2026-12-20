// Personal documents never contain Freedom titles, goal IDs or check-ins.
(function(root) {
    'use strict';
    const C=root.ActivityCore;
    const uid=()=>crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
    const validId=id=>typeof id==='string' && /^[a-zA-Z0-9_.-]{1,180}$/.test(id);
    const readMap = snap => new Map(snap.docs.map(doc=>[doc.id,doc.data()]));
    const latest = (link,day)=>link?.versions.findLast(v=>v.from<=day);
    const current = (link,day)=> {
        const v=latest(link,day);
        return v?.target ? v : null;
    };
    class Store {
        constructor(db,notify,changed) {
            this.db=db;
            this.notify=notify;
            this.changed=changed;
            this.stops=[];
            this.linkStops=[];
            this.reset();
        }
        reset() {
            this.stops.splice(0).forEach(f=>f());
            this.uid=null;
            this.user=null;
            this.ready=false;
            this.templates=new Map();
            this.entries=new Map();
            this.error=false;
            this.disconnect();
        }
        disconnect() {
            this.linkStops.splice(0).forEach(f=>f());
            this.workspace=null;
            this.freedom=null;
            this.links=new Map();
            this.credits=new Map();
            this.linksReady=false;
            this.linkError=false;
            this.pendingCredits=new Map();
        }
        setUser(id) {
            this.reset();
            if (!id) return;
            this.uid=id;
            const user=this.user=this.db.collection('users').doc(id);
            const loaded=new Set();
            const listen=(name,query)=>{
                this.stops.push(query.onSnapshot(snap=>{
                    if (user!==this.user) return;
                    this[name]=readMap(snap);
                    loaded.add(name);
                    this.ready=loaded.size===2;
                    this.changed();
                },()=>{
                    if (user!==this.user) return;
                    this.error=true;
                    this.changed();
                }));
            };
            listen('templates',user.collection('activityTemplates'));
            listen('entries',user.collection('activityEntries').where('day','>=',C.shift(C.dayKey(),-399)));
        }
        connect(freedom) {
            const workspace=this.uid && freedom?.uid===this.uid && freedom.loaded && freedom.plan ? freedom.workspace : null;
            if (workspace===this.workspace) return;
            this.disconnect();
            if (!workspace) return;
            this.freedom=freedom;
            this.workspace=workspace;
            const loaded=new Set();
            for (const [name,collection] of [['links','links'],['credits','contributions']]) {
                const query=workspace.collection(collection);
                this.linkStops.push(query.onSnapshot(snap=>{
                    if (this.workspace!==workspace) return;
                    this[name]=readMap(snap);
                    loaded.add(name);
                    this.linksReady=loaded.size===2 && !this.linkError;
                    this.changed();
                },()=>{
                    if (this.workspace!==workspace) return;
                    this.linkError=true;
                    this.linksReady=false;
                    this.links.clear();
                    this.credits.clear();
                    this.changed();
                }));
            }
        }
        goals() {
            if (!this.linksReady) return [];
            const plan=this.freedom.plan;
            return [
                ...plan.year.flatMap(([name,goals],g)=>goals.map((goal,i)=>['year_'+g+'-'+i,name+' · '+goal])),
                ...plan.months.map(([month,goal],i)=>['month_'+i,month+' · '+goal]),
                ...plan.daily.map(([task],i)=>['quest_'+i,'Nhiệm vụ có sẵn · '+task])
            ];
        }
        link(source,day=C.dayKey()) { return this.linksReady ? current(this.links.get(source),day) : null; }
        async bind(source,title,target,xp,from) {
            const workspace=this.workspace;
            const account=this.user;
            if (!workspace || !this.linksReady || !validId(source)) throw Error('Chưa thể kết nối Freedom.');
            const goal=this.goals().find(([k])=>k===target);
            if (target && !goal) throw Error('Không tìm thấy mục tiêu.');
            if (!Number.isInteger(xp) || xp<0 || xp>1000 || from<C.dayKey()) throw Error('Kiểm tra điểm và ngày áp dụng.');
            const ref=workspace.collection('links').doc(source);
            const before=this.links.get(source);
            const item={from,target,label:goal?.[1]||'',xp:target.startsWith('quest_')?0:xp,title,
                since:Date.now(),id:uid()};
            const db=this.freedom.session.db;
            await db.runTransaction(async tx=>{
                const old=(await tx.get(ref)).data();
                if (this.workspace!==workspace || this.user!==account) throw Error('Tài khoản đã thay đổi.');
                if (old?.rev!==before?.rev) throw Error('Liên kết đã thay đổi, hãy mở lại.');
                const versions=old?.versions||[];
                if (versions.at(-1)?.from>from) throw Error('Đã có lịch liên kết trong tương lai.');
                if (target.startsWith('quest_')) {
                    const slot=workspace.collection('questSlots').doc(target);
                    const taken=(await tx.get(slot)).data()?.source;
                    if (taken && taken!==source) {
                        const other=(await tx.get(workspace.collection('links').doc(taken))).data();
                        if (current(other,from)?.target===target || other?.versions.some(v=>v.from>from && v.target===target))
                            throw Error('Nhiệm vụ này đã có liên kết. Hãy ngắt liên kết cũ trước.');
                    }
                    tx.set(slot,{source});
                }
                tx.set(ref,{source,versions:[...versions,item],rev:(old?.rev||0)+1});
            });
        }
        async saveTemplate(template,rule) {
            const user=this.user;
            const id=template?.id||uid();
            if (!user) throw Error('Cần đăng nhập.');
            const ref=user.collection('activityTemplates').doc(id);
            const next={id,versions:[...(template?.versions||[]).filter(v=>v.from<rule.from),rule],rev:(template?.rev||0)+1};
            await this.db.runTransaction(async tx=>{
                const previous=(await tx.get(ref)).data();
                if (user!==this.user || previous?.rev!==template?.rev) throw Error('Dữ liệu đã thay đổi, hãy mở lại.');
                tx.set(ref,next);
            });
            return next;
        }
        async record(id,day,operation) {
            const user=this.user;
            if (!user || !validId(id) || day>C.dayKey()) throw Error('Ngày hoặc tài khoản không hợp lệ.');
            const change={id:uid(),...operation};
            const key=C.key(id,day);
            const entry=user.collection('activityEntries').doc(key);
            const template=user.collection('activityTemplates').doc(id);
            const result=await this.db.runTransaction(async tx=>{
                const t=(await tx.get(template)).data();
                const old=(await tx.get(entry)).data();
                if (this.user!==user) throw Error('Tài khoản đã thay đổi.');
                const rule=C.version(t,day);
                if (change.focus && (!C.scheduled(rule,day) || rule.kind!=='minutes')) return null;
                const next=C.applyChange(old,rule,id,day,change);
                if (next!==old) tx.set(entry,next);
                return {t,next};
            });
            if (result && this.user===user && change.type!=='note') {
                const s=C.state(result.t,new Map([[key,result.next]]),day);
                await this.credit('habit_'+id,day,s.done,s.rule.title,result.next.rev,change.at);
            }
        }
        retryCredits() {
            if (!this.linksReady || !navigator.onLine) return;
            for (const [key,args] of this.pendingCredits) {
                this.pendingCredits.delete(key);
                this.credit(...args);
            }
        }
        async credit(source,day,done,title,revision=0,at=Date.now()) {
            const workspace=this.workspace;
            if (workspace && !this.linksReady && !this.linkError) {
                this.pendingCredits.set(C.key(source,day),[source,day,done,title,revision,at]);
                return;
            }
            const link=this.link(source,day);
            if (!workspace || !this.linksReady || !link || link.since>at || !validId(source)) return;
            const isTask=source.startsWith('task_');
            const quest=link.target.startsWith('quest_');
            const index=quest ? Number(link.target.slice(6)) : -1;
            const key=isTask ? source : C.key(source,day);
            const ref=workspace.collection('contributions').doc(key);
            const db=this.freedom.session.db;
            const account=this.user;
            try {
                await db.runTransaction(async tx=>{
                    const linked=(await tx.get(workspace.collection('links').doc(source))).data();
                    if (current(linked,day)?.id!==link.id) return;
                    const previous=(await tx.get(ref)).data();
                    if (previous && (previous.linkId!==link.id || (isTask ? previous.at>at : previous.rev>=revision))) return;
                    if (!previous && !done) return;
                    const stamp=previous?.day || day;
                    const record={source,day:stamp,done,title:previous?.title||title,linkId:link.id,
                        label:link.label,xp:link.xp,target:link.target,rev:revision,at};
                    if (quest) {
                        if (this.freedom?.plannerMode()!=='write' || (isTask && stamp!==day)) return;
                        const dayRef=workspace.collection('days').doc(stamp);
                        const data=(await tx.get(dayRef)).data()||{};
                        if (index===1 && (data.rest??[0,6].includes(C.weekday(stamp)))) return;
                        const checked=!!data.done?.[index];
                        // Never clear an existing manual check-in we didn't set.
                        record.owned=done && (!checked || !!previous?.owned);
                        if (checked!==done && (done || previous?.owned))
                            tx.set(dayRef,{done:{[index]:done}},{merge:true});
                    }
                    if (workspace!==this.workspace || account!==this.user) throw Error('Đã đổi tài khoản.');
                    tx.set(ref,record);
                });
            } catch {
                if (workspace===this.workspace) {
                    const pendingKey=C.key(source,day);
                    if ((this.pendingCredits.get(pendingKey)?.[5]||0)<=at)
                        this.pendingCredits.set(pendingKey,[source,day,done,title,revision,at]);
                    this.notify('Đã lưu cá nhân. Đang chờ đồng bộ Freedom.');
                }
            }
        }
        async exportData(full=false) {
            const user=this.user;
            const workspace=this.workspace;
            if (!user || (workspace && !this.linksReady)) throw Error('Chờ liên kết đồng bộ xong rồi thử lại.');
            const sources=[user.collection('activityTemplates'),user.collection('activityEntries')];
            if (full) sources.push(user.collection('data').doc('todos'),user.collection('data').doc('focus_room'),
                user.collection('pomodoro_history'));
            if (workspace) {
                for (const name of ['links','contributions','questSlots']) sources.push(workspace.collection(name));
                if (full) sources.push(workspace,...['days','weeks','goals'].map(name=>workspace.collection(name)));
            }
            const collect=async()=>{
                const documents={};
                for (const source of sources) {
                    if (user!==this.user || workspace!==this.workspace) throw Error('Tài khoản đã thay đổi.');
                    const snapshot=await source.get({source:'server'});
                    if (snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) throw Error('Dữ liệu còn chờ đồng bộ.');
                    for (const doc of snapshot.docs||[snapshot]) {
                        if (doc.exists) documents[doc.ref.path]=doc.data();
                    }
                }
                return documents;
            };
            const documents=await collect();
            if (full && !root.TodoPlanner.same(documents,await collect()))
                throw Error('Dữ liệu vừa thay đổi. Vui lòng thử sao lưu lại.');
            if (user!==this.user || workspace!==this.workspace) return;
            const result={format:1,uid:this.uid,createdAt:new Date().toISOString(),includesFreedom:!!workspace,documents};
            const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
            const a=document.createElement('a');
            a.download=(full?'FlowHub-backup-':'FlowHub-activities-')+C.dayKey()+'.json';
            a.href=url;
            a.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
        }
    }
    root.ActivityStore=Store;
})(globalThis);
