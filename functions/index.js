'use strict';

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineJsonSecret, defineString } = require('firebase-functions/params');

const providerKeys = defineJsonSecret('LIFEOS_COACH_KEYS');
const geminiModel = defineString('LIFEOS_GEMINI_MODEL', { default: 'gemini-2.5-flash' });
const openaiModel = defineString('LIFEOS_OPENAI_MODEL', { default: 'gpt-4.1-mini' });
const instruction = 'Bạn là trợ lý lập kế hoạch cá nhân LifeOS. Trả lời tiếng Việt, ngắn gọn. ' +
    'Không chẩn đoán sức khỏe hoặc khuyến nghị giao dịch. Không tuyên bố đã thay đổi dữ liệu. ' +
    'Trả về JSON gồm text là câu trả lời và goal là tên một mục tiêu đề xuất hoặc chuỗi rỗng.';

async function askGemini(prompt, key) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(geminiModel.value()) + ':generateContent';
    const result = await providerRequest(url, { 'x-goog-api-key': key }, {
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1200, thinkingConfig: { thinkingBudget: 0 } }
    });
    return result.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('');
}

async function askOpenAI(prompt, key) {
    const result = await providerRequest('https://api.openai.com/v1/chat/completions',
        { Authorization: 'Bearer ' + key }, {
            model: openaiModel.value(), max_completion_tokens: 1200, store: false, response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: instruction }, { role: 'user', content: prompt }]
        });
    return result.choices?.[0]?.message?.content;
}

async function providerRequest(url, headers, body) {
    const response = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Provider request failed');
    return response.json();
}

exports.lifeosCoach = onCall({
    region: 'asia-southeast1', secrets: [providerKeys], timeoutSeconds: 30, maxInstances: 2
}, async request => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Bạn cần đăng nhập.');
    const { provider, prompt } = request.data || {};
    if (!['gemini', 'openai'].includes(provider) || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000) {
        throw new HttpsError('invalid-argument', 'Nội dung gửi không hợp lệ.');
    }

    // Use the user's Firebase token so Firestore applies the same allowlist as the app.
    const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
    if (!project) throw new HttpsError('unavailable', 'Coach chưa được cấu hình.');
    const database = 'projects/' + project + '/databases/(default)';
    const document = database + '/documents/lifeosAccess/' + request.auth.uid;
    try {
        const gate = await fetch('https://firestore.googleapis.com/v1/' + database + '/documents:batchGet', {
            method: 'POST', headers: { Authorization: request.rawRequest.get('Authorization'), 'Content-Type': 'application/json' },
            body: JSON.stringify({ documents: [document] }),
            signal: AbortSignal.timeout(5000) });
        const granted = gate.ok ? (await gate.json())[0] : null;
        if (granted?.missing !== document && granted?.found?.name !== document) {
            throw new HttpsError('permission-denied', 'Tài khoản chưa có quyền LifeOS.');
        }
        const key = providerKeys.value()?.[provider];
        if (!key) throw new HttpsError('failed-precondition', 'Nhà cung cấp chưa được cấu hình.');
        const reply = JSON.parse(await (provider === 'gemini' ? askGemini(prompt, key) : askOpenAI(prompt, key)));
        if (typeof reply.text !== 'string' || !reply.text.trim()) throw new Error('Missing reply');
        return { text: reply.text.slice(0, 8000), goal: typeof reply.goal === 'string' ? reply.goal.trim().slice(0, 200) : '' };
    } catch (error) {
        if (error instanceof HttpsError) throw error;
        throw new HttpsError('unavailable', 'Coach chưa phản hồi.');
    }
});
