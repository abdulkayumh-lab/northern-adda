const socket = io();

// State
let selectedRegion = 'rangpur';
let selectedMood = 'adda';
let selectedInterests = [];
let hasAcceptedRules = localStorage.getItem('rs_rules_accepted') === 'true';
let soundEnabled = localStorage.getItem('rs_sound') !== 'false';
let chatState = 'idle';
let nextConfirmPending = false;
let typingTimeout = null;

// Elements
const homeView = document.getElementById('homeView');
const chatView = document.getElementById('chatView');
const onlineCountEl = document.getElementById('onlineCount');
const themeToggle = document.getElementById('themeToggle');
const soundToggle = document.getElementById('soundToggle');
const logoBtn = document.getElementById('logoBtn');

const startBtn = document.getElementById('startBtn');
const customInterestInput = document.getElementById('customInterestInput');
const selectedInterestsEl = document.getElementById('selectedInterests');

const rulesModal = document.getElementById('rulesModal');
const agreeCheckbox = document.getElementById('agreeCheckbox');
const confirmEnterBtn = document.getElementById('confirmEnterBtn');
const cancelRulesBtn = document.getElementById('cancelRulesBtn');

const chatStatusDot = document.getElementById('chatStatusDot');
const chatStatusText = document.getElementById('chatStatusText');
const chatSubText = document.getElementById('chatSubText');
const partnerMoodBadge = document.getElementById('partnerMoodBadge');
const messagesArea = document.getElementById('messagesArea');
const typingIndicator = document.getElementById('typingIndicator');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const nextBtn = document.getElementById('nextBtn');
const chaBtn = document.getElementById('chaBtn');
const icebreakerBtn = document.getElementById('icebreakerBtn');
const reportBtn = document.getElementById('reportBtn');

const reportModal = document.getElementById('reportModal');
const reportReason = document.getElementById('reportReason');
const cancelReportBtn = document.getElementById('cancelReportBtn');
const confirmReportBtn = document.getElementById('confirmReportBtn');

// Soft Web Audio Notification Pop
function playPop(freq = 580) {
  if (!soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {}
}
// Dynamic time-of-day mood label
const moodLabel = document.getElementById('moodLabel');
if (moodLabel) {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) moodLabel.textContent = 'Pick your mood this morning';
  else if (hour >= 12 && hour < 17) moodLabel.textContent = 'Pick your mood this afternoon';
  else if (hour >= 17 && hour < 20) moodLabel.textContent = 'Pick your mood this evening';
  else moodLabel.textContent = 'Pick your mood tonight';
}
// Theme & Sound toggles
const savedTheme = localStorage.getItem('rs_theme') || 'dark';
document.documentElement.setAttribute('data-theme', savedTheme);
themeToggle.textContent = savedTheme === 'dark' ? '☀️' : '🌙';
soundToggle.textContent = soundEnabled ? '🔔' : '🔇';

themeToggle.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('rs_theme', next);
  themeToggle.textContent = next === 'dark' ? '☀️' : '🌙';
});

soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem('rs_sound', soundEnabled);
  soundToggle.textContent = soundEnabled ? '🔔' : '🔇';
  if (soundEnabled) playPop(660);
});

// Mood selection
document.querySelectorAll('.mood-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mood-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMood = btn.dataset.mood;
  });
});

// Region selection
document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedRegion = btn.dataset.region;
  });
});

// Interests
function renderSelectedInterests() {
  selectedInterestsEl.innerHTML = '';
  selectedInterests.forEach((tag) => {
    const pill = document.createElement('span');
    pill.className = 'selected-pill';
    pill.textContent = `${tag} ✕`;
    pill.addEventListener('click', () => {
      selectedInterests = selectedInterests.filter((t) => t !== tag);
      document
        .querySelectorAll(`.tag-chip[data-tag="${tag}"]`)
        .forEach((c) => c.classList.remove('selected'));
      renderSelectedInterests();
    });
    selectedInterestsEl.appendChild(pill);
  });
}

function toggleInterest(tag) {
  const clean = tag.trim().toLowerCase().slice(0, 24);
  if (!clean) return;
  if (selectedInterests.includes(clean)) {
    selectedInterests = selectedInterests.filter((t) => t !== clean);
  } else if (selectedInterests.length < 6) {
    selectedInterests.push(clean);
  }
  renderSelectedInterests();
}

document.querySelectorAll('.tag-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    const tag = chip.dataset.tag;
    if (!selectedInterests.includes(tag) && selectedInterests.length >= 6) return;
    chip.classList.toggle('selected');
    toggleInterest(tag);
  });
});

customInterestInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    toggleInterest(customInterestInput.value);
    customInterestInput.value = '';
  }
});

// Info modals
document.querySelectorAll('[data-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.modal).classList.remove('hidden');
  });
});
document.querySelectorAll('.close-info-modal').forEach((btn) => {
  btn.addEventListener('click', () => {
    btn.closest('.modal-backdrop').classList.add('hidden');
  });
});

// Rules gate
startBtn.addEventListener('click', () => {
  if (hasAcceptedRules) {
    enterChatAndSearch();
  } else {
    agreeCheckbox.checked = false;
    confirmEnterBtn.disabled = true;
    rulesModal.classList.remove('hidden');
  }
});

agreeCheckbox.addEventListener('change', () => {
  confirmEnterBtn.disabled = !agreeCheckbox.checked;
});

cancelRulesBtn.addEventListener('click', () => {
  rulesModal.classList.add('hidden');
});

confirmEnterBtn.addEventListener('click', () => {
  hasAcceptedRules = true;
  localStorage.setItem('rs_rules_accepted', 'true');
  rulesModal.classList.add('hidden');
  enterChatAndSearch();
});

logoBtn.addEventListener('click', () => {
  if (chatState === 'connected' || chatState === 'searching') {
    socket.emit('end_chat');
    socket.emit('cancel_search');
  }
  switchView('home');
});

function switchView(view) {
  homeView.classList.toggle('active', view === 'home');
  chatView.classList.toggle('active', view === 'chat');
}

function enterChatAndSearch() {
  switchView('chat');
  startSearching();
}

function showRadarSearching() {
  const isRangpur = selectedRegion === 'rangpur';
  messagesArea.innerHTML = `
    <div class="radar-box">
      <div class="radar-ring">📡</div>
      <div><strong>Scanning ${isRangpur ? 'Rangpur' : 'everywhere'}...</strong></div>
      <div class="radar-tip">Tip: Once matched, tap ☕ to send cha or 🎲 for an instant ${isRangpur ? 'Rangpur ' : ''}icebreaker!</div>
    </div>
  `;
}

function setControlsEnabled(enabled) {
  messageInput.disabled = !enabled;
  sendBtn.disabled = !enabled;
  chaBtn.disabled = !enabled;
  icebreakerBtn.disabled = !enabled;
  reportBtn.disabled = !enabled;
}

function startSearching() {
  chatState = 'searching';
  typingIndicator.classList.add('hidden');
  partnerMoodBadge.classList.add('hidden');
  resetNextConfirm();
  nextBtn.textContent = 'Cancel';
  setControlsEnabled(false);

  chatStatusDot.className = 'status-dot searching';
  chatStatusText.textContent = 'Looking for a stranger...';
  chatSubText.textContent =
    selectedRegion === 'rangpur' ? 'Region: Rangpur Only' : 'Region: Anywhere';

  showRadarSearching();
  socket.emit('find_partner', {
    region: selectedRegion,
    mood: selectedMood,
    interests: selectedInterests
  });
}

function addSystemMessage(text, isWarn = false) {
  const div = document.createElement('div');
  div.className = `sys-msg${isWarn ? ' warn' : ''}`;
  div.textContent = text;
  messagesArea.appendChild(div);
  messagesArea.scrollTop = messagesArea.scrollHeight;
}

function addChatBubble(text, sender) {
  const row = document.createElement('div');
  row.className = `msg-row ${sender}`;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  row.appendChild(bubble);
  messagesArea.appendChild(row);
  messagesArea.scrollTop = messagesArea.scrollHeight;
}

function sendMessage() {
  const text = messageInput.value.trim();
  if (!text || chatState !== 'connected') return;
  socket.emit('send_message', text);
  socket.emit('typing', false);
  messageInput.value = '';
  messageInput.focus();
}

sendBtn.addEventListener('click', sendMessage);
messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

messageInput.addEventListener('input', () => {
  if (chatState !== 'connected') return;
  socket.emit('typing', true);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => socket.emit('typing', false), 1200);
});

chaBtn.addEventListener('click', () => {
  if (chatState === 'connected') socket.emit('send_cha');
});

icebreakerBtn.addEventListener('click', () => {
  if (chatState === 'connected') socket.emit('send_icebreaker');
});

function resetNextConfirm() {
  nextConfirmPending = false;
  nextBtn.classList.remove('confirming');
  if (chatState === 'connected') nextBtn.textContent = 'Next';
}

nextBtn.addEventListener('click', () => {
  if (chatState === 'searching') {
    socket.emit('cancel_search');
    switchView('home');
    return;
  }
  if (chatState === 'ended') {
    startSearching();
    return;
  }
  if (chatState === 'connected') {
    if (!nextConfirmPending) {
      nextConfirmPending = true;
      nextBtn.textContent = 'Sure?';
      nextBtn.classList.add('confirming');
      setTimeout(resetNextConfirm, 3000);
    } else {
      resetNextConfirm();
      socket.emit('next_partner', {
        region: selectedRegion,
        mood: selectedMood,
        interests: selectedInterests
      });
    }
  }
});

reportBtn.addEventListener('click', () => {
  if (chatState === 'connected') reportModal.classList.remove('hidden');
});
cancelReportBtn.addEventListener('click', () => {
  reportModal.classList.add('hidden');
});
confirmReportBtn.addEventListener('click', () => {
  reportModal.classList.add('hidden');
  socket.emit('report_partner', { reason: reportReason.value });
});

// Socket listeners
socket.on('online_count', (count) => {
  onlineCountEl.textContent = count;
});

socket.on('matched', ({ region, sharedInterests, partnerMood }) => {
  chatState = 'connected';
  messagesArea.innerHTML = '';
  resetNextConfirm();
  nextBtn.textContent = 'Next';
  setControlsEnabled(true);
  messageInput.focus();
  playPop(720);

  chatStatusDot.className = 'status-dot connected';
  chatStatusText.textContent = 'Connected with a stranger';
  chatSubText.textContent =
    sharedInterests.length > 0
      ? `Shared: ${sharedInterests.join(', ')}`
      : region === 'rangpur'
      ? 'Region: Rangpur'
      : 'Region: Anywhere';

  if (partnerMood) {
    partnerMoodBadge.textContent = partnerMood;
    partnerMoodBadge.classList.remove('hidden');
  }

  addSystemMessage("You're connected! Say hi or tap ☕ / 🎲 below.");
  if (sharedInterests.length > 0) {
    addSystemMessage(`You both like: ${sharedInterests.join(', ')}`);
  }
});

socket.on('requeue', () => {
  startSearching();
});

socket.on('receive_message', ({ text }) => {
  typingIndicator.classList.add('hidden');
  addChatBubble(text, 'stranger');
  playPop(520);
});

socket.on('message_sent', ({ text }) => {
  addChatBubble(text, 'me');
});

socket.on('icebreaker_card', ({ prompt }) => {
  const card = document.createElement('div');
  card.className = 'special-card icebreaker-card';
  const label = document.createElement('div');
  label.className = 'icebreaker-label';
  label.textContent = selectedRegion === 'rangpur' ? '🎲 Rangpur Icebreaker' : '🎲 Icebreaker';
  const body = document.createElement('div');
  body.textContent = prompt;
  card.appendChild(label);
  card.appendChild(body);
  messagesArea.appendChild(card);
  messagesArea.scrollTop = messagesArea.scrollHeight;
  playPop(640);
});

socket.on('cha_toast', ({ fromMe }) => {
  const card = document.createElement('div');
  card.className = 'special-card cha-card';
  const chaName = selectedRegion === 'rangpur' ? 'Rangpur cha' : 'cha';
  card.textContent = fromMe
    ? `☕ You poured a hot cup of ${chaName} for the stranger!`
    : `☕ Stranger poured you a hot cup of ${chaName}!`;
  messagesArea.appendChild(card);
  messagesArea.scrollTop = messagesArea.scrollHeight;
  if (!fromMe) playPop(680);
});

socket.on('partner_typing', (isTyping) => {
  typingIndicator.classList.toggle('hidden', !isTyping);
});

socket.on('system_warning', ({ message }) => {
  addSystemMessage(message, true);
});

socket.on('chat_ended', ({ reason }) => {
  chatState = 'ended';
  typingIndicator.classList.add('hidden');
  partnerMoodBadge.classList.add('hidden');
  resetNextConfirm();
  setControlsEnabled(false);
  nextBtn.textContent = 'New Chat';

  chatStatusDot.className = 'status-dot ended';
  chatStatusText.textContent = 'Chat ended';

  if (reason === 'reported') {
    addSystemMessage('Stranger reported and blocked. Thank you for keeping NORTHERN ADDA safe.', true);
  } else if (reason === 'you_left') {
    addSystemMessage('You ended the chat.');
  } else {
    addSystemMessage('Stranger has disconnected.');
  }
});

socket.on('banned', ({ message }) => {
  addSystemMessage(message, true);
  setControlsEnabled(false);
});
