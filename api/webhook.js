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
    ? "Assalomu alaykum, admin! Katalog va admin funksiyalarini pastdagi Web App tugmasi orqali oching."
    : "Sokany do‘koniga xush kelibsiz! Mahsulotlarni ko‘rish va buyurtma berish uchun pastdagi tugmani bosing.";
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: {
      keyboard: [[{
        text: "📦 Katalogni ko‘rish",
        web_app: { url: MINI_APP_URL }
      }]],
      resize_keyboard: true,
      is_persistent: true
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
          text: "Excel narxlarini admin sahifasidagi Web App orqali tekshiring."
        });
      } else if (m.text === "📦 Katalogni ko‘rish") {
        await sendStart(chatId, isAdmin);
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(200).json({ ok: false, error: e.message });
  }
};
