const { list } = require("@vercel/blob");
const fs = require("fs");
const path = require("path");
module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const found = await list({ prefix: "sokany/state.json", limit: 1 });
    if (found.blobs?.length) {
      const r = await fetch(found.blobs[0].url);
      if (!r.ok) throw new Error("Catalog storage unavailable");
      const state = await r.json();
      return res.status(200).json({ products: state.products || [], updatedAt: state.updatedAt || null });
    }
    const products = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/products/products_manifest.json"), "utf8"));
    return res.status(200).json({ products, updatedAt: null });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Katalogni yuklashda xatolik" });
  }
};
