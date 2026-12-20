// Only the current user's ID token is accepted. Never cache it in D1.
// Preserve every untouched Firestore Value verbatim, including int64 and references.
import sync from '../_calendar/sync.js';
const {check}=sync;
const scalar=v=>v?.stringValue??v?.booleanValue??(v?.integerValue!=null?Number(v.integerValue):v?.doubleValue);
const value=v=>typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:
    typeof v==='number'?{integerValue:String(v)}:{nullValue:null};
const take=(fields,names)=>Object.fromEntries(names.map(k=>[k,scalar(fields?.[k])]));
export function readTask(raw) {
    const f=raw.mapValue?.fields;
    const t=take(f,['id','text','calendarAuto','completed','calendarBlock','startDate','endDate']);
    const reminder=f?.reminder?.mapValue?.fields;
    if(reminder) t.reminder=take(reminder,['enabled','completed','dismissed','stage','frequency','leadMinutes','datetime']);
    return t;
}
export function writeTask(original,t) {
    if(!original) return {mapValue:{fields:{...Object.fromEntries(Object.entries(t).filter(([k])=>k!=='subtasks').map(([k,v])=>[k,value(v)])),subtasks:{arrayValue:{values:[]}}}}};
    const f=original.mapValue.fields;
    const fields={...f};
    for(const key of ['text','startDate','endDate']) if(scalar(f[key])!==t[key]) fields[key]=value(t[key]);
    if(t.reminder && t.reminder.datetime!==scalar(f.reminder?.mapValue?.fields?.datetime)) {
        fields.reminder={mapValue:{fields:{...f.reminder.mapValue.fields,datetime:value(t.reminder.datetime),stage:value(t.reminder.stage)}}};
    }
    return {mapValue:{fields}};
}
export async function readTodos(env,uid,authorization) {
    check(authorization && uid && !uid.includes('/') && uid!=='.' && uid!=='..','auth');
    const url='https://firestore.googleapis.com/v1/projects/'+env.FIREBASE_PROJECT+
        '/databases/(default)/documents/users/'+encodeURIComponent(uid)+'/data/todos';
    const headers={authorization,'Content-Type':'application/json'};
    const res=await fetch(url+'?mask.fieldPaths=items',{headers,redirect:'manual'});
    check(res.ok || res.status===404,'auth');
    const doc=res.ok?await res.json():{};
    check(!doc.fields?.items || doc.fields.items.arrayValue,'invalid');
    const raw=doc.fields?.items?.arrayValue?.values||[];
    const items=raw.map(readTask);
    return {doc,items,async save(updates,added) {
        const values=raw.map((r,i)=>updates.has(i)?writeTask(r,updates.get(i)):r);
        if(added) values.unshift(writeTask(null,added));
        const precondition=doc.updateTime?'updateTime='+encodeURIComponent(doc.updateTime):'exists=false';
        const result=await fetch(url+'?updateMask.fieldPaths=items&currentDocument.'+precondition,{
            method:'PATCH',headers,redirect:'manual',body:JSON.stringify({fields:{items:{arrayValue:{values}}}})
        });
        check(result.ok,'stale');
        return result.json();
    }};
}
