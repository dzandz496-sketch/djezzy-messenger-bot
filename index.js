const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
const fs = require('fs');
const https = require('https'); 
const { HttpsProxyAgent } = require('https-proxy-agent');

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

const proxyUrl = cleanEnv(process.env.PROXY_URL);
const djezzyAgent = proxyUrl ? new HttpsProxyAgent(proxyUrl, { keepAlive: true, timeout: 30000 }) : undefined;
const fbAgent = new https.Agent({ keepAlive: true });

// سجل تشخيصي لعرض الأخطاء والرسائل مباشرة في المتصفح
const botDiagnostics = {
    fbTokenStatus: "⏳ جاري الفحص...",
    pageName: "غير معروف",
    webhookSubStatus: "⏳ جاري الفحص...",
    lastEvents: []
};

function addLogEvent(msg) {
    const time = new Date().toLocaleTimeString("en-GB", { timeZone: "Africa/Algiers" });
    const entry = `[${time}] ${msg}`;
    console.log(entry);
    botDiagnostics.lastEvents.unshift(entry);
    if (botDiagnostics.lastEvents.length > 20) botDiagnostics.lastEvents.pop();
}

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
// 🔍 فحص التوكن وتفعيل اشتراك الصفحة تلقائياً عند التشغيل
// =======================================================
async function verifyAndSubscribeFacebook() {
    if (!PAGE_ACCESS_TOKEN) {
        botDiagnostics.fbTokenStatus = "❌ مفقود في إعدادات Render";
        addLogEvent("❌ [FB-CHECK] PAGE_ACCESS_TOKEN غير موجود!");
        return;
    }
    try {
        const meRes = await axios.get(`https://graph.facebook.com/v20.0/me?fields=id,name&access_token=${PAGE_ACCESS_TOKEN}`, { httpsAgent: fbAgent });
        botDiagnostics.pageName = `${meRes.data.name} (ID: ${meRes.data.id})`;
        botDiagnostics.fbTokenStatus = "✅ صالح وشغال 100%";
        addLogEvent(`✅ [FB-CHECK] التوكن صالح! متصل بصفحة: ${meRes.data.name} (${meRes.data.id})`);

        const subRes = await axios.post(`https://graph.facebook.com/v20.0/me/subscribed_apps`, {
            subscribed_fields: ["messages", "messaging_postbacks"],
            access_token: PAGE_ACCESS_TOKEN
        }, { httpsAgent: fbAgent });

        if (subRes.data && subRes.data.success) {
            botDiagnostics.webhookSubStatus = "✅ مفعل تلقائياً (messages, messaging_postbacks)";
            addLogEvent(`✅ [FB-WEBHOOK] تم تفعيل اشتراك الصفحة في الرسائل تلقائياً!`);
        }
    } catch (e) {
        const errData = e.response ? JSON.stringify(e.response.data) : e.message;
        botDiagnostics.fbTokenStatus = `❌ التوكن غير صالح أو ملغى: ${errData}`;
        botDiagnostics.webhookSubStatus = "❌ فشل بسبب خطأ التوكن";
        addLogEvent(`❌ [FB-CHECK-ERROR] فيسبوك رفض التوكن: ${errData}`);
    }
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
            addLogEvent(`📡 إرسال OTP للرقم: ${p}`);
            const payload = `msisdn=${p}&scope=smsotp&client_id=${CLIENT_ID}`;
            const r = await this.axios.post("/mobile-api/oauth2/registration", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            addLogEvent(`📥 رد OTP للرقم ${p} -> Status: ${r.status}`);
            return [200, 201, 204].includes(r.status);
        } catch (e) {
            addLogEvent(`❌ خطأ بروكسي في sendOtp: ${e.message}`);
            return false;
        }
    }

    async login(p, o) {
        p = this.normalizePhone(p);
        try {
            const payload = `grant_type=mobile&client_id=${CLIENT_ID}&client_secret=${CLIENT_SECRET}&scope=openid&mobileNumber=${p}&otp=${o}`;
            const r = await this.axios.post("/mobile-api/oauth2/token", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            return r.status === 200 ? { success: true, data: r.data } : { success: false };
        } catch (e) {
            return { success: false };
        }
    }

    async refreshAuthToken() {
        if (!this.refreshToken) return { success: false };
        const payload = `scope=openid&client_secret=${CLIENT_SECRET}&client_id=${CLIENT_ID}&grant_type=refresh_token&refresh_token=${this.refreshToken}`;
        try {
            const r = await this.axios.post("/mobile-api/oauth2/token", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            if (r.status === 200 && r.data.access_token) {
                this.accessToken = r.data.access_token;
                if (r.data.refresh_token) this.refreshToken = r.data.refresh_token;
                return { success: true, token: this.accessToken, refreshToken: this.refreshToken };
            }
        } catch (e) {}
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
                let mainBalance = 0;
                let due = 0;
                let simType = "دجيزي";
                
                if (data && data.data) {
                    mainBalance = parseFloat(data.data.mainBalance || 0);
                    due = parseFloat(data.data.due || 0);
                    if (data.data.customerInformations && data.data.customerInformations.subscriptionType) {
                        let subTypeObj = data.data.customerInformations.subscriptionType;
                        if (subTypeObj.name) {
                            simType = subTypeObj.name.ar || subTypeObj.name.fr || subTypeObj.name.en || "دجيزي";
                        }
                    }
                }

                let msg = `📱 الشريحة: ${simType}\n💰 الرصيد الأساسي: ${mainBalance.toFixed(2)} دج\n`;
                if (due > 0) {
                    msg += `💸 التسبيق (دين): ${due.toFixed(2)} دج\n`;
                }
                msg += `\n📦 باقاتك الفعالة:\n`;

                const subsUrl = `/mobile-api/api/v1/subscribers/connected-products-balances/${msisdn}`;
                const subsRes = await this.axios.get(subsUrl);

                // استخراج مصفوفة الباقات من جميع المسارات الممكنة في استجابة جازي
                let subsList = [];
                if (subsRes && subsRes.status === 200 && subsRes.data) {
                    if (Array.isArray(subsRes.data)) {
                        subsList = subsRes.data;
                    } else if (Array.isArray(subsRes.data.data)) {
                        subsList = subsRes.data.data;
                    } else if (subsRes.data.data && Array.isArray(subsRes.data.data.connectedProducts)) {
                        subsList = subsRes.data.data.connectedProducts;
                    } else if (Array.isArray(subsRes.data.connectedProducts)) {
                        subsList = subsRes.data.connectedProducts;
                    }
                }

                // مسار احتياطي: استخراج الباقات من استجابة main-balance إذا لم ترجع من الرابط المنفصل
                if (subsList.length === 0 && data && data.data) {
                    if (Array.isArray(data.data.connectedProducts)) {
                        subsList = data.data.connectedProducts;
                    } else if (data.data.connectedProducts && Array.isArray(data.data.connectedProducts.data)) {
                        subsList = data.data.connectedProducts.data;
                    } else if (Array.isArray(data.data['connected-products'])) {
                        subsList = data.data['connected-products'];
                    } else if (Array.isArray(data.included)) {
                        subsList = data.included;
                    }
                }

                addLogEvent(`📦 [SUBS-CHECK] عدد الباقات المستخرجة للرقم ${msisdn}: ${subsList.length}`);

                let foundBundles = false;
                if (subsList.length > 0) {
                    subsList.forEach(rawSub => {
                        if (!rawSub || rawSub.isPlaceholder) return;
                        const sub = rawSub.attributes ? { ...rawSub, ...rawSub.attributes } : rawSub;

                        // استخراج اسم الباقة بنفس طريقة MynemberActivity
                        let name = "";
                        if (sub.commercialName && typeof sub.commercialName === "object") {
                            name = sub.commercialName.ar || sub.commercialName.fr || sub.commercialName.en || "";
                        } else if (typeof sub.commercialName === "string") {
                            name = sub.commercialName;
                        }
                        if (!name) name = sub.code || sub.id || "باقة";

                        let subLines = "";
                        let hasValidBalance = false;

                        const balances = Array.isArray(sub.balances)
                            ? sub.balances
                            : (sub.balances && Array.isArray(sub.balances.data) ? sub.balances.data : []);

                        if (balances.length > 0) {
                            balances.forEach(rawBal => {
                                if (!rawBal) return;
                                const bal = rawBal.attributes ? { ...rawBal, ...rawBal.attributes } : rawBal;

                                let remaining = parseFloat(bal.remaining !== undefined ? bal.remaining : (bal.remainingAmount || 0));
                                if (isNaN(remaining)) remaining = 0;

                                let unit = String(bal.usageUnit || "").trim();
                                let unitUpper = unit.toUpperCase();
                                let uType = String(bal.usageType || "").trim().toUpperCase();
                                let unlimited = Boolean(bal.unlimited);

                                if (unlimited) {
                                    subLines += `  📈 ${uType || "الاستهلاك"}: غير محدود\n`;
                                    hasValidBalance = true;
                                } else if (remaining > 0) {
                                    if (uType === "DATA" || unitUpper === "MB" || unitUpper === "GB" || unitUpper === "GO" || unitUpper === "MO") {
                                        let sizeStr = (unitUpper === "MB" || unitUpper === "MO")
                                            ? `${(remaining / 1024).toFixed(2)} جيجا`
                                            : `${remaining.toFixed(2)} ${unit || "جيجا"}`;
                                        subLines += `  🌐 إنترنت: ${sizeStr}\n`;
                                    } else if (uType === "VOICE") {
                                        subLines += `  📞 مكالمات: ${Math.floor(remaining)} دقيقة\n`;
                                    } else if (uType === "SMS") {
                                        subLines += `  ✉️ رسائل: ${Math.floor(remaining)} رسالة\n`;
                                    } else {
                                        subLines += `  📉 باقي: ${remaining} ${unit || "وحدة"}\n`;
                                    }
                                    hasValidBalance = true;
                                }
                            });
                        }

                        if (hasValidBalance || balances.length === 0) {
                            msg += `🔹 ${name}\n`;
                            msg += subLines;
                            let expiry = String(sub.expiryAt || sub.expirationDate || "").replace('T', ' ').split('.')[0];
                            if (expiry) msg += `  ⏳ تنتهي: ${expiry}\n`;
                            msg += `➖\n`;
                            foundBundles = true;
                        }
                    });
                }

                if (!foundBundles) msg += "🔸 لا توجد باقات مفعلة حالياً.";
                return { success: true, msg: msg, newTokens: { t: this.accessToken, rt: this.refreshToken } };
            }
            return { success: false, msg: "⚠️ تعذر جلب البيانات. يرجى تسجيل الدخول مجدداً." };
        } catch (e) {
            addLogEvent(`❌ خطأ في getDetails: ${e.message}`);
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
                        if (!isNaN(time) && time > latestTime) latestTime = time;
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
                        let timeStr = days > 0 ? `${days}ي و ${hours}س` : (hours > 0 ? `${hours}س و ${mins}د` : (mins > 0 ? `${mins}د و ${secs}ث` : `${secs}ث`));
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

            if (res.status === 401 && !msgStr.includes("unauthorized product") && retry) {
                let refreshed = await this.refreshAuthToken();
                if (refreshed.success) return await this.activateWalkWin(phone, false);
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
            return { msg: "⛔ خطأ في الاتصال بخوادم جازي.", newTokens: null };
        }
    }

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
                    return {
                        isReady: reward.toUpperCase() === REWARD_6GB_CODE,
                        reward: reward,
                        newTokens: { t: this.accessToken, rt: this.refreshToken }
                    };
                }
            }
            return { isReady: false, newTokens: { t: this.accessToken, rt: this.refreshToken } };
        } catch (e) {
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

            if (res.status === 401 && !msgStr.includes("unauthorized product") && retry) {
                let refreshed = await this.refreshAuthToken();
                if (refreshed.success) return await this.activateFridayReward(phone, false);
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
            return { msg: "⛔ خطأ في الاتصال بخوادم جازي.", newTokens: null };
        }
    }
}

// =======================================================
// 🌐 خادم الويب ولوحة الفحص المباشر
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

app.get('/', (req, res) => {
    res.status(200).send(`
        <html dir="rtl" lang="ar">
        <head><meta charset="utf-8"><title>فحص بوت جازي</title></head>
        <body style="font-family: Tahoma, sans-serif; padding: 20px; background: #111; color: #eee;">
            <h2>🚀 لوحة فحص بوت جازي على Render</h2>
            <p><b>🔑 حالة التوكن (PAGE_ACCESS_TOKEN):</b> ${botDiagnostics.fbTokenStatus}</p>
            <p><b>📄 الصفحة المربوطة:</b> ${botDiagnostics.pageName}</p>
            <p><b>🔔 اشتراك الرسائل (Webhook Subscription):</b> ${botDiagnostics.webhookSubStatus}</p>
            <p><b>🌐 البروكسي الجزائري:</b> ${proxyUrl ? "✅ مفعل" : "❌ مفقود"}</p>
            <hr>
            <h3>📋 آخر الأحداث والرسائل المستلمة (Live Logs):</h3>
            <pre style="background:#222; padding:15px; border-radius:8px; direction:ltr; text-align:left;">${botDiagnostics.lastEvents.join('\n') || 'لم تصل أي رسالة من فيسبوك بعد...'}</pre>
        </body>
        </html>
    `);
});

app.get('/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
        res.status(200).send(challenge);
    } else {
        res.sendStatus(403);
    }
});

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

                sendTypingOn(sender_psid);
                try {
                    if (webhook_event.message && !webhook_event.message.is_echo) {
                        await handleMessage(sender_psid, webhook_event.message);
                    } else if (webhook_event.postback) {
                        await handlePostback(sender_psid, webhook_event.postback);
                    }
                } catch (err) {
                    addLogEvent(`❌ خطأ معالجة (${sender_psid}): ${err.message}`);
                }
            }
        }
    } else {
        res.sendStatus(404);
    }
});

async function sendTypingOn(sender_psid) {
    try {
        await axios.post(`https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`, {
            "recipient": { "id": sender_psid },
            "sender_action": "typing_on"
        }, { httpsAgent: fbAgent });
    } catch (e) {}
}

async function callSendAPI(sender_psid, response) {
    try {
        await axios.post(`https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`, {
            "recipient": { "id": sender_psid },
            "message": response
        }, { httpsAgent: fbAgent });
    } catch (e) {
        addLogEvent(`❌ فشل إرسال الرد لـ (${sender_psid}): ${e.response ? JSON.stringify(e.response.data) : e.message}`);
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

app.listen(PORT, async () => {
    addLogEvent(`🚀 البوت يعمل الآن على المنفذ ${PORT}`);
    await verifyAndSubscribeFacebook();
    if (isFridayAlgeria()) checkAllSavedNumbersFriday();
});
