const { put, list } = require("@vercel/blob");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const ADMIN_IDS = new Set([...(String(process.env.ADMIN_TELEGRAM_IDS || process.env.ADMIN_TELEGRAM_ID || "6154625204").split(",")), "6154625204", "6236036223", "6690880164"].map(x => x.trim()).filter(Boolean));

function validateTelegramInitData(initData, token) {
  if (!initData) return "Telegram initData kelmadi. Mini Appni bot ichidagi tugma orqali oching.";
  if (!token) return "Vercel sozlamasida BOT_TOKEN_sokany yoki BOT_TOKEN topilmadi.";
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return "Telegram tasdiqlash imzosi topilmadi. Mini Appni yopib qayta oching.";
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Math.abs(Date.now()/1000 - authDate) > 86400) return "Telegram sessiyasi eskirgan. Mini Appni yopib qayta oching.";
  let user;
  try { user = JSON.parse(params.get("user") || "{}"); } catch { return "Telegram foydalanuvchi ma’lumoti noto‘g‘ri."; }
  if (!ADMIN_IDS.has(String(user.id || ""))) return "Bu Telegram akkaunt admin ro‘yxatidagi ID bilan mos emas. Admin ID sozlamasini tekshirish kerak.";
  params.delete("hash");
  const data = [...params.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const digest = crypto.createHmac("sha256", secret).update(data).digest("hex");
  const expected = Buffer.from(digest, "hex");
  const received = Buffer.from(hash, "hex");
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return "Telegram imzosi BOT_TOKEN bilan mos kelmadi. Vercel bot tokenini tekshirish kerak.";
  return null;
}
function key(v) { return String(v ?? "").trim().toUpperCase().replace(/\s+/g, ""); }
function nameKey(v) { return String(v ?? "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ""); }
function priceOf(v) {
  const n = Number(String(v ?? "").replace(/[^0-9.,-]/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "same-origin");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ok:false,error:"Method not allowed"});
  const token = process.env.BOT_TOKEN_sokany || process.env.BOT_TOKEN;
  const authError = validateTelegramInitData(req.body?.initData || req.headers?.["x-telegram-init-data"], token);
  if (authError) return res.status(403).json({ok:false,error:authError});
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 3000) return res.status(400).json({ok:false,error:"Excel ma’lumotlari topilmadi"});
  try {
    const found = await list({prefix:"sokany/state-",limit:100});
    const reset = JSON.parse(fs.readFileSync(path.join(process.cwd(),"public/products/catalog_reset.json"),"utf8"));
    const resetTime = new Date(reset.resetAt || 0).getTime();
    const versions = (found.blobs || []).filter(b => (b.pathname || "").startsWith("sokany/state-") && (b.pathname || "").endsWith(".json") && Number.isFinite(Number((b.pathname || "").slice("sokany/state-".length,-5))) && new Date(b.uploadedAt || 0).getTime() >= resetTime);
    versions.sort((a,b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0) || (b.pathname || "").localeCompare(a.pathname || ""));
    let products = [];
    if (versions.length) {
      const latest = await fetch(versions[0].url,{cache:"no-store"});
      if (latest.ok) products = (await latest.json()).products || [];
    }
    if (!products.length) {
      const legacy = { blobs: [] }; // Ignore pre-reset catalog state.
      const old = (legacy.blobs || []).find(b => b.pathname === "sokany/state.json");
      if (old) {
        const response = await fetch(old.url,{cache:"no-store"});
        if (response.ok) products = (await response.json()).products || [];
      }
    }
    if (!products.length) products = JSON.parse(fs.readFileSync(path.join(process.cwd(),"public/products/products_manifest.json"),"utf8"));

    const groups = new Map();
    let skipped = 0;
    for (const row of rows) {
      const article = String(row.article || "").trim();
      const name = String(row.name || "").trim();
      const price = priceOf(row.price);
      if (!article || price === null) { skipped++; continue; }
      const k = key(article);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({article,name,price});
    }

    let updated = 0, added = 0;
    for (const [articleKey, incoming] of groups) {
      const candidates = products.map((p,i)=>({p,i})).filter(x=>key(x.p.article)===articleKey);
      const used = new Set();
      for (const row of incoming) {
        let target = null;
        const nk = nameKey(row.name);
        const exact = candidates.filter(x=>!used.has(x.i) && nk && nameKey(x.p.name)===nk);
        if (exact.length === 1) target = exact[0];
        else if (incoming.length === 1 && candidates.length === 1) target = candidates[0];
        else if (incoming.length === 1 && candidates.length > 1) {
          const partial = candidates.filter(x=>!used.has(x.i) && nk && (nameKey(x.p.name).includes(nk) || nk.includes(nameKey(x.p.name))));
          if (partial.length === 1) target = partial[0];
        }
        if (target) {
          target.p.price = row.price;
          if (row.name) target.p.name = row.name;
          used.add(target.i);
          updated++;
        } else if (candidates.length === 0) {
          products.push({category:"imported",article:row.article,name:row.name || row.article,image:null,price:row.price});
          added++;
        } else {
          skipped++;
        }
      }
    }

    await put("sokany/state-"+Date.now()+".json",JSON.stringify({products,updatedAt:new Date().toISOString()}),{access:"public",addRandomSuffix:false,contentType:"application/json",cacheControlMaxAge:0});
    return res.status(200).json({ok:true,updated,added,skipped,total:products.length,updatedAt:new Date().toISOString()});
  } catch(e) {
    console.error("Excel import error",e);
    return res.status(500).json({ok:false,error:"Katalogni saqlashda xatolik: "+(e.message||"")});
  }
};
