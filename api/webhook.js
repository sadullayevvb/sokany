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

async function sendStart(chatId, isAdmin) {
  const text = isAdmin
    ? "Assalomu alaykum, admin! Mijozlarning matn, rasm, video, GIF, stiker, ovozli xabar va fayllari shu yerga keladi. Javob berish uchun mijoz yuborgan xabarga Reply qiling."
    : "Sokany do‘koniga xush kelibsiz! Mahsulotlarni ko‘rish va buyurtma berish uchun quyidagi tugmani bosing.";
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: { inline_keyboard: [[{ text: "📦 Katalogni ochish", web_app: { url: MINI_APP_URL } }]] }
  });
}

function getCustomerId(message) {
  const text = String(message?.text || message?.caption || "");
  const match = text.match(/Telegram ID:\s*(\d+)/);
  return match ? match[1] : null;
}

function describeMessage(m) {
  if (m.text) return "💬 Matnli xabar";
  if (m.photo) return "🖼 Rasm";
  if (m.video) return "🎥 Video";
  if (m.animation) return "🎞 GIF/animatsiya";
  if (m.sticker) return "🧩 Stiker";
  if (m.video_note) return "⭕ Video xabar";
  if (m.voice) return "🎤 Ovozli xabar";
  if (m.audio) return "🎵 Audio";
  if (m.document) return "📎 Fayl";
  if (m.contact) return "👤 Kontakt";
  if (m.location || m.venue) return "📍 Joylashuv";
  if (m.poll) return "📊 So‘rovnoma";
  if (m.dice) return "🎲 Emoji/dice";
  return "📩 Boshqa turdagi xabar";
}

async function sendCustomerMessageToAdmins(m, adminId, noticeId) {
  // Copy the original Telegram message so photos, videos, GIFs, stickers,
  // voice notes, documents, contacts, locations and captions remain intact.
  return telegram("copyMessage", {
    chat_id: adminId,
    from_chat_id: m.chat.id,
    message_id: m.message_id,
    reply_to_message_id: noticeId
  });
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

    // Admin replies to the copied customer message (or its info card).
    if (isAdmin && m.reply_to_message) {
      const replied = m.reply_to_message;
      const customerId = getCustomerId(replied) || getCustomerId(replied.reply_to_message);
      if (customerId) {
        // Copy any reply type (text, photo, video, GIF, sticker, voice, file, etc.) to the customer.
        await telegram("copyMessage", {
          chat_id: Number(customerId),
          from_chat_id: m.chat.id,
          message_id: m.message_id
        });
        await telegram("sendMessage", { chat_id: m.chat.id, text: "✅ Javob mijozga yuborildi." });
        return res.status(200).json({ ok: true, replied: true });
      }
    }

    if (isAdmin) return res.status(200).json({ ok: true, ignored: true });

    const user = m.from || {};
    const who = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Noma’lum";
    const username = user.username ? "@" + user.username : "username yo‘q";
    const customerId = String(user.id || m.chat.id);
    const notice = "📩 YANGI MIJOZ XABARI\nIsm: " + who +
      "\nUsername: " + username +
      "\nTelegram ID: " + customerId +
      "\nTuri: " + describeMessage(m) +
      "\n\n↩️ Javob berish: pastdagi mijoz xabariga Reply qiling.";

    const outcomes = await Promise.allSettled(ADMIN_IDS.map(async adminId => {
      const info = await telegram("sendMessage", { chat_id: adminId, text: notice, disable_web_page_preview: true });
      await sendCustomerMessageToAdmins(m, adminId, info.message_id);
    }));
    const failed = outcomes.filter(x => x.status === "rejected");
    if (failed.length === ADMIN_IDS.length) throw failed[0].reason;
    if (failed.length) console.error("Some admin copies failed:", failed.map(x => x.reason?.message));
    return res.status(200).json({ ok: true, notifiedAdmins: ADMIN_IDS.length - failed.length });
  } catch (e) {
    console.error("Sokany webhook error:", e?.message || e);
    return res.status(200).json({ ok: false, error: e.message });
  }
};
