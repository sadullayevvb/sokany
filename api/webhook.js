const API = "https://api.telegram.org";
const ADMIN_IDS = ["6154625204", "6236036223"];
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

async function notifyAdmins(text) {
  const results = await Promise.allSettled(ADMIN_IDS.map(chat_id =>
    telegram("sendMessage", { chat_id, text, disable_web_page_preview: true })
  ));
  const failed = results.filter(x => x.status === "rejected");
  if (failed.length === results.length) throw failed[0].reason;
  if (failed.length) console.error("Some admin notifications failed:", failed.map(x => x.reason?.message));
}

async function sendStart(chatId, isAdmin) {
  const text = isAdmin
    ? "Assalomu alaykum, admin! Mijozlar xabarlari ikkala adminga ham yuboriladi. Javob berish uchun mijoz xabariga Reply qiling."
    : "Sokany do‘koniga xush kelibsiz! Mahsulotlarni ko‘rish va buyurtma berish uchun quyidagi tugmani bosing.";
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: { inline_keyboard: [[{ text: "📦 Katalogni ochish", web_app: { url: MINI_APP_URL } }]] }
  });
}

function customerIdFromReply(reply) {
  const text = String(reply?.text || reply?.caption || "");
  const marker = "Telegram ID:";
  const at = text.indexOf(marker);
  if (at < 0) return null;
  const digits = text.slice(at + marker.length).trim().match(/^\d+/);
  return digits ? digits[0] : null;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Sokany webhook is online");
  try {
    const m = req.body?.message;
    if (!m?.chat?.id || m.from?.is_bot) return res.status(200).json({ ok: true, ignored: true });
    const senderId = String(m.from?.id || m.chat.id);
    const isAdmin = ADMIN_IDS.includes(senderId);

    if (m.text === "/start" || (typeof m.text === "string" && m.text.startsWith("/start@"))) {
      await sendStart(m.chat.id, isAdmin);
      return res.status(200).json({ ok: true, start: true });
    }

    if (isAdmin && m.reply_to_message) {
      const customerId = customerIdFromReply(m.reply_to_message);
      if (customerId) {
        const answer = m.text || m.caption;
        if (!answer) return res.status(200).json({ ok: true, ignored: true, reason: "Text reply required" });
        await telegram("sendMessage", { chat_id: customerId, text: answer });
        await telegram("sendMessage", { chat_id: m.chat.id, text: "✅ Javob mijozga yuborildi." });
        return res.status(200).json({ ok: true, replied: true });
      }
    }

    if (isAdmin) return res.status(200).json({ ok: true, ignored: true });

    const user = m.from || {};
    const who = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Noma’lum";
    const username = user.username ? "@" + user.username : "username yo‘q";
    const messageText = m.text || m.caption || (m.photo ? "📷 Mijoz rasm yubordi." : m.document ? "📎 Mijoz fayl yubordi." : "Mijoz xabar yubordi.");
    const notice = "📩 YANGI MIJOZ XABARI\nIsm: " + who + "\nUsername: " + username +
      "\nTelegram ID: " + String(user.id || m.chat.id) + "\n\n" + messageText +
      "\n\n↩️ Javob berish: shu xabarga Reply qiling.";
    await notifyAdmins(notice);
    return res.status(200).json({ ok: true, notifiedAdmins: 2 });
  } catch (e) {
    console.error("Sokany webhook error:", e?.message || e);
    return res.status(200).json({ ok: false, error: e.message });
  }
};
