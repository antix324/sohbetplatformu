(() => {
  'use strict';

  const MAX_CHAT_MESSAGES = 80;
  const PEERJS_CDNS = [
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'
  ];

  const DEFAULT_STUN = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ];

  const $ = (id) => document.getElementById(id);

  const el = {
    modeBadge: $('modeBadge'),
    toast: $('statusToast'),
    lobbyView: $('lobbyView'),
    manualView: $('manualView'),
    callView: $('callView'),
    joinForm: $('joinForm'),
    joinBtn: $('joinBtn'),
    nameInput: $('nameInput'),
    roomInput: $('roomInput'),
    randomRoomBtn: $('randomRoomBtn'),
    signalMode: $('signalMode'),
    bitrateSelect: $('bitrateSelect'),
    echoCancel: $('echoCancel'),
    noiseSuppress: $('noiseSuppress'),
    autoGain: $('autoGain'),
    turnUrl: $('turnUrl'),
    turnUser: $('turnUser'),
    turnPass: $('turnPass'),
    manualCancelBtn: $('manualCancelBtn'),
    manualOfferBtn: $('manualOfferBtn'),
    manualAnswerBtn: $('manualAnswerBtn'),
    manualOut: $('manualOut'),
    manualIn: $('manualIn'),
    manualCopyBtn: $('manualCopyBtn'),
    manualApplyBtn: $('manualApplyBtn'),
    roomLabel: $('roomLabel'),
    copyLinkBtn: $('copyLinkBtn'),
    callTimer: $('callTimer'),
    pingBadge: $('pingBadge'),
    connState: $('connState'),
    localCard: $('localCard'),
    localAvatar: $('localAvatar'),
    localName: $('localName'),
    localMeter: $('localMeter'),
    localMicState: $('localMicState'),
    remoteCard: $('remoteCard'),
    remoteAvatar: $('remoteAvatar'),
    remoteName: $('remoteName'),
    remoteMeter: $('remoteMeter'),
    remoteState: $('remoteState'),
    remoteVolume: $('remoteVolume'),
    remoteVolVal: $('remoteVolVal'),
    muteBtn: $('muteBtn'),
    deafenBtn: $('deafenBtn'),
    pttBtn: $('pttBtn'),
    chatToggleBtn: $('chatToggleBtn'),
    chatDot: $('chatDot'),
    leaveBtn: $('leaveBtn'),
    micSelect: $('micSelect'),
    chatBox: $('chatBox'),
    chatLog: $('chatLog'),
    chatForm: $('chatForm'),
    chatInput: $('chatInput'),
    remoteAudio: $('remoteAudio'),
    memInfo: $('memInfo')
  };

  const state = {
    mode: null, // 'peerjs' | 'server' | 'manual'
    roomRaw: '',
    roomHash: '',
    myName: '',
    myId: '',
    remoteId: '',
    remoteName: '',
    localStream: null,
    remoteStream: null,
    pc: null,
    dc: null,
    peer: null, // PeerJS instance
    mediaCall: null, // PeerJS MediaConnection
    dataConn: null, // PeerJS DataConnection
    audioCtx: null,
    localAnalyser: null,
    remoteAnalyser: null,
    localBuf: null,
    remoteBuf: null,
    muted: false,
    deafened: false,
    ptt: false,
    pttHeld: false,
    chatOpen: false,
    connectedAt: 0,
    timers: {
      meter: null,
      stats: null,
      clock: null,
      poll: null
    },
    pendingIce: [],
    toastTimer: null,
    peerjsLoading: null
  };

  // --- Yardımcılar ---

  function showToast(msg, isError = false, ms = 3600) {
    el.toast.textContent = msg;
    el.toast.classList.toggle('error', isError);
    el.toast.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    if (ms > 0) {
      state.toastTimer = setTimeout(() => el.toast.classList.add('hidden'), ms);
    }
  }

  function setConnState(text, warn = false) {
    el.connState.textContent = text;
    el.connState.classList.toggle('warn', warn);
  }

  function setBadge(text) {
    el.modeBadge.textContent = text;
  }

  function randomCode(len = 6) {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => chars[b % chars.length]).join('');
  }

  function shortId(prefix = 'p') {
    return `${prefix}_${randomCode(10)}`;
  }

  async function hashRoom(room) {
    const clean = room.trim().toLowerCase();
    if (window.crypto?.subtle) {
      const enc = new TextEncoder().encode(`sesli-sohbet-v1:${clean}`);
      const buf = await crypto.subtle.digest('SHA-256', enc);
      const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
      return hex.slice(0, 18);
    }
    // HTTP (localhost dışı) fallback
    let h = 2166136261;
    for (let i = 0; i < clean.length; i++) {
      h ^= clean.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv${(h >>> 0).toString(16)}${clean.replace(/[^a-z0-9]/g, '').slice(0, 8)}`;
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem('sesli_ayarlar') || '{}');
      if (saved.name) el.nameInput.value = saved.name;
      if (saved.mode) el.signalMode.value = saved.mode;
      if (saved.bitrate) el.bitrateSelect.value = saved.bitrate;
      if (typeof saved.echo === 'boolean') el.echoCancel.checked = saved.echo;
      if (typeof saved.noise === 'boolean') el.noiseSuppress.checked = saved.noise;
      if (typeof saved.gain === 'boolean') el.autoGain.checked = saved.gain;
      if (saved.turnUrl) el.turnUrl.value = saved.turnUrl;
      if (saved.turnUser) el.turnUser.value = saved.turnUser;
      if (saved.turnPass) el.turnPass.value = saved.turnPass;
      if (typeof saved.vol === 'number') {
        el.remoteVolume.value = String(saved.vol);
        el.remoteVolVal.textContent = `${saved.vol}%`;
        el.remoteAudio.volume = saved.vol / 100;
      }
    } catch { /* ignore */ }

    const params = new URLSearchParams(location.search);
    const urlRoom = params.get('oda');
    if (urlRoom) {
      el.roomInput.value = urlRoom.slice(0, 32);
    } else if (!el.roomInput.value) {
      el.roomInput.value = randomCode(6);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem('sesli_ayarlar', JSON.stringify({
        name: el.nameInput.value.trim(),
        mode: el.signalMode.value,
        bitrate: el.bitrateSelect.value,
        echo: el.echoCancel.checked,
        noise: el.noiseSuppress.checked,
        gain: el.autoGain.checked,
        turnUrl: el.turnUrl.value.trim(),
        turnUser: el.turnUser.value.trim(),
        turnPass: el.turnPass.value,
        vol: Number(el.remoteVolume.value)
      }));
    } catch { /* ignore */ }
  }

  function getIceServers() {
    const servers = [...DEFAULT_STUN];
    const url = el.turnUrl.value.trim();
    if (url) {
      const entry = { urls: url };
      if (el.turnUser.value.trim()) entry.username = el.turnUser.value.trim();
      if (el.turnPass.value) entry.credential = el.turnPass.value;
      servers.push(entry);
    }
    return servers;
  }

  function getAudioConstraints(deviceId = '') {
    const audio = {
      echoCancellation: el.echoCancel.checked,
      noiseSuppression: el.noiseSuppress.checked,
      autoGainControl: el.autoGain.checked,
      channelCount: 1
    };
    if (deviceId) audio.deviceId = { exact: deviceId };
    return { audio, video: false };
  }

  async function ensureMicrophone(deviceId = '') {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tarayıcın mikrofon erişimini desteklemiyor (HTTPS veya localhost gerekir).');
    }
    const stream = await navigator.mediaDevices.getUserMedia(getAudioConstraints(deviceId));
    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => t.stop());
    }
    state.localStream = stream;
    applyMicEnabled();
    setupLocalAnalyser(stream);
    populateMicList();
    return stream;
  }

  async function populateMicList() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const current = state.localStream?.getAudioTracks()[0]?.getSettings().deviceId || '';
      el.micSelect.innerHTML = '';
      if (!mics.length) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Varsayılan mikrofon';
        el.micSelect.appendChild(opt);
        return;
      }
      mics.forEach((m, i) => {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `Mikrofon ${i + 1}`;
        if (m.deviceId === current) opt.selected = true;
        el.micSelect.appendChild(opt);
      });
    } catch { /* ignore */ }
  }

  function getEffectiveMicOn() {
    if (state.deafened) return false;
    if (state.ptt) return state.pttHeld;
    return !state.muted;
  }

  function applyMicEnabled() {
    const on = getEffectiveMicOn();
    if (state.localStream) {
      state.localStream.getAudioTracks().forEach((t) => {
        t.enabled = on;
      });
    }
    el.muteBtn.classList.toggle('muted', state.muted || state.deafened);
    el.deafenBtn.classList.toggle('muted', state.deafened);
    el.pttBtn.classList.toggle('active', state.ptt);

    if (state.deafened) {
      el.localMicState.textContent = 'Susturuldu';
      el.localMicState.className = 'tag bad';
    } else if (state.ptt) {
      el.localMicState.textContent = state.pttHeld ? 'Konuşuyor' : 'Bas-Konuş';
      el.localMicState.className = state.pttHeld ? 'tag ok' : 'tag';
    } else if (state.muted) {
      el.localMicState.textContent = 'Kapalı';
      el.localMicState.className = 'tag bad';
    } else {
      el.localMicState.textContent = 'Açık';
      el.localMicState.className = 'tag ok';
    }
  }

  function applyBitrate(pc) {
    if (!pc) return;
    const maxBitrate = Number(el.bitrateSelect.value) || 32000;
    pc.getSenders().forEach((sender) => {
      if (sender.track?.kind !== 'audio') return;
      try {
        const params = sender.getParameters();
        if (!params.encodings) params.encodings = [{}];
        params.encodings[0].maxBitrate = maxBitrate;
        sender.setParameters(params).catch(() => {});
      } catch { /* ignore */ }
    });
  }

  // --- Ses Seviye Ölçer (Düşük Bellek & CPU: fftSize 64, 8 FPS) ---

  function ensureAudioCtx() {
    if (!state.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) state.audioCtx = new Ctx({ latencyHint: 'interactive' });
    }
    if (state.audioCtx?.state === 'suspended') {
      state.audioCtx.resume().catch(() => {});
    }
    return state.audioCtx;
  }

  function setupLocalAnalyser(stream) {
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.5;
      src.connect(analyser);
      state.localAnalyser = analyser;
      state.localBuf = new Uint8Array(analyser.frequencyBinCount);
    } catch { /* ignore */ }
  }

  function setupRemoteAnalyser(stream) {
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.5;
      src.connect(analyser);
      state.remoteAnalyser = analyser;
      state.remoteBuf = new Uint8Array(analyser.frequencyBinCount);
    } catch { /* ignore */ }
  }

  function avgLevel(analyser, buf) {
    if (!analyser || !buf) return 0;
    analyser.getByteFrequencyData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i];
    return Math.min(100, Math.round((sum / buf.length) * 1.4));
  }

  function startMeters() {
    stopMeters();
    state.timers.meter = setInterval(() => {
      if (document.hidden) return;
      const localOn = getEffectiveMicOn();
      const lLvl = localOn ? avgLevel(state.localAnalyser, state.localBuf) : 0;
      el.localMeter.style.width = `${lLvl}%`;
      el.localCard.classList.toggle('speaking', lLvl > 14);

      const rLvl = state.remoteStream && !state.deafened ? avgLevel(state.remoteAnalyser, state.remoteBuf) : 0;
      el.remoteMeter.style.width = `${rLvl}%`;
      el.remoteCard.classList.toggle('speaking', rLvl > 14);
    }, 125);

    state.timers.clock = setInterval(() => {
      if (state.connectedAt) {
        const s = Math.floor((Date.now() - state.connectedAt) / 1000);
        const m = String(Math.floor(s / 60)).padStart(2, '0');
        const sec = String(s % 60).padStart(2, '0');
        el.callTimer.textContent = `${m}:${sec}`;
      }
      if (performance.memory && !document.hidden) {
        const mb = (performance.memory.usedJSHeapSize / 1048576).toFixed(1);
        el.memInfo.textContent = ` • Bellek: ~${mb} MB`;
      }
    }, 1000);

    state.timers.stats = setInterval(updateStats, 2500);
  }

  function stopMeters() {
    clearInterval(state.timers.meter);
    clearInterval(state.timers.clock);
    clearInterval(state.timers.stats);
    state.timers.meter = null;
    state.timers.clock = null;
    state.timers.stats = null;
  }

  async function updateStats() {
    const pc = state.pc || state.mediaCall?.peerConnection;
    if (!pc || pc.connectionState !== 'connected') {
      el.pingBadge.textContent = '— ms';
      return;
    }
    try {
      const report = await pc.getStats();
      let rtt = null;
      report.forEach((s) => {
        if (s.type === 'candidate-pair' && s.state === 'succeeded' && typeof s.currentRoundTripTime === 'number') {
          rtt = Math.round(s.currentRoundTripTime * 1000);
        }
      });
      if (rtt !== null) {
        el.pingBadge.textContent = `${rtt} ms`;
      }
    } catch { /* ignore */ }
  }

  // --- Görünüm & Sohbet ---

  function showView(view) {
    el.lobbyView.classList.toggle('hidden', view !== 'lobby');
    el.manualView.classList.toggle('hidden', view !== 'manual');
    el.callView.classList.toggle('hidden', view !== 'call');
  }

  function setRemoteUI(connected, name = '') {
    if (connected) {
      state.remoteName = name || state.remoteName || 'Arkadaş';
      el.remoteName.textContent = state.remoteName;
      el.remoteAvatar.textContent = state.remoteName.slice(0, 1).toUpperCase();
      el.remoteCard.classList.remove('waiting');
      el.remoteState.textContent = 'Bağlı';
      el.remoteState.className = 'tag ok';
      if (!state.connectedAt) state.connectedAt = Date.now();
      setConnState('Ses bağlantısı kuruldu. İyi sohbetler!');
    } else {
      el.remoteName.textContent = 'Arkadaşın bekleniyor…';
      el.remoteAvatar.textContent = '…';
      el.remoteCard.classList.add('waiting');
      el.remoteState.textContent = 'Yok';
      el.remoteState.className = 'tag';
      el.remoteMeter.style.width = '0%';
      el.remoteCard.classList.remove('speaking');
      el.pingBadge.textContent = '— ms';
      state.connectedAt = 0;
      el.callTimer.textContent = '00:00';
    }
  }

  function attachRemoteStream(stream) {
    state.remoteStream = stream;
    el.remoteAudio.srcObject = stream;
    el.remoteAudio.muted = state.deafened;
    el.remoteAudio.volume = Number(el.remoteVolume.value) / 100;
    el.remoteAudio.play().catch(() => {
      showToast('Ses otomatik başlatılamadı, ekrana tıkla.', false, 4000);
    });
    setupRemoteAnalyser(stream);
    setRemoteUI(true, state.remoteName);
    const pc = state.pc || state.mediaCall?.peerConnection;
    applyBitrate(pc);
  }

  function appendChat(sender, text, isSystem = false) {
    const div = document.createElement('div');
    div.className = isSystem ? 'chat-msg sys' : 'chat-msg';
    if (isSystem) {
      div.textContent = text;
    } else {
      const strong = document.createElement('strong');
      strong.textContent = sender;
      div.appendChild(strong);

      // Basit güvenli link algılama
      const urlRe = /(https?:\/\/[^\s]+)/g;
      let last = 0;
      let m;
      while ((m = urlRe.exec(text)) !== null) {
        if (m.index > last) div.appendChild(document.createTextNode(text.slice(last, m.index)));
        const a = document.createElement('a');
        a.href = m[0];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = m[0];
        div.appendChild(a);
        last = m.index + m[0].length;
      }
      if (last < text.length) div.appendChild(document.createTextNode(text.slice(last)));
    }
    el.chatLog.appendChild(div);
    while (el.chatLog.children.length > MAX_CHAT_MESSAGES) {
      el.chatLog.removeChild(el.chatLog.firstChild);
    }
    el.chatLog.scrollTop = el.chatLog.scrollHeight;
    if (!state.chatOpen && !isSystem) {
      el.chatDot.classList.remove('hidden');
    }
  }

  function sendData(obj) {
    const payload = JSON.stringify(obj);
    if (state.dataConn?.open) {
      state.dataConn.send(obj);
      return true;
    }
    if (state.dc?.readyState === 'open') {
      state.dc.send(payload);
      return true;
    }
    return false;
  }

  function handleIncomingData(raw) {
    let msg = raw;
    if (typeof raw === 'string') {
      try { msg = JSON.parse(raw); } catch { return; }
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'hello' && msg.name) {
      state.remoteName = String(msg.name).slice(0, 24);
      el.remoteName.textContent = state.remoteName;
      el.remoteAvatar.textContent = state.remoteName.slice(0, 1).toUpperCase();
    } else if (msg.type === 'chat' && msg.text) {
      appendChat(state.remoteName || 'Arkadaş', String(msg.text).slice(0, 500));
    }
  }

  // --- Mod Seçimi ---

  async function detectMode() {
    const chosen = el.signalMode.value;
    if (chosen !== 'auto') return chosen;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1600);
      const res = await fetch('/api/signal?mode=1', { signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      if (res.ok) {
        const info = await res.json();
        if (info.persistent) return 'server';
      }
    } catch { /* ignore */ }
    return 'peerjs';
  }

  // --- PeerJS Yükleyici (Lazy) ---

  function loadPeerJS() {
    if (window.Peer) return Promise.resolve();
    if (state.peerjsLoading) return state.peerjsLoading;
    state.peerjsLoading = new Promise((resolve, reject) => {
      let idx = 0;
      const tryNext = () => {
        if (idx >= PEERJS_CDNS.length) {
          state.peerjsLoading = null;
          return reject(new Error('PeerJS yüklenemedi. İnternet bağlantını kontrol et veya Manuel modu seç.'));
        }
        const s = document.createElement('script');
        s.src = PEERJS_CDNS[idx++];
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => { s.remove(); tryNext(); };
        document.head.appendChild(s);
      };
      tryNext();
    });
    return state.peerjsLoading;
  }

  // --- MOD 1: PeerJS Bulut (Vercel sıfır ayarla çalışır) ---

  async function startPeerJS() {
    setBadge('PeerJS P2P');
    setConnState('Sinyalleme sunucusuna bağlanılıyor…');
    await loadPeerJS();

    const hostId = `ss-${state.roomHash}-host`;
    const iceConfig = { config: { iceServers: getIceServers() }, debug: 0 };

    const bindDataConn = (conn) => {
      if (state.dataConn) state.dataConn.close();
      state.dataConn = conn;
      conn.on('open', () => {
        conn.send({ type: 'hello', name: state.myName });
      });
      conn.on('data', handleIncomingData);
      conn.on('close', () => {
        if (state.dataConn === conn) state.dataConn = null;
      });
    };

    const bindMediaCall = (call) => {
      if (state.mediaCall && state.mediaCall !== call) {
        state.mediaCall.close();
      }
      state.mediaCall = call;
      call.on('stream', (remoteStream) => {
        attachRemoteStream(remoteStream);
      });
      call.on('close', () => {
        if (state.mediaCall === call) {
          state.mediaCall = null;
          state.remoteStream = null;
          setRemoteUI(false);
          setConnState('Arkadaşın odadan ayrıldı. Bekleniyor…', true);
          appendChat('', 'Arkadaşın ayrıldı.', true);
        }
      });
      call.on('error', () => {
        setConnState('Bağlantı koptu. Yeniden deneniyor…', true);
      });
    };

    const connectAsHost = () => {
      const peer = new window.Peer(hostId, iceConfig);
      state.peer = peer;

      peer.on('open', () => {
        state.myId = hostId;
        setConnState('Oda hazır! Davet linkini arkadaşına gönder.');
        appendChat('', 'Oda oluşturuldu, arkadaşın bekleniyor.', true);
      });

      peer.on('connection', (conn) => bindDataConn(conn));

      peer.on('call', (call) => {
        if (call.metadata?.name) state.remoteName = String(call.metadata.name).slice(0, 24);
        setConnState('Arkadaşın bağlanıyor…');
        call.answer(state.localStream);
        bindMediaCall(call);
      });

      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          peer.destroy();
          connectAsGuest();
        } else {
          setConnState(`Bağlantı hatası (${err.type}).`, true);
          showToast(`PeerJS hatası: ${err.type}`, true);
        }
      });
    };

    const connectAsGuest = () => {
      const guestId = `ss-${state.roomHash}-g-${randomCode(6)}`;
      const peer = new window.Peer(guestId, iceConfig);
      state.peer = peer;

      peer.on('open', () => {
        state.myId = guestId;
        setConnState('Odaya bağlanılıyor…');
        const conn = peer.connect(hostId, { reliable: true, metadata: { name: state.myName } });
        bindDataConn(conn);
        const call = peer.call(hostId, state.localStream, { metadata: { name: state.myName } });
        if (call) bindMediaCall(call);
      });

      peer.on('error', (err) => {
        if (err.type === 'peer-unavailable') {
          setConnState('Oda sahibi henüz hazır değil, tekrar deneniyor…', true);
          peer.destroy();
          setTimeout(() => {
            if (state.mode === 'peerjs' && !el.callView.classList.contains('hidden')) {
              connectAsHost();
            }
          }, 1200);
        } else {
          setConnState(`Bağlantı hatası (${err.type}).`, true);
        }
      });
    };

    connectAsHost();
  }

  // --- MOD 2: Kendi Sunucun (/api/signal — Redis veya Yerel Node) ---

  async function apiPost(body) {
    const res = await fetch('/api/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`Sunucu hatası: ${res.status}`);
    return res.json();
  }

  function createNativePC(onIce) {
    const pc = new RTCPeerConnection({ iceServers: getIceServers() });
    state.pc = pc;
    state.pendingIce = [];

    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => pc.addTrack(t, state.localStream));
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && onIce) onIce(e.candidate);
    };

    pc.ontrack = (e) => {
      if (e.streams?.[0]) attachRemoteStream(e.streams[0]);
    };

    pc.ondatachannel = (e) => bindNativeDC(e.channel);

    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') {
        applyBitrate(pc);
        setRemoteUI(true, state.remoteName);
      } else if (s === 'disconnected' || s === 'failed') {
        setConnState('Bağlantı kesildi. Tekrar bekleniyor…', true);
        setRemoteUI(false);
      } else if (s === 'closed') {
        setRemoteUI(false);
      }
    };

    return pc;
  }

  function bindNativeDC(dc) {
    state.dc = dc;
    dc.onopen = () => {
      dc.send(JSON.stringify({ type: 'hello', name: state.myName }));
    };
    dc.onmessage = (e) => handleIncomingData(e.data);
    dc.onclose = () => {
      if (state.dc === dc) state.dc = null;
    };
  }

  async function flushPendingIce() {
    if (!state.pc?.remoteDescription) return;
    while (state.pendingIce.length) {
      const c = state.pendingIce.shift();
      try { await state.pc.addIceCandidate(c); } catch { /* ignore */ }
    }
  }

  async function startServerSignaling() {
    setBadge('Kendi Sunucun');
    state.myId = shortId('u');
    setConnState('Odaya giriliyor…');

    const sendSig = (target, data) =>
      apiPost({ room: state.roomHash, sender: state.myId, action: 'send', target, data }).catch(() => {});

    const ensurePeerConn = (remoteId, remoteName) => {
      if (state.remoteId !== remoteId) {
        if (state.pc) {
          state.pc.close();
          state.pc = null;
        }
        state.remoteId = remoteId;
        state.remoteName = remoteName || 'Arkadaş';
      }
      if (!state.pc) {
        createNativePC((candidate) => sendSig(remoteId, { type: 'ice', candidate }));
      }
      return state.pc;
    };

    const joinRes = await apiPost({
      room: state.roomHash,
      sender: state.myId,
      name: state.myName,
      action: 'join'
    });

    const others = (joinRes.peers || []).filter((p) => p.id !== state.myId);
    if (others.length) {
      const target = others[0];
      state.remoteId = target.id;
      state.remoteName = target.name;
      if (state.myId < target.id) {
        const pc = ensurePeerConn(target.id, target.name);
        bindNativeDC(pc.createDataChannel('chat'));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendSig(target.id, { type: 'sdp', sdp: pc.localDescription });
        setConnState(`${target.name} ile bağlantı kuruluyor…`);
      } else {
        setConnState(`${target.name} bulundu, bağlantı bekleniyor…`);
      }
    } else {
      setConnState('Oda hazır! Davet linkini arkadaşına gönder.');
      appendChat('', 'Oda oluşturuldu, arkadaşın bekleniyor.', true);
    }

    const poll = async () => {
      if (state.mode !== 'server') return;
      try {
        const q = `/api/signal?room=${encodeURIComponent(state.roomHash)}&peer=${encodeURIComponent(state.myId)}&name=${encodeURIComponent(state.myName)}`;
        const res = await fetch(q, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          const peerList = (data.peers || []).filter((p) => p.id !== state.myId);

          for (const m of data.messages || []) {
            const pInfo = peerList.find((p) => p.id === m.from);
            if (m.data?.type === 'sdp') {
              const sdp = m.data.sdp;
              const pc = ensurePeerConn(m.from, pInfo?.name);
              if (sdp.type === 'offer') {
                await pc.setRemoteDescription(sdp);
                await flushPendingIce();
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await sendSig(m.from, { type: 'sdp', sdp: pc.localDescription });
                setConnState('Bağlantı yanıtlandı…');
              } else if (sdp.type === 'answer') {
                await pc.setRemoteDescription(sdp);
                await flushPendingIce();
              }
            } else if (m.data?.type === 'ice' && m.data.candidate) {
              if (state.pc?.remoteDescription) {
                try { await state.pc.addIceCandidate(m.data.candidate); } catch { /* ignore */ }
              } else {
                state.pendingIce.push(m.data.candidate);
              }
            }
          }

          if (peerList.length && !state.pc && state.myId < peerList[0].id) {
            const t = peerList[0];
            const pc = ensurePeerConn(t.id, t.name);
            bindNativeDC(pc.createDataChannel('chat'));
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sendSig(t.id, { type: 'sdp', sdp: pc.localDescription });
            setConnState(`${t.name} ile bağlantı kuruluyor…`);
          } else if (!peerList.length && state.pc && state.pc.connectionState !== 'connected') {
            state.pc.close();
            state.pc = null;
            state.remoteId = '';
            setRemoteUI(false);
            setConnState('Arkadaşın odadan ayrıldı. Bekleniyor…', true);
          }
        }
      } catch { /* retry next tick */ }

      const connected = state.pc?.connectionState === 'connected';
      state.timers.poll = setTimeout(poll, connected ? 4500 : 1200);
    };

    state.timers.poll = setTimeout(poll, 1000);
  }

  // --- MOD 3: Manuel SDP (Sunucusuz) ---

  function encodeSdp(obj) {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeSdp(str) {
    const clean = str.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 ? '='.repeat(4 - (clean.length % 4)) : '';
    const bin = atob(clean + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function waitIceComplete(pc, timeoutMs = 3500) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      const check = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange', check);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', check);
    });
  }

  async function startManualFlow() {
    state.mode = 'manual';
    setBadge('Manuel P2P');
    el.manualOut.value = '';
    el.manualIn.value = '';
    showView('manual');
    await ensureMicrophone();
  }

  // --- Ana Akış ---

  async function joinRoom(e) {
    e.preventDefault();
    const name = el.nameInput.value.trim();
    const room = el.roomInput.value.trim();
    if (!name || !room) return;

    saveSettings();
    state.myName = name;
    state.roomRaw = room;
    state.roomHash = await hashRoom(room);

    el.joinBtn.disabled = true;
    try {
      const chosen = await detectMode();
      if (chosen === 'manual') {
        await startManualFlow();
        return;
      }

      await ensureMicrophone();
      state.mode = chosen;
      el.roomLabel.textContent = room;
      el.localName.textContent = name;
      el.localAvatar.textContent = name.slice(0, 1).toUpperCase();
      el.chatLog.innerHTML = '';
      setRemoteUI(false);
      showView('call');
      startMeters();

      if (chosen === 'server') {
        await startServerSignaling();
      } else {
        await startPeerJS();
      }
    } catch (err) {
      showToast(err.message || 'Mikrofon veya bağlantı hatası.', true, 5000);
      leaveRoom(false);
    } finally {
      el.joinBtn.disabled = false;
    }
  }

  function leaveRoom(showMsg = true) {
    if (state.mode === 'server' && state.myId && state.roomHash) {
      try {
        const blob = new Blob([JSON.stringify({ room: state.roomHash, sender: state.myId, action: 'leave' })], { type: 'application/json' });
        navigator.sendBeacon('/api/signal', blob);
      } catch { /* ignore */ }
    }

    stopMeters();
    clearTimeout(state.timers.poll);
    state.timers.poll = null;

    if (state.mediaCall) { try { state.mediaCall.close(); } catch { /* ignore */ } state.mediaCall = null; }
    if (state.dataConn) { try { state.dataConn.close(); } catch { /* ignore */ } state.dataConn = null; }
    if (state.peer) { try { state.peer.destroy(); } catch { /* ignore */ } state.peer = null; }
    if (state.dc) { try { state.dc.close(); } catch { /* ignore */ } state.dc = null; }
    if (state.pc) { try { state.pc.close(); } catch { /* ignore */ } state.pc = null; }
    if (state.localStream) { state.localStream.getTracks().forEach((t) => t.stop()); state.localStream = null; }
    if (state.audioCtx) { state.audioCtx.close().catch(() => {}); state.audioCtx = null; }

    el.remoteAudio.srcObject = null;
    state.remoteStream = null;
    state.localAnalyser = null;
    state.remoteAnalyser = null;
    state.localBuf = null;
    state.remoteBuf = null;
    state.remoteId = '';
    state.remoteName = '';
    state.mode = null;
    state.connectedAt = 0;
    state.pttHeld = false;
    el.localMeter.style.width = '0%';
    el.remoteMeter.style.width = '0%';
    el.callTimer.textContent = '00:00';
    el.pingBadge.textContent = '— ms';
    el.memInfo.textContent = '';

    setBadge('Hazır');
    showView('lobby');
    if (showMsg) showToast('Görüşmeden ayrıldın.', false, 2200);
  }

  // --- Olay Dinleyicileri ---

  el.joinForm.addEventListener('submit', joinRoom);

  el.randomRoomBtn.addEventListener('click', () => {
    el.roomInput.value = randomCode(6);
  });

  el.copyLinkBtn.addEventListener('click', async () => {
    const url = `${location.origin}/?oda=${encodeURIComponent(state.roomRaw)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Davet linki kopyalandı!');
    } catch {
      prompt('Davet linkini kopyala:', url);
    }
  });

  el.muteBtn.addEventListener('click', () => {
    if (state.deafened) state.deafened = false;
    state.muted = !state.muted;
    el.remoteAudio.muted = state.deafened;
    applyMicEnabled();
  });

  el.deafenBtn.addEventListener('click', () => {
    state.deafened = !state.deafened;
    el.remoteAudio.muted = state.deafened;
    applyMicEnabled();
  });

  el.pttBtn.addEventListener('click', () => {
    state.ptt = !state.ptt;
    state.pttHeld = false;
    applyMicEnabled();
    showToast(state.ptt ? 'Bas-Konuş açıldı: Space tuşunu basılı tut.' : 'Normal mikrofon modu açıldı.');
  });

  el.chatToggleBtn.addEventListener('click', () => {
    state.chatOpen = !state.chatOpen;
    el.chatBox.classList.toggle('hidden', !state.chatOpen);
    el.chatToggleBtn.classList.toggle('active', state.chatOpen);
    if (state.chatOpen) {
      el.chatDot.classList.add('hidden');
      el.chatInput.focus();
    }
  });

  el.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = el.chatInput.value.trim();
    if (!text) return;
    if (!sendData({ type: 'chat', text })) {
      showToast('Henüz bağlı kimse yok.', true, 2000);
      return;
    }
    appendChat(state.myName, text);
    el.chatInput.value = '';
  });

  el.leaveBtn.addEventListener('click', () => leaveRoom(true));

  el.remoteVolume.addEventListener('input', () => {
    const v = Number(el.remoteVolume.value);
    el.remoteVolVal.textContent = `${v}%`;
    el.remoteAudio.volume = v / 100;
    saveSettings();
  });

  el.micSelect.addEventListener('change', async () => {
    const deviceId = el.micSelect.value;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(getAudioConstraints(deviceId));
      const newTrack = stream.getAudioTracks()[0];
      const pc = state.pc || state.mediaCall?.peerConnection;
      const sender = pc?.getSenders().find((s) => s.track?.kind === 'audio');
      if (sender && newTrack) await sender.replaceTrack(newTrack);
      if (state.localStream) state.localStream.getTracks().forEach((t) => t.stop());
      state.localStream = stream;
      applyMicEnabled();
      setupLocalAnalyser(stream);
      showToast('Mikrofon değiştirildi.');
    } catch {
      showToast('Mikrofon değiştirilemedi.', true);
    }
  });

  // Manuel Mod Olayları
  el.manualCancelBtn.addEventListener('click', () => leaveRoom(false));

  el.manualOfferBtn.addEventListener('click', async () => {
    try {
      el.manualOfferBtn.disabled = true;
      el.manualOut.value = 'Üretiliyor…';
      if (state.pc) state.pc.close();
      const pc = createNativePC();
      bindNativeDC(pc.createDataChannel('chat'));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIceComplete(pc);
      el.manualOut.value = encodeSdp({ n: state.myName, s: pc.localDescription });
      showToast('Teklif hazır! Kopyalayıp arkadaşına gönder.');
    } catch (err) {
      showToast(err.message || 'Teklif üretilemedi.', true);
    } finally {
      el.manualOfferBtn.disabled = false;
    }
  });

  el.manualAnswerBtn.addEventListener('click', async () => {
    try {
      const parsed = decodeSdp(el.manualIn.value);
      if (parsed.s?.type !== 'offer') throw new Error('Önce geçerli bir teklif kodu yapıştır.');
      el.manualAnswerBtn.disabled = true;
      el.manualOut.value = 'Üretiliyor…';
      if (state.pc) state.pc.close();
      state.remoteName = parsed.n || 'Arkadaş';
      const pc = createNativePC();
      await pc.setRemoteDescription(parsed.s);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitIceComplete(pc);
      el.manualOut.value = encodeSdp({ n: state.myName, s: pc.localDescription });
      el.roomLabel.textContent = 'Manuel';
      el.localName.textContent = state.myName;
      el.localAvatar.textContent = state.myName.slice(0, 1).toUpperCase();
      showToast('Yanıt hazır! Kodu arkadaşına geri gönder.');
    } catch (err) {
      showToast(err.message || 'Geçersiz teklif kodu.', true);
    } finally {
      el.manualAnswerBtn.disabled = false;
    }
  });

  el.manualCopyBtn.addEventListener('click', async () => {
    if (!el.manualOut.value) return;
    try {
      await navigator.clipboard.writeText(el.manualOut.value);
      showToast('Kod kopyalandı!');
    } catch {
      el.manualOut.select();
    }
  });

  el.manualApplyBtn.addEventListener('click', async () => {
    try {
      if (!state.pc) throw new Error('Önce "Teklif Kodu Üret" veya "Yanıt Üret" butonunu kullan.');
      const rawIn = el.manualIn.value.trim();
      if (state.pc.remoteDescription && state.pc.localDescription?.type === 'answer') {
        // Yanıtlayan taraf zaten remoteDescription'ı uyguladı
      } else if (rawIn) {
        const parsed = decodeSdp(rawIn);
        if (parsed.s?.type === 'answer') {
          state.remoteName = parsed.n || 'Arkadaş';
          await state.pc.setRemoteDescription(parsed.s);
        } else {
          throw new Error('Geçerli bir yanıt kodu yapıştır.');
        }
      } else {
        throw new Error('Önce arkadaşından gelen kodu yapıştır.');
      }
      el.roomLabel.textContent = 'Manuel';
      el.localName.textContent = state.myName;
      el.localAvatar.textContent = state.myName.slice(0, 1).toUpperCase();
      showView('call');
      startMeters();
      setConnState('Doğrudan P2P bağlantı kuruluyor…');
    } catch (err) {
      showToast(err.message || 'Kod uygulanamadı.', true);
    }
  });

  // Klavye kısayolları
  const isTyping = (target) =>
    target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

  window.addEventListener('keydown', (e) => {
    if (el.callView.classList.contains('hidden') || isTyping(e.target)) return;
    if (e.code === 'KeyM' && !e.repeat) {
      el.muteBtn.click();
    } else if (e.code === 'KeyD' && !e.repeat) {
      el.deafenBtn.click();
    } else if (e.code === 'Space' && state.ptt && !e.repeat) {
      e.preventDefault();
      state.pttHeld = true;
      applyMicEnabled();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && state.ptt) {
      state.pttHeld = false;
      applyMicEnabled();
    }
  });

  window.addEventListener('pagehide', () => {
    if (state.mode === 'server' && state.myId && state.roomHash) {
      const blob = new Blob([JSON.stringify({ room: state.roomHash, sender: state.myId, action: 'leave' })], { type: 'application/json' });
      navigator.sendBeacon('/api/signal', blob);
    }
  });

  // Başlangıç
  loadSettings();
  detectMode().then((m) => {
    if (m === 'server') setBadge('Kendi Sunucun');
    else if (m === 'manual') setBadge('Manuel P2P');
    else setBadge('Vercel P2P');
  });
})();
