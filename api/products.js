const { list } = require("@vercel/blob");
const fs = require("fs");
const path = require("path");

async function latestState() {
  const found = await list({ prefix: "sokany/state-", limit: 100 });
  const reset = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/products/catalog_reset.json"), "utf8"));
  const resetTime = new Date(reset.resetAt || 0).getTime();
  const blobs = (found.blobs || []).filter(b => /^sokany\/state-\d+\.json$/.test(b.pathname || "") && new Date(b.uploadedAt || 0).getTime() >= resetTime);
  blobs.sort((a, b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0) || (b.pathname || "").localeCompare(a.pathname || ""));
  if (blobs.length) {
    const response = await fetch(blobs[0].url, { cache: "no-store" });
    if (response.ok) {
      const state = await response.json();
      if (Array.isArray(state.products)) return state;
    }
  }
  // Backward compatibility with the original fixed-name state file.
  const legacy = { blobs: [] }; // Ignore pre-reset catalog state.
  const old = (legacy.blobs || []).find(b => b.pathname === "sokany/state.json");
  if (old) {
    const response = await fetch(old.url, { cache: "no-store" });
    if (response.ok) {
      const state = await response.json();
      if (Array.isArray(state.products)) return state;
    }
  }
  return null;
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/products/products_manifest.json"), "utf8"));
    const state = await latestState();
    if (state) {
      // Keep live names/prices, but restore the canonical GitHub image paths.
      // Blob state created by earlier imports may have empty image fields.
      const byKey = new Map(manifest.map(p => [String(p.article || "").trim().toUpperCase() + "|" + String(p.name || "").trim().toLowerCase(), p.image]));
      const products = state.products.map((p, i) => {
        const key = String(p.article || "").trim().toUpperCase() + "|" + String(p.name || "").trim().toLowerCase();
        const manifestImage = byKey.get(key) || manifest[i]?.image || "";
        // Always prefer the GitHub manifest path; old Blob image URLs point to deleted paths.
        const image = manifestImage || "";
        return { ...p, image };
      });
      return res.status(200).json({ products, updatedAt: state.updatedAt || null, source: "blob+manifest-images" });
    }
    return res.status(200).json({ products: manifest, updatedAt: null, source: "manifest" });
  } catch (e) {
    console.error("Catalog read error:", e);
    return res.status(500).json({ error: "Katalogni yuklashda xatolik" });
  }
};
