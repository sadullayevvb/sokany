const { list } = require("@vercel/blob");
const fs = require("fs");
const path = require("path");
module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const manifest = () => JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/products/products_manifest.json"), "utf8"));
  try {
    // Blob is the live editable catalog when available; static manifest keeps storefront online if Blob is temporarily unavailable.
    try {
      const found = await list({ prefix: "sokany/state.json", limit: 1 });
      if (found.blobs?.length) {
        const r = await fetch(found.blobs[0].url);
        if (r.ok) {
          const state = await r.json();
          if (Array.isArray(state.products)) return res.status(200).json({ products: state.products, updatedAt: state.updatedAt || null, source: "blob" });
        }
      }
    } catch (blobError) {
      console.error("Catalog Blob fallback:", blobError?.message || blobError);
    }
    return res.status(200).json({ products: manifest(), updatedAt: null, source: "manifest" });
  } catch (e) {
    console.error("Catalog read error:", e);
    return res.status(500).json({ error: "Katalogni yuklashda xatolik" });
  }
};
