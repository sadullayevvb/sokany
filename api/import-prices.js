const { put, list } = require("@vercel/blob");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const ADMIN_ID = "6154625204";

function validTelegramInitData(initData, token) {
  if (!initData || !token) return false;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return false;
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Math.abs(Date.now()/1000 - authDate) > 86400) return false;
  const userText = params.get("user");
  try { if (String(JSON.parse(userText || "{}").id) !== ADMIN_ID) return false; } catch { return false; }
  params.delete("hash");
  const data = [...params.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const digest = crypto.createHmac("sha256", secret).update(data).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(hash));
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
  if (!validTelegramInitData(req.body?.initData, token)) return res.status(403).json({ok:false,error:"Admin Telegram akkaunti tasdiqlanmadi. Mini App ichidan qayta kiring."});
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 3000) return res.status(400).json({ok:false,error:"Excel ma’lumotlari topilmadi"});
  try {
    const found = await list({prefix:"sokany/state.json",limit:1});
    let products = [];
    if (found.blobs?.length) {
      const old = await fetch(found.blobs[0].url);
      if (old.ok) products = (await old.json()).products || [];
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
          // Same article has multiple colour/name variants; never guess which catalog item to overwrite.
          skipped++;
        }
      }
    }

    await put("sokany/state.json",JSON.stringify({products,updatedAt:new Date().toISOString()}),{access:"public",addRandomSuffix:false,allowOverwrite:true,contentType:"application/json"});
    return res.status(200).json({ok:true,updated,added,skipped,total:products.length,updatedAt:new Date().toISOString()});
  } catch(e) {
    console.error("Excel import error",e);
    return res.status(500).json({ok:false,error:"Katalogni saqlashda xatolik: "+(e.message||"")});
  }
};
