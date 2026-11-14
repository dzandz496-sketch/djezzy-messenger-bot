const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
const fs = require('fs');
const https = require('https'); 
const { HttpsProxyAgent } = require('https-proxy-agent');

// دالة لتنظيف متغيرات البيئة من أي علامات تنصيص أو مسافات زائدة في Render
function cleanEnv(val, fallback = "") {
    if (!val) return fallback;
    return String(val).replace(/^["']|["']$/g, '').trim();
}

// =======================================================
// ⚙️ إعدادات البوت المحمية (تُجلب من Render Environment)
// =======================================================
const PAGE_ACCESS_TOKEN = cleanEnv(process.env.PAGE_ACCESS_TOKEN); 
const VERIFY_TOKEN = cleanEnv(process.env.VERIFY_TOKEN, "djezzy_bot_secure_pass"); 
const PORT = process.env.PORT || 3000;

// 🔥 البروكسي الجزائري المدفوع (مخفي داخل متغيرات Render)
const proxyUrl = cleanEnv(process.env.PROXY_URL);
const djezzyAgent = proxyUrl ? new HttpsProxyAgent(proxyUrl, { keepAlive: true, timeout: 30000 }) : undefined;

// اتصال فيسبوك المباشر (بدون بروكسي لضمان سرعة رد البوت على الماسنجر)
const fbAgent = new https.Agent({ keepAlive: true });

// =======================================================
// 🔑 مفاتيح Djezzy API 
// =======================================================
const CLIENT_ID = cleanEnv(process.env.DJEZZY_CLIENT_ID, "87pIExRhxBb3_wGsA5eSEfyATloa");
const CLIENT_SECRET = cleanEnv(process.env.DJEZZY_CLIENT_SECRET, "uf82p68Bgisp8Yg1Uz8Pf6_v1XYa");
const DATA_FILE = "messenger_sessions.json";
const REWARD_6GB_CODE = "GIFTWALKWIN6GDAY";

const OFFERS_LIST = {
    "BTL500MBHOUR": { "name": "⚡ 1GB ساعة (40دج)", "price": "40 DA", "desc": "ساعة إنترنت بلا حدود" },
    "BTLINTSPEEDDAY2Go": { "name": "📅 4GB يومي (70دج)", "price": "70 DA", "desc": "24 ساعة إنترنت" },
    "DOVINTSPEEDDAY1GoPRE": { "name": "🔥 1GB يومي (100دج)", "price": "100 DA", "desc": "عرض خاص 24 ساعة" },
    "BTL500MBDAY": { "name": "🌊 3GB يومي (90دج)", "price": "90 DA", "desc": "تصفح مريح ليوم كامل" },
    "BTL1GBDAY": { "name": "🚀 4GB سوبر (140دج)", "price": "140 DA", "desc": "عرض السرعة القصوى" },
    "BTL4GBDAY": { "name": "💎 5GB ماكس (190دج)", "price": "190 DA", "desc": "الباقة اليومية الأضخم" },
    "ImtiyazSurpriseData2hfbPRE": { "name": "💙 فيسبوك (50دج)", "price": "50 DA", "desc": "4 ساعات فيسبوك" },
    "1GBFB3DAYInternet": { "name": "🔵 1GB فيسبوك (70دج)", "price": "70 DA", "desc": "صالح لمدة 3 أيام" },
    "2GBMONTH": { "name": "📆 3GB شهري (250دج)", "price": "250 DA", "desc": "باقة الشهر الاقتصادية" },
    "BTLDATA2WEEKS": { "name": "⏳ 4GB أسبوعين (400دج)", "price": "400 DA", "desc": "صالحة لمدة 15 يوم" }
};

// =======================================================
// 🕒 فحص يوم الجمعة بتوقيت الجزائر (من 00:00 الجمعة إلى 00:00 السبت)
// =======================================================
function isFridayAlgeria() {
    const now = new Date();
    const dzTime = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Algiers" }));
    return dzTime.getDay() === 5;
}

function getTodayKeyAlgeria() {
    const now = new Date();
    const dzTime = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Algiers" }));
    const y = dzTime.getFullYear();
    const m = String(dzTime.getMonth() + 1).padStart(2, '0');
    const d = String(dzTime.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
}

// =======================================================
// 🧠 Djezzy API Client
// =======================================================
class DjezzyClient {
    constructor(userData = null) {
        this.headers = { 
            'Host': 'apim.djezzy.dz', 
            'User-Agent': 'MobileApp/3.0.9', 
            'Accept': 'application/json',
            'Accept-Language': 'fr',
            'Connection': 'Keep-Alive'
        };
        this.accessToken = userData ? userData.token : null;
        this.refreshToken = userData ? userData.refreshToken : null;
        
        this.axios = axios.create({
            baseURL: 'https://apim.djezzy.dz',
            timeout: 30000,
            headers: this.headers,
            validateStatus: () => true,
            httpsAgent: djezzyAgent
        });
        
        this.axios.interceptors.request.use(config => {
            if (this.accessToken) config.headers['Authorization'] = `Bearer ${this.accessToken}`;
            return config;
        });
    }

    normalizePhone(p) { p = p.toString().replace(/\D/g, ''); if (p.startsWith("213")) return p; if (p.startsWith("0")) return "213" + p.substring(1); return "213" + p; }
    
    async sendOtp(p) { 
        p = this.normalizePhone(p);
        try {
            console.log(`📡 [DJEZZY-API] إرسال OTP للرقم: ${p}`);
            const payload = `msisdn=${p}&scope=smsotp&client_id=${CLIENT_ID}`;
            const r = await this.axios.post("/mobile-api/oauth2/registration", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            console.log(`📥 [DJEZZY-API] رد OTP للرقم ${p} -> Status: ${r.status}`);
            if (![200, 201, 204].includes(r.status)) {
                console.error(`⚠️ [DJEZZY-OTP-FAIL] تفاصيل الرد:`, r.data);
            }
            return [200, 201, 204].includes(r.status);
        } catch (e) {
            console.error(`❌ [DJEZZY-PROXY-ERROR] فشل اتصال sendOtp:`, e.message);
            return false;
        }
    }

    async login(p, o) {
        p = this.normalizePhone(p);
        try {
            console.log(`📡 [DJEZZY-API] محاولة تسجيل دخول للرقم: ${p} بالكود: ${o}`);
            const payload = `grant_type=mobile&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&scope=openid&mobileNumber=${p}&otp=${o}`;
            const r = await this.axios.post("/mobile-api/oauth2/token", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            console.log(`📥 [DJEZZY-API] رد تسجيل الدخول -> Status: ${r.status}`);
            return r.status === 200 ? { success: true, data: r.data } : { success: false };
        } catch (e) {
            console.error(`❌ [DJEZZY-LOGIN-ERROR] خطأ أثناء تسجيل الدخول:`, e.message);
            return { success: false };
        }
    }

    async refreshAuthToken() {
        if (!this.refreshToken) return { success: false };
        const payload = `scope=openid&client_secret=${CLIENT_SECRET}&client_id=${CLIENT_ID}&grant_type=refresh_token&refresh_token=${this.refreshToken}`;
        try {
            console.log(`🔄 [DJEZZY-API] جاري تجديد التوكن...`);
            const r = await this.axios.post("/mobile-api/oauth2/token", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            if (r.status === 200 && r.data.access_token) {
                this.accessToken = r.data.access_token;
                if (r.data.refresh_token) this.refreshToken = r.data.refresh_token;
                console.log(`✅ [DJEZZY-API] تم تجديد التوكن بنجاح.`);
                return { success: true, token: this.accessToken, refreshToken: this.refreshToken };
            }
            console.error(`⚠️ [DJEZZY-REFRESH-FAIL] فشل تجديد التوكن -> Status: ${r.status}`);
        } catch (e) {
            console.error(`❌ [DJEZZY-REFRESH-ERROR] خطأ في تجديد التوكن:`, e.message);
        }
        return { success: false };
    }

    async getDetails(phone, retry = true) {
        const msisdn = this.normalizePhone(phone);
        
        try {
            const balanceUrl = `/mobile-api/api/v1/subscribers/main-balance/${msisdn}?include=surprise-products,subscription-type-illegibility,connected-products,subscription-history,flash-products,supplementary-informations,available-services`;
            const balRes = await this.axios.get(balanceUrl);

            if (balRes.status === 401 && retry) {
                let refreshed = await this.refreshAuthToken();
                if (refreshed.success) return await this.getDetails(phone, false); 
            }

            if (balRes.status === 200) {
                const data = balRes.data;
                let mainBalance = "0";
                let due = "0";
                let simType = "";
                
                if (data.data) {
                    mainBalance = data.data.mainBalance || "0";
                    due = data.data.due || "0";
                    
                    if (data.data.customerInformations && data.data.customerInformations.subscriptionType) {
                        let subTypeObj = data.data.customerInformations.subscriptionType;
                        if (subTypeObj.name) {
                            simType = subTypeObj.name.ar || subTypeObj.name.fr || subTypeObj.name.en || "";
                        }
                    }
                }

                let msg = `📱 الشريحة: ${simType}\n💰 الرصيد الأساسي: ${parseFloat(mainBalance).toFixed(2)} دج\n`;
                if (parseFloat(due) > 0) {
                    msg += `💸 التسبيق (دين): ${parseFloat(due).toFixed(2)} دج\n`;
                }
                msg += `\n📦 باقاتك الفعالة:\n`;

                const subsUrl = `/mobile-api/api/v1/subscribers/connected-products-balances/${msisdn}`;
                const subsRes = await this.axios.get(subsUrl);

                let foundBundles = false;
                if (subsRes.status === 200 && Array.isArray(subsRes.data)) {
                    subsRes.data.forEach(sub => {
                        let name = "";
                        if (sub.commercialName) name = sub.commercialName.ar || sub.commercialName.fr || sub.commercialName.en || sub.code;
                        else name = sub.code;
                        
                        msg += `🔹 ${name}\n`;
                        
                        if (sub.balances && Array.isArray(sub.balances)) {
                            sub.balances.forEach(bal => {
                                let remaining = bal.remaining || 0;
                                let unit = bal.usageUnit || "";
                                let uType = bal.usageType || "";
                                let unlimited = bal.unlimited || false;
                                
                                if (unlimited) {
                                    msg += `  📈 ${uType}: غير محدود\n`;
                                    foundBundles = true;
                                } else if (remaining > 0) {
                                    if (unit === "MB" || unit === "GB" || uType === "DATA") {
                                        let sizeStr = unit === "MB" ? `${(remaining/1024).toFixed(2)} جيجا` : `${remaining.toFixed(2)} ${unit}`;
                                        msg += `  🌐 إنترنت: ${sizeStr}\n`;
                                    } else if (uType === "VOICE") {
                                        msg += `  📞 مكالمات: ${Math.floor(remaining)} دقيقة\n`;
                                    } else if (uType === "SMS") {
                                        msg += `  ✉️ رسائل: ${Math.floor(remaining)} رسالة\n`;
                                    } else {
                                        msg += `  📉 باقي: ${remaining} ${unit}\n`;
                                    }
                                    foundBundles = true;
                                }
                            });
                        }
                        
                        let expiry = (sub.expiryAt || "").replace('T', ' ').split('.')[0];
                        if (expiry) msg += `  ⏳ تنتهي: ${expiry}\n`;
                        msg += `➖\n`;
                    });
                }

                if (!foundBundles) msg += "🔸 لا توجد باقات مفعلة حالياً.";
                return { success: true, msg: msg, newTokens: { t: this.accessToken, rt: this.refreshToken } };
            }
            console.error(`⚠️ [DJEZZY-BALANCE-FAIL] Status: ${balRes.status}`, balRes.data);
            return { success: false, msg: "⚠️ تعذر جلب البيانات. يرجى تسجيل الدخول مجدداً." };
        } catch (e) {
            console.error(`❌ [DJEZZY-BALANCE-ERROR] خطأ اتصال:`, e.message);
            return { success: false, msg: "⛔ خطأ في الاتصال بخوادم جازي." };
        }
    }

    async activateInternetOffer(phone, code, retry = true) {
        const msisdn = this.normalizePhone(phone);
        const info = OFFERS_LIST[code] || { name: code, price: "???" };

        try {
            await this.axios.get(`/mobile-api/api/v1/services/shake/${msisdn}`);
            
            let url = `/mobile-api/api/v1/subscribers/activate-product/${msisdn}`;
            let payload = JSON.stringify({ packageCode: code });
            
            let res = await this.axios.post(url, payload, { headers: { 'Content-Type': 'application/json' } });

            if (res.status === 401 && retry) {
                let refreshed = await this.refreshAuthToken();
                if (refreshed.success) return await this.activateInternetOffer(phone, code, false);
            }

            const msgStr = String((res.data && res.data.message) || "").toLowerCase();

            if (res.status === 200 || res.status === 201 || msgStr.includes("success")) {
                return { msg: `✅ تم!\n📦 ${info.name}\n💰 خُصم: ${info.price}`, newTokens: { t: this.accessToken, rt: this.refreshToken } };
            }

            if (res.status === 402 || msgStr.includes("insuffisant") || msgStr.includes("balance")) {
                return { msg: `⚠️ رصيد غير كافٍ لتفعيل العرض.\nالمطلوب: ${info.price}`, newTokens: { t: this.accessToken, rt: this.refreshToken } };
            }

            return { msg: `❌ فشل التفعيل.\nالرد: ${res.status}\nالسبب: ${msgStr || "غير معروف"}`, newTokens: { t: this.accessToken, rt: this.refreshToken } };

        } catch (error) { 
            console.error(`❌ [DJEZZY-OFFER-ERROR]:`, error.message);
            return { msg: `⛔ خطأ في الاتصال بالسيرفر.`, newTokens: null }; 
        }
    }

    async getWalkWinRemainingTime(phone) {
        const msisdn = this.normalizePhone(phone);
        try {
            const res = await this.axios.get(`/mobile-api/api/v1/subscribers/subscription-history/${msisdn}`, {
                headers: { 'Accept': 'application/json' }
            });
            if (res.status === 200 && res.data && Array.isArray(res.data.data)) {
                let latestTime = 0;
                for (let pkg of res.data.data) {
                    let pCode = String(pkg.packageCode || "").toUpperCase();
                    if (pCode.includes("WALK") && pkg.subscriptionDateTime) {
                        let time = new Date(pkg.subscriptionDateTime).getTime();
                        if (!isNaN(time) && time > latestTime) {
                            latestTime = time;
                        }
                    }
                }
                if (latestTime > 0) {
                    const WEEK_MS = 604800000; 
                    let remaining = (latestTime + WEEK_MS) - Date.now();
                    
                    if (remaining > 0) {
                        let days = Math.floor(remaining / 86400000);
                        let hours = Math.floor((remaining % 86400000) / 3600000);
                        let mins = Math.floor((remaining % 3600000) / 60000);
                        let secs = Math.floor((remaining % 60000) / 1000);
                        
                        let timeStr = "";
                        if (days > 0) timeStr = `${days}ي و ${hours}س`;
                        else if (hours > 0) timeStr = `${hours}س و ${mins}د`;
                        else if (mins > 0) timeStr = `${mins}د و ${secs}ث`;
                        else timeStr = `${secs}ث`;

                        return `⏳ لم يمر أسبوع بعد.\nالوقت المتبقي: ${timeStr}`;
                    }
                }
            }
            return null; 
        } catch (e) { return null; }
    }

    async activateWalkWin(phone, retry = true) {
        const msisdn = this.normalizePhone(phone);
        const url = `/mobile-api/api/v1/services/walk/activate-reward/${msisdn}`;
        const payloadStr = JSON.stringify({ packageCode: "GIFTWALKWIN2GO" });
        
        try {
            const res = await this.axios.post(url, payloadStr, { headers: { 'Content-Type': 'application/json' } });
            const msgStr = String((res.data && res.data.message) || "").toLowerCase();

            if (res.status === 401) {
                if (!msgStr.includes("unauthorized product") && retry) {
                    let refreshed = await this.refreshAuthToken();
                    if (refreshed.success) return await this.activateWalkWin(phone, false);
                }
            }

            if (res.status === 200 || res.status === 201 || msgStr.includes("success")) {
                return { msg: "🎉 تم تفعيل (2GB) بنجاح!", newTokens: { t: this.accessToken, rt: this.refreshToken } };
            }

            if (res.status === 402 || msgStr.includes("not enough") || msgStr.includes("balance")) {
                 return { msg: "⚠️ غير مؤهل (يجب استهلاك 100 دج).", newTokens: { t: this.accessToken, rt: this.refreshToken } };
            }

            let historyMsg = await this.getWalkWinRemainingTime(phone);
            if (historyMsg) return { msg: historyMsg, newTokens: { t: this.accessToken, rt: this.refreshToken } };

            return { msg: "⚠️ غير مؤهل للتفعيل حالياً.\n(تلميح: يجب استهلاك 100 دج على الأقل).", newTokens: { t: this.accessToken, rt: this.refreshToken } };

        } catch (error) {
            console.error(`❌ [DJEZZY-WALK-ERROR]:`, error.message);
            return { msg: "⛔ خطأ في الاتصال بخوادم جازي.", newTokens: null };
        }
    }

    // =======================================================
    // 🕌 دوال هدية الجمعة 6GB (GIFTWALKWIN6GDAY)
    // =======================================================
    async checkFridayCampaign(phone, retry = true) {
        const msisdn = this.normalizePhone(phone);
        const url = `/mobile-api/api/v1/services/walk/campaign/${msisdn}`;
        try {
            const res = await this.axios.get(url);
            if (res.status === 401 && retry) {
                let refreshed = await this.refreshAuthToken();
                if (refreshed.success) return await this.checkFridayCampaign(phone, false);
            }
            if (res.status === 200 && res.data && typeof res.data === 'object') {
                const data = res.data.data;
                if (data && Array.isArray(data.wawLevels) && data.wawLevels.length > 0) {
                    const reward = String(data.wawLevels[0].reward || "").trim();
                    console.log(`🕌 [FRIDAY-CHECK] الرقم ${msisdn} -> Reward: ${reward}`);
                    return {
                        isReady: reward.toUpperCase() === REWARD_6GB_CODE,
                        reward: reward,
                        newTokens: { t: this.accessToken, rt: this.refreshToken }
                    };
                }
            }
            return { isReady: false, newTokens: { t: this.accessToken, rt: this.refreshToken } };
        } catch (e) {
            console.error(`❌ [FRIDAY-CHECK-ERROR]:`, e.message);
            return { isReady: false, newTokens: null };
        }
    }

    async activateFridayReward(phone, retry = true) {
        const msisdn = this.normalizePhone(phone);
        const url = `/mobile-api/api/v1/services/walk/activate-reward/${msisdn}`;
        const payloadStr = JSON.stringify({ packageCode: REWARD_6GB_CODE });

        try {
            await this.checkFridayCampaign(phone, true);

            const res = await this.axios.post(url, payloadStr, { headers: { 'Content-Type': 'application/json' } });
            const msgStr = String((res.data && res.data.message) || "").toLowerCase();

            if (res.status === 401) {
                if (!msgStr.includes("unauthorized product") && retry) {
                    let refreshed = await this.refreshAuthToken();
                    if (refreshed.success) return await this.activateFridayReward(phone, false);
                }
            }

            if (res.status === 200 || res.status === 201 || msgStr.includes("success")) {
                return {
                    msg: "🎉 جمعة مباركة! تم تفعيل هدية الجمعة (6GB) بنجاح! 🕌✨",
                    newTokens: { t: this.accessToken, rt: this.refreshToken }
                };
            }

            if (res.status === 402 || msgStr.includes("not enough") || msgStr.includes("balance")) {
                return {
                    msg: "⚠️ غير مؤهل لهدية الجمعة 6GB (يجب استهلاك 100 دج على الأقل).",
                    newTokens: { t: this.accessToken, rt: this.refreshToken }
                };
            }

            let historyMsg = await this.getWalkWinRemainingTime(phone);
            if (historyMsg) return { msg: historyMsg, newTokens: { t: this.accessToken, rt: this.refreshToken } };

            return {
                msg: "⚠️ هدية الجمعة (6GB) غير متاحة لهذا الرقم حالياً أو تم استلامها مسبقاً.",
                newTokens: { t: this.accessToken, rt: this.refreshToken }
            };
        } catch (error) {
            console.error(`❌ [FRIDAY-ACTIVATE-ERROR]:`, error.message);
            return { msg: "⛔ خطأ في الاتصال بخوادم جازي.", newTokens: null };
        }
    }
}

// =======================================================
// 🌐 خادم الويب وإدارة القوائم
// =======================================================
const app = express();
app.use(bodyParser.json());

function loadData() { try { return JSON.parse(fs.readFileSync(DATA_FILE)); } catch (e) { return {}; } }
function saveData(d) { fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 4)); }
const userSteps = {};

function getMainMenuQR() {
    const qr = [
        { "content_type": "text", "title": "💰 الرصيد (1)", "payload": "BALANCE" },
        { "content_type": "text", "title": "🌐 العروض (2)", "payload": "OFFERS" },
        { "content_type": "text", "title": "🎁 الهدية 2GB (3)", "payload": "WALK" }
    ];
    if (isFridayAlgeria()) {
        qr.push({ "content_type": "text", "title": "🕌 هدية 6GB (5)", "payload": "FRIDAY_6G" });
    }
    qr.push({ "content_type": "text", "title": "🚪 خروج (4)", "payload": "LOGOUT" });
    return qr;
}

function getMainMenuText() {
    let txt = "👇 اختر من الأزرار أو أرسل الرقم:\n" +
              "1️⃣ الرصيد والباقات\n" +
              "2️⃣ عروض الإنترنت\n" +
              "3️⃣ هدية المشي (2GB)";
    if (isFridayAlgeria()) {
        txt += "\n5️⃣ 🕌 هدية الجمعة (6GB مجاناً)";
    }
    txt += "\n4️⃣ تسجيل الخروج";
    return txt;
}

// مسار فحص حالة البوت على Render
app.get('/', (req, res) => {
    res.status(200).send('✅ Djezzy Messenger Bot is running!');
});

// التحقق من Webhook فيسبوك
app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    console.log(`🔍 [WEBHOOK-VERIFY] طلب تحقق من فيسبوك -> Mode: ${mode} | Token مطابق؟ ${token === VERIFY_TOKEN}`);

    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
        console.log(`✅ [WEBHOOK-VERIFY] تم قبول التحقق بنجاح!`);
        res.status(200).send(challenge);
    } else {
        console.error(`❌ [WEBHOOK-VERIFY] فشل التحقق! التوكن المرسل (${token}) لا يطابق (${VERIFY_TOKEN})`);
        res.sendStatus(403);
    }
});

// استقبال الرسائل من فيسبوك
app.post('/webhook', async (req, res) => {
    let body = req.body;
    if (body && body.object === 'page') {
        res.status(200).send('EVENT_RECEIVED');
        for (let entry of body.entry) {
            if (!entry.messaging) continue;
            for (let webhook_event of entry.messaging) {
                if (!webhook_event.sender || !webhook_event.sender.id) continue;
                let sender_psid = webhook_event.sender.id;

                if (webhook_event.message && webhook_event.message.is_echo) continue;

                console.log(`📩 [WEBHOOK-EVENT] حدث جديد من المستخدم (${sender_psid}):`, JSON.stringify(webhook_event.message || webhook_event.postback));

                sendTypingOn(sender_psid);
                try {
                    if (webhook_event.message && !webhook_event.message.is_echo) {
                        await handleMessage(sender_psid, webhook_event.message);
                    } else if (webhook_event.postback) {
                        await handlePostback(sender_psid, webhook_event.postback);
                    }
                } catch (err) {
                    console.error(`❌ [HANDLER-ERROR] خطأ أثناء معالجة رسالة (${sender_psid}):`, err);
                }
            }
        }
    } else {
        console.warn(`⚠️ [WEBHOOK-POST] طلب غير معروف ليس من صفحة:`, JSON.stringify(body));
        res.sendStatus(404);
    }
});

async function sendTypingOn(sender_psid) {
    try {
        await axios.post(`https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`, {
            "recipient": { "id": sender_psid },
            "sender_action": "typing_on"
        }, { httpsAgent: fbAgent });
    } catch (e) {
        console.error(`❌ [FB-TYPING-ERROR] فشل إرسال حالة الكتابة إلى (${sender_psid}):`, e.response ? JSON.stringify(e.response.data) : e.message);
    }
}

async function callSendAPI(sender_psid, response) {
    try {
        await axios.post(`https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`, {
            "recipient": { "id": sender_psid },
            "message": response
        }, { httpsAgent: fbAgent });
        console.log(`📤 [FB-SEND-OK] تم إرسال الرد بنجاح إلى (${sender_psid})`);
    } catch (e) {
        console.error(`❌ [FB-SEND-ERROR] فشل إرسال الرسالة إلى (${sender_psid}):`, e.response ? JSON.stringify(e.response.data) : e.message);
    }
}

async function handleMessage(sender_psid, received_message) {
    let text = received_message.text ? received_message.text.trim() : "";
    let lowerText = text.toLowerCase();
    let db = loadData();
    let payloadQR = received_message.quick_reply ? received_message.quick_reply.payload : "";

    if (lowerText === "إلغاء" || lowerText === "cancel" || lowerText === "0") {
        delete userSteps[sender_psid];
        await callSendAPI(sender_psid, {
            "text": "❌ تم الإلغاء.",
            "quick_replies": db[sender_psid] ? getMainMenuQR() : undefined
        });
        return;
    }

    if (!db[sender_psid]) {
        if (userSteps[sender_psid] === "PHONE") {
            let cleanPhone = text.replace(/\s+/g, '');
            if (/^\d{9,10}$/.test(cleanPhone)) {
                let client = new DjezzyClient();
                let res = await client.sendOtp(cleanPhone);
                if (res) {
                    userSteps[sender_psid] = `OTP|${cleanPhone}`;
                    await callSendAPI(sender_psid, { "text": "📩 تم إرسال الرمز، أرسل الكود الآن (أو أرسل 0 للإلغاء):" });
                } else await callSendAPI(sender_psid, { "text": "❌ فشل إرسال الرمز، تأكد من رقم جازي الخاص بك." });
            } else await callSendAPI(sender_psid, { "text": "⚠️ رقم خاطئ. يرجى إدخال رقم جازي صحيح (مثال: 0770123456):" });

        } else if (userSteps[sender_psid] && userSteps[sender_psid].startsWith("OTP|")) {
            let phone = userSteps[sender_psid].split("|")[1];
            let cleanOtp = text.replace(/\D/g, '');
            let client = new DjezzyClient();
            let res = await client.login(phone, cleanOtp);
            if (res.success) {
                db[sender_psid] = { phone: phone, token: res.data.access_token, refreshToken: res.data.refresh_token };
                saveData(db);
                delete userSteps[sender_psid];
                await callSendAPI(sender_psid, { "text": "✅ تم تسجيل الدخول بنجاح!" });
                await callSendAPI(sender_psid, { "text": getMainMenuText(), "quick_replies": getMainMenuQR() });
            } else await callSendAPI(sender_psid, { "text": "❌ كود التفعيل خاطئ، أعد إرساله أو أرسل 0 للإلغاء:" });

        } else {
            userSteps[sender_psid] = "PHONE";
            await callSendAPI(sender_psid, { "text": "📱 مرحباً بك! أدخل رقم جازي الخاص بك للبدء:" });
        }
    } else {
        let matchedOfferCode = null;

        if (lowerText === "1" || lowerText.includes("رصيد") || payloadQR === "BALANCE") {
            await callSendAPI(sender_psid, { "text": "⏳ جاري التحديث..." });
            let client = new DjezzyClient(db[sender_psid]);
            let res = await client.getDetails(db[sender_psid].phone);
            if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
            await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
        }
        else if (lowerText === "2" || lowerText.includes("عروض") || payloadQR === "OFFERS") {
            await sendOffersCarousel(sender_psid);
        }
        else if (lowerText === "3" || lowerText.includes("مشي") || payloadQR === "WALK" || (lowerText.includes("هدية") && !lowerText.includes("جمع") && !lowerText.includes("6"))) {
            await callSendAPI(sender_psid, { "text": "⏳ جاري تفعيل هدية 2GB..." });
            let client = new DjezzyClient(db[sender_psid]);
            let res = await client.activateWalkWin(db[sender_psid].phone);
            if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
            await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
        }
        else if (
            payloadQR === "FRIDAY_6G" ||
            lowerText === "5" ||
            lowerText === "giftwalkwin6gday" ||
            lowerText.includes("جمع") ||
            lowerText.includes("6gb") ||
            lowerText.includes("6g")
        ) {
            if (!isFridayAlgeria()) {
                await callSendAPI(sender_psid, {
                    "text": "⏳ هدية الجمعة (6GB) تتوفر يوم الجمعة فقط من منتصف الليل (00:00) حتى نهاية اليوم (23:59).",
                    "quick_replies": getMainMenuQR()
                });
                return;
            }
            await callSendAPI(sender_psid, { "text": "⏳ جاري فحص وتفعيل هدية الجمعة (6GB)..." });
            let client = new DjezzyClient(db[sender_psid]);
            let res = await client.activateFridayReward(db[sender_psid].phone);
            if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
            await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
        }
        else if (lowerText === "4" || lowerText.includes("خروج") || payloadQR === "LOGOUT") {
            delete db[sender_psid];
            saveData(db);
            delete userSteps[sender_psid]; 
            await callSendAPI(sender_psid, { "text": "🔒 تم تسجيل الخروج بنجاح. أرسل أي رسالة للدخول مجدداً." });
        }
        else {
            for (let code in OFFERS_LIST) {
                if (lowerText === code.toLowerCase()) { matchedOfferCode = code; break; }
            }
            if (matchedOfferCode) {
                let offer = OFFERS_LIST[matchedOfferCode];
                await callSendAPI(sender_psid, { "text": `⏳ تفعيل: ${offer.name}...` });
                let client = new DjezzyClient(db[sender_psid]);
                let res = await client.activateInternetOffer(db[sender_psid].phone, matchedOfferCode);
                if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
                await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
            } else {
                await callSendAPI(sender_psid, { "text": getMainMenuText(), "quick_replies": getMainMenuQR() });
            }
        }
    }
}

async function sendOffersCarousel(sender_psid) {
    const offerKeys = Object.keys(OFFERS_LIST);
    for (let i = 0; i < offerKeys.length; i += 3) {
        const chunk = offerKeys.slice(i, i + 3);
        const buttons = chunk.map(code => {
            return { "type": "postback", "title": OFFERS_LIST[code].name, "payload": `BUY_${code}` };
        });
        const isLastChunk = (i + 3 >= offerKeys.length);
        const messagePayload = {
            "attachment": {
                "type": "template",
                "payload": {
                    "template_type": "button",
                    "text": `👇 عروض الإنترنت (${Math.floor(i / 3) + 1}):`,
                    "buttons": buttons
                }
            }
        };
        if (isLastChunk) {
            messagePayload.quick_replies = getMainMenuQR();
        }
        await callSendAPI(sender_psid, messagePayload);
    }
}

async function handlePostback(sender_psid, received_postback) {
    let payload = received_postback.payload;
    let db = loadData();
    if (payload === "START_LOGIN" || payload === "LOGIN") {
        userSteps[sender_psid] = "PHONE";
        await callSendAPI(sender_psid, { "text": "📱 أدخل رقمك:" });
        return;
    }
    if (!db[sender_psid]) {
        userSteps[sender_psid] = "PHONE";
        await callSendAPI(sender_psid, { "text": "⚠️ سجل دخولك أولاً. أدخل رقم جازي الخاص بك:" });
        return;
    }
    if (payload === "GET_BALANCE" || payload === "BALANCE") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري التحديث..." });
        let client = new DjezzyClient(db[sender_psid]);
        let res = await client.getDetails(db[sender_psid].phone);
        if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
    } else if (payload === "GET_OFFERS" || payload === "OFFERS") {
        await sendOffersCarousel(sender_psid);
    } else if (payload === "WALK") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري التفعيل..." });
        let client = new DjezzyClient(db[sender_psid]);
        let res = await client.activateWalkWin(db[sender_psid].phone);
        if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
    } else if (payload === "FRIDAY_6G") {
        if (!isFridayAlgeria()) {
            await callSendAPI(sender_psid, {
                "text": "⏳ هدية الجمعة (6GB) تتوفر يوم الجمعة فقط من منتصف الليل (00:00) حتى نهاية اليوم (23:59).",
                "quick_replies": getMainMenuQR()
            });
            return;
        }
        await callSendAPI(sender_psid, { "text": "⏳ جاري فحص وتفعيل هدية الجمعة (6GB)..." });
        let client = new DjezzyClient(db[sender_psid]);
        let res = await client.activateFridayReward(db[sender_psid].phone);
        if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
    } else if (payload === "LOGOUT") {
        delete db[sender_psid];
        saveData(db);
        delete userSteps[sender_psid]; 
        await callSendAPI(sender_psid, { "text": "🔒 تم الخروج." });
    } else if (payload.startsWith("BUY_")) {
        try {
            let code = payload.split("BUY_")[1].trim();
            let offer = OFFERS_LIST[code];
            if (!offer) return;
            await callSendAPI(sender_psid, { "text": `⏳ تفعيل: ${offer.name}...` });
            let client = new DjezzyClient(db[sender_psid]);
            let res = await client.activateInternetOffer(db[sender_psid].phone, code);
            if (res.newTokens) { db[sender_psid].token = res.newTokens.t; db[sender_psid].refreshToken = res.newTokens.rt; saveData(db); }
            await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR() });
        } catch (err) {
            await callSendAPI(sender_psid, { "text": "❌ حدث خطأ.", "quick_replies": getMainMenuQR() });
        }
    }
}

// =======================================================
// 🔔 الفحص التلقائي لهدية الجمعة وإشعار المستخدمين
// =======================================================
async function checkAllSavedNumbersFriday() {
    if (!isFridayAlgeria()) return;

    let db = loadData();
    let todayKey = getTodayKeyAlgeria();
    let updated = false;

    for (let psid of Object.keys(db)) {
        let acc = db[psid];
        if (!acc || !acc.phone || !acc.token) continue;

        let notifiedField = `friday_notified_${todayKey}`;
        if (acc[notifiedField]) continue;

        try {
            let client = new DjezzyClient(acc);
            let check = await client.checkFridayCampaign(acc.phone);

            if (check.newTokens) {
                acc.token = check.newTokens.t;
                acc.refreshToken = check.newTokens.rt;
                updated = true;
            }

            if (check.isReady) {
                acc[notifiedField] = true;
                updated = true;
                let localPhone = acc.phone.startsWith("213") ? "0" + acc.phone.substring(3) : acc.phone;

                await callSendAPI(psid, {
                    "attachment": {
                        "type": "template",
                        "payload": {
                            "template_type": "button",
                            "text": `🎁 هدية الجمعة 6 جيقا جاهزة!\nهدية الجمعة 6 جيقا الخاصة بالرقم (${localPhone}) جاهزة الآن.\n🚀 اضغط أدناه لتفعيل الهدية مجاناً الآن!`,
                            "buttons": [
                                { "type": "postback", "title": "🕌 تفعيل 6GB مجاناً", "payload": "FRIDAY_6G" }
                            ]
                        }
                    },
                    "quick_replies": getMainMenuQR()
                });
            }
        } catch (e) {}
    }

    if (updated) saveData(db);
}

setInterval(checkAllSavedNumbersFriday, 30 * 60 * 1000);

app.listen(PORT, () => {
    console.log(`===================================================`);
    console.log(`🚀 Professional Messenger Bot running on port ${PORT}`);
    console.log(`🔑 PAGE_ACCESS_TOKEN: ${PAGE_ACCESS_TOKEN ? "✅ موجود (طوله " + PAGE_ACCESS_TOKEN.length + " حرف)" : "❌ مفقود تماماً!"}`);
    console.log(`🌐 PROXY_URL: ${proxyUrl ? "✅ موجود ومفعل" : "❌ مفقود! لن تعمل طلبات جازي"}`);
    console.log(`🛡️ VERIFY_TOKEN: ${VERIFY_TOKEN}`);
    console.log(`🕌 هل اليوم الجمعة بتوقيت الجزائر؟ ${isFridayAlgeria() ? "نعم ✅" : "لا ❌"}`);
    console.log(`===================================================`);
    if (isFridayAlgeria()) checkAllSavedNumbersFriday();
});
