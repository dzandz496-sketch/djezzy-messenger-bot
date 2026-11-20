const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
const fs = require('fs');
const https = require('https');
const crypto = require('crypto');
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
const OFFERS_URL = cleanEnv(process.env.OFFERS_URL, "https://raw.githubusercontent.com/yacinbots/YACIN-HD/refs/heads/main/offers.json");

const proxyUrl = cleanEnv(process.env.PROXY_URL);
const dzProxyAgent = proxyUrl ? new HttpsProxyAgent(proxyUrl, { keepAlive: true, timeout: 30000 }) : undefined;
const fbAgent = new https.Agent({ keepAlive: true });

// سجل تشخيصي للوحة المتصفح
const botDiagnostics = {
    fbTokenStatus: "⏳ جاري الفحص...",
    pageName: "غير معروف",
    webhookSubStatus: "⏳ جاري الفحص...",
    dynamicOffersCount: 0,
    lastEvents: []
};

function addLogEvent(msg) {
    const time = new Date().toLocaleTimeString("en-GB", { timeZone: "Africa/Algiers" });
    const entry = `[${time}] ${msg}`;
    console.log(entry);
    botDiagnostics.lastEvents.unshift(entry);
    if (botDiagnostics.lastEvents.length > 25) botDiagnostics.lastEvents.pop();
}

// =======================================================
// 🔑 مفاتيح Djezzy & Ooredoo API
// =======================================================
const DJEZZY_CLIENT_ID = cleanEnv(process.env.DJEZZY_CLIENT_ID, "87pIExRhxBb3_wGsA5eSEfyATloa");
const DJEZZY_CLIENT_SECRET = cleanEnv(process.env.DJEZZY_CLIENT_SECRET, "uf82p68Bgisp8Yg1Uz8Pf6_v1XYa");
const DATA_FILE = "messenger_sessions.json";
const REWARD_6GB_CODE = "GIFTWALKWIN6GDAY";

const OOREDOO_HOST = "apis.ooredoo.dz";
const OOREDOO_BFF_BASE = "https://apis.ooredoo.dz/api/ooredoo-bff";
const OOREDOO_AUTH_TOKEN_URL = "https://apis.ooredoo.dz/api/auth/realms/myooredoo/protocol/openid-connect/token";
const OOREDOO_CLIENT_ID = "myooredoo-app";
const OOREDOO_X_VERSION = "1.5.19";
const OOREDOO_X_SIGNATURE = "ee41e0dcab1ac6840c6d83cba9dcbe1d4b24074fdab16718ae12f48950080114";

// عروض جازي الثابتة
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

// عروض أوريدو الثابتة (المستخرجة من OoredooOffersActivity)
const OOREDOO_STATIC_OFFERS = [
    // ⚡ يومية
    { id: "ord_d1", category: "daily", code: "ATL_24H_DATA_90DZD_5Go", name: "5GB 🔥", btn: "🔥 5GB (90دج)", price: "90 دج", internet: "5GB", duration: "24 ساعة", actionType: "bundle" },
    { id: "ord_d2", category: "daily", code: "ATL_72H_DATA_190DZD_10Go", name: "10GB 🔥", btn: "🔥 10GB 3ي(190)", price: "190 دج", internet: "10GB", duration: "3 أيام", actionType: "bundle" },

    // 📅 أسبوعية
    { id: "ord_w1", category: "weekly", code: "ATL_7D_DATA_490DZD_30Go", name: "30GB 🔥", btn: "🔥 30GB 7ي(490)", price: "490 دج", internet: "30GB", duration: "7 أيام", actionType: "bundle" },

    // 🗓️ شهرية (BYOP)
    { id: "ord_m1", category: "monthly", code: '{"validity":"Monthly","limitedBundleDetails":[{"account":"data","allocation":30}],"unlimitedBundleDetails":[]}', name: "30GB 🌐", btn: "🌐 30GB (950دج)", price: "950 دج", internet: "30GB", duration: "شهر", actionType: "byop" },
    { id: "ord_m2", category: "monthly", code: '{"validity":"Monthly","limitedBundleDetails":[{"account":"data","allocation":50}],"unlimitedBundleDetails":[]}', name: "50GB 🌐", btn: "🌐 50GB (1250دج)", price: "1250 دج", internet: "50GB", duration: "شهر", actionType: "byop" },
    { id: "ord_m3", category: "monthly", code: '{"validity":"Monthly","limitedBundleDetails":[{"account":"data","allocation":60}],"unlimitedBundleDetails":[]}', name: "60GB 🌐", btn: "🌐 60GB (1350دج)", price: "1350 دج", internet: "60GB", duration: "شهر", actionType: "byop" },
    { id: "ord_m4", category: "monthly", code: '{"validity":"Monthly","limitedBundleDetails":[{"account":"data","allocation":70}],"unlimitedBundleDetails":[]}', name: "70GB 🌐", btn: "🌐 70GB (1475دج)", price: "1475 دج", internet: "70GB", duration: "شهر", actionType: "byop" },

    // 📱 سوشيال وخاصة (BYOP)
    { id: "ord_s1", category: "special", code: '{"validity":"Biweekly","limitedBundleDetails":[],"unlimitedBundleDetails":["WA"]}', name: "WhatsApp 💬", btn: "💬 واتساب 15ي(50)", price: "50 دج", internet: "واتساب", duration: "15 يوم", actionType: "byop" },
    { id: "ord_s2", category: "special", code: '{"validity":"Weekly","limitedBundleDetails":[],"unlimitedBundleDetails":["FB"]}', name: "Facebook 📘", btn: "📘 فيسبوك 7ي(80)", price: "80 دج", internet: "فيسبوك", duration: "أسبوع", actionType: "byop" },
    { id: "ord_s3", category: "special", code: '{"validity":"Biweekly","limitedBundleDetails":[],"unlimitedBundleDetails":["FB"]}', name: "Facebook 📘", btn: "📘 فيسبوك 15ي(100)", price: "100 دج", internet: "فيسبوك", duration: "15 يوم", actionType: "byop" },
    { id: "ord_s4", category: "special", code: '{"validity":"Biweekly","limitedBundleDetails":[],"unlimitedBundleDetails":["IG"]}', name: "Instagram 📸", btn: "📸 انستا 15ي(100)", price: "100 دج", internet: "إنستاغرام", duration: "15 يوم", actionType: "byop" },
    { id: "ord_s5", category: "special", code: '{"validity":"Biweekly","limitedBundleDetails":[],"unlimitedBundleDetails":["YT"]}', name: "YouTube ▶️", btn: "▶️ يوتيوب 15ي(100)", price: "100 دج", internet: "يوتيوب", duration: "15 يوم", actionType: "byop" },
    { id: "ord_s6", category: "special", code: '{"validity":"Monthly","limitedBundleDetails":[],"unlimitedBundleDetails":["FB"]}', name: "Facebook 📘", btn: "📘 فيسبوك شهر(200)", price: "200 دج", internet: "فيسبوك", duration: "شهر", actionType: "byop" },
    { id: "ord_s7", category: "special", code: '{"validity":"Monthly","limitedBundleDetails":[],"unlimitedBundleDetails":["IG"]}', name: "Instagram 📸", btn: "📸 انستا شهر(200)", price: "200 دج", internet: "إنستاغرام", duration: "شهر", actionType: "byop" },
    { id: "ord_s8", category: "special", code: '{"validity":"Monthly","limitedBundleDetails":[],"unlimitedBundleDetails":["YT"]}', name: "YouTube ▶️", btn: "▶️ يوتيوب شهر(200)", price: "200 دج", internet: "يوتيوب", duration: "شهر", actionType: "byop" }
];

// =======================================================
// 📦 نظام العروض الديناميكية ودمجها مع عروض أوريدو
// =======================================================
let dynamicOffersCache = [];

function cleanOfferString(obj, key) {
    if (!obj || obj[key] === undefined || obj[key] === null) return "";
    const val = String(obj[key]).trim();
    return (!val || val.toLowerCase() === "null") ? "" : val;
}

function formatOfferPrice(obj) {
    if (!obj || obj.price === undefined || obj.price === null) return "";
    if (typeof obj.price === "number") return `${obj.price} دج`;
    const s = String(obj.price).trim();
    if (!s || s.toLowerCase() === "null") return "";
    const u = s.toUpperCase();
    if (s.includes("دج") || u.includes("DA") || u.includes("DZD")) return s;
    return `${s} دج`;
}

function isOoredooOffer(obj) {
    return cleanOfferString(obj, "operator").toUpperCase() === "OOREDOO";
}

function mapArabicTypeToCategory(typeStr) {
    const t = String(typeStr || "").trim();
    if (t === "يومي" || t.toLowerCase() === "daily") return "daily";
    if (t === "أسبوعي" || t === "اسبوعي" || t.toLowerCase() === "weekly") return "weekly";
    if (t === "شهري" || t.toLowerCase() === "monthly") return "monthly";
    return "special";
}

async function fetchDynamicOffers() {
    try {
        const sep = OFFERS_URL.includes("?") ? "&" : "?";
        const url = `${OFFERS_URL}${sep}_t=${Date.now()}`;
        const res = await axios.get(url, {
            timeout: 10000,
            headers: {
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Pragma": "no-cache"
            }
        });
        if (res.status === 200 && res.data && Array.isArray(res.data.offers)) {
            dynamicOffersCache = res.data.offers;
            botDiagnostics.dynamicOffersCount = dynamicOffersCache.length;
            addLogEvent(`📦 [DYNAMIC-OFFERS] تم تحديث ${dynamicOffersCache.length} عرض ديناميكي.`);
            return true;
        }
    } catch (e) {
        addLogEvent(`⚠️ [DYNAMIC-OFFERS] تعذر جلب العروض (استخدام الكاش): ${e.message}`);
    }
    return false;
}

// دمج العروض الثابتة + الديناميكية لأوريدو (مطابق لـ initOfferData + updateOrAddOffer)
function getMergedOoredooOffers() {
    const merged = OOREDOO_STATIC_OFFERS.map(item => ({ ...item }));
    const dynOoredoo = dynamicOffersCache.filter(o => isOoredooOffer(o));

    dynOoredoo.forEach((obj, idx) => {
        const code = cleanOfferString(obj, "packageCode")
            || cleanOfferString(obj, "bundleCode")
            || cleanOfferString(obj, "code")
            || cleanOfferString(obj, "id");
        if (!code) return;

        const name = cleanOfferString(obj, "name") || cleanOfferString(obj, "title") || code;
        const price = formatOfferPrice(obj);
        const internet = cleanOfferString(obj, "internet");
        const duration = cleanOfferString(obj, "duration");
        const calls = cleanOfferString(obj, "calls");
        const sms = cleanOfferString(obj, "sms");
        const category = mapArabicTypeToCategory(cleanOfferString(obj, "type"));

        let actionType = cleanOfferString(obj, "actionType").toLowerCase();
        const byopData = obj.byopPayload || obj.payload || null;
        if (!actionType) {
            if (byopData || code.startsWith("{")) actionType = "byop";
            else actionType = "bundle";
        }

        const dynItem = {
            id: `ord_dyn_${idx}`,
            category,
            code: byopData ? (typeof byopData === "string" ? byopData : JSON.stringify(byopData)) : code,
            name,
            btn: truncateBtnTitle(price ? `${name} (${price})` : name),
            price,
            internet,
            duration,
            calls,
            sms,
            actionType,
            isNew: true
        };

        const existingIdx = merged.findIndex(m => m.code === dynItem.code);
        if (existingIdx >= 0) {
            dynItem.id = merged[existingIdx].id;
            merged[existingIdx] = dynItem;
        } else {
            merged.push(dynItem);
        }
    });

    return merged;
}

function detectOperator(phone) {
    const clean = String(phone || "").replace(/\D/g, "");
    if (clean.startsWith("2135") || clean.startsWith("05") || (clean.length === 9 && clean.startsWith("5"))) {
        return "ooredoo";
    }
    if (clean.startsWith("2137") || clean.startsWith("07") || (clean.length === 9 && clean.startsWith("7"))) {
        return "djezzy";
    }
    return null;
}

function truncateBtnTitle(str, max = 20) {
    const clean = String(str || "عرض").trim();
    return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

// =======================================================
// 🕒 توقيت الجزائر للجمعة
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
// 🔍 فحص التوكن وتفعيل اشتراك فيسبوك تلقائياً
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
        addLogEvent(`✅ [FB-CHECK] متصل بصفحة: ${meRes.data.name} (${meRes.data.id})`);

        const subRes = await axios.post(`https://graph.facebook.com/v20.0/me/subscribed_apps`, {
            subscribed_fields: ["messages", "messaging_postbacks"],
            access_token: PAGE_ACCESS_TOKEN
        }, { httpsAgent: fbAgent });

        if (subRes.data && subRes.data.success) {
            botDiagnostics.webhookSubStatus = "✅ مفعل تلقائياً (messages, messaging_postbacks)";
        }
    } catch (e) {
        const errData = e.response ? JSON.stringify(e.response.data) : e.message;
        botDiagnostics.fbTokenStatus = `❌ خطأ في التوكن: ${errData}`;
        botDiagnostics.webhookSubStatus = "❌ فشل";
        addLogEvent(`❌ [FB-CHECK-ERROR]: ${errData}`);
    }
}

// =======================================================
// 🔴 Ooredoo API Client
// =======================================================
class OoredooClient {
    constructor(userData = null) {
        this.accessToken = userData ? userData.token : null;
        this.refreshToken = userData ? userData.refreshToken : null;
        this.instanceId = (userData && userData.instanceId) ? userData.instanceId : OoredooClient.generateInstanceId();
        this.platformSig = (userData && userData.platformSig) ? userData.platformSig : OoredooClient.generatePlatformSignature(this.instanceId);
        this.lastGiftPlayedAt = (userData && userData.lastGiftPlayedAt) ? Number(userData.lastGiftPlayedAt) : 0;

        this.axios = axios.create({
            timeout: 20000,
            validateStatus: () => true,
            httpsAgent: dzProxyAgent,
            transformResponse: [(data) => data]
        });
    }

    static normalizeMsisdn(p) {
        let clean = String(p || "").replace(/\D/g, "");
        if (clean.startsWith("213")) return clean;
        if (clean.startsWith("0") && clean.length === 10) return "213" + clean.substring(1);
        if (clean.length === 9) return "213" + clean;
        return clean;
    }

    static generateInstanceId() {
        return `${crypto.randomUUID()}${Date.now()}`;
    }

    static generateCorrelationId() {
        return `${crypto.randomUUID()}${Date.now()}`;
    }

    static generatePlatformSignature(instanceId) {
        const json = `{"platform":"android","is-physical-device":true,"device-id":"${instanceId}"}`;
        return Buffer.from(json, 'utf8').toString('base64');
    }

    static generateFingerprint(instanceId, msisdn, ts) {
        const safeTs = ts || String(Date.now());
        const msg = `${safeTs}${instanceId || ""}${msisdn || ""}`;
        return crypto.createHmac('sha256', safeTs).update(msg, 'utf8').digest('hex');
    }

    static decodeJwtPayload(token) {
        if (!token) return null;
        try {
            const clean = token.startsWith("Bearer ") ? token.slice(7).trim() : token.trim();
            const parts = clean.split(".");
            if (parts.length < 2) return null;
            const decoded = Buffer.from(parts[1], 'base64url').toString('utf8');
            return JSON.parse(decoded);
        } catch (e) {
            return null;
        }
    }

    static extractDeviceIdFromJwt(token) {
        const obj = OoredooClient.decodeJwtPayload(token);
        if (!obj) return null;
        return obj["device-id"] || obj["deviceId"] || null;
    }

    static extractMsisdnFromJwt(token) {
        const obj = OoredooClient.decodeJwtPayload(token);
        if (!obj) return null;
        if (obj.mobile_number) return String(obj.mobile_number);
        if (obj.name && String(obj.name).startsWith("213")) return String(obj.name);
        if (obj.preferred_username && String(obj.preferred_username).startsWith("213")) return String(obj.preferred_username);
        return null;
    }

    static isJwtExpired(token) {
        const obj = OoredooClient.decodeJwtPayload(token);
        if (!obj || !obj.exp) return false;
        const nowSec = Math.floor(Date.now() / 1000);
        return nowSec >= (Number(obj.exp) - 60);
    }

    static isHtmlOrInvalidJson(body) {
        if (body === null || body === undefined) return true;
        const trimmed = String(body).trim();
        if (!trimmed) return true;
        const lower = trimmed.toLowerCase();
        if (trimmed.startsWith("<") || lower.includes("<!doctype html") || lower.includes("<html") || lower.includes("<head") || lower.includes("<body")) {
            return true;
        }
        return false;
    }

    static extractUrlPath(urlStr) {
        try {
            return new URL(urlStr).pathname || "";
        } catch (e) {
            const noQuery = urlStr.split("?")[0];
            const idx = noQuery.indexOf("/api/");
            return idx >= 0 ? noQuery.substring(idx) : noQuery;
        }
    }

    static parseIsoToMillis(isoStr) {
        if (!isoStr) return 0;
        let cleaned = String(isoStr).trim();
        if (!cleaned) return 0;

        if (/^\d{10,13}$/.test(cleaned)) {
            const num = Number(cleaned);
            return cleaned.length === 10 ? num * 1000 : num;
        }

        const isUtc = cleaned.endsWith("Z") || cleaned.endsWith("z");
        const hasOffset = /[+-]\d{2}:?\d{2}$/.test(cleaned);

        cleaned = cleaned.replace(/\.(\d{3})\d+/, ".$1");
        if (!cleaned.includes("T") && cleaned.includes(" ")) {
            cleaned = cleaned.replace(" ", "T");
        }

        if (!isUtc && !hasOffset) {
            cleaned += "+01:00";
        }

        const parsed = Date.parse(cleaned);
        if (!isNaN(parsed) && parsed > 0) return parsed;

        const fallback = Date.parse(String(isoStr).trim().slice(0, 19) + "Z");
        return !isNaN(fallback) && fallback > 0 ? fallback : 0;
    }

    static formatRemainingDailyGift(lastPlayedMs) {
        if (!lastPlayedMs || lastPlayedMs <= 0) return null;
        const DAY_MS = 86400000;
        const remaining = DAY_MS - (Date.now() - lastPlayedMs);
        if (remaining <= 0) return null;

        const hours = Math.floor(remaining / 3600000);
        const minutes = Math.floor((remaining % 3600000) / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);

        if (hours > 0) return `${hours} ساعة و ${minutes} دقيقة`;
        if (minutes > 0) return `${minutes} دقيقة و ${seconds} ثانية`;
        return `${seconds} ثانية`;
    }

    getTokensSnapshot() {
        return {
            t: this.accessToken,
            rt: this.refreshToken,
            iid: this.instanceId,
            psig: this.platformSig,
            lastGiftPlayedAt: this.lastGiftPlayedAt || undefined
        };
    }

    syncFromJwt(msisdn) {
        let normMsisdn = OoredooClient.normalizeMsisdn(msisdn);
        let iid = this.instanceId;
        let psig = this.platformSig;

        if (this.accessToken) {
            const jwtDev = OoredooClient.extractDeviceIdFromJwt(this.accessToken);
            if (jwtDev) {
                iid = jwtDev;
                psig = OoredooClient.generatePlatformSignature(iid);
                this.instanceId = iid;
                this.platformSig = psig;
            }
            const jwtMsisdn = OoredooClient.extractMsisdnFromJwt(this.accessToken);
            if (jwtMsisdn) {
                normMsisdn = OoredooClient.normalizeMsisdn(jwtMsisdn);
            }
        }
        return { normMsisdn, iid, psig };
    }

    buildHeaders(msisdn, { token = null, contentType = null, accept = "*/*", nonce = null, chronos = null, cookie = null, extra = {} } = {}) {
        const { normMsisdn, iid, psig } = this.syncFromJwt(msisdn);
        const ts = String(Date.now());
        const fp = OoredooClient.generateFingerprint(iid, normMsisdn, ts);

        const headers = {
            "user-agent": "Dart/3.11 (dart:io)",
            "accept-encoding": "gzip",
            "x-msisdn": normMsisdn,
            "x-device-fingerprint": fp,
            "x-platform-origin": "mobile-android",
            "x-correlation-id": OoredooClient.generateCorrelationId(),
            "platform": "android",
            "x-version": OOREDOO_X_VERSION,
            "x-signature": OOREDOO_X_SIGNATURE,
            "accept": accept || "*/*",
            "host": OOREDOO_HOST,
            "x-platform-info": psig,
            "x-platform-data-signature": psig,
            "x-timestamp": ts,
            "x-instance-id": iid,
            "x-force-update": "true",
            ...extra
        };

        if (token) headers["authorization"] = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
        if (nonce) headers["x-nonce-id"] = nonce;
        if (chronos) headers["x-chronos-id"] = chronos;
        if (cookie) headers["Cookie"] = cookie;
        if (contentType) headers["content-type"] = contentType;

        return headers;
    }

    async checkpoint(msisdn, path, method = "GET") {
        const { normMsisdn, iid, psig } = this.syncFromJwt(msisdn);
        const ts = String(Date.now());
        const fp = OoredooClient.generateFingerprint(iid, normMsisdn, ts);

        const res = await this.axios.post(`${OOREDOO_BFF_BASE}/checkpoint/token`, "{}", {
            headers: {
                "content-type": "application/json; charset=utf-8",
                "accept": "application/json",
                "host": OOREDOO_HOST,
                "user-agent": "Dart/3.11 (dart:io)",
                "x-msisdn": normMsisdn,
                "x-device-fingerprint": fp,
                "accept-encoding": "gzip",
                "x-platform-origin": "mobile-android",
                "x-correlation-id": OoredooClient.generateCorrelationId(),
                "x-path": path,
                "platform": "android",
                "x-version": OOREDOO_X_VERSION,
                "x-signature": OOREDOO_X_SIGNATURE,
                "x-method": String(method || "GET").toUpperCase(),
                "x-platform-info": psig,
                "x-platform-data-signature": psig,
                "x-timestamp": ts,
                "x-instance-id": iid,
                "x-force-update": "true"
            }
        });

        const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");
        if (res.status === 429) {
            throw new Error("الكثير من المحاولات أعد المحاولة بعد 5 دقائق (رمز: 429)");
        }
        if (res.status === 200 && OoredooClient.isHtmlOrInvalidJson(body)) {
            throw new Error("الكثير من المحاولات أعد المحاولة بعد 5 دقائق (رمز: 200)");
        }
        if (res.status !== 200 && res.status !== 202) {
            throw new Error(`نقطة التحقق فشلت (رمز: ${res.status})`);
        }

        const nonce = res.headers["x-nonce-id"] || "";
        const chronos = res.headers["x-chronos-id"] || "";
        let cookie = "";
        const setCookie = res.headers["set-cookie"];
        if (Array.isArray(setCookie)) {
            cookie = setCookie.map(c => c.split(";")[0].trim()).filter(Boolean).join("; ");
        } else if (typeof setCookie === "string") {
            cookie = setCookie.split(";")[0].trim();
        }

        return { nonce, chronos, cookie, iid, psig, fingerprint: fp };
    }

    async executeGetDirect(urlStr, msisdn, { token = this.accessToken, nonce = null, chronos = null, cookie = null, contentType = null, accept = "*/*" } = {}) {
        const headers = this.buildHeaders(msisdn, { token, nonce, chronos, cookie, contentType, accept });
        const res = await this.axios.get(urlStr, { headers });
        const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");
        return { code: res.status, body };
    }

    async smartGet(urlStr, msisdn, token = this.accessToken, extraOpts = {}) {
        let res = await this.executeGetDirect(urlStr, msisdn, { token, ...extraOpts });
        const isOk = res.code === 200 && !OoredooClient.isHtmlOrInvalidJson(res.body);
        if (isOk || [401, 429, 404].includes(res.code)) {
            return res;
        }

        const path = OoredooClient.extractUrlPath(urlStr);
        if (path.startsWith("/api/ooredoo-bff/")) {
            try {
                const cp = await this.checkpoint(msisdn, path, "GET");
                if (cp.nonce) {
                    res = await this.executeGetDirect(urlStr, msisdn, {
                        token,
                        nonce: cp.nonce,
                        chronos: cp.chronos,
                        cookie: cp.cookie,
                        ...extraOpts
                    });
                }
            } catch (e) {}
        }
        return res;
    }

    async smartPost(urlStr, msisdn, payloadStr, contentType = "application/json; charset=utf-8", token = this.accessToken) {
        const path = OoredooClient.extractUrlPath(urlStr);
        let cp = { nonce: null, chronos: null, cookie: null };

        if (path.startsWith("/api/ooredoo-bff/")) {
            try {
                cp = await this.checkpoint(msisdn, path, "POST");
            } catch (e) {}
        }

        const headers = this.buildHeaders(msisdn, {
            token,
            contentType,
            accept: "application/json",
            nonce: cp.nonce,
            chronos: cp.chronos,
            cookie: cp.cookie
        });

        const res = await this.axios.post(urlStr, payloadStr, { headers });
        const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");
        return { code: res.status, body };
    }

    async checkStatus(phone) {
        try {
            const r = await this.smartGet(`${OOREDOO_BFF_BASE}/users/status?msisdn=${phone}`, phone, null);
            if (r.code === 200) {
                if (OoredooClient.isHtmlOrInvalidJson(r.body)) {
                    return { ok: false, error: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 200)." };
                }
                const j = JSON.parse(r.body);
                if (String(j.code) === "002") {
                    return { ok: false, error: "❌ هذا الرقم غير موجود في شبكة أوريدو." };
                }
                return { ok: true };
            }
            if (r.code === 404) return { ok: false, error: "❌ هذا الرقم غير موجود في شبكة أوريدو (404)." };
            if (r.code === 429) return { ok: false, error: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 429)." };
            return { ok: true };
        } catch (e) {
            return { ok: true };
        }
    }

    async sendOtp(phone) {
        const normMsisdn = OoredooClient.normalizeMsisdn(phone);
        try {
            const st = await this.checkStatus(phone);
            if (!st.ok) return { success: false, msg: st.error };

            const tokenPath = "/api/auth/realms/myooredoo/protocol/openid-connect/token";
            const cp = await this.checkpoint(normMsisdn, tokenPath, "POST");
            if (!cp.nonce || !cp.chronos) {
                return { success: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق." };
            }

            const headers = this.buildHeaders(normMsisdn, {
                contentType: "application/x-www-form-urlencoded; charset=utf-8",
                accept: "*/*",
                nonce: cp.nonce,
                chronos: cp.chronos,
                cookie: cp.cookie
            });
            const payload = `client_id=${OOREDOO_CLIENT_ID}&grant_type=password&username=${normMsisdn}`;
            const res = await this.axios.post(OOREDOO_AUTH_TOKEN_URL, payload, { headers });

            addLogEvent(`📡 [OOREDOO-OTP] رقم ${normMsisdn} -> Status: ${res.status}`);

            if (res.status === 400 || res.status === 403) {
                return { success: true, instanceId: this.instanceId, platformSig: this.platformSig };
            }
            if (res.status === 429) {
                return { success: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (429)." };
            }
            return { success: false, msg: `❌ تعذر إرسال الرمز لأوريدو (رمز: ${res.status}).` };
        } catch (e) {
            addLogEvent(`❌ [OOREDOO-OTP-ERR]: ${e.message}`);
            return { success: false, msg: `❌ ${e.message || "خطأ في الاتصال بخوادم أوريدو."}` };
        }
    }

    async login(phone, otp) {
        const normMsisdn = OoredooClient.normalizeMsisdn(phone);
        try {
            const tokenPath = "/api/auth/realms/myooredoo/protocol/openid-connect/token";
            const cp = await this.checkpoint(normMsisdn, tokenPath, "POST");
            if (!cp.nonce || !cp.chronos) {
                return { success: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق." };
            }

            const headers = this.buildHeaders(normMsisdn, {
                contentType: "application/x-www-form-urlencoded; charset=utf-8",
                accept: "*/*",
                nonce: cp.nonce,
                chronos: cp.chronos,
                cookie: cp.cookie
            });
            const payload = `client_id=${OOREDOO_CLIENT_ID}&grant_type=password&username=${normMsisdn}&otp=${otp}`;
            const res = await this.axios.post(OOREDOO_AUTH_TOKEN_URL, payload, { headers });
            const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");

            if (res.status === 200) {
                if (OoredooClient.isHtmlOrInvalidJson(body)) {
                    return { success: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (200)." };
                }
                const j = JSON.parse(body);
                if (j.access_token) {
                    return {
                        success: true,
                        data: {
                            access_token: j.access_token,
                            refresh_token: j.refresh_token || "",
                            instanceId: this.instanceId,
                            platformSig: this.platformSig
                        }
                    };
                }
            }
            if (res.status === 403) return { success: false, msg: "❌ رمز التحقق غير صحيح أو انتهت صلاحيته." };
            if (res.status === 429) return { success: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (429)." };
            return { success: false, msg: `❌ فشل تسجيل الدخول لأوريدو (رمز: ${res.status}).` };
        } catch (e) {
            return { success: false, msg: `❌ ${e.message || "فشل التحقق من الرمز."}` };
        }
    }

    async refreshAuthToken(phone) {
        if (!this.refreshToken) return { success: false };
        const normMsisdn = OoredooClient.normalizeMsisdn(phone);
        try {
            const tokenPath = "/api/auth/realms/myooredoo/protocol/openid-connect/token";
            let cp = { nonce: null, chronos: null, cookie: null };
            try { cp = await this.checkpoint(normMsisdn, tokenPath, "POST"); } catch (e) {}

            const headers = this.buildHeaders(normMsisdn, {
                contentType: "application/x-www-form-urlencoded; charset=utf-8",
                accept: "*/*",
                nonce: cp.nonce,
                chronos: cp.chronos,
                cookie: cp.cookie
            });
            const payload = `client_id=${OOREDOO_CLIENT_ID}&grant_type=refresh_token&refresh_token=${this.refreshToken}`;
            const res = await this.axios.post(OOREDOO_AUTH_TOKEN_URL, payload, { headers });
            const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data || "");

            if (res.status === 200 && !OoredooClient.isHtmlOrInvalidJson(body)) {
                const j = JSON.parse(body);
                if (j.access_token) {
                    this.accessToken = j.access_token;
                    if (j.refresh_token) this.refreshToken = j.refresh_token;
                    return { success: true, token: this.accessToken, refreshToken: this.refreshToken };
                }
            }
        } catch (e) {}
        return { success: false };
    }

    async ensureValidToken(phone) {
        if ((!this.accessToken || OoredooClient.isJwtExpired(this.accessToken)) && this.refreshToken) {
            await this.refreshAuthToken(phone);
        }
    }

    async getDetails(phone, retry = true) {
        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);

        try {
            const rVal = await this.smartGet(`${OOREDOO_BFF_BASE}/users/validateUser?msisdn=${normMsisdn}`, normMsisdn);
            if (rVal.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.getDetails(normMsisdn, false);
                return { success: false, msg: "⚠️ انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً." };
            }
            if (rVal.code === 429 || (rVal.code === 200 && OoredooClient.isHtmlOrInvalidJson(rVal.body))) {
                return { success: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق." };
            }

            let combined = {};
            let planType = "Ooredoo";
            if (rVal.code === 200 && !OoredooClient.isHtmlOrInvalidJson(rVal.body)) {
                try {
                    const valJson = JSON.parse(rVal.body);
                    Object.assign(combined, valJson);
                    if (valJson.planType) planType = valJson.planType;
                } catch (e) {}
            }

            const rPkg = await this.smartGet(`${OOREDOO_BFF_BASE}/bundle/getActivePackages?msisdn=${normMsisdn}`, normMsisdn);
            if (rPkg.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.getDetails(normMsisdn, false);
            }
            if (rPkg.code === 200 && !OoredooClient.isHtmlOrInvalidJson(rPkg.body)) {
                try {
                    const trimmed = rPkg.body.trim();
                    if (trimmed.startsWith("[")) {
                        combined.packages = JSON.parse(trimmed);
                    } else if (trimmed.startsWith("{")) {
                        const pkgJson = JSON.parse(trimmed);
                        for (const k of Object.keys(pkgJson)) {
                            if (k !== "planType" && k !== "simType") combined[k] = pkgJson[k];
                        }
                    }
                } catch (e) {}
            }

            const rCvm = await this.smartGet(`${OOREDOO_BFF_BASE}/cvm/getCvmAllocations`, normMsisdn);
            if (rCvm.code === 200 && !OoredooClient.isHtmlOrInvalidJson(rCvm.body)) {
                try {
                    const trimmed = rCvm.body.trim();
                    if (trimmed.startsWith("[")) {
                        combined.cvmData = JSON.parse(trimmed);
                    } else if (trimmed.startsWith("{")) {
                        const cvmObj = JSON.parse(trimmed);
                        const arr = cvmObj.data || cvmObj.allocations || cvmObj.cvmAllocations;
                        if (Array.isArray(arr)) combined.cvmData = arr;
                        if (cvmObj.classicAllocations && !combined.classicAllocations) combined.classicAllocations = cvmObj.classicAllocations;
                        if (cvmObj.gamificationAllocations && !combined.gamificationAllocations) combined.gamificationAllocations = cvmObj.gamificationAllocations;
                    }
                } catch (e) {}
            }

            if (Object.keys(combined).length === 0) {
                const rInfo = await this.smartGet(`${OOREDOO_BFF_BASE}/userInfo?msisdn=${normMsisdn}`, normMsisdn);
                if (rInfo.code === 200 && !OoredooClient.isHtmlOrInvalidJson(rInfo.body)) {
                    try { combined = JSON.parse(rInfo.body); } catch (e) {}
                }
            }

            const rawBal = combined.balance ?? combined.mainBalance ?? combined.credit ?? combined.accountBalance ?? (combined.data && combined.data.balance) ?? 0;
            const mainBalance = parseFloat(String(rawBal).replace(",", ".")) || 0;

            let msg = `🔴 الشريحة: ${planType}\n💰 الرصيد الأساسي: ${mainBalance.toFixed(2)} دج\n\n📦 باقاتك الفعالة:\n`;

            const allBundles = [];
            const candidateArrays = [
                combined.packages,
                combined.activePackages,
                combined.classicAllocations,
                combined.gamificationAllocations,
                combined.cvmData,
                combined.allocations,
                Array.isArray(combined.data) ? combined.data : null
            ];
            for (const arr of candidateArrays) {
                if (Array.isArray(arr)) {
                    for (const item of arr) {
                        if (item && typeof item === "object") allBundles.push(item);
                    }
                }
            }

            let found = false;
            for (const b of allBundles) {
                const bName = b.commercialName || b.bundleName || b.name || b.title || b.label || b.description || b.offerName || b.code || "";
                const remVal = b.remaining ?? b.remainingValue ?? b.remainingAmount ?? b.value ?? b.balance;
                const unit = b.unit || b.usageUnit || b.measureUnit || "";
                const expiry = b.expiryDate || b.expirationDate || b.endDate || b.validUntil || "";

                if (!bName && remVal === undefined) continue;

                msg += `🔹 ${bName || "باقة أوريدو"}\n`;
                if (remVal !== undefined && remVal !== null && String(remVal).trim() !== "") {
                    msg += `  🌐 المتبقي: ${remVal} ${unit}\n`;
                }
                if (expiry) {
                    msg += `  ⏳ تنتهي: ${String(expiry).replace("T", " ").split(".")[0]}\n`;
                }
                msg += `➖\n`;
                found = true;
            }

            if (!found) msg += "🔸 لا توجد باقات مفعلة حالياً.";
            return { success: true, msg, newTokens: this.getTokensSnapshot() };
        } catch (e) {
            addLogEvent(`❌ [OOREDOO-DETAILS-ERR]: ${e.message}`);
            return { success: false, msg: "⛔ خطأ في الاتصال بخوادم أوريدو." };
        }
    }

    handlePurchaseResponse(r, offerLabel = "") {
        const body = r.body || "";
        const upper = body.toUpperCase();
        const isInsufficient = (str) =>
            str.includes("DYNAMIC_CREDIT_LIMIT_NOT_ENOUGH") ||
            str.includes("CREDIT BALANCE NOT ENOUGH") ||
            str.includes("CREDIT_LIMIT_NOT_ENOUGH") ||
            str.includes("INSUFFICIENT");

        if (r.code === 200 || r.code === 201) {
            if (OoredooClient.isHtmlOrInvalidJson(body)) {
                return { ok: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 200)." };
            }
            try {
                const trimmed = body.trim();
                if (trimmed.startsWith("{")) {
                    const j = JSON.parse(trimmed);
                    const statusStr = String(j.status || "").toUpperCase();
                    const okFlag = (j.success === undefined) ? true : Boolean(j.success);
                    if (statusStr === "FAILED" || statusStr === "ERROR" || !okFlag) {
                        if (isInsufficient(upper)) {
                            return { ok: false, msg: `⚠️ رصيدك غير كافٍ لتفعيل العرض${offerLabel ? ` (${offerLabel})` : ""}.` };
                        }
                        const errMsg = j.message || j.error || "فشل تفعيل الباقة.";
                        return { ok: false, msg: `❌ ${errMsg}` };
                    }
                }
            } catch (e) {}
            return { ok: true, msg: `✅ تم تفعيل عرض أوريدو بنجاح!${offerLabel ? `\n📦 ${offerLabel}` : ""}` };
        }

        if (r.code === 409 || isInsufficient(upper)) {
            return { ok: false, msg: `⚠️ رصيدك غير كافٍ لتفعيل العرض${offerLabel ? ` (${offerLabel})` : ""}.` };
        }
        if (r.code === 401) {
            return { ok: false, unauthorized: true, msg: "⚠️ انتهت الجلسة، يرجى تسجيل الدخول مجدداً." };
        }
        if (r.code === 429) {
            return { ok: false, msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 429)." };
        }
        return { ok: false, msg: `❌ خطأ في السيرفر (رمز: ${r.code}).` };
    }

    async purchaseDynamicBundle(phone, bundleCode, offerLabel = "", retry = true) {
        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);
        try {
            const payload = JSON.stringify({ bundleCode });
            const r = await this.smartPost(
                `${OOREDOO_BFF_BASE}/cvm/dynamic-bundle-purchase`,
                normMsisdn,
                payload,
                "application/json; charset=utf-8",
                this.accessToken
            );
            if (r.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.purchaseDynamicBundle(normMsisdn, bundleCode, offerLabel, false);
            }
            const parsed = this.handlePurchaseResponse(r, offerLabel);
            return { msg: parsed.msg, newTokens: this.getTokensSnapshot() };
        } catch (e) {
            return { msg: `⛔ خطأ في الاتصال بخوادم أوريدو.`, newTokens: null };
        }
    }

    async purchaseByopBundle(phone, byopPayload, offerLabel = "", retry = true) {
        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);
        try {
            const payloadStr = typeof byopPayload === "string" ? byopPayload : JSON.stringify(byopPayload);
            const r = await this.smartPost(
                `${OOREDOO_BFF_BASE}/bundle/purchase/byop`,
                normMsisdn,
                payloadStr,
                "application/json; charset=utf-8",
                this.accessToken
            );
            if (r.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.purchaseByopBundle(normMsisdn, byopPayload, offerLabel, false);
            }
            const parsed = this.handlePurchaseResponse(r, offerLabel);
            return { msg: parsed.msg, newTokens: this.getTokensSnapshot() };
        } catch (e) {
            return { msg: `⛔ خطأ في الاتصال بخوادم أوريدو.`, newTokens: null };
        }
    }

    async applySnapchat(phone, retry = true) {
        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);
        try {
            const r = await this.smartPost(
                `${OOREDOO_BFF_BASE}/snap-chat/apply`,
                normMsisdn,
                "{}",
                "application/json",
                this.accessToken
            );
            if (r.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.applySnapchat(normMsisdn, false);
                return { msg: "⚠️ انتهت الجلسة، يرجى تسجيل الدخول مجدداً.", newTokens: null };
            }
            if (r.code === 200 || r.code === 201) {
                if (OoredooClient.isHtmlOrInvalidJson(r.body)) {
                    return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 200).", newTokens: this.getTokensSnapshot() };
                }
                return { msg: "👻 تم تفعيل هدية سناب شات بنجاح! ✨", newTokens: this.getTokensSnapshot() };
            }
            if (r.code === 500) {
                return { msg: "⚠️ عرض سناب شات مفعل مسبقاً أو غير متاح حالياً لهذا الرقم (رمز: 500).", newTokens: this.getTokensSnapshot() };
            }
            if (r.code === 429) {
                return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 429).", newTokens: this.getTokensSnapshot() };
            }
            return { msg: `❌ خطأ في السيرفر (رمز: ${r.code}).`, newTokens: this.getTokensSnapshot() };
        } catch (e) {
            return { msg: "⛔ خطأ في الاتصال بخوادم أوريدو.", newTokens: null };
        }
    }

    async getGamificationStatus(phone, retry = true) {
        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);
        try {
            const r = await this.smartGet(`${OOREDOO_BFF_BASE}/gamification/status`, normMsisdn, this.accessToken);
            if (r.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.getGamificationStatus(normMsisdn, false);
            }
            if (r.code === 200 && !OoredooClient.isHtmlOrInvalidJson(r.body)) {
                try {
                    return { ok: true, data: JSON.parse(r.body) };
                } catch (e) {
                    return { ok: false, raw: r.body };
                }
            }
            return { ok: false, code: r.code };
        } catch (e) {
            return { ok: false };
        }
    }

    async playGamification(phone, retry = true) {
        const cachedRem = OoredooClient.formatRemainingDailyGift(this.lastGiftPlayedAt);
        if (cachedRem) {
            return {
                msg: `⏳ الهدية اليومية غير متاحة الآن.\nتكون الهدية اليومية متاحة بعد:\n${cachedRem}`,
                newTokens: this.getTokensSnapshot()
            };
        }

        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);
        const playPath = "/api/ooredoo-bff/gamification/play";

        try {
            let cp;
            try {
                cp = await this.checkpoint(normMsisdn, playPath, "GET");
            } catch (cpErr) {
                const m = cpErr.message || "";
                if (m.includes("200") || m.includes("الكثير من المحاولات")) {
                    return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق.", newTokens: this.getTokensSnapshot() };
                }
                return { msg: `⚠️ ${m || "تعذر تأمين جلسة الهدية اليومية."}`, newTokens: this.getTokensSnapshot() };
            }

            if (!cp.nonce || !cp.chronos) {
                return { msg: "⚠️ تعذر الحصول على رموز التحقق للهدية، يرجى المحاولة لاحقاً.", newTokens: this.getTokensSnapshot() };
            }

            const playResp = await this.executeGetDirect(`${OOREDOO_BFF_BASE}/gamification/play`, normMsisdn, {
                token: this.accessToken,
                nonce: cp.nonce,
                chronos: cp.chronos,
                cookie: cp.cookie
            });

            if (playResp.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.playGamification(normMsisdn, false);
                return { msg: "⚠️ انتهت الجلسة، يرجى تسجيل الدخول مجدداً.", newTokens: null };
            }

            if (playResp.code === 200 || playResp.code === 201) {
                if (OoredooClient.isHtmlOrInvalidJson(playResp.body)) {
                    return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 200).", newTokens: this.getTokensSnapshot() };
                }

                let giftName = "0Mo";
                let validityHour = 24;
                let saveTime = Date.now();

                try {
                    const j = JSON.parse(playResp.body);
                    const obj = (j.data && typeof j.data === "object") ? j.data : j;
                    giftName = String(obj.giftName || j.giftName || "0Mo").trim();
                    validityHour = Number(obj.validityHour ?? j.validityHour ?? 24) || 24;
                    const playedTime = obj.playedTime || j.playedTime || obj.lastPlayedTime || j.lastPlayedTime || "";
                    const parsedMs = OoredooClient.parseIsoToMillis(playedTime);
                    if (parsedMs > 0) saveTime = parsedMs;
                } catch (e) {}

                this.lastGiftPlayedAt = saveTime;

                if (giftName.toLowerCase() === "0mo") {
                    return {
                        msg: "☹️ حظ سيئ!\nلم تربح شيئاً اليوم، حاول غداً!",
                        newTokens: this.getTokensSnapshot()
                    };
                }

                return {
                    msg: `🎁 مبروك!\nلقد ربحت: ${giftName}\n⏳ صالحة لمدة ${validityHour} ساعة`,
                    newTokens: this.getTokensSnapshot()
                };
            }

            if (playResp.code === 500) {
                let saveTime = Date.now();
                let parsedFromServer = false;

                const st = await this.getGamificationStatus(normMsisdn, false);
                if (st.ok && st.data) {
                    const dataObj = (st.data.data && typeof st.data.data === "object") ? st.data.data : st.data;
                    const lp = dataObj.lastPlayedTime || dataObj.playedTime || "";
                    if (lp) {
                        const parsed = OoredooClient.parseIsoToMillis(lp);
                        if (parsed > 0) {
                            saveTime = parsed;
                            parsedFromServer = true;
                        }
                    }
                }

                if (!parsedFromServer && playResp.body && !OoredooClient.isHtmlOrInvalidJson(playResp.body)) {
                    try {
                        const ej = JSON.parse(playResp.body);
                        const ed = (ej.data && typeof ej.data === "object") ? ej.data : ej;
                        const lp = ed.lastPlayedTime || ed.playedTime || "";
                        const parsed = OoredooClient.parseIsoToMillis(lp);
                        if (parsed > 0) saveTime = parsed;
                    } catch (e) {}
                }

                this.lastGiftPlayedAt = saveTime;
                const remStr = OoredooClient.formatRemainingDailyGift(saveTime);
                if (remStr) {
                    return {
                        msg: `⏳ الهدية اليومية غير متاحة الآن.\nتكون الهدية اليومية متاحة بعد:\n${remStr}`,
                        newTokens: this.getTokensSnapshot()
                    };
                }
                return {
                    msg: "⏳ لقد استلمت الهدية اليومية بالفعل، حاول مجدداً غداً!",
                    newTokens: this.getTokensSnapshot()
                };
            }

            if (playResp.code === 429) {
                return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق (رمز: 429).", newTokens: this.getTokensSnapshot() };
            }

            return { msg: `❌ تعذر تفعيل الهدية اليومية (رمز: ${playResp.code}).`, newTokens: this.getTokensSnapshot() };
        } catch (e) {
            return { msg: "⛔ خطأ في الاتصال بخوادم أوريدو.", newTokens: null };
        }
    }

    static extractPowerSnakeItems(body) {
        if (OoredooClient.isHtmlOrInvalidJson(body)) return [];
        try {
            const parsed = JSON.parse(String(body).trim());
            let rawArr = null;
            if (Array.isArray(parsed)) rawArr = parsed;
            else if (parsed && typeof parsed === "object") {
                rawArr = parsed.gifts || parsed.items || (Array.isArray(parsed.data) ? parsed.data : null);
                if (!rawArr && parsed.data && typeof parsed.data === "object") {
                    rawArr = parsed.data.gifts || parsed.data.items;
                }
            }
            if (!Array.isArray(rawArr)) return [];
            return rawArr.filter(item => item && String(item.uuid || item.id || "").trim() !== "");
        } catch (e) {
            return [];
        }
    }

    async claimPowerSnakeGifts(phone, retry = true) {
        await this.ensureValidToken(phone);
        const { normMsisdn } = this.syncFromJwt(phone);
        const listUrl = `${OOREDOO_BFF_BASE}/gamification/power-snake?status=AVAILABLE`;

        try {
            const listRes = await this.smartGet(listUrl, normMsisdn, this.accessToken, {
                contentType: "application/json",
                accept: "application/json"
            });

            if (listRes.code === 401 && retry) {
                const ref = await this.refreshAuthToken(normMsisdn);
                if (ref.success) return await this.claimPowerSnakeGifts(normMsisdn, false);
                return { msg: "⚠️ انتهت الجلسة، يرجى تسجيل الدخول مجدداً.", newTokens: null };
            }
            if (listRes.code === 429 || (listRes.code === 200 && OoredooClient.isHtmlOrInvalidJson(listRes.body))) {
                return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق.", newTokens: null };
            }
            if (listRes.code !== 200) {
                return { msg: `⚠️ تعذر فحص نقاط Power of Snake (رمز: ${listRes.code}).`, newTokens: null };
            }

            const items = OoredooClient.extractPowerSnakeItems(listRes.body);
            if (items.length === 0) {
                return {
                    msg: "🐍 لا توجد هدايا Power of Snake متاحة للتفعيل حالياً في هذا الرقم.",
                    newTokens: this.getTokensSnapshot()
                };
            }

            const targetGift = items[0];
            const giftId = String(targetGift.uuid || targetGift.id).trim();
            const redeemUrl = `${OOREDOO_BFF_BASE}/gamification/power-snake/${giftId}/redeem`;
            const redeemRes = await this.smartPost(redeemUrl, normMsisdn, "{}", "application/json; charset=utf-8", this.accessToken);

            if ((redeemRes.code === 200 || redeemRes.code === 201) && !OoredooClient.isHtmlOrInvalidJson(redeemRes.body)) {
                let rewardText = "هدية إنترنت";
                try {
                    const rj = JSON.parse(redeemRes.body);
                    const rw = rj.assignedReward && rj.assignedReward.reward;
                    if (rw && rw["usage-value"]) {
                        rewardText = `${rw["usage-value"]} ${rw["usage-unit"] || "GB"}`;
                    }
                } catch (e) {}

                const remainingCount = items.length - 1;
                const extraNote = remainingCount > 0 ? `\n✨ ما زال لديك ${remainingCount} هدية أخرى متاحة، اضغط مرة أخرى لتفعيلها.` : "";
                return {
                    msg: `🎉 مبروك! تم تفعيل هدية Power of Snake بنجاح!\n🎁 الهدية: ${rewardText}${extraNote}`,
                    newTokens: this.getTokensSnapshot()
                };
            }

            if (redeemRes.code === 429 || (redeemRes.code === 200 && OoredooClient.isHtmlOrInvalidJson(redeemRes.body))) {
                return { msg: "⏳ الكثير من المحاولات، أعد المحاولة بعد 5 دقائق.", newTokens: null };
            }

            return {
                msg: `❌ تعذر تفعيل هدية Power of Snake (رمز: ${redeemRes.code}).`,
                newTokens: this.getTokensSnapshot()
            };
        } catch (e) {
            return { msg: "⛔ خطأ في الاتصال بخوادم أوريدو.", newTokens: null };
        }
    }
}

// =======================================================
// 🧠 Djezzy API Client (كما هو دون أي تغيير)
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
            httpsAgent: dzProxyAgent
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
            addLogEvent(`📡 إرسال OTP جازي للرقم: ${p}`);
            const payload = `msisdn=${p}&scope=smsotp&client_id=${DJEZZY_CLIENT_ID}`;
            const r = await this.axios.post("/mobile-api/oauth2/registration", payload, {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
            });
            return [200, 201, 204].includes(r.status);
        } catch (e) {
            addLogEvent(`❌ خطأ بروكسي في sendOtp: ${e.message}`);
            return false;
        }
    }

    async login(p, o) {
        p = this.normalizePhone(p);
        try {
            const payload = `grant_type=mobile&client_id=${DJEZZY_CLIENT_ID}&client_secret=${DJEZZY_CLIENT_SECRET}&scope=openid&mobileNumber=${p}&otp=${o}`;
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
        const payload = `scope=openid&client_secret=${DJEZZY_CLIENT_SECRET}&client_id=${DJEZZY_CLIENT_ID}&grant_type=refresh_token&refresh_token=${this.refreshToken}`;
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
                if (due > 0) msg += `💸 التسبيق (دين): ${due.toFixed(2)} دج\n`;
                msg += `\n📦 باقاتك الفعالة:\n`;

                const subsUrl = `/mobile-api/api/v1/subscribers/connected-products-balances/${msisdn}`;
                const subsRes = await this.axios.get(subsUrl);

                let subsList = [];
                if (subsRes && subsRes.status === 200 && subsRes.data) {
                    if (Array.isArray(subsRes.data)) subsList = subsRes.data;
                    else if (Array.isArray(subsRes.data.data)) subsList = subsRes.data.data;
                    else if (subsRes.data.data && Array.isArray(subsRes.data.data.connectedProducts)) subsList = subsRes.data.data.connectedProducts;
                    else if (Array.isArray(subsRes.data.connectedProducts)) subsList = subsRes.data.connectedProducts;
                }

                if (subsList.length === 0 && data && data.data) {
                    if (Array.isArray(data.data.connectedProducts)) subsList = data.data.connectedProducts;
                    else if (data.data.connectedProducts && Array.isArray(data.data.connectedProducts.data)) subsList = data.data.connectedProducts.data;
                    else if (Array.isArray(data.data['connected-products'])) subsList = data.data['connected-products'];
                    else if (Array.isArray(data.included)) subsList = data.included;
                }

                let foundBundles = false;
                if (subsList.length > 0) {
                    subsList.forEach(rawSub => {
                        if (!rawSub || rawSub.isPlaceholder) return;
                        const sub = rawSub.attributes ? { ...rawSub, ...rawSub.attributes } : rawSub;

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
// 🌐 خادم الويب وإدارة القوائم (جازي + أوريدو)
// =======================================================
const app = express();
app.use(bodyParser.json());

function loadData() { try { return JSON.parse(fs.readFileSync(DATA_FILE)); } catch (e) { return {}; } }
function saveData(d) { fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 4)); }
const userSteps = {};

function getMainMenuQR(operator = "djezzy") {
    if (operator === "ooredoo") {
        return [
            { "content_type": "text", "title": "💰 الرصيد (1)", "payload": "BALANCE" },
            { "content_type": "text", "title": "🌐 العروض (2)", "payload": "OFFERS" },
            { "content_type": "text", "title": "🎁 اليومية (3)", "payload": "OOREDOO_GIFT" },
            { "content_type": "text", "title": "🐍 Snake (4)", "payload": "OOREDOO_SNAKE" },
            { "content_type": "text", "title": "👻 سناب شات (5)", "payload": "OOREDOO_SNAP" },
            { "content_type": "text", "title": "🚪 خروج (6)", "payload": "LOGOUT" }
        ];
    }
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

function getMainMenuText(operator = "djezzy", account = null) {
    if (operator === "ooredoo") {
        let giftStatus = "";
        if (account && account.lastGiftPlayedAt) {
            const rem = OoredooClient.formatRemainingDailyGift(account.lastGiftPlayedAt);
            giftStatus = rem ? ` (⏳ بعد ${rem})` : " (✅ جاهزة)";
        }
        return "🔴 قائمة أوريدو — اختر من الأزرار أو أرسل الرقم:\n" +
               "1️⃣ الرصيد والباقات\n" +
               "2️⃣ عروض أوريدو\n" +
               `3️⃣ 🎁 الهدية اليومية${giftStatus}\n` +
               "4️⃣ 🐍 هدية Power of Snake\n" +
               "5️⃣ 👻 هدية سناب شات\n" +
               "6️⃣ تسجيل الخروج";
    }
    let txt = "👇 قائمة جازي — اختر من الأزرار أو أرسل الرقم:\n" +
              "1️⃣ الرصيد والباقات\n" +
              "2️⃣ عروض الإنترنت\n" +
              "3️⃣ هدية المشي (2GB)";
    if (isFridayAlgeria()) {
        txt += "\n5️⃣ 🕌 هدية الجمعة (6GB مجاناً)";
    }
    txt += "\n4️⃣ تسجيل الخروج";
    return txt;
}

function updateStoredTokens(db, psid, newTokens) {
    if (!newTokens || !db[psid]) return;
    if (newTokens.t) db[psid].token = newTokens.t;
    if (newTokens.rt) db[psid].refreshToken = newTokens.rt;
    if (newTokens.iid) db[psid].instanceId = newTokens.iid;
    if (newTokens.psig) db[psid].platformSig = newTokens.psig;
    if (newTokens.lastGiftPlayedAt) db[psid].lastGiftPlayedAt = newTokens.lastGiftPlayedAt;
    saveData(db);
}

app.get('/', (req, res) => {
    res.status(200).send(`
        <html dir="rtl" lang="ar">
        <head><meta charset="utf-8"><title>فحص بوت جازي وأوريدو</title></head>
        <body style="font-family: Tahoma, sans-serif; padding: 20px; background: #111; color: #eee;">
            <h2>🚀 لوحة فحص بوت جازي + أوريدو على Render</h2>
            <p><b>🔑 حالة التوكن:</b> ${botDiagnostics.fbTokenStatus}</p>
            <p><b>📄 الصفحة المربوطة:</b> ${botDiagnostics.pageName}</p>
            <p><b>🔔 اشتراك الرسائل:</b> ${botDiagnostics.webhookSubStatus}</p>
            <p><b>🌐 البروكسي الجزائري:</b> ${proxyUrl ? "✅ مفعل" : "❌ مفقود"}</p>
            <p><b>📦 العروض الديناميكية المحملة:</b> ${botDiagnostics.dynamicOffersCount}</p>
            <p><b>🔴 إجمالي عروض أوريدو الجاهزة:</b> ${getMergedOoredooOffers().length}</p>
            <hr>
            <h3>📋 آخر الأحداث:</h3>
            <pre style="background:#222; padding:15px; border-radius:8px; direction:ltr; text-align:left;">${botDiagnostics.lastEvents.join('\n') || 'لا توجد أحداث بعد...'}</pre>
        </body>
        </html>
    `);
});

app.get('/webhook', (req, res) => {
    if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === VERIFY_TOKEN) {
        res.status(200).send(req.query['hub.challenge']);
    } else res.sendStatus(403);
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
    } else res.sendStatus(404);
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

// عرض أقسام عروض أوريدو الأربعة (مناسب لـ Messenger و FB Lite)
async function sendOoredooOffersCategories(sender_psid) {
    const all = getMergedOoredooOffers();
    const cDaily = all.filter(o => o.category === "daily").length;
    const cWeekly = all.filter(o => o.category === "weekly").length;
    const cMonthly = all.filter(o => o.category === "monthly").length;
    const cSpecial = all.filter(o => o.category === "special").length;

    await callSendAPI(sender_psid, {
        "attachment": {
            "type": "template",
            "payload": {
                "template_type": "button",
                "text": "🔴 عروض أوريدو — اختر القسم:",
                "buttons": [
                    { "type": "postback", "title": truncateBtnTitle(`⚡ يومية (${cDaily})`), "payload": "OOREDOO_CAT_daily" },
                    { "type": "postback", "title": truncateBtnTitle(`📅 أسبوعية (${cWeekly})`), "payload": "OOREDOO_CAT_weekly" },
                    { "type": "postback", "title": truncateBtnTitle(`🗓️ شهرية (${cMonthly})`), "payload": "OOREDOO_CAT_monthly" }
                ]
            }
        }
    });

    await callSendAPI(sender_psid, {
        "attachment": {
            "type": "template",
            "payload": {
                "template_type": "button",
                "text": "📱 باقات السوشيال والعروض الخاصة:",
                "buttons": [
                    { "type": "postback", "title": truncateBtnTitle(`📱 سوشيال وخاصة (${cSpecial})`), "payload": "OOREDOO_CAT_special" }
                ]
            }
        },
        "quick_replies": getMainMenuQR("ooredoo")
    });
}

// عرض قائمة عروض قسم محدد من أوريدو
async function sendOoredooOffersByCategory(sender_psid, category) {
    const titles = {
        daily: "⚡ عروض أوريدو اليومية",
        weekly: "📅 عروض أوريدو الأسبوعية",
        monthly: "🗓️ عروض أوريدو الشهرية",
        special: "📱 عروض السوشيال والخاصة"
    };
    const items = getMergedOoredooOffers().filter(o => o.category === category);
    if (items.length === 0) {
        await callSendAPI(sender_psid, {
            "text": "🔸 لا توجد عروض متاحة في هذا القسم حالياً.",
            "quick_replies": getMainMenuQR("ooredoo")
        });
        return;
    }

    const headerTitle = titles[category] || "🔴 عروض أوريدو";
    for (let i = 0; i < items.length; i += 3) {
        const chunk = items.slice(i, i + 3);
        let descText = `${headerTitle} (${Math.floor(i / 3) + 1}):\n`;
        const buttons = chunk.map(offer => {
            const extraParts = [];
            if (offer.duration) extraParts.push(offer.duration);
            if (offer.price) extraParts.push(offer.price);
            if (offer.calls) extraParts.push(`📞 ${offer.calls}`);
            if (offer.sms) extraParts.push(`💬 ${offer.sms}`);
            const badge = offer.isNew ? "✨ " : "";
            descText += `• ${badge}${offer.name} — ${extraParts.join(" | ")}\n`;

            return {
                "type": "postback",
                "title": truncateBtnTitle(offer.btn || `${offer.name} (${offer.price})`),
                "payload": `BUY_OOREDOO_${offer.id}`
            };
        });

        const isLastChunk = (i + 3 >= items.length);
        const messagePayload = {
            "attachment": {
                "type": "template",
                "payload": {
                    "template_type": "button",
                    "text": descText.trim(),
                    "buttons": buttons
                }
            }
        };
        if (isLastChunk) {
            messagePayload.quick_replies = [
                { "content_type": "text", "title": "🔙 أقسام العروض", "payload": "OFFERS" },
                ...getMainMenuQR("ooredoo")
            ];
        }
        await callSendAPI(sender_psid, messagePayload);
    }
}

async function executeOoredooOfferPurchase(sender_psid, db, account, offerIdOrCode) {
    const allOffers = getMergedOoredooOffers();
    const matched = allOffers.find(
        o => o.id === offerIdOrCode || o.code.toLowerCase() === String(offerIdOrCode).toLowerCase()
    );

    if (!matched) {
        await callSendAPI(sender_psid, {
            "text": "⚠️ العرض المطلوب غير موجود أو تم تحديث القائمة، اختر العرض مجدداً.",
            "quick_replies": getMainMenuQR("ooredoo")
        });
        return;
    }

    const fullLabel = `${matched.name}${matched.duration ? ` - ${matched.duration}` : ""}${matched.price ? ` (${matched.price})` : ""}`;
    await callSendAPI(sender_psid, { "text": `⏳ جاري تفعيل: ${fullLabel}...` });

    const client = new OoredooClient(account);
    let res;
    if (matched.actionType === "snapchat") {
        res = await client.applySnapchat(account.phone);
    } else if (matched.actionType === "byop") {
        res = await client.purchaseByopBundle(account.phone, matched.code, fullLabel);
    } else {
        res = await client.purchaseDynamicBundle(account.phone, matched.code, fullLabel);
    }

    updateStoredTokens(db, sender_psid, res.newTokens);
    await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
}

async function handleMessage(sender_psid, received_message) {
    let text = received_message.text ? received_message.text.trim() : "";
    let lowerText = text.toLowerCase();
    let db = loadData();
    let payloadQR = received_message.quick_reply ? received_message.quick_reply.payload : "";

    if (lowerText === "إلغاء" || lowerText === "cancel" || lowerText === "0") {
        delete userSteps[sender_psid];
        const op = db[sender_psid] ? (db[sender_psid].operator || "djezzy") : null;
        await callSendAPI(sender_psid, {
            "text": "❌ تم الإلغاء.",
            "quick_replies": op ? getMainMenuQR(op) : undefined
        });
        return;
    }

    if (!db[sender_psid]) {
        const step = userSteps[sender_psid];

        if (step && step.type === "PHONE") {
            let cleanPhone = text.replace(/\s+/g, '');
            const op = detectOperator(cleanPhone);

            if (!op || !/^\d{9,12}$/.test(cleanPhone.replace(/^\+/, ""))) {
                await callSendAPI(sender_psid, { "text": "⚠️ رقم خاطئ. أدخل رقم جازي (07...) أو أوريدو (05...):" });
                return;
            }

            if (op === "djezzy") {
                let client = new DjezzyClient();
                let ok = await client.sendOtp(cleanPhone);
                if (ok) {
                    userSteps[sender_psid] = { type: "OTP", operator: "djezzy", phone: cleanPhone };
                    await callSendAPI(sender_psid, { "text": "📩 [جازي] تم إرسال الرمز، أرسل الكود الآن (أو 0 للإلغاء):" });
                } else {
                    await callSendAPI(sender_psid, { "text": "❌ فشل إرسال رمز جازي، تأكد من الرقم وحاول مجدداً." });
                }
            } else {
                await callSendAPI(sender_psid, { "text": "⏳ [أوريدو] جاري التحقق وإرسال رمز SMS..." });
                let client = new OoredooClient();
                let res = await client.sendOtp(cleanPhone);
                if (res.success) {
                    userSteps[sender_psid] = {
                        type: "OTP",
                        operator: "ooredoo",
                        phone: cleanPhone,
                        instanceId: res.instanceId,
                        platformSig: res.platformSig
                    };
                    await callSendAPI(sender_psid, { "text": "📩 [أوريدو] تم إرسال الرمز، أرسل الكود الآن (أو 0 للإلغاء):" });
                } else {
                    await callSendAPI(sender_psid, { "text": res.msg || "❌ فشل إرسال رمز أوريدو." });
                }
            }

        } else if (step && step.type === "OTP") {
            let cleanOtp = text.replace(/\D/g, '');
            if (!cleanOtp) {
                await callSendAPI(sender_psid, { "text": "⚠️ يرجى إرسال أرقام الكود فقط (أو 0 للإلغاء):" });
                return;
            }

            if (step.operator === "ooredoo") {
                let client = new OoredooClient({ instanceId: step.instanceId, platformSig: step.platformSig });
                let res = await client.login(step.phone, cleanOtp);
                if (res.success) {
                    db[sender_psid] = {
                        operator: "ooredoo",
                        phone: step.phone,
                        token: res.data.access_token,
                        refreshToken: res.data.refresh_token,
                        instanceId: res.data.instanceId,
                        platformSig: res.data.platformSig
                    };
                    saveData(db);
                    delete userSteps[sender_psid];
                    await callSendAPI(sender_psid, { "text": "✅ تم تسجيل الدخول لحساب أوريدو بنجاح!" });
                    await callSendAPI(sender_psid, { "text": getMainMenuText("ooredoo", db[sender_psid]), "quick_replies": getMainMenuQR("ooredoo") });
                } else {
                    await callSendAPI(sender_psid, { "text": res.msg || "❌ كود خاطئ، أعد إرساله أو أرسل 0 للإلغاء:" });
                }
            } else {
                let client = new DjezzyClient();
                let res = await client.login(step.phone, cleanOtp);
                if (res.success) {
                    db[sender_psid] = {
                        operator: "djezzy",
                        phone: step.phone,
                        token: res.data.access_token,
                        refreshToken: res.data.refresh_token
                    };
                    saveData(db);
                    delete userSteps[sender_psid];
                    await callSendAPI(sender_psid, { "text": "✅ تم تسجيل الدخول لحساب جازي بنجاح!" });
                    await callSendAPI(sender_psid, { "text": getMainMenuText("djezzy", db[sender_psid]), "quick_replies": getMainMenuQR("djezzy") });
                } else {
                    await callSendAPI(sender_psid, { "text": "❌ كود التفعيل خاطئ، أعد إرساله أو أرسل 0 للإلغاء:" });
                }
            }
        } else {
            userSteps[sender_psid] = { type: "PHONE" };
            await callSendAPI(sender_psid, { "text": "📱 مرحباً بك! أدخل رقمك للبدء:\n• جازي (07...)\n• أوريدو (05...)" });
        }
        return;
    }

    const account = db[sender_psid];
    const operator = account.operator || "djezzy";

    if (lowerText === "1" || lowerText.includes("رصيد") || payloadQR === "BALANCE") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري التحديث..." });
        const client = operator === "ooredoo" ? new OoredooClient(account) : new DjezzyClient(account);
        const res = await client.getDetails(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR(operator) });
    }
    else if (lowerText === "2" || lowerText.includes("عروض") || payloadQR === "OFFERS") {
        if (operator === "ooredoo") await sendOoredooOffersCategories(sender_psid);
        else await sendDjezzyOffers(sender_psid);
    }
    // --- اختصارات أقسام أوريدو النصية ---
    else if (operator === "ooredoo" && (lowerText === "يومية" || lowerText === "يومي")) {
        await sendOoredooOffersByCategory(sender_psid, "daily");
    }
    else if (operator === "ooredoo" && (lowerText === "أسبوعية" || lowerText === "اسبوعية" || lowerText === "أسبوعي")) {
        await sendOoredooOffersByCategory(sender_psid, "weekly");
    }
    else if (operator === "ooredoo" && (lowerText === "شهرية" || lowerText === "شهري")) {
        await sendOoredooOffersByCategory(sender_psid, "monthly");
    }
    else if (operator === "ooredoo" && (lowerText.includes("سوشيال") || lowerText.includes("خاصة") || lowerText.includes("واتساب") || lowerText.includes("فيسبوك") || lowerText.includes("يوتيوب") || lowerText.includes("انستا"))) {
        await sendOoredooOffersByCategory(sender_psid, "special");
    }
    // --- أوامر أوريدو ---
    else if (operator === "ooredoo" && (lowerText === "3" || lowerText.includes("هدية") || payloadQR === "OOREDOO_GIFT")) {
        const client = new OoredooClient(account);
        if (!OoredooClient.formatRemainingDailyGift(account.lastGiftPlayedAt)) {
            await callSendAPI(sender_psid, { "text": "⏳ جاري تفعيل الهدية اليومية لأوريدو..." });
        }
        const res = await client.playGamification(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
    }
    else if (operator === "ooredoo" && (lowerText === "4" || lowerText.includes("snake") || lowerText.includes("ثعبان") || payloadQR === "OOREDOO_SNAKE")) {
        await callSendAPI(sender_psid, { "text": "⏳ جاري فحص وتفعيل هدايا Power of Snake..." });
        const client = new OoredooClient(account);
        const res = await client.claimPowerSnakeGifts(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
    }
    else if (operator === "ooredoo" && (lowerText === "5" || lowerText.includes("سناب") || lowerText.includes("snap") || payloadQR === "OOREDOO_SNAP")) {
        await callSendAPI(sender_psid, { "text": "⏳ جاري تفعيل هدية سناب شات..." });
        const client = new OoredooClient(account);
        const res = await client.applySnapchat(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
    }
    else if (operator === "ooredoo" && (lowerText === "6" || lowerText.includes("خروج") || payloadQR === "LOGOUT")) {
        delete db[sender_psid];
        saveData(db);
        delete userSteps[sender_psid];
        await callSendAPI(sender_psid, { "text": "🔒 تم تسجيل الخروج بنجاح. أرسل أي رسالة للدخول مجدداً." });
    }
    // --- أوامر جازي ---
    else if (operator === "djezzy" && (lowerText === "3" || lowerText.includes("مشي") || payloadQR === "WALK" || (lowerText.includes("هدية") && !lowerText.includes("جمع") && !lowerText.includes("6")))) {
        await callSendAPI(sender_psid, { "text": "⏳ جاري تفعيل هدية 2GB..." });
        const client = new DjezzyClient(account);
        const res = await client.activateWalkWin(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("djezzy") });
    }
    else if (operator === "djezzy" && (payloadQR === "FRIDAY_6G" || lowerText === "5" || lowerText === "giftwalkwin6gday" || lowerText.includes("جمع") || lowerText.includes("6gb") || lowerText.includes("6g"))) {
        if (!isFridayAlgeria()) {
            await callSendAPI(sender_psid, {
                "text": "⏳ هدية الجمعة (6GB) تتوفر يوم الجمعة فقط من منتصف الليل (00:00) حتى نهاية اليوم (23:59).",
                "quick_replies": getMainMenuQR("djezzy")
            });
            return;
        }
        await callSendAPI(sender_psid, { "text": "⏳ جاري فحص وتفعيل هدية الجمعة (6GB)..." });
        const client = new DjezzyClient(account);
        const res = await client.activateFridayReward(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("djezzy") });
    }
    else if (operator === "djezzy" && (lowerText === "4" || lowerText.includes("خروج") || payloadQR === "LOGOUT")) {
        delete db[sender_psid];
        saveData(db);
        delete userSteps[sender_psid];
        await callSendAPI(sender_psid, { "text": "🔒 تم تسجيل الخروج بنجاح. أرسل أي رسالة للدخول مجدداً." });
    }
    else {
        if (operator === "djezzy") {
            let matchedOfferCode = null;
            for (let code in OFFERS_LIST) {
                if (lowerText === code.toLowerCase()) { matchedOfferCode = code; break; }
            }
            if (matchedOfferCode) {
                let offer = OFFERS_LIST[matchedOfferCode];
                await callSendAPI(sender_psid, { "text": `⏳ تفعيل: ${offer.name}...` });
                let client = new DjezzyClient(account);
                let res = await client.activateInternetOffer(account.phone, matchedOfferCode);
                updateStoredTokens(db, sender_psid, res.newTokens);
                await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("djezzy") });
                return;
            }
        } else if (operator === "ooredoo") {
            const matchedOoredoo = getMergedOoredooOffers().find(o => o.code.toLowerCase() === lowerText);
            if (matchedOoredoo) {
                await executeOoredooOfferPurchase(sender_psid, db, account, matchedOoredoo.id);
                return;
            }
        }
        await callSendAPI(sender_psid, { "text": getMainMenuText(operator, account), "quick_replies": getMainMenuQR(operator) });
    }
}

async function sendDjezzyOffers(sender_psid) {
    const offerKeys = Object.keys(OFFERS_LIST);
    for (let i = 0; i < offerKeys.length; i += 3) {
        const chunk = offerKeys.slice(i, i + 3);
        const buttons = chunk.map(code => ({
            "type": "postback",
            "title": truncateBtnTitle(OFFERS_LIST[code].name),
            "payload": `BUY_${code}`
        }));
        const isLastChunk = (i + 3 >= offerKeys.length);
        const messagePayload = {
            "attachment": {
                "type": "template",
                "payload": {
                    "template_type": "button",
                    "text": `👇 عروض جازي (${Math.floor(i / 3) + 1}):`,
                    "buttons": buttons
                }
            }
        };
        if (isLastChunk) messagePayload.quick_replies = getMainMenuQR("djezzy");
        await callSendAPI(sender_psid, messagePayload);
    }
}

async function handlePostback(sender_psid, received_postback) {
    let payload = received_postback.payload;
    let db = loadData();
    if (payload === "START_LOGIN" || payload === "LOGIN") {
        userSteps[sender_psid] = { type: "PHONE" };
        await callSendAPI(sender_psid, { "text": "📱 أدخل رقم جازي (07...) أو أوريدو (05...):" });
        return;
    }
    if (!db[sender_psid]) {
        userSteps[sender_psid] = { type: "PHONE" };
        await callSendAPI(sender_psid, { "text": "⚠️ سجل دخولك أولاً. أدخل رقمك (07... أو 05...):" });
        return;
    }

    const account = db[sender_psid];
    const operator = account.operator || "djezzy";

    if (payload === "GET_BALANCE" || payload === "BALANCE") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري التحديث..." });
        const client = operator === "ooredoo" ? new OoredooClient(account) : new DjezzyClient(account);
        const res = await client.getDetails(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR(operator) });
    } else if (payload === "GET_OFFERS" || payload === "OFFERS") {
        if (operator === "ooredoo") await sendOoredooOffersCategories(sender_psid);
        else await sendDjezzyOffers(sender_psid);
    } else if (payload.startsWith("OOREDOO_CAT_") && operator === "ooredoo") {
        const cat = payload.replace("OOREDOO_CAT_", "").trim();
        await sendOoredooOffersByCategory(sender_psid, cat);
    } else if (payload === "OOREDOO_GIFT" && operator === "ooredoo") {
        const client = new OoredooClient(account);
        if (!OoredooClient.formatRemainingDailyGift(account.lastGiftPlayedAt)) {
            await callSendAPI(sender_psid, { "text": "⏳ جاري تفعيل الهدية اليومية لأوريدو..." });
        }
        const res = await client.playGamification(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
    } else if (payload === "OOREDOO_SNAKE" && operator === "ooredoo") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري فحص وتفعيل هدايا Power of Snake..." });
        const client = new OoredooClient(account);
        const res = await client.claimPowerSnakeGifts(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
    } else if (payload === "OOREDOO_SNAP" && operator === "ooredoo") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري تفعيل هدية سناب شات..." });
        const client = new OoredooClient(account);
        const res = await client.applySnapchat(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("ooredoo") });
    } else if (payload === "WALK" && operator === "djezzy") {
        await callSendAPI(sender_psid, { "text": "⏳ جاري التفعيل..." });
        const client = new DjezzyClient(account);
        const res = await client.activateWalkWin(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("djezzy") });
    } else if (payload === "FRIDAY_6G" && operator === "djezzy") {
        if (!isFridayAlgeria()) {
            await callSendAPI(sender_psid, {
                "text": "⏳ هدية الجمعة (6GB) تتوفر يوم الجمعة فقط من منتصف الليل (00:00) حتى نهاية اليوم (23:59).",
                "quick_replies": getMainMenuQR("djezzy")
            });
            return;
        }
        await callSendAPI(sender_psid, { "text": "⏳ جاري فحص وتفعيل هدية الجمعة (6GB)..." });
        const client = new DjezzyClient(account);
        const res = await client.activateFridayReward(account.phone);
        updateStoredTokens(db, sender_psid, res.newTokens);
        await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("djezzy") });
    } else if (payload === "LOGOUT") {
        delete db[sender_psid];
        saveData(db);
        delete userSteps[sender_psid];
        await callSendAPI(sender_psid, { "text": "🔒 تم الخروج." });
    } else if (payload.startsWith("BUY_OOREDOO_") && operator === "ooredoo") {
        const offerId = payload.replace("BUY_OOREDOO_", "").trim();
        await executeOoredooOfferPurchase(sender_psid, db, account, offerId);
    } else if (payload.startsWith("BUY_") && operator === "djezzy") {
        try {
            let code = payload.split("BUY_")[1].trim();
            let offer = OFFERS_LIST[code];
            if (!offer) return;
            await callSendAPI(sender_psid, { "text": `⏳ تفعيل: ${offer.name}...` });
            let client = new DjezzyClient(account);
            let res = await client.activateInternetOffer(account.phone, code);
            updateStoredTokens(db, sender_psid, res.newTokens);
            await callSendAPI(sender_psid, { "text": res.msg, "quick_replies": getMainMenuQR("djezzy") });
        } catch (err) {
            await callSendAPI(sender_psid, { "text": "❌ حدث خطأ.", "quick_replies": getMainMenuQR("djezzy") });
        }
    }
}

// =======================================================
// 🔔 الفحص التلقائي لهدية الجمعة (لأرقام جازي فقط)
// =======================================================
async function checkAllSavedNumbersFriday() {
    if (!isFridayAlgeria()) return;
    let db = loadData();
    let todayKey = getTodayKeyAlgeria();
    let updated = false;

    for (let psid of Object.keys(db)) {
        let acc = db[psid];
        if (!acc || !acc.phone || !acc.token) continue;
        const clean = String(acc.phone).replace(/\D/g, "");
        if (acc.operator === "ooredoo" || clean.startsWith("2135") || clean.startsWith("05")) continue;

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
                    "quick_replies": getMainMenuQR("djezzy")
                });
            }
        } catch (e) {}
    }
    if (updated) saveData(db);
}

setInterval(checkAllSavedNumbersFriday, 30 * 60 * 1000);
setInterval(fetchDynamicOffers, 30 * 60 * 1000);

app.listen(PORT, async () => {
    addLogEvent(`🚀 البوت يعمل الآن (جازي + أوريدو) على المنفذ ${PORT}`);
    await verifyAndSubscribeFacebook();
    await fetchDynamicOffers();
    if (isFridayAlgeria()) checkAllSavedNumbersFriday();
});
