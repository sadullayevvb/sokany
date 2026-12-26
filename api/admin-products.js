const { put, list } = require("@vercel/blob");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const ADMIN_IDS = new Set([...(String(process.env.ADMIN_TELEGRAM_IDS || process.env.ADMIN_TELEGRAM_ID || "6154625204").split(",")), "6154625204", "6236036223", "6690880164"].map(x => x.trim()).filter(Boolean));

function authError(initData, token) {
  if (!initData || !token) return "Telegram sessiyasi topilmadi.";
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  const date = Number(p.get("auth_date") || 0);
  if (!hash || !date || Math.abs(Date.now()/1000-date) > 86400) return "Telegram sessiyasi eskirgan.";
  let user;
  try { user = JSON.parse(p.get("user") || "{}"); } catch { return "Telegram foydalanuvchisi noto‘g‘ri."; }
  if (!ADMIN_IDS.has(String(user.id || ""))) return "Admin ruxsati yo‘q.";
  p.delete("hash");
  const data = [...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n");
  const secret = crypto.createHmac("sha256","WebAppData").update(token).digest();
  const digest = crypto.createHmac("sha256",secret).update(data).digest("hex");
  const a=Buffer.from(digest,"hex"), b=Buffer.from(hash,"hex");
  if (a.length!==b.length || !crypto.timingSafeEqual(a,b)) return "Telegram imzosi mos kelmadi.";
  return null;
}
async function readProducts() {
  const found=await list({prefix:"sokany/state-",limit:100});
  const reset=JSON.parse(fs.readFileSync(path.join(process.cwd(),"public/products/catalog_reset.json"),"utf8"));
  const resetTime=new Date(reset.resetAt||0).getTime();
  const blobs=(found.blobs||[]).filter(b=>(b.pathname||"").startsWith("sokany/state-")&&(b.pathname||"").endsWith(".json")&&Number.isFinite(Number((b.pathname||"").slice("sokany/state-".length,-5)))&&new Date(b.uploadedAt||0).getTime()>=resetTime);
  blobs.sort((a,b)=>new Date(b.uploadedAt||0)-new Date(a.uploadedAt||0)||(b.pathname||"").localeCompare(a.pathname||""));
  if(blobs.length) {
    const r=await fetch(blobs[0].url,{cache:"no-store"});
    if(r.ok) { const state=await r.json(); if(Array.isArray(state.products)) return state.products; }
  }
  // Backward compatibility with the original fixed-name state file.
  const legacy={blobs:[]}; // Ignore pre-reset catalog state.
  const old=(legacy.blobs||[]).find(b=>b.pathname==="sokany/state.json");
  if(old) {
    const r=await fetch(old.url,{cache:"no-store"});
    if(r.ok) { const state=await r.json(); if(Array.isArray(state.products)) return state.products; }
  }
  return JSON.parse(fs.readFileSync(path.join(process.cwd(),"public/products/products_manifest.json"),"utf8"));
}
async function saveProducts(products) {
  const key="sokany/state-"+Date.now()+".json";
  await put(key,JSON.stringify({products,updatedAt:new Date().toISOString()}),{
    access:"public",addRandomSuffix:false,contentType:"application/json",cacheControlMaxAge:0
  });
}
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET" && req.method!=="POST") return res.status(405).json({ok:false,error:"Method not allowed"});
  const token=process.env.BOT_TOKEN_sokany || process.env.BOT_TOKEN;
  const init=req.headers["x-telegram-init-data"] || req.body?.initData;
  const error=authError(init,token);
  if(error) return res.status(403).json({ok:false,error});
  try {
    const products=await readProducts();
    if(req.method==="GET") return res.status(200).json({ok:true,products});
    const index=Number(req.body?.index);
    if(!Number.isInteger(index) || index<0 || index>=products.length) return res.status(400).json({ok:false,error:"Mahsulot topilmadi. Sahifani yangilang."});
    if(req.body?.action==="delete") {
      const removed=products.splice(index,1)[0];
      await saveProducts(products);
      return res.status(200).json({ok:true,deleted:true,product:removed,total:products.length});
    }
    const p=products[index];
    const article=String(req.body?.article ?? "").trim();
    const name=String(req.body?.name ?? "").trim();
    const priceText=String(req.body?.price ?? "").trim().replace(/\s/g,"").replace(",",".");
    const price=Number(priceText);
    if(!article || !name || !priceText || !Number.isFinite(price) || price<0) return res.status(400).json({ok:false,error:"Nom, artikul va narxni to‘g‘ri kiriting."});
    p.article=article;
    p.name=name;
    p.price=price;
    const imageData=String(req.body?.imageData || "");
    if(imageData) {
      const match=imageData.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if(!match) return res.status(400).json({ok:false,error:"Faqat JPG, PNG yoki WEBP rasm yuklang."});
      const buffer=Buffer.from(match[2],"base64");
      if(buffer.length>3*1024*1024) return res.status(413).json({ok:false,error:"Rasm 3 MB dan kichik bo‘lishi kerak."});
      const ext=match[1]==="image/png"?"png":match[1]==="image/webp"?"webp":"jpg";
      const uploaded=await put("sokany/product-images/"+encodeURIComponent(article)+"-"+Date.now()+"."+ext,buffer,{
        access:"public",addRandomSuffix:true,contentType:match[1]
      });
      p.image=uploaded.url;
    }
    await saveProducts(products);
    return res.status(200).json({ok:true,product:p,updatedAt:new Date().toISOString()});
  } catch(e) {
    console.error("Admin product error",e);
    return res.status(500).json({ok:false,error:"Saqlashda xatolik: "+(e.message||"")});
  }
};
