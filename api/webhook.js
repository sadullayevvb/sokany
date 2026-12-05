const API = "https://api.telegram.org";
const ADMIN_IDS = new Set(["6154625204", "6236036223"]);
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
  const results = await Promise.allSettled([...ADMIN_IDS].map(chat_id =>
    telegram("sendMessage", { chat_id, text, disable_web_page_preview: true })
  ));
  const failed = results.filter(x => x.status === "rejected");
  if (failed.length === results.length) throw failed[0].reason;
  if (failed.length) console.error("Some admin notifications failed:", failed.map(x => x.reason?.message));
}

async function sendStart(chatId, isAdmin) {
  const text = isAdmin
    ? "Assalomu alaykum, admin! Mijozlar xabarlari ikkala adminga ham yuboriladi. Mijoz xabariga Reply qilib javob qaytaring."
    : "Sokany do‘koniga xush kelibsiz! Mahsulotlarni ko‘rish va buyurtma berish uchun quyidagi tugmani bosing.";
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: {
      inline_keyboard: [[{ text: "📦 Katalogni ochish", web_app: { url: MINI_APP_URL } }]]
    }
  });
}

function getCustomerId(reply) {
  const text = [reply?.text, reply?.caption].filter(Boolean).join("\n");
  const match = text.match(/Telegram ID:\\s*(\\d+)/);
  return match?.[1] || null;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(200).send("Sokany webhook is online");
  try {
    const m = req.body?.message;
    if (!m?.chat?.id || m.from?.is_bot) return res.status(200).json({ ok: true, ignored: true });
    const senderId = String(m.from?.id || m.chat.id);
    const isAdmin = ADMIN_IDS.has(senderId);

    if (m.text && /^\\/start(?:@[A-Za-z0-9_]+)?(?:\\s|$)/.test(m.text)) {
      await sendStart(m.chat.id, isAdmin);
      return res.status(200).json({ ok: true, start: true });
    }

    // Admin replies to a customer notification by using Telegram's Reply action.
    if (isAdmin && m.reply_to_message) {
      const customerId = getCustomerId(m.reply_to_message);
      if (customerId) {
        const payload = { chat_id: customerId };
        if (m.text) payload.text = m.text;
        else if (m.caption) payload.text = m.caption;
        else return res.status(200).json({ ok: true, ignored: true, reason: "Only text replies are supported" });
        await telegram("sendMessage", payload);
        await telegram("sendMessage", {
          chat_id: m.chat.id,
          text: "✅ Javob mijozga yuborildi."
        });
        return res.status(200).json({ ok: true, replied: true });
      }
    }

    // Do not forward admin-to-admin messages as customer messages.
    if (isAdmin) return res.status(200).json({ ok: true, ignored: true });

    const user = m.from || {};
    const who = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Noma’lum";
    const username = user.username ? "@" + user.username : "username yo‘q";
    const messageText = m.text || m.caption || (m.photo ? "📷 Mijoz rasm yubordi." : m.document ? "📎 Mijoz fayl yubordi." : "Mijoz xabar yubordi.");
    const notice = `📩 YANGI MIJOZ XABARI\\nIsm: ${who}\\nUsername: ${username}\\nTelegram ID: ${user.id || m.chat.id}\\n\\n${messageText}\\n\\n↩️ Javob berish: shu xabarga Reply qiling.`;
    await notifyAdmins(notice);
    return res.status(200).json({ ok: true, notifiedAdmins: 2 });
  } catch (e) {
    console.error("Sokany webhook error:", e?.message || e);
    return res.status(200).json({ ok: false, error: e.message });
  }
};
