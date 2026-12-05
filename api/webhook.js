const API = "https://api.telegram.org";
const ADMIN_ID = 6154625204;
const MINI_APP_URL = "https://sokany-ten.vercel.app";

async function telegram(method, payload) {
  const token = process.env.BOT_TOKEN_sokany || process.env.BOT_TOKEN;
  if (!token) throw new Error("BOT_TOKEN is not configured");
  const r = await fetch(`${API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}

async function sendStart(chatId, isAdmin) {
  const text = isAdmin
    ? "Assalomu alaykum, admin! Katalog va admin funksiyalarini ochish uchun quyidagi tugmani bosing."
    : "Sokany do‘koniga xush kelibsiz! Mahsulotlarni ko‘rish va buyurtma berish uchun quyidagi tugmani bosing.";
  // Remove the old persistent reply keyboard so customers cannot keep opening its stale button.
  await telegram("sendMessage", {
    chat_id: chatId,
    text: "Yangilangan Mini App tugmasi tayyor.",
    reply_markup: { remove_keyboard: true }
  });
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: {
      inline_keyboard: [[{
        text: "📦 Katalogni ochish",
        web_app: { url: MINI_APP_URL }
      }]]
    }
  });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Sokany webhook is online");
  try {
    const m = req.body?.message;
    if (m?.chat?.id) {
      const chatId = m.chat.id;
      const isAdmin = Number(m.from?.id) === ADMIN_ID;
      if (m.text === "/start") {
        await sendStart(chatId, isAdmin);
      } else if (m.document && isAdmin) {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Excel narxlarini Mini App ichidagi Admin bo‘limi orqali tekshiring."
        });
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(200).json({ ok: false, error: e.message });
  }
};
