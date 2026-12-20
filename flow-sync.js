// Shared Firestore array documents. Apply only edits since the last local view.
(function (root) {
    'use strict';
    function equal(a, b) {
        if (a === b) return true;
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
    }

    function merge(base, local, remote, conflict, field) {
        if (equal(local, base)) return remote;
        if (equal(remote, base) || equal(local, remote)) return local;
        if (Array.isArray(local) && Array.isArray(base) && Array.isArray(remote) &&
            [...base,...local,...remote].every(item => item?.id != null)) {
            const index = items => new Map(items.map(item => [item.id,item]));
            const before = index(base), mine = index(local), theirs = index(remote);
            const order = list => list.map(item => item.id);
            // Preserve another device's ordering unless this edit changed it.
            const ids = equal(order(base),order(local)) ?
                [...order(remote),...order(local).filter(id => !theirs.has(id))] :
                [...order(local),...order(remote).filter(id => !mine.has(id))];
            const result = [];
            for (const id of ids) {
                const old = before.get(id), a = mine.get(id), b = theirs.get(id);
                if (!old) { result.push(b || a); continue; }
                if (!a || !b) {
                    // Never resurrect a deleted reminder. Rescue edited notes under a new ID.
                    if (field === 'items' && conflict && !equal(old,a || b)) result.push(conflict(a || b));
                    else if (b && !equal(old,b)) result.push(b);
                    continue;
                }
                if (field === 'items' && conflict) {
                    const changed = (x,y) => ['title','content','contentHtml'].some(k => x[k] !== y[k]);
                    if (changed(old,a) && changed(old,b) && changed(a,b)) {
                        result.push(a,conflict(b));
                        continue;
                    }
                }
                result.push(merge(old,a,b,conflict));
            }
            return result;
        }
        if ([base,local,remote].every(x => x && typeof x === 'object' && !Array.isArray(x))) {
            const result = {...remote};
            for (const key of new Set([...Object.keys(base),...Object.keys(local)])) {
                if (equal(base[key],local[key])) continue;
                if (!Object.hasOwn(local,key)) delete result[key];
                else result[key] = merge(base[key],local[key],remote[key],conflict,key);
            }
            return result;
        }
        return local;
    }

    function watch({db, ref, initial, normalize, apply, error, conflict, combine=merge}) {
        let base = structuredClone(initial), stopped = false, ready = false;
        let running = false, retry, latest, seenCommit, reported = false;
        const queue = [];
        // Firestore transactions need a connection. Keep the unsent delta across
        // reloads, scoped to the signed-in user's document.
        const key = ref.path && 'flowhub_pending:' + ref.path;
        let saved;
        function persist() {
            if (!key) return;
            try {
                if (!queue.length) {
                    if (localStorage.getItem(key) === saved) localStorage.removeItem(key);
                    saved = null;
                    return;
                }
                saved = JSON.stringify({before:queue[0].before,value:base});
                localStorage.setItem(key,saved);
            } catch { /* Continue in memory if browser storage is unavailable. */ }
        }
        if (key) {
            try {
                saved = localStorage.getItem(key);
                const pending = JSON.parse(saved);
                if (pending?.before && pending?.value) {
                    base = normalize(pending.value);
                    queue.push({before:normalize(pending.before),value:base,resolve(){},reject(){}});
                }
            } catch { /* Storage can be disabled. */ }
        }
        function publish(value) {
            if (stopped || (ready && equal(value,base))) return;
            ready = true;
            base = structuredClone(value);
            apply(structuredClone(value));
        }
        const stop = ref.onSnapshot({includeMetadataChanges:true}, snap => {
            if (stopped || snap.metadata.hasPendingWrites || (!snap.exists && snap.metadata.fromCache)) return;
            const value = normalize(snap.data() || {});
            if (!queue.length) publish(value);
            else {
                latest = value;
                if (equal(value,queue[0].result)) seenCommit = true;
            }
        }, err => { if (!stopped) error(err); });

        async function flush() {
            if (running || !queue.length || stopped || root.navigator?.onLine === false) return;
            running = true;
            clearTimeout(retry);
            const job = queue[0];
            let result;
            try {
                result = await db.runTransaction(async tx => {
                    const doc = await tx.get(ref);
                    if (stopped) throw new Error('Account changed');
                    const remote = normalize(doc.data() || {});
                    job.result = combine(job.before,job.value,remote,conflict);
                    seenCommit = false;
                    tx.set(ref,job.result,{merge:true});
                    job.extra?.(tx);
                    return job.result;
                });
            } catch (err) {
                running = false;
                if (stopped) return;
                if (!reported) error(err);
                reported = true;
                if (['unavailable','aborted','deadline-exceeded','failed-precondition','unknown'].includes(err.code))
                    retry = setTimeout(flush,15000);
                else {
                    for (const op of queue.splice(0)) op.reject(err);
                    base = job.before;
                }
                return;
            }
            if (stopped) return;
            queue.shift();
            persist();
            running = reported = false;
            job.resolve(result);
            if (!queue.length) publish(seenCommit ? latest : result);
            else flush();
        }
        root.addEventListener('online',flush);
        if (queue.length) queueMicrotask(() => {
            if (stopped) return;
            publish(base);
            flush();
        });
        return {
            save(value,extra) {
                const before = base;
                base = structuredClone(value);
                return new Promise((resolve,reject) => {
                    queue.push({before,value:base,extra,resolve,reject});
                    persist();
                    flush();
                });
            },
            close() {
                stopped = true;
                stop();
                clearTimeout(retry);
                root.removeEventListener('online',flush);
                for (const op of queue.splice(0)) op.reject(new Error('Account changed'));
            }
        };
    }
    root.FlowSync = {watch,merge,equal};
})(globalThis);
