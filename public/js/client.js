const params = new URLSearchParams(location.search);
const token = params.get('token');

const $ = (id) => document.getElementById(id);

const state = {
  deviceId: null,
  status: 'waiting',
  stream: null,
  pc: null,
  lastSignalId: 0,
  heartbeatTimer: null,
  pollTimer: null,
  startedAt: null,
  timerTimer: null,
  ended: false,
};

function showError(msg) {
  const box = $('errorBox');
  box.textContent = msg;
  box.classList.remove('hidden');
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function boot() {
  if (!token) {
    showError('Token tidak ditemukan pada URL.');
    return;
  }
  try {
    const { device } = await api('/api/client-open', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
    state.deviceId = device.id;
    state.status = device.status;
    $('deviceName').textContent = device.device_name;
    $('consentCard').classList.remove('hidden');

    startHeartbeat();
  } catch (e) {
    showError(e.message);
  }
}

function startHeartbeat() {
  const send = async () => {
    try {
      const payload = { token };
      if (navigator.getBattery) {
        try {
          const b = await navigator.getBattery();
          payload.battery_percent = Math.round(b.level * 100);
          payload.is_charging = b.charging;
        } catch {}
      }
      if (navigator.connection?.effectiveType) {
        payload.network_type = navigator.connection.effectiveType;
      }
      await api('/api/heartbeat', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      $('statusPill').textContent = 'Online';
    } catch {}
  };
  send();
  state.heartbeatTimer = setInterval(send, 10_000);
}

async function allowShare() {
  $('consentCard').classList.add('hidden');

  try {
    await api('/api/client-action', {
      method: 'POST',
      body: JSON.stringify({ token, action: 'approved' }),
    });
  } catch (e) {
    showError('Gagal menyetujui: ' + e.message);
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    state.stream = stream;
    $('localPreview').srcObject = stream;
    $('sharingCard').classList.remove('hidden');
    state.startedAt = Date.now();
    startTimer();
    startWebRTC();
    startPolling();

    stream.getVideoTracks()[0].addEventListener('ended', () => {
      endSession();
    });
  } catch (e) {
    showError('Izin layar ditolak atau dibatalkan: ' + e.message);
    await api('/api/client-action', {
      method: 'POST',
      body: JSON.stringify({ token, action: 'ended' }),
    }).catch(() => {});
  }
}

async function rejectShare() {
  try {
    await api('/api/client-action', {
      method: 'POST',
      body: JSON.stringify({ token, action: 'rejected' }),
    });
  } finally {
    $('consentCard').classList.add('hidden');
    showError('Permintaan ditolak.');
  }
}

function startTimer() {
  state.timerTimer = setInterval(() => {
    const sec = Math.floor((Date.now() - state.startedAt) / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    $('timer').textContent = `${mm}:${ss}`;
  }, 1000);
}

async function endSession() {
  if (state.ended) return;
  state.ended = true;
  clearInterval(state.heartbeatTimer);
  clearInterval(state.pollTimer);
  clearInterval(state.timerTimer);
  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
  if (state.pc) state.pc.close();
  await api('/api/client-action', {
    method: 'POST',
    body: JSON.stringify({ token, action: 'ended' }),
  }).catch(() => {});
  $('sharingCard').classList.add('hidden');
  showError('Sesi berbagi layar telah berakhir.');
}

// ===== WebRTC =====
function startWebRTC() {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });
  state.pc = pc;

  state.stream.getTracks().forEach((track) => pc.addTrack(track, state.stream));

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      sendSignal('ice', ev.candidate.toJSON());
    }
  };

  // Sharer membuat offer
  (async () => {
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', { type: offer.type, sdp: offer.sdp });
    } catch (e) {
      console.error('Offer error', e);
    }
  })();
}

async function sendSignal(type, payload) {
  try {
    await api('/api/signal', {
      method: 'POST',
      body: JSON.stringify({ token, role: 'sharer', type, payload }),
    });
  } catch (e) {
    console.warn('sendSignal failed', e.message);
  }
}

function startPolling() {
  const tick = async () => {
    if (state.ended) return;
    try {
      const data = await api(
        `/api/signal?token=${encodeURIComponent(token)}&role=sharer&after_id=${state.lastSignalId}`
      );
      $('statusPill').textContent = data.device.is_online
        ? 'Online'
        : 'Offline';
      if (data.device.status === 'ended') {
        endSession();
        return;
      }
      for (const s of data.signals) {
        state.lastSignalId = Math.max(state.lastSignalId, Number(s.id));
        await handleSignal(s);
      }
    } catch (e) {
      console.warn('poll error', e.message);
    }
  };
  tick();
  state.pollTimer = setInterval(tick, 1500);
}

async function handleSignal(s) {
  if (!state.pc) return;
  try {
    if (s.signal_type === 'answer') {
      await state.pc.setRemoteDescription(s.payload);
    } else if (s.signal_type === 'ice') {
      await state.pc.addIceCandidate(s.payload);
    }
  } catch (e) {
    console.warn('handleSignal error', e);
  }
}

// ===== Event bindings =====
$('btnAllow').addEventListener('click', allowShare);
$('btnReject').addEventListener('click', rejectShare);
$('btnStop').addEventListener('click', endSession);

boot();
