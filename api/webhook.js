const API = "https://api.telegram.org";
const ADMIN_IDS = ["6154625204", "6236036223", "6690880164"];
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
    ? "Assalomu alaykum, admin! Guruh va shaxsiy chatdagi mijoz xabarlari shu yerga keladi. Javob berish uchun mijoz xabarining nusxasiga Reply qiling."
    : "Sokany do‘koniga xush kelibsiz! Mahsulotlarni ko‘rish va buyurtma berish uchun quyidagi tugmani bosing.";
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: { inline_keyboard: [[{ text: "📦 Katalogni ochish", web_app: { url: MINI_APP_URL } }]] }
  });
}

function textOf(m) {
  return String(m?.text || m?.caption || "");
}

function normalizeQuery(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[ʻʼ’‘\`´]/g, "'")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function priceQuestionLanguage(value) {
  const raw = String(value || "").toLowerCase();
  const text = " " + normalizeQuery(raw) + " ";
  const contains = words => words.some(word => text.includes(" " + word + " ") || raw.includes(word));
  if (/[一-鿿]/u.test(raw) && contains(["多少钱", "价格", "价钱", "有货吗", "有没有", "还有吗", "卖吗"])) return "zh";
  if (contains(["how much", "what is the price", "price", "how much does it cost", "do you have", "is it available", "available", "in stock"])) return "en";
  if (contains(["сколько", "почем", "почём", "цена", "стоимость", "есть в наличии", "в наличии", "имеется", "есть"])) return "ru";
  if (contains(["necha pul", "nech pul", "nechpul", "necpul", "qancha", "qanca", "qança", "narxi", "narxini", "narx", "bormi", "неча пул", "неч пул", "нечпул", "қанча", "қанча туради", "нархи", "нарх", "борми"])) return "uz";
  return null;
}

function priceQuestionReply(language) {
  const replies = {
    uz: {
      text: "Assalomu alaykum! 😊 Mahsulot narxi yoki mavjudligini bilish uchun katalogimizni oching. Kerakli mahsulotni tanlang yoki rasmini yuboring — administratorlarimiz yordam berishadi. 📦",
      button: "📦 Katalogni ochish"
    },
    ru: {
      text: "Здравствуйте! 😊 Чтобы узнать цену и наличие товара, откройте наш каталог. Выберите товар или отправьте его фото — наши администраторы вам помогут. 📦",
      button: "📦 Открыть каталог"
    },
    en: {
      text: "Hello! 😊 To check the product price or availability, please open our catalog. Select the product or send us its photo, and our administrators will help you. 📦",
      button: "📦 Open catalog"
    },
    zh: {
      text: "您好！😊 如需查询商品价格或库存，请打开我们的商品目录。选择商品或发送商品照片，我们的管理员会为您提供帮助。📦",
      button: "📦 打开商品目录"
    }
  };
  return replies[language] || replies.uz;
}

function metadataFromReply(message) {
  // The copied customer message is a reply to the bot's info card.
  // Telegram includes that info card as reply_to_message on the copied message.
  const candidates = [message, message?.reply_to_message, message?.reply_to_message?.reply_to_message];
  for (const item of candidates) {
    const text = textOf(item);
    const chat = text.match(/Maqsad chat ID:\s*(-?\d+)/);
    const original = text.match(/Asl xabar ID:\s*(\d+)/);
    const privateId = text.match(/Telegram ID:\s*(\d+)/);
    if (chat && original) return { chatId: chat[1], messageId: Number(original[1]) };
    if (privateId) return { chatId: privateId[1], messageId: null };
  }
  return null;
}

function describeMessage(m) {
  if (m.text) return "Matn";
  if (m.photo) return "Rasm";
  if (m.video) return "Video";
  if (m.animation) return "GIF/animatsiya";
  if (m.sticker) return "Stiker";
  if (m.video_note) return "Video xabar";
  if (m.voice) return "Ovozli xabar";
  if (m.audio) return "Audio";
  if (m.document) return "Fayl";
  if (m.contact) return "Kontakt";
  if (m.location || m.venue) return "Joylashuv";
  if (m.poll) return "So‘rovnoma";
  if (m.dice) return "Emoji/dice";
  return "Boshqa turdagi xabar";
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

    // Admin replies privately to the copied group/customer message.
    if (isAdmin && m.chat.type === "private" && m.reply_to_message) {
      const target = metadataFromReply(m.reply_to_message);
      if (target) {
        const payload = {
          chat_id: target.chatId,
          from_chat_id: m.chat.id,
          message_id: m.message_id
        };
        if (target.messageId) payload.reply_to_message_id = target.messageId;
        await telegram("copyMessage", payload);
        await telegram("sendMessage", { chat_id: m.chat.id, text: "✅ Javob mijozga yuborildi." });
        return res.status(200).json({ ok: true, replied: true, targetChat: target.chatId });
      }
    }

    // Do not forward admin messages or messages in other groups as customer messages.
    if (isAdmin) return res.status(200).json({ ok: true, ignored: true });

    const user = m.from || {};
    const who = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Noma’lum";
    const username = user.username ? "@" + user.username : "username yo‘q";
    const customerId = String(user.id || m.chat.id);
    const isGroup = m.chat.type === "group" || m.chat.type === "supergroup";

    // Reply in the same language when a group member asks about price or availability.
    const questionLanguage = isGroup ? priceQuestionLanguage(textOf(m)) : null;
    if (questionLanguage) {
      const reply = priceQuestionReply(questionLanguage);
      await telegram("sendMessage", {
        chat_id: m.chat.id,
        text: reply.text,
        reply_to_message_id: m.message_id,
        reply_markup: {
          inline_keyboard: [[{ text: reply.button, url: MINI_APP_URL }]]
        }
      });
    }

    const notice = "📩 YANGI MIJOZ XABARI" +
      "\nIsm: " + who +
      "\nUsername: " + username +
      "\nTelegram ID: " + customerId +
      "\nMaqsad chat ID: " + String(m.chat.id) +
      "\nAsl xabar ID: " + String(m.message_id) +
      "\nChat turi: " + (isGroup ? "Guruh" : "Shaxsiy") +
      "\nXabar turi: " + describeMessage(m) +
      "\n\n↩️ Javob berish: pastdagi mijoz xabarining nusxasiga shaxsiy chatda Reply qiling.";

    const outcomes = await Promise.allSettled(ADMIN_IDS.map(async adminId => {
      const info = await telegram("sendMessage", { chat_id: adminId, text: notice, disable_web_page_preview: true });
      await telegram("copyMessage", {
        chat_id: adminId,
        from_chat_id: m.chat.id,
        message_id: m.message_id,
        reply_to_message_id: info.message_id
      });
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
