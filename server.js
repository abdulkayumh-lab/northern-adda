const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

const waitingQueue = [];
const activeRooms = new Map();
const bannedIPs = new Map();
const reportCounts = new Map();

const BAN_DURATION_MS = 60 * 60 * 1000;
const MAX_MESSAGE_LENGTH = 500;

const VALID_MOODS = {
  adda: '☕ Casual Adda',
  deep: '💭 Life & Advice',
  fun: '😂 Fun & Memes',
  study: '🎓 Campus Life'
};

const RANGPUR_ICEBREAKERS = [
  'Cha at Modern Mor or Town Hall — which spot has the better vibe?',
  'Winter in Rangpur hits different! What is your favorite winter food?',
  'Carmichael College campus or Tajhat Palace — better hangout spot?',
  'If you could take a night train anywhere from Rangpur tonight, where would you go?',
  'What is one song you have been listening to on repeat this week?',
  'Tea (Cha) or Coffee — and how many cups a day?',
  'What is the most underrated place to visit in Rangpur?',
  'Early bird or 2 AM overthinker? Be honest!',
  'Tell the stranger one good thing that happened to you recently.',
  'Street fuchka near Jahaj Company or homemade snacks at home?'
];

const GENERAL_ICEBREAKERS = [
  'What is one song you have been listening to on repeat this week?',
  'Tea (Cha) or Coffee — and how many cups a day?',
  'Early bird or 2 AM overthinker? Be honest!',
  'If you could travel anywhere tonight, where would you go?',
  'Tell the stranger one good thing that happened to you recently.',
  'What is a movie or series you can rewatch anytime?',
  'Rainy evening with khichuri or chilly winter night with cha?',
  'What skill or hobby have you always wanted to learn?'
];

function filterMessage(rawText) {
  let text = rawText.trim();
  if (!text) return { blocked: true, reason: 'Empty message' };
  if (text.length > MAX_MESSAGE_LENGTH) {
    text = text.slice(0, MAX_MESSAGE_LENGTH);
  }

  const bdPhoneRegex = /(?:\+?88)?\s*01[3-9](?:[\s.-]*\d){8}/g;
  if (bdPhoneRegex.test(text)) {
    return {
      blocked: true,
      reason: 'Sharing phone numbers is blocked for your safety.'
    };
  }

  const linkRegex = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|([a-zA-Z0-9-]+\.(com|bd|net|org|xyz|io|me|online|cam|tk|info)\b)/gi;
  if (linkRegex.test(text)) {
    return {
      blocked: true,
      reason: 'Links and websites cannot be sent in chat.'
    };
  }

  const badWords = ['spamword1', 'spamword2'];
  let filtered = text;
  for (const word of badWords) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    filtered = filtered.replace(regex, '***');
  }

  return { blocked: false, text: filtered };
}

function getClientIP(socket) {
  return (
    socket.handshake.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    socket.handshake.address ||
    'unknown'
  );
}

function isBanned(ip) {
  const expiresAt = bannedIPs.get(ip);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    bannedIPs.delete(ip);
    reportCounts.delete(ip);
    return false;
  }
  return true;
}

function broadcastOnlineCount() {
  io.emit('online_count', io.engine.clientsCount);
}

function removeFromQueue(socketId) {
  const idx = waitingQueue.findIndex((item) => item.socket.id === socketId);
  if (idx !== -1) waitingQueue.splice(idx, 1);
}

function endRoom(socket, notifyReason = 'partner_left') {
  const roomId = socket.roomId;
  if (!roomId) return;

  const room = activeRooms.get(roomId);
  if (room) {
    const partnerId = room.users.find((id) => id !== socket.id);
    const partnerSocket = io.sockets.sockets.get(partnerId);

    if (partnerSocket) {
      partnerSocket.leave(roomId);
      partnerSocket.roomId = null;
      partnerSocket.partnerId = null;
      partnerSocket.emit('chat_ended', { reason: notifyReason });
    }
    activeRooms.delete(roomId);
  }

  socket.leave(roomId);
  socket.roomId = null;
  socket.partnerId = null;
}

function findMatch(userEntry) {
  const { socket, region, interests, mood } = userEntry;
  const now = Date.now();

  let bestIndex = -1;
  let sharedInterestsFound = [];

  for (let i = 0; i < waitingQueue.length; i++) {
    const candidate = waitingQueue[i];
    if (candidate.socket.id === socket.id) continue;

    if (
      socket.lastPartnerId === candidate.socket.id &&
      now - (socket.lastPartnerLeftAt || 0) < 10000
    ) {
      continue;
    }

    if (
      socket.blockedIds?.has(candidate.socket.id) ||
      candidate.socket.blockedIds?.has(socket.id)
    ) {
      continue;
    }

    if (candidate.region !== region) continue;

    const common = interests.filter((tag) => candidate.interests.includes(tag));
    if (common.length > 0) {
      bestIndex = i;
      sharedInterestsFound = common;
      break;
    }

    if (candidate.mood === mood && bestIndex === -1) {
      bestIndex = i;
    }

    if (bestIndex === -1) {
      bestIndex = i;
    }
  }

  if (bestIndex !== -1) {
    const partnerEntry = waitingQueue.splice(bestIndex, 1)[0];
    const partnerSocket = partnerEntry.socket;

    const roomId = `room_${socket.id}_${partnerSocket.id}_${Date.now()}`;
    socket.join(roomId);
    partnerSocket.join(roomId);

    socket.roomId = roomId;
    partnerSocket.roomId = roomId;
    socket.partnerId = partnerSocket.id;
    partnerSocket.partnerId = socket.id;

    activeRooms.set(roomId, {
      users: [socket.id, partnerSocket.id],
      buffer: []
    });

    socket.emit('matched', {
      region,
      sharedInterests: sharedInterestsFound,
      partnerMood: VALID_MOODS[partnerEntry.mood] || VALID_MOODS.adda
    });

    partnerSocket.emit('matched', {
      region,
      sharedInterests: sharedInterestsFound,
      partnerMood: VALID_MOODS[mood] || VALID_MOODS.adda
    });

    return true;
  }

  return false;
}

io.on('connection', (socket) => {
  const ip = getClientIP(socket);
  socket.blockedIds = new Set();
  socket.msgTimestamps = [];
  socket.lastSpecialAt = 0;

  broadcastOnlineCount();

  if (isBanned(ip)) {
    socket.emit('banned', {
      message: 'Your access is temporarily restricted due to multiple safety reports.'
    });
  }

  socket.on('find_partner', ({ region = 'rangpur', interests = [], mood = 'adda' } = {}) => {
    if (isBanned(ip)) {
      return socket.emit('banned', {
        message: 'Your access is temporarily restricted due to safety reports.'
      });
    }

    removeFromQueue(socket.id);
    if (socket.roomId) endRoom(socket, 'partner_left');

    const cleanRegion = region === 'anywhere' ? 'anywhere' : 'rangpur';
    socket.currentRegion = cleanRegion;
    const cleanMood = VALID_MOODS[mood] ? mood : 'adda';
    const cleanInterests = Array.isArray(interests)
      ? interests
          .map((i) => String(i).trim().toLowerCase().slice(0, 24))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    const entry = {
      socket,
      region: cleanRegion,
      mood: cleanMood,
      interests: cleanInterests,
      joinedAt: Date.now()
    };

    const matched = findMatch(entry);
    if (!matched) {
      waitingQueue.push(entry);
      socket.emit('waiting');
    }
  });

  socket.on('cancel_search', () => {
    removeFromQueue(socket.id);
    socket.emit('search_cancelled');
  });

  socket.on('send_message', (rawText) => {
    if (!socket.roomId || typeof rawText !== 'string') return;

    const now = Date.now();
    socket.msgTimestamps = socket.msgTimestamps.filter((t) => now - t < 4000);
    if (socket.msgTimestamps.length >= 6) {
      return socket.emit('system_warning', {
        message: 'You are sending messages too fast. Please slow down.'
      });
    }
    socket.msgTimestamps.push(now);

    const check = filterMessage(rawText);
    if (check.blocked) {
      return socket.emit('system_warning', { message: check.reason });
    }

    const room = activeRooms.get(socket.roomId);
    if (!room) return;

    room.buffer.push({
      from: socket.id === room.users[0] ? 'UserA' : 'UserB',
      text: check.text,
      time: new Date().toISOString()
    });
    if (room.buffer.length > 30) room.buffer.shift();

    socket.to(socket.roomId).emit('receive_message', {
      text: check.text,
      timestamp: now
    });

    socket.emit('message_sent', {
      text: check.text,
      timestamp: now
    });
  });

  socket.on('send_icebreaker', () => {
    if (!socket.roomId) return;
    const now = Date.now();
    if (now - socket.lastSpecialAt < 6000) {
      return socket.emit('system_warning', {
        message: 'Wait a few seconds before sending another prompt.'
      });
    }
    socket.lastSpecialAt = now;

    const pool =
      socket.currentRegion === 'rangpur' ? RANGPUR_ICEBREAKERS : GENERAL_ICEBREAKERS;
    const prompt = pool[Math.floor(Math.random() * pool.length)];

    io.to(socket.roomId).emit('icebreaker_card', { prompt });
  });

  socket.on('send_cha', () => {
    if (!socket.roomId) return;
    const now = Date.now();
    if (now - socket.lastSpecialAt < 6000) {
      return socket.emit('system_warning', {
        message: 'Wait a few seconds before sending another cha!'
      });
    }
    socket.lastSpecialAt = now;

    socket.to(socket.roomId).emit('cha_toast', { fromMe: false });
    socket.emit('cha_toast', { fromMe: true });
  });

  socket.on('typing', (isTyping) => {
    if (!socket.roomId) return;
    socket.to(socket.roomId).emit('partner_typing', Boolean(isTyping));
  });

  socket.on('next_partner', ({ region, interests, mood } = {}) => {
    if (socket.partnerId) {
      socket.lastPartnerId = socket.partnerId;
      socket.lastPartnerLeftAt = Date.now();
    }
    endRoom(socket, 'partner_left');
    socket.emit('requeue', { region, interests, mood });
  });

  socket.on('end_chat', () => {
    if (socket.partnerId) {
      socket.lastPartnerId = socket.partnerId;
      socket.lastPartnerLeftAt = Date.now();
    }
    endRoom(socket, 'partner_left');
    socket.emit('chat_ended', { reason: 'you_left' });
  });

  socket.on('report_partner', ({ reason = 'Inappropriate behavior' } = {}) => {
    const roomId = socket.roomId;
    const partnerId = socket.partnerId;
    if (!roomId || !partnerId) return;

    const room = activeRooms.get(roomId);
    const partnerSocket = io.sockets.sockets.get(partnerId);

    if (room) {
      const reportRecord = {
        reportedAt: new Date().toISOString(),
        reason: String(reason).slice(0, 100),
        messages: room.buffer
      };
      fs.appendFile(
        path.join(__dirname, 'reports.log'),
        JSON.stringify(reportRecord) + '\n',
        () => {}
      );
    }

    socket.blockedIds.add(partnerId);
    if (partnerSocket) {
      const partnerIP = getClientIP(partnerSocket);
      const count = (reportCounts.get(partnerIP) || 0) + 1;
      reportCounts.set(partnerIP, count);
      if (count >= 3) {
        bannedIPs.set(partnerIP, Date.now() + BAN_DURATION_MS);
        partnerSocket.emit('banned', {
          message: 'You have been temporarily restricted due to safety reports.'
        });
      }
    }

    endRoom(socket, 'partner_left');
    socket.emit('chat_ended', { reason: 'reported' });
  });

  socket.on('disconnect', () => {
    removeFromQueue(socket.id);
    if (socket.roomId) {
      endRoom(socket, 'partner_disconnected');
    }
    setTimeout(broadcastOnlineCount, 100);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`NORTHERN ADDA running at http://localhost:${PORT}`);
});
