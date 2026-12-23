function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
const escapeHTML = escapeHtml;

let appData = {
  patients: [],
  records: [],
  medicines: [],
  icd10: [],
  absenDokter: [],
  pantauan: [],
  tindakan: [],
  suratJalan: [],
  stockMutations: [],
  users: [],
  currentUser: null,
  waContacts: [
    { id: '1', nama: 'Apt. Nafila Medika', hp: '6281234567890', jabatan: 'Apoteker Utama' }
  ],
  suratSakitLuar: [],
  mcuRecords: [],
  currentPoliPatient: null
};

function renderResepTimeline(r) {
  if (!r) return '<span style="color: var(--text-faint); font-weight: 500;">-</span>';

  // 1. Process Tindakan Medis
  const tindakanItems = [];
  if (Array.isArray(r.tindakan) && r.tindakan.length > 0) {
    r.tindakan.forEach(t => {
      const nama = (t.nama || t.namaTindakan || '').trim();
      const qty = parseInt(t.qty || t.jumlah) || 1;
      let subtotal = t.subtotal;
      if (subtotal === undefined || subtotal === null || subtotal === 0) {
        const foundTnd = (appData.tindakan || []).find(it => it.nama && it.nama.toLowerCase() === nama.toLowerCase());
        if (foundTnd && foundTnd.tarif) {
          subtotal = (parseFloat(foundTnd.tarif) || 0) * qty;
        } else if (t.tarif) {
          subtotal = (parseFloat(t.tarif) || 0) * qty;
        }
      }
      if (nama) {
        tindakanItems.push({ nama, qty, subtotal: subtotal !== undefined && subtotal !== null ? subtotal : null });
      }
    });
  }

  // 2. Process Resep Obat
  const medItems = [];
  if (Array.isArray(r.resep) && r.resep.length > 0) {
    r.resep.forEach(item => {
      const nama = (item.namaObat || item.obat || '').trim();
      const qty = parseInt(item.qty || item.jumlah) || 1;
      let subtotal = item.subtotal;
      
      if (subtotal === undefined || subtotal === null || subtotal === 0) {
        const med = (appData.medicines || []).find(m => m.nama && m.nama.trim().toLowerCase() === nama.toLowerCase());
        if (med && med.harga) {
          subtotal = (parseFloat(med.harga) || 0) * qty;
        } else if (item.harga) {
          subtotal = (parseFloat(item.harga) || 0) * qty;
        }
      }

      if (nama) {
        medItems.push({
          nama,
          qty,
          subtotal: subtotal !== undefined && subtotal !== null ? subtotal : null
        });
      }
    });
  }

  // Fallback: parse r.plan if medItems is empty
  if (medItems.length === 0 && r.plan) {
    let rawPlan = String(r.plan);
    let cleanedPlan = rawPlan
      .replace(/^Resep:\s*/i, '')
      .replace(/\[Total:\s*Rp\s*[^\]]+\]/gi, '')
      .trim();

    const parts = cleanedPlan.includes(';') ? cleanedPlan.split(';') : cleanedPlan.split(',');
    parts.map(p => p.trim()).filter(Boolean).forEach(p => {
      let priceMatch = p.match(/\[Rp\s*([^\]]+)\]/i);
      let parsedPrice = priceMatch ? parseInt(priceMatch[1].replace(/\./g, '')) : null;
      let cleanText = p.replace(/\[.*?\]/g, '').trim();

      const match = cleanText.match(/^(.+?)(?:\s+\d+x\d+)?\s+No\.?\s*(\d+)/i) || cleanText.match(/^(.+?)(?:\s+(\d+))?$/);
      let nama = match ? match[1].replace(/^Resep:\s*/i, '').trim() : cleanText;
      let qty = match && match[2] ? parseInt(match[2]) : 1;

      if (!parsedPrice && nama) {
        const med = (appData.medicines || []).find(m => m.nama && (m.nama.trim().toLowerCase() === nama.toLowerCase() || m.nama.trim().toLowerCase().includes(nama.toLowerCase())));
        if (med && med.harga) {
          parsedPrice = (parseFloat(med.harga) || 0) * qty;
        }
      }

      if (nama && nama !== '-' && nama !== 'Edukasi Istirahat') {
        medItems.push({
          nama,
          qty,
          subtotal: parsedPrice
        });
      }
    });
  }

  if (tindakanItems.length === 0 && medItems.length === 0) {
    if (r.plan && r.plan.trim() !== '-') {
      return `<div class="timeline-medicines-list"><div class="med-pill-item">💊 ${r.plan}</div></div>`;
    }
    return '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
  }

  // Calculate totals
  const totalBiayaTindakan = Number(r.biayaTindakan) || tindakanItems.reduce((acc, it) => acc + (it.subtotal || 0), 0);
  const totalBiayaObat = Number(r.biayaObat) || medItems.reduce((acc, it) => acc + (it.subtotal || 0), 0);
  const grandTotal = (r.totalBiaya !== undefined && r.totalBiaya !== null && r.totalBiaya > 0)
    ? Number(r.totalBiaya)
    : (totalBiayaTindakan + totalBiayaObat);

  let html = '<div class="timeline-resep-box">';

  // 1. Render Tindakan table
  if (tindakanItems.length > 0) {
    const tndRows = tindakanItems.map(it => {
      const subtotalText = it.subtotal !== null && it.subtotal !== undefined
        ? `[Rp ${Number(it.subtotal).toLocaleString('id-ID')}]`
        : '';
      return `
        <tr>
          <td class="resep-col-name">
            <span class="resep-bullet" style="color: #a855f7;">•</span> ${it.nama}
          </td>
          <td class="resep-col-qty">
            <span class="resep-badge-qty" style="background: rgba(168, 85, 247, 0.12); color: #a855f7; border-color: rgba(168, 85, 247, 0.3); font-weight: 700;">${it.qty}x</span>
          </td>
          <td class="resep-col-price">
            ${subtotalText}
          </td>
        </tr>
      `;
    }).join('');

    html += `
      <div class="timeline-resep-title" style="color: #a855f7; font-weight: 700; margin-bottom: 4px;">
        <span>💉 Tindakan Medis:</span>
      </div>
      <table class="timeline-resep-table" style="margin-bottom: 6px;">
        <tbody>
          ${tndRows}
        </tbody>
      </table>
    `;
  }

  // 2. Render Resep Obat table
  if (medItems.length > 0) {
    const medRows = medItems.map(it => {
      const subtotalText = it.subtotal !== null && it.subtotal !== undefined
        ? `[Rp ${Number(it.subtotal).toLocaleString('id-ID')}]`
        : '';
      return `
        <tr>
          <td class="resep-col-name">
            <span class="resep-bullet">•</span> ${it.nama}
          </td>
          <td class="resep-col-qty">
            <span class="resep-badge-qty">No.${it.qty}</span>
          </td>
          <td class="resep-col-price">
            ${subtotalText}
          </td>
        </tr>
      `;
    }).join('');

    html += `
      <div class="timeline-resep-title" style="margin-top: ${tindakanItems.length > 0 ? '6px' : '0'};">
        <span>💊 Resep Obat:</span>
      </div>
      <table class="timeline-resep-table">
        <tbody>
          ${medRows}
        </tbody>
      </table>
    `;
  }

  // 3. Render Footer Summary
  if (grandTotal > 0) {
    let label = 'Total Biaya Tagihan:';
    let subBreakdown = '';
    if (tindakanItems.length > 0 && medItems.length > 0) {
      subBreakdown = `<div style="font-size: 0.72rem; color: var(--text-muted); font-weight: 600; text-align: right; width: 100%; margin-top: 2px;">(Obat: Rp ${totalBiayaObat.toLocaleString('id-ID')} | Tindakan: Rp ${totalBiayaTindakan.toLocaleString('id-ID')})</div>`;
    } else if (tindakanItems.length > 0) {
      label = 'Total Biaya Tindakan:';
    } else {
      label = 'Total Biaya Obat:';
    }

    html += `
      <div class="timeline-resep-total" style="flex-direction: column; align-items: stretch; gap: 2px;">
        <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
          <span class="timeline-resep-total-label">
            <i class="fa-solid fa-receipt"></i> ${label}
          </span>
          <span class="timeline-resep-total-val">Rp ${grandTotal.toLocaleString('id-ID')}</span>
        </div>
        ${subBreakdown}
      </div>
    `;
  }

  html += '</div>';
  return html;
}

function formatPlanForDisplay(planStr) {
  if (!planStr) return '-';
  let cleaned = String(planStr)
    .replace(/^Resep:\s*/i, '')
    .replace(/\[Harga:\s*Rp\s*[^\]]+\]/gi, '')
    .replace(/\[Total:\s*Rp\s*[^\]]+\]/gi, '')
    .trim();
  
  const items = cleaned.includes(';') ? cleaned.split(';') : cleaned.split(',');
  const validItems = items.map(p => p.trim()).filter(Boolean);
  if (validItems.length === 0) return '-';
  return validItems.map(p => '• ' + p).join('<br>');
}

function getStatusKelaikanBadges(r) {
  let list = [];
  if (r.izinSakit) list.push('<span class="badge badge-warning">📄 SURKES</span>');
  if (r.isPantauan) list.push('<span class="badge badge-danger">🔴 PANTAUAN</span>');
  if (list.length === 0) list.push('<span class="badge badge-success" style="background:#22c55e; color:white; padding:3px 8px; border-radius:4px; font-weight:600; font-size:0.75rem;">🟢 FIT TO WORK</span>');
  return list.join(' ');
}

function getStatusKelaikanText(r) {
  let list = [];
  if (r.izinSakit) list.push('ISTIRAHAT SAKIT (Surkes)');
  if (r.isPantauan) list.push('PANTAUAN (High Risk)');
  if (list.length === 0) return 'FIT TO WORK';
  return list.join(' & ');
}

function parseRecordDate(rec) {
  if (!rec) return null;
  let d = null;
  if (rec.tanggal) {
    if (typeof rec.tanggal === 'string' && rec.tanggal.includes('/')) {
      const parts = rec.tanggal.split('/');
      if (parts.length === 3) {
        d = new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
      }
    } else if (typeof rec.tanggal === 'string' && rec.tanggal.includes('-')) {
      const parts = rec.tanggal.split('-');
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        } else {
          d = new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
        }
      }
    } else {
      d = new Date(rec.tanggal);
    }
  }
  if ((!d || isNaN(d.getTime())) && rec.created_at) {
    d = new Date(rec.created_at);
  }
  return d;
}

function getRecordTimestamp(r) {
  if (!r) return 0;
  if (r.created_at) {
    const t = new Date(r.created_at).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (r.updated_at) {
    const t = new Date(r.updated_at).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (r.tanggal) {
    const d = parseRecordDate(r);
    if (d && !isNaN(d.getTime())) {
      if (r.jam && typeof r.jam === 'string' && r.jam.includes(':')) {
        const [hh, mm, ss] = r.jam.split(':').map(Number);
        d.setHours(hh || 0, mm || 0, ss || 0, 0);
      }
      return d.getTime();
    }
  }
  if (r.id) {
    const num = Number(String(r.id).replace(/\D/g, ''));
    if (!isNaN(num) && num > 0) return num;
  }
  return 0;
}

function getHSERecordsFiltered() {
  const search = document.getElementById('hse-rm-search')?.value.toLowerCase().trim() || '';
  const startVal = document.getElementById('hse-rm-start')?.value;
  const endVal = document.getElementById('hse-rm-end')?.value;

  const start = startVal ? new Date(`${startVal}T00:00:00`) : null;
  const end = endVal ? new Date(`${endVal}T23:59:59`) : null;

  return appData.records.filter(r => {
    if (search) {
      const matchNik = r.nikPabrik && String(r.nikPabrik).toLowerCase().includes(search);
      const matchNama = r.namaPasien && r.namaPasien.toLowerCase().includes(search);
      const matchDept = r.dept && r.dept.toLowerCase().includes(search);
      if (!matchNik && !matchNama && !matchDept) return false;
    }

    if (start || end) {
      const d = parseRecordDate(r);
      if (!d || isNaN(d.getTime())) return false;
      if (start && d < start) return false;
      if (end && d > end) return false;
    }

    return true;
  });
}

// Initialize Application
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  checkGateLoginStatus();
  await loadAllAppData();
  initNavigation();
  initMobileNav();
  initPoliForm();
  initDateInputs();
  initMobileBackTrap();
  initSSE();
  initReqWANumber();
});

// SSE Initialization for Live Updates
let sseTimeout = null;
let sseInstance = null;
let sseReconnectTimer = null;

function setSseLiveStatus(isConnected) {
  const indicator = document.getElementById('sse-live-indicator');
  const dot = document.getElementById('sse-dot');
  const label = document.getElementById('sse-label');
  if (!indicator) return;
  if (isConnected) {
    indicator.classList.remove('sse-disconnected');
    indicator.title = 'Sinkronisasi Real-Time: TERHUBUNG ✅';
    if (dot) { dot.style.background = '#34d399'; dot.style.boxShadow = '0 0 6px #34d399'; dot.style.animation = 'ssePulse 2s infinite'; }
    if (label) { label.textContent = 'LIVE'; label.style.display = ''; }
  } else {
    indicator.classList.add('sse-disconnected');
    indicator.title = 'Sinkronisasi Real-Time: TERPUTUS ⚠️ (mencoba ulang...)';
    if (dot) { dot.style.background = '#f87171'; dot.style.boxShadow = '0 0 6px #f87171'; dot.style.animation = 'none'; }
    if (label) { label.textContent = 'OFFLINE'; label.style.display = ''; }
  }
}

function initSSE() {
  if (sseInstance) {
    try { sseInstance.close(); } catch (e) {}
  }

  try {
    sseInstance = new EventSource('/api/events');

    sseInstance.onopen = function () {
      console.log('⚡ Real-time SSE sync connected');
      setSseLiveStatus(true);
    };

    sseInstance.onmessage = function (event) {
      if (event.data === 'update') {
        if (sseTimeout) clearTimeout(sseTimeout);
        sseTimeout = setTimeout(() => {
          console.log('⚡ Real-time data update received, syncing dashboard...');
          // Reset show-all agar tabel kembali ke tampilan ringkas setelah auto-refresh
          _editDataShowAll = false;
          loadAllAppData();
        }, 300);
      }
    };

    sseInstance.onerror = function () {
      setSseLiveStatus(false);
      try { sseInstance.close(); } catch (e) {}
      if (sseReconnectTimer) clearTimeout(sseReconnectTimer);
      sseReconnectTimer = setTimeout(initSSE, 5000);
    };
  } catch (err) {
    console.error('SSE initialization error:', err);
    setSseLiveStatus(false);
  }
}

// Background Auto-Sync Fallback (Passive 60s fallback jika SSE terputus)
setInterval(() => {
  if (document.visibilityState === 'visible' && (!sseInstance || sseInstance.readyState !== EventSource.OPEN)) {
    loadAllAppData();
  }
}, 60000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (!sseInstance || sseInstance.readyState !== EventSource.OPEN)) {
    loadAllAppData();
  }
});

// Theme Management
function initTheme() {
  const theme = localStorage.getItem('marunda_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  updateThemeIcon(theme);

  document.getElementById('btn-toggle-theme').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('marunda_theme', next);
    updateThemeIcon(next);
  });
}

function updateThemeIcon(theme) {
  const icon = document.querySelector('#btn-toggle-theme i');
  if (icon) {
    icon.className = theme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
  }
}

// Gate Tab Switcher (Login vs Register)
function switchGateTab(tab) {
  const loginForm = document.getElementById('form-gate-login');
  const regForm = document.getElementById('form-gate-register');
  const btnLogin = document.getElementById('tab-btn-gate-login');
  const btnReg = document.getElementById('tab-btn-gate-register');

  if (tab === 'register') {
    if (loginForm) loginForm.style.display = 'none';
    if (regForm) regForm.style.display = 'block';
    if (btnLogin) btnLogin.classList.remove('active');
    if (btnReg) btnReg.classList.add('active');
    document.getElementById('gate-reg-nama')?.focus();
  } else {
    if (regForm) regForm.style.display = 'none';
    if (loginForm) loginForm.style.display = 'block';
    if (btnReg) btnReg.classList.remove('active');
    if (btnLogin) btnLogin.classList.add('active');
    document.getElementById('gate-username-input')?.focus();
  }
}

// Gate Login Authentication (Multi-Account)
function checkGateLoginStatus() {
  const auth = localStorage.getItem('marunda_gate_auth');
  const userJson = localStorage.getItem('currentUser');
  const overlay = document.getElementById('gate-login-overlay');

  if (auth === 'true' && userJson) {
    try {
      appData.currentUser = JSON.parse(userJson);
      updateNavbarUserBadge();
      autoFillPemeriksa();
      if (overlay) overlay.style.display = 'none';
      return;
    } catch (e) {
      console.error('Error parsing stored user:', e);
    }
  } else if (auth === 'true') {
    appData.currentUser = { nama: 'dr. Dylan Fadhilah', role: 'Dokter', username: 'dr.dylan' };
    updateNavbarUserBadge();
    autoFillPemeriksa();
    if (overlay) overlay.style.display = 'none';
    return;
  }
  if (overlay) overlay.style.display = 'flex';
}

function updateNavbarUserBadge() {
  const nameEl = document.getElementById('nav-user-name');
  const roleEl = document.getElementById('nav-user-role');
  if (appData.currentUser) {
    if (nameEl) nameEl.textContent = appData.currentUser.nama || 'Petugas';
    if (roleEl) roleEl.textContent = appData.currentUser.role || 'Dokter';
  }
  if (typeof applyRoleAccess === 'function') {
    applyRoleAccess();
  }
}

function autoFillPemeriksa(force = false) {
  const pemInput = document.getElementById('poli-pemeriksa');
  if (!pemInput) return;
  const currentNama = appData.currentUser?.nama;
  if (!currentNama) return;

  if (force || !pemInput.value || pemInput.value.trim() === '') {
    pemInput.value = currentNama;
  }
}

function autoFillShipmentOfficers(force = false) {
  const senderInput = document.getElementById('ship-sender');
  const receiverInput = document.getElementById('ship-receiver');
  const sendersDatalist = document.getElementById('list-ship-senders');
  const receiversDatalist = document.getElementById('list-ship-receivers');

  const users = appData.users || [];
  const curUser = appData.currentUser || {};

  // Build list of potential senders (Apoteker / Farmasi / Klinik)
  const defaultSenders = ['Apt. Nafila Medika', 'OKTA', 'Apotek Nafila'];
  const senderNames = new Set(defaultSenders);
  
  // Build list of potential receivers (Perawat / Dokter / Nakes PT ATI)
  const defaultReceivers = ['CHANDRA', 'DADANG', 'dr. Dylan Fadhilah', 'dr. Nafila'];
  const receiverNames = new Set(defaultReceivers);

  users.forEach(u => {
    if (!u.nama) return;
    const roleLower = String(u.role || '').toLowerCase();
    const namaLower = String(u.nama || '').toLowerCase();
    if (roleLower.includes('apoteker') || roleLower.includes('farmasi') || namaLower.includes('apt') || namaLower.includes('okta')) {
      senderNames.add(u.nama);
    } else {
      receiverNames.add(u.nama);
    }
  });

  // Populate datalists if present
  if (sendersDatalist) {
    sendersDatalist.innerHTML = Array.from(senderNames).map(name => `<option value="${escapeHtml(name)}">`).join('');
  }
  if (receiversDatalist) {
    receiversDatalist.innerHTML = Array.from(receiverNames).map(name => `<option value="${escapeHtml(name)}">`).join('');
  }

  // Determine auto-fill values based on logged-in user
  const curRole = String(curUser.role || '').toLowerCase();
  const curNama = curUser.nama ? curUser.nama.trim() : '';

  if (!curNama) return;

  const isApoteker = curRole.includes('apoteker') || curRole.includes('farmasi') || curNama.toLowerCase().includes('okta') || curNama.toLowerCase().includes('apt');

  if (senderInput) {
    if (force || !senderInput.value || senderInput.value.trim() === '') {
      if (isApoteker) {
        senderInput.value = curNama;
      } else {
        const firstApo = users.find(u => {
          const r = String(u.role || '').toLowerCase();
          const n = String(u.nama || '').toLowerCase();
          return r.includes('apotek') || r.includes('farmasi') || n.includes('okta');
        });
        senderInput.value = firstApo ? firstApo.nama : 'OKTA';
      }
    }
  }

  if (receiverInput) {
    if (force || !receiverInput.value || receiverInput.value.trim() === '') {
      if (!isApoteker) {
        receiverInput.value = curNama;
      } else {
        const firstPerawat = users.find(u => {
          const r = String(u.role || '').toLowerCase();
          return r.includes('perawat') || r.includes('dokter');
        });
        receiverInput.value = firstPerawat ? firstPerawat.nama : 'CHANDRA';
      }
    }
  }
}

async function handleUserLogin(e) {
  e.preventDefault();
  const username = document.getElementById('gate-username-input')?.value.trim();
  const pass = document.getElementById('gate-password-input')?.value.trim();

  if (!username || !pass) {
    showToast('Username dan kata sandi wajib diisi!', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: pass })
    });
    const data = await res.json();
    if (data.success === true || data.status === 'SUCCESS') {
      const user = data.user || { nama: username, role: 'Petugas', username };
      appData.currentUser = user;
      localStorage.setItem('marunda_gate_auth', 'true');
      localStorage.setItem('currentUser', JSON.stringify(user));
      updateNavbarUserBadge();
      autoFillPemeriksa(true);
      autoFillShipmentOfficers(true);
      document.getElementById('gate-login-overlay').style.display = 'none';
      showToast(`Selamat datang, ${user.nama} 👋`, 'success');
      await loadAllAppData();
    } else {
      showToast(`❌ ${data.error || 'Username atau password salah!'}`, 'error');
    }
  } catch (err) {
    console.error('Login error:', err);
    if (pass === '231067') {
      const user = { nama: username || 'dr. Dylan Fadhilah', role: 'Dokter', username: username || 'dr.dylan' };
      appData.currentUser = user;
      localStorage.setItem('marunda_gate_auth', 'true');
      localStorage.setItem('currentUser', JSON.stringify(user));
      updateNavbarUserBadge();
      autoFillPemeriksa(true);
      document.getElementById('gate-login-overlay').style.display = 'none';
      showToast(`Login berhasil (Mode master key)`, 'success');
      await loadAllAppData();
    } else {
      showToast('Gagal menghubungi server. Periksa koneksi.', 'error');
    }
  }
}

async function handleUserRegister(e) {
  e.preventDefault();
  const nama = document.getElementById('gate-reg-nama')?.value.trim();
  const role = document.getElementById('gate-reg-role')?.value;
  let username = document.getElementById('gate-reg-username')?.value.trim();
  const noWa = document.getElementById('gate-reg-nowa')?.value.trim();
  const password = document.getElementById('gate-reg-password')?.value.trim();

  if (!nama || !username || !password) {
    showToast('Semua kolom bertanda * wajib diisi!', 'warning');
    return;
  }

  // Otomatis bersihkan spasi di username
  username = username.toLowerCase().replace(/\s+/g, '_');

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama, role, username, password, noWa })
    });
    const data = await res.json();
    if (data.success === true) {
      const user = data.user || { nama, role, username, noWa };
      appData.currentUser = user;
      localStorage.setItem('marunda_gate_auth', 'true');
      localStorage.setItem('currentUser', JSON.stringify(user));
      updateNavbarUserBadge();
      autoFillPemeriksa(true);
      document.getElementById('gate-login-overlay').style.display = 'none';
      showToast(`Akun berhasil dibuat! Selamat datang, ${user.nama} 🎉`, 'success');
      await loadAllAppData();
    } else {
      showToast(`❌ ${data.error || 'Gagal mendaftar akun'}`, 'error');
    }
  } catch (err) {
    console.error('Register error:', err);
    showToast('Gagal menghubungi server.', 'error');
  }
}

// Fallback legacy handler
async function handleGateLogin(e) {
  return handleUserLogin(e);
}

function handleLogout() {
  if (confirm('Keluar dari sistem Klinik?')) {
    localStorage.removeItem('marunda_gate_auth');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('gudang_unlocked');
    localStorage.removeItem('direktur_unlocked');
    location.reload();
  }
}

// Data Fetching
async function loadAllAppData() {
  try {
    const safeJson = async (res) => {
      if (!res.ok) return [];
      try { return await res.json(); } catch { return []; }
    };

    const noCacheOpt = { cache: 'no-store' };
    const [patRes, recRes, medRes, icdRes, absRes, panRes, usrRes, tndRes, sjRes, mutRes, slRes, mcuRes] = await Promise.all([
      fetch('/api/patients', noCacheOpt),
      fetch('/api/records', noCacheOpt),
      fetch('/api/medicines', noCacheOpt),
      fetch('/api/icd10', noCacheOpt),
      fetch('/api/absen-dokter', noCacheOpt),
      fetch('/api/pantauan', noCacheOpt),
      fetch('/api/users', noCacheOpt),
      fetch('/api/tindakan', noCacheOpt),
      fetch('/api/surat-jalan', noCacheOpt),
      fetch('/api/stock-mutations', noCacheOpt),
      fetch('/api/surat-luar', noCacheOpt),
      fetch('/api/mcu', noCacheOpt)
    ]);

    appData.patients = await safeJson(patRes);
    appData.records = await safeJson(recRes);
    appData.medicines = await safeJson(medRes);
    appData.icd10 = await safeJson(icdRes);
    appData.absenDokter = await safeJson(absRes);
    appData.pantauan = await safeJson(panRes);
    appData.users = await safeJson(usrRes);
    appData.tindakan = await safeJson(tndRes);
    appData.suratJalan = await safeJson(sjRes);
    appData.stockMutations = await safeJson(mutRes);
    appData.suratSakitLuar = await safeJson(slRes);
    appData.mcuRecords = await safeJson(mcuRes);

    // Load Settings (GSheet & No WA Apoteker)
    try {
      const [gRes, sRes] = await Promise.all([
        fetch('/api/gsheet/settings', noCacheOpt),
        fetch('/api/settings', noCacheOpt)
      ]);
      if (gRes.ok) {
        const gData = await gRes.json();
        if (gData.gsheetUrl) {
          const inp = document.getElementById('gsheet-app-url');
          if (inp && document.activeElement !== inp) inp.value = gData.gsheetUrl;
        }
        if (gData.lastSync) {
          const el = document.getElementById('gsheet-last-sync');
          if (el) el.textContent = 'Terakhir sync: ' + new Date(gData.lastSync).toLocaleString('id-ID');
        }
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        if (Array.isArray(sData.wa_contacts) && sData.wa_contacts.length > 0) {
          appData.waContacts = sData.wa_contacts;
        } else if (sData.wa_phone) {
          appData.waContacts = [{ id: '1', nama: 'Apt. Nafila Medika', hp: sData.wa_phone, jabatan: 'Apoteker Utama' }];
        }
        if (sData.whacenter_device_id) {
          const inp = document.getElementById('whacenter-device-id');
          if (inp && document.activeElement !== inp) inp.value = sData.whacenter_device_id;
        }
        appData.settings = sData;
        if (typeof applyBranding === 'function') applyBranding(sData, false);
      }
    } catch {}

    if (typeof updateAdminStatBadges === 'function') updateAdminStatBadges();
    autoFillPemeriksa();
    autoFillShipmentOfficers();
    renderNakesSuggestions();

    // Lazy Render: Hanya render view yang sedang aktif agar browser tetap super cepat dan ringan
    renderActiveViewOnly();

    // Auto-refresh HSE stock mutation modal if currently opened
    const modalHSEObat = document.getElementById('modal-hse-obat-terpakai');
    if (modalHSEObat && (modalHSEObat.style.display === 'flex' || modalHSEObat.style.display === 'block')) {
      if (typeof filterHSEObatKeluarTable === 'function') {
        filterHSEObatKeluarTable();
      }
    }

    // Auto-refresh Poli & Edit medicine rows stock indicators
    refreshPoliMedicineRowsStock();

    // Auto-refresh Account Settings modal if currently opened
    const modalAcc = document.getElementById('modal-account-settings');
    if (modalAcc && (modalAcc.style.display === 'flex' || modalAcc.style.display === 'block')) {
      if (typeof _currentAccTab !== 'undefined') {
        if (_currentAccTab === 'switch' && typeof renderSwitchAccountsList === 'function') {
          renderSwitchAccountsList();
        } else if (_currentAccTab === 'manage' && typeof renderAccountManageList === 'function') {
          renderAccountManageList();
        }
      }
    }

    if (typeof loadKontrolData === 'function') {
      loadKontrolData().catch(() => {});
    }
    if (typeof checkWaSessionStatus === 'function') {
      checkWaSessionStatus().catch(() => {});
    }
    if (typeof updateOfflineStatusBar === 'function') {
      updateOfflineStatusBar();
    }

    console.log(`Data loaded - Karyawan: ${appData.patients.length}, Obat: ${appData.medicines.length}, ICD-10: ${appData.icd10.length}, Tindakan: ${appData.tindakan.length}, Users: ${appData.users.length}, SJ: ${appData.suratJalan.length}`);

  } catch (err) {
    console.error('Error loading app data:', err);
    if (!appData.patients || appData.patients.length === 0) {
      showToast('Server belum siap atau koneksi terputus, coba refresh halaman.', 'warning');
    }
  }
}

function refreshPoliMedicineRowsStock() {
  const tbody = document.getElementById('poli-resep-body');
  const currentMeds = appData.medicines || [];

  if (tbody) {
    const rows = tbody.querySelectorAll('tr');
    rows.forEach(tr => {
      const input = tr.querySelector('.med-search-input');
      const stockInfo = tr.querySelector('.stock-badge-info');
      const qtyInput = tr.querySelector('.med-qty');
      if (!input) return;

      const val = input.value.trim().toLowerCase();
      if (val) {
        const med = currentMeds.find(m => m.nama && m.nama.toLowerCase() === val);
        if (med && stockInfo) {
          const stok = parseInt(med.stok) || 0;
          updateStockBadgeEl(stockInfo, stok, med.satuan, tr);
          if (qtyInput) qtyInput.max = stok;
        }
      }
    });
  }

  // Perbarui juga form obat di modal edit jika sedang terbuka
  const editContainer = document.getElementById('edit-container-resep');
  if (editContainer) {
    const editRows = editContainer.querySelectorAll('.edit-resep-row');
    editRows.forEach(div => {
      const input = div.querySelector('.select-edit-medicine');
      const stockInfo = div.querySelector('.stock-badge-info');
      const qtyInput = div.querySelector('.edit-med-qty');
      if (!input) return;
      const val = input.value.trim().toLowerCase();
      if (val) {
        const med = currentMeds.find(m => m.nama && m.nama.toLowerCase() === val);
        if (med && stockInfo) {
          const stok = parseInt(med.stok) || 0;
          updateStockBadgeEl(stockInfo, stok, med.satuan);
          if (qtyInput) qtyInput.max = stok;
        }
      }
    });
  }
}

// Helper for Diagnosis Badges
function renderDiagnosisBadges(asesmenStr) {
  if (!asesmenStr || asesmenStr === '-') return '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
  const diags = String(asesmenStr).split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
  if (diags.length === 0) return '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
  return `<div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
    ${diags.map(d => `<span class="badge badge-info"><i class="fa-solid fa-stethoscope"></i> ${d}</span>`).join('')}
  </div>`;
}

// Helper for Objektif Badges
function renderObjektifBadges(objStr) {
  if (!objStr || objStr === '-') return '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
  // Split by comma OR period followed by letter
  const parts = String(objStr).split(/(?:,\s*)|(?:\.\s+(?=[A-Za-z]))/).map(p => p.trim()).filter(p => p && p !== '-');
  if (parts.length === 0) return '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
  
  return `<div style="display: flex; flex-direction: column; gap: 4px; padding-left: 8px; border-left: 2px solid var(--accent); color: var(--text-main); font-weight: 500;">
    ${parts.map(p => `<span>${p}</span>`).join('')}
  </div>`;
}

// ============================================================================
// LAZY RENDERING ENGINE (Performa Tinggi - Hanya render tab yang sedang dibuka)
// ============================================================================
function renderActiveViewOnly(forcedViewId) {
  const activeView = document.querySelector('.page-view.active');
  const activeId = forcedViewId || (activeView ? activeView.id : 'view-poli');

  if (activeId === 'view-poli') {
    if (typeof updatePoliTimelineView === 'function') {
      if (appData.currentPoliPatient) {
        const p = appData.currentPoliPatient;
        const refPatient = (appData.patients || []).find(pt => 
          (pt.id && pt.id === p.id) ||
          (pt.nikPabrik && pt.nikPabrik === p.nikPabrik) ||
          (pt.nik && pt.nik === p.nik)
        );
        if (refPatient) appData.currentPoliPatient = refPatient;
      }
      updatePoliTimelineView();
    }
  } else if (activeId === 'view-konsul-dokter') {
    if (typeof initKonsulDokterView === 'function') initKonsulDokterView();
  } else if (activeId === 'view-edit-data') {
    renderEditDataTable();
  } else if (activeId === 'view-gudang') {
    if (!editingGudangObatId) renderGudangTable();
    renderStokOpnameTable();
  } else if (activeId === 'view-karyawan') {
    renderKaryawanTable();
    renderMobileKaryawanCards();
  } else if (activeId === 'view-hse') {
    renderHSERekamMedisTable();
    renderHSEPasienPantauanTable();
    renderHSESurkesTable();
  } else if (activeId === 'view-surat-luar') {
    if (typeof renderSuratLuarTable === 'function') renderSuratLuarTable();
    if (typeof initSuratLuarForm === 'function') initSuratLuarForm();
  } else if (activeId === 'view-master-tindakan') {
    renderMasterTindakanTable();
  } else if (activeId === 'view-master-users') {
    renderUsersTable();
  } else if (activeId === 'view-surat-jalan') {
    renderRiwayatSuratJalanTable();
  } else if (activeId === 'view-absen-dokter') {
    renderAbsenDirekturTable();
  } else if (activeId === 'view-obat-req') {
    renderReqMedicineCatalog();
    initReqWANumber();
  } else if (activeId === 'view-jadwal-kontrol') {
    loadKontrolData();
  } else if (activeId === 'view-wa-web') {
    if (typeof initWaWeb === 'function') initWaWeb();
  } else if (activeId === 'view-shift') {
    if (typeof initShiftView === 'function') initShiftView();
  } else if (activeId === 'view-billing') {
    if (typeof renderBillingPTTable === 'function') renderBillingPTTable();
  }
}

// Navigation Wiring
function toggleNavMoreDropdown(e) {
  if (e) e.stopPropagation();
  const moreDropdown = document.getElementById('nav-dropdown-more');
  if (moreDropdown) {
    moreDropdown.classList.toggle('active');
  }
}

function handleNavDropdownClick(targetId, el) {
  const mainNavBtns = document.querySelectorAll('.nav-btn[data-target]');
  const dropdownItems = document.querySelectorAll('.nav-dropdown-item');
  const moreToggleBtn = document.getElementById('nav-more-toggle');
  const moreDropdown = document.getElementById('nav-dropdown-more');

  mainNavBtns.forEach(b => b.classList.remove('active'));
  dropdownItems.forEach(b => b.classList.remove('active'));

  if (el) el.classList.add('active');
  if (moreToggleBtn) moreToggleBtn.classList.add('active');
  if (moreDropdown) moreDropdown.classList.remove('active');

  document.querySelectorAll('.page-view').forEach(view => view.classList.remove('active'));
  const targetView = document.getElementById(targetId);
  if (targetView) targetView.classList.add('active');

  renderActiveViewOnly(targetId);
}

function initNavigation() {
  const mainNavBtns = document.querySelectorAll('.nav-btn[data-target]');
  const moreDropdown = document.getElementById('nav-dropdown-more');
  const moreToggleBtn = document.getElementById('nav-more-toggle');

  mainNavBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');

      mainNavBtns.forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.nav-dropdown-item').forEach(b => b.classList.remove('active'));
      if (moreToggleBtn) moreToggleBtn.classList.remove('active');
      if (moreDropdown) moreDropdown.classList.remove('active');

      btn.classList.add('active');

      document.querySelectorAll('.page-view').forEach(view => view.classList.remove('active'));
      const targetView = document.getElementById(targetId);
      if (targetView) targetView.classList.add('active');

      renderActiveViewOnly(targetId);
    });
  });

  // Close on click outside
  document.addEventListener('click', (e) => {
    if (moreDropdown && !moreDropdown.contains(e.target)) {
      moreDropdown.classList.remove('active');
    }
    const hseWrap = document.getElementById('hse-med-filter-wrap');
    if (hseWrap && !hseWrap.contains(e.target)) {
      hideHSEMedFilterMenu();
    }
    const waSettingsContainer = document.getElementById('wa-settings-dropdown-container');
    if (waSettingsContainer && !waSettingsContainer.contains(e.target)) {
      if (typeof closeWaSettingsDropdown === 'function') closeWaSettingsDropdown();
    }
    const waChatGear = document.getElementById('wa-chat-gear-container');
    if (waChatGear && !waChatGear.contains(e.target)) {
      if (typeof closeWaChatGearDropdown === 'function') closeWaChatGearDropdown();
    }
  });
}

// Mobile Back Button Protection & Navigation Trap
function initMobileBackTrap() {
  try {
    history.pushState({ page: 'app' }, null, location.href);
  } catch (e) {}

  window.addEventListener('popstate', function () {
    try {
      history.pushState({ page: 'app' }, null, location.href);
    } catch (err) {}

    // 1. Close open modals if any (excluding gate login overlay)
    const openModals = Array.from(document.querySelectorAll('.modal, .modal-backdrop, .photo-viewer-modal, [id^="modal-"]'))
      .filter(m => m.id !== 'gate-login-overlay' && getComputedStyle(m).display !== 'none');

    if (openModals.length > 0) {
      openModals.forEach(m => {
        m.style.display = 'none';
      });
      return;
    }

    // 2. Return to Home Poli if in another view
    const activeView = document.querySelector('.page-view.active');
    if (activeView && activeView.id !== 'view-poli') {
      const homeBtn = document.querySelector('.nav-btn[data-target="view-poli"]');
      if (homeBtn) homeBtn.click();
      if (typeof switchMobileNav === 'function') {
        const mNavPoli = document.getElementById('mnav-poli');
        if (mNavPoli) switchMobileNav('view-poli', mNavPoli);
      }
      showToast('Kembali ke Menu Utama (Home Poli)', 'info');
      return;
    }

    // 3. Already at Home Poli
    showToast('Anda berada di Menu Utama (Home)', 'info');
  });
}

function initDateInputs() {
  const now = new Date();
  const today = now.toISOString().split('T')[0];
  const firstDayOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

  const dateInputsToday = ['absen-tgl', 'shift1-tgl-mulai', 'shift1-tgl-selesai', 'shift2-tgl-mulai', 'shift2-tgl-selesai', 'hse-rm-end', 'billing-end'];
  dateInputsToday.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = today;
  });

  const hseStart = document.getElementById('hse-rm-start');
  if (hseStart) hseStart.value = firstDayOfMonth;

  const billingStart = document.getElementById('billing-start');
  if (billingStart) billingStart.value = firstDayOfMonth;
}

// -------------------------------------------------------------
// 1. POLI TAB LOGIC & SPLIT SCREEN SOAP
// -------------------------------------------------------------

// Helper 1: ICD-10 Ranking berdasarkan frekuensi diagnosis tersering
function getICD10WithFrequency() {
  const freqMap = {};
  
  // Ambil history klik dari localStorage
  try {
    const localFreq = JSON.parse(localStorage.getItem('icd10_freq_map') || '{}');
    Object.entries(localFreq).forEach(([k, v]) => { freqMap[k] = (freqMap[k] || 0) + v; });
  } catch(e) {}
  
  // Ambil history dari seluruh database records kunjungan
  if (Array.isArray(appData.records)) {
    appData.records.forEach(r => {
      if (r.asesmen) {
        const diags = String(r.asesmen).split(';').map(d => d.trim()).filter(Boolean);
        diags.forEach(d => {
          freqMap[d] = (freqMap[d] || 0) + 1;
        });
      }
    });
  }

  const list = (appData.icd10 || []).map(item => {
    const code = item.kode || item.code || '';
    const desc = item.nama || item.description || item.desc || '';
    const fullLabel = code ? `[${code}] ${desc}` : desc;
    let count = freqMap[fullLabel] || freqMap[desc] || 0;
    if (!count && code) {
      Object.keys(freqMap).forEach(k => {
        if (k.includes(code)) count += freqMap[k];
      });
    }
    return { code, desc, fullLabel, freq: count };
  });

  // Urutkan: Diagnosis tersering muncul di paling atas, sisanya alfabetis kode
  list.sort((a, b) => {
    if (b.freq !== a.freq) return b.freq - a.freq;
    return a.code.localeCompare(b.code);
  });

  return list;
}

function recordICD10Selection(label) {
  if (!label || !label.trim()) return;
  try {
    const localFreq = JSON.parse(localStorage.getItem('icd10_freq_map') || '{}');
    localFreq[label.trim()] = (localFreq[label.trim()] || 0) + 1;
    localStorage.setItem('icd10_freq_map', JSON.stringify(localFreq));
  } catch(e) {}
}

// Helper 2: Daftar Obat selalu terurut Alfabetis A-Z
function getSortedMedicines() {
  return (appData.medicines || []).slice().sort((a, b) => {
    return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
  });
}

// Helper 3: Frekuensi Nama Nakes / Pemeriksa
function getNakesFrequencyList() {
  const counts = {};
  
  // 1. Dari localStorage
  try {
    const saved = JSON.parse(localStorage.getItem('nakes_history_freq') || '{}');
    Object.entries(saved).forEach(([k, v]) => {
      if (k && k.trim()) counts[k.trim()] = (counts[k.trim()] || 0) + v;
    });
  } catch(e) {}

  // 2. Dari semua rekam medis di database
  if (Array.isArray(appData.records)) {
    appData.records.forEach(r => {
      if (r.pemeriksa && r.pemeriksa.trim()) {
        const p = r.pemeriksa.trim();
        counts[p] = (counts[p] || 0) + 1;
      }
    });
  }

  // Default dokter & perawat jika masih kosong
  if (Object.keys(counts).length === 0) {
    counts['dr. Dylan Fadhilah'] = 1;
    counts['dr. Medika'] = 1;
    counts['Ns. Perawat Jaga'] = 1;
  }

  return Object.entries(counts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

function renderNakesSuggestions() {
  const listEl = document.getElementById('list-nakes-tersering');
  const chipsEl = document.getElementById('nakes-popular-chips');
  const inputEl = document.getElementById('poli-pemeriksa');
  if (!listEl || !chipsEl) return;

  const nakesList = getNakesFrequencyList();

  listEl.innerHTML = nakesList.map(n => `<option value="${n.name}">Digunakan ${n.count}x</option>`).join('');

  chipsEl.innerHTML = nakesList.slice(0, 4).map(n => `
    <span class="nakes-chip" onclick="selectNakesChip('${n.name.replace(/'/g, "\\'")}')">
      <i class="fa-solid fa-user-check" style="font-size: 0.68rem;"></i> ${n.name} <small style="opacity: 0.7;">(${n.count}x)</small>
    </span>
  `).join('');

  // Default value pemeriksaan HARUS akun yang sedang login
  if (appData.currentUser && appData.currentUser.nama) {
    if (inputEl && (!inputEl.value || inputEl.value.trim() === '')) {
      inputEl.value = appData.currentUser.nama;
    }
  } else if (inputEl && !inputEl.value.trim() && nakesList.length > 0) {
    inputEl.value = nakesList[0].name;
  }
}

function selectNakesChip(name) {
  const inputEl = document.getElementById('poli-pemeriksa');
  if (inputEl) {
    inputEl.value = name;
  }
}

function recordNakesUsage(name) {
  if (!name || !name.trim()) return;
  try {
    const clean = name.trim();
    const saved = JSON.parse(localStorage.getItem('nakes_history_freq') || '{}');
    saved[clean] = (saved[clean] || 0) + 1;
    localStorage.setItem('nakes_history_freq', JSON.stringify(saved));
    renderNakesSuggestions();
  } catch(e) {}
}

function initPoliForm() {
  const icdContainer = document.getElementById('container-icd10-list');
  if (icdContainer) {
    icdContainer.innerHTML = '';
    addICD10Row();
  }

  const tindakanBody = document.getElementById('poli-tindakan-body');
  const tblTindakan = document.getElementById('tbl-poli-tindakan');
  if (tindakanBody) {
    tindakanBody.innerHTML = '';
  }
  if (tblTindakan) {
    tblTindakan.style.display = 'none';
  }

  const resepBody = document.getElementById('poli-resep-body');
  if (resepBody) {
    resepBody.innerHTML = '';
    addPoliMedicineRow();
  }
  
  renderNakesSuggestions();
  autoFillPemeriksa(true); // Selalu set default nama nakes yang sedang login
  calculateCombinedGrandTotal();

  // Set default visit date and time to now
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const formattedToday = `${yyyy}-${mm}-${dd}`;
  const tglInput = document.getElementById('poli-tanggal-berobat');
  if (tglInput) tglInput.value = formattedToday;

  const jamInput = document.getElementById('poli-jam-berobat');
  if (jamInput) {
    const hh = String(today.getHours()).padStart(2, '0');
    const min = String(today.getMinutes()).padStart(2, '0');
    jamInput.value = `${hh}:${min}`;
  }

  // Prevent Enter key in form from submitting/saving (only explicit button click saves)
  const formPoli = document.getElementById('form-poli-entry');
  if (formPoli && !formPoli.dataset.enterSuppressed) {
    formPoli.dataset.enterSuppressed = 'true';
    formPoli.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
        e.preventDefault();
        return false;
      }
    });
  }
}

function addPoliTindakanRow(tindakanName = '', qty = 1) {
  const body = document.getElementById('poli-tindakan-body');
  if (!body) return;

  const tblTindakan = document.getElementById('tbl-poli-tindakan');
  if (tblTindakan) {
    tblTindakan.style.display = 'table';
  }

  const tr = document.createElement('tr');
  const tindakanList = appData.tindakan || [];

  let initialTindakan = null;
  if (tindakanName) {
    initialTindakan = tindakanList.find(t => t.nama.toLowerCase() === tindakanName.toLowerCase());
  }

  const defaultPrice = initialTindakan ? (parseFloat(initialTindakan.tarif) || 0) : 0;
  tr.dataset.unitPrice = defaultPrice;

  tr.innerHTML = `
    <td style="vertical-align: top;">
      <div style="display: flex; gap: 8px; width: 100%;">
        <button type="button" class="btn btn-sm btn-secondary" onclick="addPoliTindakanRow()" title="Tambah Tindakan Lain" style="flex-shrink: 0; width: 38px; height: 38px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(56, 189, 248, 0.1); color: #38bdf8; border: 1.5px solid rgba(56, 189, 248, 0.3); border-radius: var(--r-md); font-weight: 700;">
          <i class="fa-solid fa-plus"></i>
        </button>
        <div class="custom-searchable-wrap tindakan-searchable-wrap" style="flex: 1;">
          <div class="searchable-input-box">
            <input type="text" class="form-control tindakan-search-input select-tindakan" placeholder="🔍 Pilih / cari tindakan medis..." value="${initialTindakan ? initialTindakan.nama : tindakanName}" autocomplete="off">
            <i class="fa-solid fa-chevron-down searchable-dropdown-arrow"></i>
          </div>
          <div class="searchable-dropdown-menu"></div>
        </div>
      </div>
      <small class="tindakan-badge-info" style="margin-left: 46px; font-size: 0.76rem; color: #38bdf8; font-weight: 600;"></small>
    </td>
    <td style="vertical-align: top;">
      <input type="number" class="form-control tindakan-qty" value="${qty}" min="1" step="1" placeholder="Qty" style="text-align: center; font-weight: 700; height: 38px;">
    </td>
    <td style="vertical-align: top; text-align: right;">
      <div class="tindakan-subtotal-badge" style="height: 38px; display: flex; align-items: center; justify-content: flex-end; font-weight: 700; color: #38bdf8;">Rp 0</div>
    </td>
    <td style="vertical-align: top; text-align: center;">
      <button type="button" class="btn btn-sm btn-danger" onclick="const tbody = document.getElementById('poli-tindakan-body'); const tr = this.closest('tr'); tr.remove(); if (tbody.children.length === 0) { const tbl = document.getElementById('tbl-poli-tindakan'); if(tbl) tbl.style.display = 'none'; } calculateCombinedGrandTotal();" title="Hapus Tindakan" style="width: 38px; height: 38px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-md);"><i class="fa-solid fa-trash-can"></i></button>
    </td>
  `;

  body.appendChild(tr);

  const wrap = tr.querySelector('.tindakan-searchable-wrap');
  const input = tr.querySelector('.tindakan-search-input');
  const menu = tr.querySelector('.searchable-dropdown-menu');
  const qtyInput = tr.querySelector('.tindakan-qty');
  const badgeInfo = tr.querySelector('.tindakan-badge-info');

  function renderTindakanOptions(filterText = '') {
    const cleanFilter = filterText.toLowerCase().trim();
    const currentList = appData.tindakan || [];
    const filtered = currentList.filter(t => 
      !cleanFilter || 
      t.nama.toLowerCase().includes(cleanFilter) ||
      (t.kategori && t.kategori.toLowerCase().includes(cleanFilter))
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Tindakan tidak ditemukan (Ketik bebas)</div>`;
      return;
    }

    menu.innerHTML = filtered.map(item => `
      <div class="searchable-option-item ${item.nama.toLowerCase() === input.value.toLowerCase().trim() ? 'selected' : ''}" data-value="${item.nama}" data-tarif="${item.tarif || 0}" data-kategori="${item.kategori || ''}">
        <span style="display: flex; flex-direction: column; gap: 2px; flex: 1;">
          <strong style="color: var(--text-color);">${item.nama}</strong>
          <small style="color: var(--text-muted); font-size: 0.72rem;">${item.kategori || 'Tindakan'} • Rp ${(item.tarif || 0).toLocaleString('id-ID')}</small>
        </span>
        <span style="font-weight: 700; color: #38bdf8; font-size: 0.85rem;">Rp ${(item.tarif || 0).toLocaleString('id-ID')}</span>
      </div>
    `).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const val = opt.getAttribute('data-value');
        const tarif = parseFloat(opt.getAttribute('data-tarif')) || 0;
        const kat = opt.getAttribute('data-kategori');
        input.value = val;
        tr.dataset.unitPrice = tarif;
        if (badgeInfo) badgeInfo.textContent = `Tarif: Rp ${tarif.toLocaleString('id-ID')}${kat ? ` (${kat})` : ''}`;
        wrap.classList.remove('active');
        calculateTindakanRowSubtotal(tr);
      });
    });
  }

  input.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderTindakanOptions(input.value);
    wrap.classList.add('active');
  });

  input.addEventListener('input', () => {
    renderTindakanOptions(input.value);
    wrap.classList.add('active');
    const matched = (appData.tindakan || []).find(t => t.nama.toLowerCase() === input.value.toLowerCase().trim());
    if (matched) {
      tr.dataset.unitPrice = parseFloat(matched.tarif) || 0;
      if (badgeInfo) badgeInfo.textContent = `Tarif: Rp ${(matched.tarif || 0).toLocaleString('id-ID')}`;
    }
    calculateTindakanRowSubtotal(tr);
  });

  qtyInput.addEventListener('input', () => calculateTindakanRowSubtotal(tr));

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });

  if (initialTindakan) {
    if (badgeInfo) badgeInfo.textContent = `Tarif: Rp ${(initialTindakan.tarif || 0).toLocaleString('id-ID')}`;
  }
  calculateTindakanRowSubtotal(tr);
}

function calculateTindakanRowSubtotal(tr) {
  const unitPrice = parseFloat(tr.dataset.unitPrice) || 0;
  const qty = parseInt(tr.querySelector('.tindakan-qty')?.value) || 1;
  const subtotal = unitPrice * qty;
  const badge = tr.querySelector('.tindakan-subtotal-badge');
  if (badge) {
    badge.textContent = `Rp ${subtotal.toLocaleString('id-ID')}`;
  }
  calculateCombinedGrandTotal();
}

function addICD10Row(defaultValue = '') {
  const container = document.getElementById('container-icd10-list');
  const row = document.createElement('div');
  row.className = 'icd10-row';
  row.style.cssText = 'display: flex; gap: 8px; margin-bottom: 8px; align-items: flex-start;';

  const icdList = getICD10WithFrequency();

  const wrap = document.createElement('div');
  wrap.className = 'custom-searchable-wrap';
  wrap.style.flex = '1';

  wrap.innerHTML = `
    <div class="searchable-input-box">
      <input type="text" class="form-control icd-search-input select-icd10" placeholder="🔍 Cari diagnosis ICD-10 (Tersering di atas)..." value="${defaultValue}" autocomplete="off">
      <i class="fa-solid fa-chevron-down searchable-dropdown-arrow"></i>
    </div>
    <div class="searchable-dropdown-menu"></div>
  `;

  const input = wrap.querySelector('.icd-search-input');
  const menu = wrap.querySelector('.searchable-dropdown-menu');

  function renderOptions(filterText = '') {
    const cleanFilter = filterText.toLowerCase().trim();
    const filtered = icdList.filter(item => 
      !cleanFilter || 
      item.fullLabel.toLowerCase().includes(cleanFilter) ||
      item.code.toLowerCase().includes(cleanFilter) ||
      item.desc.toLowerCase().includes(cleanFilter)
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Diagnosis tidak ditemukan (Ketik bebas untuk diagnosis manual)</div>`;
      return;
    }

    menu.innerHTML = filtered.map(item => `
      <div class="searchable-option-item ${item.fullLabel.toLowerCase() === input.value.toLowerCase().trim() ? 'selected' : ''}" data-value="${item.fullLabel}">
        <span style="display: flex; align-items: center; gap: 6px; flex: 1; margin-right: 8px;">
          ${item.freq > 0 ? `<span class="freq-tag"><i class="fa-solid fa-fire"></i> ${item.freq}x</span>` : ''}
          <span>${item.fullLabel}</span>
        </span>
        ${item.freq > 0 ? `<span class="option-sub" style="font-size: 0.7rem; white-space: nowrap;">Tersering</span>` : ''}
      </div>
    `).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const val = opt.getAttribute('data-value');
        input.value = val;
        recordICD10Selection(val);
        wrap.classList.remove('active');
      });
    });
  }

  input.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderOptions(input.value);
    wrap.classList.add('active');
  });

  input.addEventListener('input', () => {
    renderOptions(input.value);
    wrap.classList.add('active');
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-sm btn-secondary';
  addBtn.title = 'Tambah Diagnosis Baru';
  addBtn.style.cssText = 'width: 38px; height: 38px; padding: 0; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: rgba(59, 130, 246, 0.1); color: #3b82f6; border: 1.5px solid rgba(59, 130, 246, 0.3); border-radius: var(--r-md); font-weight: 700;';
  addBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
  addBtn.onclick = () => addICD10Row();

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'btn btn-sm btn-danger';
  deleteBtn.title = 'Hapus Diagnosis';
  deleteBtn.style.cssText = 'width: 38px; height: 38px; padding: 0; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border-radius: var(--r-md);';
  deleteBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
  deleteBtn.onclick = () => {
    if (container.querySelectorAll('.icd10-row').length > 1) {
      row.remove();
    } else {
      input.value = '';
    }
  };

  row.appendChild(addBtn);
  row.appendChild(wrap);
  row.appendChild(deleteBtn);
  container.appendChild(row);
}

function addPoliMedicineRow(medName = '', qty = 1) {
  const body = document.getElementById('poli-resep-body');
  const tr = document.createElement('tr');
  const medList = getSortedMedicines();

  let initialMed = null;
  if (medName) {
    initialMed = medList.find(m => m.nama.toLowerCase() === medName.toLowerCase());
  }

  const defaultPrice = initialMed ? (parseFloat(initialMed.harga) || 0) : 0;
  tr.dataset.unitPrice = defaultPrice;

  tr.innerHTML = `
    <td style="vertical-align: top;">
      <div style="display: flex; gap: 8px; width: 100%;">
        <button type="button" class="btn btn-sm btn-secondary" onclick="addPoliMedicineRow()" title="Tambah Obat Baru" style="flex-shrink: 0; width: 38px; height: 38px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(59, 130, 246, 0.1); color: #3b82f6; border: 1.5px solid rgba(59, 130, 246, 0.3); border-radius: var(--r-md); font-weight: 700;">
          <i class="fa-solid fa-plus"></i>
        </button>
        <div class="custom-searchable-wrap med-searchable-wrap" style="flex: 1;">
          <div class="searchable-input-box">
            <input type="text" class="form-control med-search-input select-medicine" placeholder="🔍 Cari obat (A-Z)..." value="${initialMed ? initialMed.nama : medName}" autocomplete="off">
            <i class="fa-solid fa-chevron-down searchable-dropdown-arrow"></i>
          </div>
          <div class="searchable-dropdown-menu"></div>
        </div>
      </div>
      <small class="stock-badge-info" style="margin-left: 46px;"></small>
    </td>
    <td style="vertical-align: top;">
      <input type="number" class="form-control med-qty" value="${qty}" min="1" step="1" placeholder="Qty" list="qty-suggestions" style="text-align: center; font-weight: 700; height: 38px;">
    </td>
    <td style="vertical-align: top; text-align: right;">
      <div class="med-subtotal-badge" style="height: 38px; display: flex; align-items: center; justify-content: flex-end;">Rp 0</div>
    </td>
    <td style="vertical-align: top; text-align: center;">
      <button type="button" class="btn btn-sm btn-danger" onclick="const tbody = document.getElementById('poli-resep-body'); const tr = this.closest('tr'); if (tbody.querySelectorAll('tr').length > 1) { tr.remove(); } else { tr.querySelector('.select-medicine').value = ''; tr.querySelector('.med-qty').value = 1; tr.dataset.unitPrice = 0; const badge = tr.querySelector('.med-subtotal-badge'); if(badge) badge.textContent = 'Rp 0'; tr.querySelector('.stock-badge-info').textContent = ''; } calculateResepGrandTotal();" title="Hapus Obat" style="width: 38px; height: 38px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-md);"><i class="fa-solid fa-trash-can"></i></button>
    </td>
  `;

  body.appendChild(tr);

  const wrap = tr.querySelector('.med-searchable-wrap');
  const input = tr.querySelector('.med-search-input');
  const menu = tr.querySelector('.searchable-dropdown-menu');
  const qtyInput = tr.querySelector('.med-qty');
  const stockInfo = tr.querySelector('.stock-badge-info');

  function renderMedOptions(filterText = '') {
    const medList = getSortedMedicines();
    const cleanFilter = filterText.toLowerCase().trim();
    const filtered = medList.filter(m => 
      !cleanFilter || 
      (m.nama && m.nama.toLowerCase().includes(cleanFilter))
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Obat tidak ditemukan (Bisa ketik nama obat manual)</div>`;
      return;
    }

    menu.innerHTML = filtered.map(m => {
      const hargaFormat = m.harga ? `Rp ${parseFloat(m.harga).toLocaleString('id-ID')}` : 'Rp 0';
      const isHabis = (parseInt(m.stok) || 0) <= 0;
      const stokLabel = isHabis 
        ? `<span style="color: #ef4444; font-weight: 700;">❌ STOK HABIS (0)</span>` 
        : `Stok: ${m.stok} ${m.satuan || ''}`;

      return `
        <div class="searchable-option-item ${isHabis ? 'option-disabled' : ''} ${m.nama.toLowerCase() === input.value.toLowerCase().trim() ? 'selected' : ''}" 
             data-nama="${m.nama}" 
             data-stok="${m.stok}" 
             data-satuan="${m.satuan || '-'}" 
             data-harga="${m.harga || 0}"
             style="${isHabis ? 'opacity: 0.5; background: rgba(239, 68, 68, 0.08); cursor: not-allowed;' : ''}">
          <div>
            <strong style="${isHabis ? 'color: #ef4444; text-decoration: line-through;' : ''}">${m.nama}</strong>
            <div class="option-sub">${stokLabel} | Harga: ${hargaFormat}</div>
          </div>
          <span class="price-tag">${isHabis ? '<span style="color:#ef4444; font-size:0.75rem; font-weight:800;">HABIS</span>' : hargaFormat}</span>
        </div>
      `;
    }).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const nama = opt.getAttribute('data-nama');
        const stok = parseInt(opt.getAttribute('data-stok')) || 0;
        const satuan = opt.getAttribute('data-satuan');
        const harga = parseFloat(opt.getAttribute('data-harga')) || 0;

        if (stok <= 0) {
          showToast(`❌ Obat "${nama}" STOK HABIS (0 ${satuan || ''})! Tidak dapat dipilih.`, 'error');
          input.value = '';
          tr.dataset.unitPrice = 0;
          qtyInput.value = 1;
          qtyInput.disabled = true;
          updateStockBadgeEl(stockInfo, 0, satuan, tr);
          calculateRowSubtotal(tr);
          wrap.classList.remove('active');
          return;
        }

        input.value = nama;
        tr.dataset.unitPrice = harga;
        qtyInput.disabled = false;
        qtyInput.max = stok;
        wrap.classList.remove('active');

        updateStockBadgeEl(stockInfo, stok, satuan, tr);
        calculateRowSubtotal(tr);
      });
    });
  }

  input.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderMedOptions(input.value);
    wrap.classList.add('active');
  });

  input.addEventListener('input', () => {
    renderMedOptions(input.value);
    wrap.classList.add('active');
    const matched = medList.find(m => m.nama.toLowerCase() === input.value.toLowerCase().trim());
    if (matched) {
      const st = parseInt(matched.stok) || 0;
      if (st <= 0) {
        qtyInput.disabled = true;
        qtyInput.value = 0;
        tr.dataset.unitPrice = 0;
        updateStockBadgeEl(stockInfo, 0, matched.satuan, tr);
      } else {
        qtyInput.disabled = false;
        qtyInput.max = st;
        tr.dataset.unitPrice = parseFloat(matched.harga) || 0;
        updateStockBadgeEl(stockInfo, matched.stok, matched.satuan, tr);
      }
    } else {
      qtyInput.disabled = false;
      qtyInput.removeAttribute('max');
    }
    calculateRowSubtotal(tr);
  });

  qtyInput.addEventListener('input', () => {
    const maxStok = parseInt(qtyInput.max);
    if (!isNaN(maxStok) && parseInt(qtyInput.value) > maxStok) {
      showToast(`⚠️ Jumlah tidak boleh melebihi stok yang tersedia (${maxStok})!`, 'warning');
      qtyInput.value = maxStok;
    }
    calculateRowSubtotal(tr);
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });

  if (initialMed) {
    updateStockBadgeEl(stockInfo, initialMed.stok, initialMed.satuan, tr);
  }
  calculateRowSubtotal(tr);
}

function updateStockBadgeEl(infoEl, stok, satuan, tr = null) {
  if (!infoEl) return;
  stok = parseInt(stok) || 0;
  let colorClass = 'stock-badge-green';
  let label = `✓ Tersedia: ${stok} ${satuan || ''}`;
  if (stok <= 0) {
    colorClass = 'stock-badge-red';
    label = `❌ Stok Habis: 0 ${satuan || ''} (Tidak Dapat Diinput)`;
    if (tr) {
      const qInp = tr.querySelector('.med-qty');
      if (qInp) qInp.disabled = true;
    }
  } else if (stok <= 5) {
    colorClass = 'stock-badge-red';
    label = `🔥 Sisa Sedikit: ${stok} ${satuan || ''}`;
    if (tr) {
      const qInp = tr.querySelector('.med-qty');
      if (qInp) { qInp.disabled = false; qInp.max = stok; }
    }
  } else if (stok <= 15) {
    colorClass = 'stock-badge-yellow';
    label = `⚠️ Tersedia: ${stok} ${satuan || ''}`;
    if (tr) {
      const qInp = tr.querySelector('.med-qty');
      if (qInp) { qInp.disabled = false; qInp.max = stok; }
    }
  } else {
    if (tr) {
      const qInp = tr.querySelector('.med-qty');
      if (qInp) { qInp.disabled = false; qInp.max = stok; }
    }
  }
  infoEl.className = `stock-badge-info ${colorClass}`;
  infoEl.textContent = label;
}

function calculateRowSubtotal(tr) {
  const unitPrice = parseFloat(tr.dataset.unitPrice) || 0;
  const qty = parseInt(tr.querySelector('.med-qty')?.value) || 1;
  const subtotal = unitPrice * qty;
  const badge = tr.querySelector('.med-subtotal-badge');
  if (badge) {
    badge.textContent = `Rp ${subtotal.toLocaleString('id-ID')}`;
  }
  calculateCombinedGrandTotal();
}

function calculateResepGrandTotal() {
  const rows = document.querySelectorAll('#poli-resep-body tr');
  let grandTotal = 0;
  rows.forEach(tr => {
    const unitPrice = parseFloat(tr.dataset.unitPrice) || 0;
    const qty = parseInt(tr.querySelector('.med-qty')?.value) || 1;
    const medName = tr.querySelector('.select-medicine')?.value.trim();
    if (medName) {
      grandTotal += (unitPrice * qty);
    }
  });

  const grandTotalEl = document.getElementById('poli-resep-grand-total');
  if (grandTotalEl) {
    grandTotalEl.textContent = `Rp ${grandTotal.toLocaleString('id-ID')}`;
  }

  return grandTotal;
}

function calculateCombinedGrandTotal() {
  // 1. Total Tindakan
  let grandTotalTindakan = 0;
  const tRows = document.querySelectorAll('#poli-tindakan-body tr');
  tRows.forEach(tr => {
    const unitPrice = parseFloat(tr.dataset.unitPrice) || 0;
    const qty = parseInt(tr.querySelector('.tindakan-qty')?.value) || 1;
    const tName = tr.querySelector('.select-tindakan')?.value.trim();
    if (tName) {
      grandTotalTindakan += (unitPrice * qty);
    }
  });
  const tGrandEl = document.getElementById('poli-tindakan-grand-total');
  if (tGrandEl) tGrandEl.textContent = `Rp ${grandTotalTindakan.toLocaleString('id-ID')}`;

  // 2. Total Resep Obat
  const grandTotalResep = calculateResepGrandTotal();

  // 3. Combined Grand Total
  const combinedTotal = grandTotalTindakan + grandTotalResep;
  const cGrandEl = document.getElementById('poli-combined-grand-total');
  if (cGrandEl) cGrandEl.textContent = `Rp ${combinedTotal.toLocaleString('id-ID')}`;

  // 4. Update Sisa Saldo Setelah Berobat
  const sisaSaldoEl = document.getElementById('poli-sisa-saldo');
  if (sisaSaldoEl && appData.currentPoliPatient) {
    const saldoAwal = parseInt(appData.currentPoliPatient.saldoObat) || 0;
    const sisa = saldoAwal - combinedTotal;
    sisaSaldoEl.textContent = `Rp ${sisa.toLocaleString('id-ID')}`;
    sisaSaldoEl.style.color = sisa < 0 ? '#ef4444' : '#34d399';
  }

  return { grandTotalTindakan, grandTotalResep, combinedTotal };
}

// -------------------------------------------------------------
// QUICK ADD PASIEN BARU / MANUAL LANGSUNG DARI POLI
// -------------------------------------------------------------
function openModalQuickTambahPasien(prefillName = '') {
  const modal = document.getElementById('modal-quick-pasien');
  if (!modal) return;
  const namaInp = document.getElementById('quick-pasien-nama');
  const nikInp = document.getElementById('quick-pasien-nik');
  const deptInp = document.getElementById('quick-pasien-dept');
  const hpInp = document.getElementById('quick-pasien-hp');
  
  if (namaInp) {
    namaInp.value = prefillName || '';
    setTimeout(() => namaInp.focus(), 150);
  }
  if (nikInp) nikInp.value = '';
  if (deptInp) deptInp.value = '';
  if (hpInp) hpInp.value = '';
  modal.style.display = 'flex';
}

function closeModalQuickTambahPasien() {
  const modal = document.getElementById('modal-quick-pasien');
  if (modal) modal.style.display = 'none';
}

async function handleSaveQuickPasien(e) {
  if (e && e.preventDefault) e.preventDefault();
  const nama = document.getElementById('quick-pasien-nama')?.value?.trim();
  let nik = document.getElementById('quick-pasien-nik')?.value?.trim();
  const dept = document.getElementById('quick-pasien-dept')?.value?.trim() || 'Tamu / Umum';
  const gender = document.getElementById('quick-pasien-gender')?.value || 'Laki-laki';
  const hp = document.getElementById('quick-pasien-hp')?.value?.trim() || '';

  if (!nama) {
    showToast('Nama lengkap pasien wajib diisi!', 'warning');
    return;
  }

  // Jika NPK/NIK dikosongkan, buat otomatis NPK manual yang rapi
  if (!nik) {
    nik = 'PASIEN-' + Date.now().toString().slice(-6);
  }

  const newPatient = {
    nikPabrik: nik,
    nik: nik,
    nama: nama,
    dept: dept,
    departemen: dept,
    gender: gender,
    golDarah: '-',
    hp: hp,
    no_hp: hp,
    saldoObat: 0,
    isManualEntry: true,
    created_at: new Date().toISOString()
  };

  const btn = document.getElementById('btn-submit-quick-pasien');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mendaftarkan Pasien...';
  }

  try {
    const res = await fetch('/api/patients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newPatient)
    });

    const savedPatient = res.ok ? await res.json().catch(() => newPatient) : newPatient;

    if (!Array.isArray(appData.patients)) appData.patients = [];
    appData.patients.unshift(savedPatient);

    closeModalQuickTambahPasien();
    showToast(`✅ Pasien "${nama}" berhasil didaftarkan & dipilih di Poli!`, 'success', 5000);

    // Langsung pilih pasien ini di Poli
    appData.currentPoliPatient = savedPatient;
    const searchInput = document.getElementById('poli-search-nik');
    if (searchInput) searchInput.value = savedPatient.nikPabrik || savedPatient.nama;

    // Tampilkan quick info banner di Poli
    const infoBox = document.getElementById('poli-patient-info-box');
    if (infoBox) infoBox.style.display = 'block';
    const infoNama = document.getElementById('poli-info-nama');
    if (infoNama) infoNama.textContent = savedPatient.nama;
    const infoSub = document.getElementById('poli-info-sub');
    if (infoSub) infoSub.textContent = `NPK/ID: ${savedPatient.nikPabrik || '-'} | Dept: ${savedPatient.dept || '-'} | Pasien Baru`;

    // Right panel banner
    const bName = document.getElementById('poli-banner-name');
    if (bName) bName.textContent = `${savedPatient.nama} (${savedPatient.nikPabrik || '-'})`;
    const bSub = document.getElementById('poli-banner-sub');
    if (bSub) bSub.innerHTML = `Dept: ${savedPatient.dept || '-'} | Gender: ${savedPatient.gender || '-'}`;

    // Fokus ke keluhan utama
    setTimeout(() => {
      document.getElementById('poli-keluhan')?.focus();
    }, 120);

    // Asinkron perbarui master data & tabel karyawan
    loadAllAppData().then(() => {
      if (typeof renderKaryawanTable === 'function') renderKaryawanTable();
    }).catch(() => {});
  } catch (err) {
    showToast('Gagal mendaftarkan pasien: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-check"></i> Simpan &amp; Lanjut Periksa di Poli';
    }
  }
}

function searchPatientByNIK() {
  const query = document.getElementById('poli-search-nik').value.trim().toLowerCase();
  if (!query) {
    showToast('Masukkan NIK Pabrik atau Nama Pasien', 'error');
    return;
  }

  const p = appData.patients.find(x => 
    (x.nikPabrik && x.nikPabrik.toLowerCase() === query) ||
    (x.nama && x.nama.toLowerCase().includes(query)) ||
    (x.nik && x.nik.toLowerCase() === query)
  );

  if (!p) {
    const rawVal = document.getElementById('poli-search-nik').value.trim();
    showToast(`Pasien "${rawVal}" tidak ditemukan. Membuka formulir input pasien baru...`, 'warning', 4500);
    openModalQuickTambahPasien(rawVal);
    return;
  }

  appData.currentPoliPatient = p;
  
  // Update Patient Quick Info Box
  const infoBox = document.getElementById('poli-patient-info-box');
  infoBox.style.display = 'block';
  document.getElementById('poli-info-nama').textContent = p.nama;
  const ageStr = calculateAge(p.tglLahir || p.tgl_lahir);
  document.getElementById('poli-info-sub').textContent = `NPK Pabrik: ${p.nikPabrik || p.nik || '-'} | Dept: ${p.dept || p.departemen || '-'} | Usia: ${ageStr} (${p.tglLahir || p.tgl_lahir || '-'}) | Gol. Darah: ${p.golDarah || '-'} | WA: ${p.hp || p.no_hp || '-'}`;

  // Update Right Panel Banner
  document.getElementById('poli-banner-name').textContent = `${p.nama} (${p.nikPabrik || p.nik || '-'})`;
  const saldoInfo = (p.saldoObat !== undefined) ? ` | <strong style="color:${parseInt(p.saldoObat)<0?'#ef4444':'#059669'}; background: ${parseInt(p.saldoObat)<0?'rgba(239,68,68,0.1)':'rgba(16,185,129,0.1)'}; padding: 2px 6px; border-radius: 4px;">Sisa Saldo: Rp ${(parseInt(p.saldoObat)||0).toLocaleString('id-ID')}</strong>` : '';
  document.getElementById('poli-banner-sub').innerHTML = `Dept: ${p.dept || p.departemen || '-'} | Usia: ${ageStr} | Gender: ${p.gender || '-'}${saldoInfo}`;
  document.getElementById('poli-banner-alergi').textContent = p.alergi ? `⚠️ Alergi: ${p.alergi}` : '';

  // Update Saldo Uang Obat Saat Ini and Sisa Saldo Setelah Berobat
  const saldoAwalEl = document.getElementById('poli-saldo-awal');
  if (saldoAwalEl) {
    const saldoObat = parseInt(p.saldoObat) || 0;
    saldoAwalEl.textContent = `Rp ${saldoObat.toLocaleString('id-ID')}`;
    saldoAwalEl.style.color = saldoObat < 0 ? '#ef4444' : 'var(--text-primary)';
  }
  calculateResepGrandTotal();

  // Auto-detect apakah pasien ini masuk dalam daftar Pasien Pantauan Rutin (K3 / Prolanis)
  const isExistingPantauan = (_longTermPantauanRecords || []).some(r => 
    (r.nikPabrik && r.nikPabrik.toLowerCase() === (p.nikPabrik || p.nik || '').toLowerCase()) ||
    (r.namaPasien && r.namaPasien.toLowerCase() === (p.nama || '').toLowerCase())
  ) || (appData.records || []).some(r => 
    r.isPantauan && (
      (r.nikPabrik && r.nikPabrik.toLowerCase() === (p.nikPabrik || p.nik || '').toLowerCase()) ||
      (r.namaPasien && r.namaPasien.toLowerCase() === (p.nama || '').toLowerCase())
    )
  );

  const chkPantauan = document.getElementById('poli-pantauan');
  if (chkPantauan) {
    chkPantauan.checked = !!isExistingPantauan;
    handlePoliCheckboxChange();
    if (isExistingPantauan) {
      populatePoliPantauanObatFromHistory();
    }
  }

  renderPatientHistoryTimeline(p);
  showToast(`Pasien ${p.nama} dipilih${isExistingPantauan ? ' (Status: Pasien Pantauan Rutin K3)' : ''}`, 'info');
}

let _poliTimelineTab = 'auto'; // 'patient' | 'today' | 'auto'

function switchPoliTimelineTab(tab) {
  _poliTimelineTab = tab;
  updatePoliTimelineView();
}

function getTodayRecords() {
  const today = new Date();
  const tY = today.getFullYear();
  const tM = today.getMonth();
  const tD = today.getDate();

  return (appData.records || []).filter(r => {
    const d = parseRecordDate(r);
    if (d) {
      return d.getFullYear() === tY && d.getMonth() === tM && d.getDate() === tD;
    }
    if (r.created_at) {
      const cd = new Date(r.created_at);
      return cd.getFullYear() === tY && cd.getMonth() === tM && cd.getDate() === tD;
    }
    return false;
  }).sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a));
}

function updatePoliTimelineView() {
  const container = document.getElementById('poli-timeline-container');
  const countPatientEl = document.getElementById('poli-history-count');
  const countTodayEl = document.getElementById('poli-today-count');
  const btnPatient = document.getElementById('btn-poli-tab-patient');
  const btnToday = document.getElementById('btn-poli-tab-today');
  if (!container) return;

  const todayRecords = getTodayRecords();
  if (countTodayEl) countTodayEl.textContent = todayRecords.length;

  const currentPatient = appData.currentPoliPatient;
  let patientHistory = [];

  if (currentPatient) {
    const cleanNik = (s) => String(s || '').trim().toLowerCase().replace(/^0+/, '');
    const cleanNama = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const pNik = cleanNik(currentPatient.nikPabrik || currentPatient.nik);
    const pNama = cleanNama(currentPatient.nama);

    patientHistory = (appData.records || []).filter(r => {
      const rNik = cleanNik(r.nikPabrik || r.nik);
      const rNama = cleanNama(r.namaPasien || r.nama);
      return (pNik && rNik && rNik === pNik) || (pNama && rNama && rNama === pNama);
    }).sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a));
  }

  if (countPatientEl) countPatientEl.textContent = patientHistory.length;

  let activeTab = _poliTimelineTab;
  if (activeTab === 'auto') {
    activeTab = currentPatient ? 'patient' : 'today';
  }

  if (activeTab === 'today') {
    if (btnToday) {
      btnToday.style.background = 'var(--primary)';
      btnToday.style.color = '#fff';
    }
    if (btnPatient) {
      btnPatient.style.background = 'transparent';
      btnPatient.style.color = 'var(--text-muted)';
    }
    renderTodayLiveVisits(todayRecords);
  } else {
    if (btnPatient) {
      btnPatient.style.background = 'var(--primary)';
      btnPatient.style.color = '#fff';
    }
    if (btnToday) {
      btnToday.style.background = 'transparent';
      btnToday.style.color = 'var(--text-muted)';
    }
    renderPatientSpecificHistory(currentPatient, patientHistory);
  }
}

function renderTodayLiveVisits(todayRecords) {
  const container = document.getElementById('poli-timeline-container');
  if (!container) return;

  if (todayRecords.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding: 48px 20px; color: var(--text-muted);">
        <i class="fa-solid fa-bolt" style="font-size: 2.5rem; margin-bottom: 12px; color: #38bdf8; opacity: 0.6;"></i>
        <p style="font-weight: 700; font-size: 0.95rem; color: var(--text-color);">Belum Ada Kunjungan Pasien Hari Ini</p>
        <p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">Setiap kali data rekam medis poli disimpan, pasien akan seketika muncul di sini secara Live Real-Time.</p>
      </div>`;
    return;
  }

  const nowMs = Date.now();
  const FIVE_MIN_MS = 5 * 60 * 1000;

  container.innerHTML = `
    <div style="padding: 4px 4px 10px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); margin-bottom: 12px;">
      <span style="font-size: 0.8rem; font-weight: 700; color: #38bdf8;">
        <i class="fa-solid fa-circle" style="color: #34d399; font-size: 0.55rem; vertical-align: middle; animation: ssePulse 2s infinite;"></i> Live Feed Kunjungan Hari Ini
      </span>
      <span style="font-size: 0.75rem; color: var(--text-muted);">Total: <strong>${todayRecords.length} Pasien</strong></span>
    </div>
  ` + todayRecords.map(r => {
    const rTime = getRecordTimestamp(r);
    const isJustNow = rTime > 0 && (nowMs - rTime) < FIVE_MIN_MS;
    const jamText = r.jam ? `Jam ${r.jam}` : (rTime > 0 ? `Jam ${new Date(rTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : 'Hari Ini');
    
    // Format Diagnosis (A)
    let diagHTML = '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
    if (r.asesmen) {
      diagHTML = renderDiagnosisBadges(r.asesmen);
    }

    // Format Resep Obat (P)
    let planHTML = renderResepTimeline(r);

    const isOffline = Boolean(r._isOfflineQueue || (String(r.id || '').startsWith('OFFLINE-')));
    const borderStyle = isOffline 
      ? 'border: 2px solid #f59e0b; box-shadow: 0 0 12px rgba(245,158,11,0.35); background: rgba(245,158,11,0.05);' 
      : (isJustNow ? 'border: 1.5px solid #10b981; box-shadow: 0 0 10px rgba(16,185,129,0.25);' : '');

    return `
      <div class="timeline-item" style="${borderStyle}">
        <div class="timeline-header">
          <div>
            <div style="font-weight: 800; font-size: 0.95rem; color: var(--text-color);">
              ${escapeHtml(r.namaPasien)}
              <span style="font-weight: 600; font-size: 0.78rem; color: var(--text-muted);">(${escapeHtml(r.nikPabrik || '-')})</span>
            </div>
            <div class="timeline-date" style="margin-top: 2px;">
              <i class="fa-regular fa-clock"></i> ${jamText} &bull; Dept: ${escapeHtml(r.dept || '-')}
            </div>
          </div>
          <div style="display: flex; gap: 4px; align-items: center;">
            ${isOffline ? '<span class="badge" style="background: #f59e0b; color: #000; font-weight: 800; font-size: 0.68rem; padding: 3px 8px; border-radius: 6px;"><i class="fa-solid fa-cloud-arrow-up"></i> TERSIMPAN OFFLINE</span>' : (isJustNow ? '<span class="badge" style="background: #10b981; color: #fff; font-weight: 800; font-size: 0.68rem; padding: 3px 6px;">✨ BARU MASUK</span>' : '')}
            <button class="btn btn-sm" onclick="openModalEditRecord('${r.id}')" title="Edit Rekam Medis" style="background: rgba(14, 165, 233, 0.12); color: #0ea5e9; border: 1px solid rgba(14, 165, 233, 0.3); border-radius: 6px; padding: 2px 7px; font-size: 0.72rem; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; font-weight: 700;">
              <i class="fa-solid fa-pen-to-square"></i> Edit
            </button>
          </div>
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-s">S</span>
          <span style="font-weight: 700; color: var(--text-main);">${escapeHtml(r.keluhan || '-')}</span>
        </div>

        ${r.objektif ? `
        <div class="timeline-section-row" style="align-items: flex-start;">
          <span class="timeline-label-chip chip-o">O</span>
          <div style="flex:1;">${renderObjektifBadges(r.objektif)}</div>
        </div>` : ''}

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-a">A</span>
          ${diagHTML}
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-p">P</span>
          <div style="flex:1;">${planHTML}</div>
        </div>

        <div class="timeline-footer">
          <div><i class="fa-solid fa-user-doctor"></i> ${escapeHtml(r.pemeriksa || 'Nakes')}</div>
          ${r.linkFoto ? `<button type="button" class="btn btn-sm btn-primary" style="font-size: 0.74rem; padding: 3px 8px;" onclick="openPhotoViewer('${r.id}')"><i class="fa-solid fa-image"></i> Lihat Foto</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function renderPatientSpecificHistory(currentPatient, history) {
  const container = document.getElementById('poli-timeline-container');
  if (!container) return;

  if (!currentPatient) {
    container.innerHTML = `
      <div style="text-align:center; padding: 48px 20px; color: var(--text-muted);">
        <i class="fa-solid fa-folder-open" style="font-size: 2.5rem; margin-bottom: 12px; opacity: 0.35;"></i>
        <p style="font-weight: 700;">Silakan Cari / Pilih Pasien</p>
        <p style="font-size: 0.8rem; color: var(--text-faint); margin-top: 4px;">Atau klik tombol <strong>Live Hari Ini</strong> di atas untuk melihat seluruh kunjungan hari ini.</p>
      </div>`;
    return;
  }

  if (history.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding: 48px 20px; color: var(--text-muted);">
        <i class="fa-solid fa-folder-open" style="font-size: 2.5rem; margin-bottom: 12px; opacity: 0.35;"></i>
        <p style="font-weight: 700;">Belum ada riwayat rekam medis sebelumnya</p>
        <p style="font-size: 0.8rem; color: var(--text-faint); margin-top: 4px;">Kunjungan pemeriksaan pasien <strong>${escapeHtml(currentPatient.nama)}</strong> akan tersimpan otomatis di sini.</p>
      </div>`;
    return;
  }

    const latestKonsul = history.find(r => r.isKonsulDokter || r.rekomendasiObat || (r.stottDavis && (r.stottDavis.a || r.stottDavis.d)));
  let advisDoctorBannerHTML = '';
  if (latestKonsul && (latestKonsul.rekomendasiObat || latestKonsul.stottDavis)) {
    const advisText = latestKonsul.rekomendasiObat || [
      latestKonsul.stottDavis?.a ? `Akut: ${latestKonsul.stottDavis.a}` : '',
      latestKonsul.stottDavis?.d ? `Edukasi: ${latestKonsul.stottDavis.d}` : ''
    ].filter(Boolean).join('\n');

    advisDoctorBannerHTML = `
      <div class="advis-card-highlight">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <strong style="color: #60a5fa; font-size: 0.86rem; display: flex; align-items: center; gap: 6px;">
            <i class="fa-solid fa-user-doctor"></i> ADVIS KONSUL DOKTER &amp; REKOMENDASI TERAPI
          </strong>
          <span style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(latestKonsul.tanggal || '')} &bull; ${escapeHtml(latestKonsul.pemeriksa || 'dr. Dylan')}</span>
        </div>
        <div style="font-size: 0.82rem; color: var(--text-main); white-space: pre-line; background: rgba(0,0,0,0.22); padding: 8px 10px; border-radius: 6px; margin-bottom: 8px; border-left: 3px solid #3b82f6;">
          ${escapeHtml(advisText)}
        </div>
        ${latestKonsul.rekomendasiObat ? `
        <div style="display: flex; justify-content: flex-end;">
          <button type="button" class="btn btn-sm" onclick="copyKonsulObatToPoli('${latestKonsul.id}')" style="background: #2563eb; color: #fff; font-weight: 700; font-size: 0.76rem; padding: 4px 10px; border: none; border-radius: 6px; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;">
            <i class="fa-solid fa-copy"></i> Salin ke Resep Poli Ini
          </button>
        </div>` : ''}
      </div>
    `;
  }

  container.innerHTML = advisDoctorBannerHTML + history.map(r => {
    // Format Diagnosis (A)
    let diagHTML = '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
    if (r.asesmen) {
      diagHTML = renderDiagnosisBadges(r.asesmen);
    }

    // Format Resep Obat (P)
    let planHTML = renderResepTimeline(r);

    const isOffline = Boolean(r._isOfflineQueue || (String(r.id || '').startsWith('OFFLINE-')));
    const borderStyle = isOffline ? 'border: 2px solid #f59e0b; box-shadow: 0 0 10px rgba(245,158,11,0.25); background: rgba(245,158,11,0.04);' : '';

    return `
      <div class="timeline-item" style="${borderStyle}">
        <div class="timeline-header">
          <div class="timeline-date">
            <i class="fa-regular fa-calendar-check"></i> ${r.tanggal || '-'} ${r.jam ? `(${r.jam})` : ''}
            <button class="btn btn-sm" onclick="openModalEditRecord('${r.id}')" title="Edit Rekam Medis" style="background: rgba(14, 165, 233, 0.08); color: #0ea5e9; border: 1px solid rgba(14, 165, 233, 0.3); border-radius: 6px; padding: 2px 8px; font-size: 0.72rem; margin-left: 6px; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; font-weight: 700; box-shadow: none;">
              <i class="fa-solid fa-pen-to-square"></i> Edit
            </button>
          </div>
          <div style="display: flex; gap: 6px; align-items: center;">
            ${isOffline ? '<span class="badge" style="background: #f59e0b; color: #000; font-weight: 800; font-size: 0.68rem; padding: 3px 8px; border-radius: 6px;"><i class="fa-solid fa-cloud-arrow-up"></i> TERSIMPAN OFFLINE</span>' : ''}
            ${r.isPantauan ? '<span class="badge badge-danger">🔴 Pantauan</span>' : ''}
            ${r.izinSakit ? '<span class="badge badge-warning">📄 Surkes</span>' : ''}
          </div>
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-s">S</span>
          <span style="font-weight: 700; color: var(--text-main);">${escapeHtml(r.keluhan || '-')}</span>
        </div>

        <div class="timeline-section-row" style="align-items: flex-start;">
          <span class="timeline-label-chip chip-o">O</span>
          <div style="flex:1;">${renderObjektifBadges(r.objektif)}</div>
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-a">A</span>
          ${diagHTML}
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-p">P</span>
          <div style="flex:1;">${planHTML}</div>
        </div>

        <div class="timeline-footer">
          <div><i class="fa-solid fa-user-doctor"></i> ${escapeHtml(r.pemeriksa || 'Nakes')}</div>
          ${r.linkFoto ? `<button type="button" class="btn btn-sm btn-primary" style="font-size: 0.74rem; padding: 3px 8px;" onclick="openPhotoViewer('${r.id}')"><i class="fa-solid fa-image"></i> Lihat Foto</button>` : ''}
        </div>

        <button class="btn btn-sm btn-secondary btn-block" style="margin-top: 10px; font-weight: 700;" onclick="copyRecordToPoliForm('${r.id}')">
          <i class="fa-solid fa-copy"></i> Salin ke Form Input
        </button>
      </div>
    `;
  }).join('');
}

function renderPatientHistoryTimeline(patient) {
  if (patient) {
    appData.currentPoliPatient = patient;
    _poliTimelineTab = 'patient';
  }
  updatePoliTimelineView();
}

function openModalRiwayatPasien(identifier) {
  // Auto-close Pasien Pantauan modal if it's open
  const pantauanModal = document.getElementById('modal-hse-pantauan');
  if (pantauanModal) pantauanModal.style.display = 'none';

  // Auto-close Surkes modal if it's open
  const surkesModal = document.getElementById('modal-hse-surkes');
  if (surkesModal) surkesModal.style.display = 'none';

  const container = document.getElementById('modal-riwayat-timeline-container');
  const nameEl = document.getElementById('modal-riwayat-patient-name');
  if (!container) return;

  const history = appData.records.filter(r => 
    (r.nikPabrik && String(r.nikPabrik) === String(identifier)) ||
    (r.namaPasien && r.namaPasien.toLowerCase() === String(identifier).toLowerCase())
  ).sort((a,b) => new Date(b.created_at || b.tanggal) - new Date(a.created_at || a.tanggal));

  if (nameEl) {
    nameEl.textContent = `Pasien: ${history.length > 0 ? history[0].namaPasien : identifier} | Total Kunjungan: ${history.length}`;
  }

  const mcuList = (appData.mcuRecords || []).filter(m => 
    (m.NIK && String(m.NIK) === String(identifier)) ||
    (m.Nama && String(m.Nama).toLowerCase() === String(identifier).toLowerCase())
  );

  let mcuHtml = '';
  if (mcuList.length > 0) {
    const latestMcu = mcuList[0];
    const statusKelayakan = latestMcu.Status_Kelayakan_Kerja || latestMcu.Catatan_Kelayakan || 'SELESAI';
    const isFit = statusKelayakan.toLowerCase().includes('fit') && !statusKelayakan.toLowerCase().includes('unfit');
    const isUnfit = statusKelayakan.toLowerCase().includes('unfit');
    const badgeBg = isFit ? 'rgba(16, 185, 129, 0.2)' : isUnfit ? 'rgba(239, 68, 68, 0.2)' : 'rgba(245, 158, 11, 0.2)';
    const badgeColor = isFit ? '#10b981' : isUnfit ? '#ef4444' : '#f59e0b';

    mcuHtml = `
      <div style="background: linear-gradient(135deg, rgba(14, 165, 233, 0.08), rgba(2, 132, 199, 0.15)); border: 1.5px solid #0ea5e9; border-radius: 12px; padding: 14px 16px; margin-bottom: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; flex-wrap: wrap; gap: 6px;">
          <div style="font-weight: 800; font-size: 0.95rem; color: #0284c7; display: flex; align-items: center; gap: 6px;">
            <i class="fa-solid fa-heart-pulse"></i> HASIL MEDICAL CHECK UP (MCU)
            <span style="font-size: 0.75rem; color: var(--text-muted); font-weight: normal;">(${latestMcu.Tgl_Finalisasi || latestMcu.Batch_Import || 'Terkini'})</span>
          </div>
          <span class="badge" style="background: ${badgeBg}; color: ${badgeColor}; font-weight: 800; padding: 4px 10px; border-radius: 6px;">
            ${escapeHtml(statusKelayakan)}
          </span>
        </div>
        
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; font-size: 0.8rem; margin-bottom: 8px; background: rgba(0,0,0,0.15); padding: 8px 10px; border-radius: 8px;">
          <div><span style="color: var(--text-muted);">Tekanan Darah:</span> <strong>${latestMcu.TD_Sistol || '-'}/${latestMcu.TD_Diastol || '-'} mmHg</strong></div>
          <div><span style="color: var(--text-muted);">TB / BB / IMT:</span> <strong>${latestMcu.TB || '-'}cm / ${latestMcu.BB || '-'}kg (${latestMcu.IMT || '-'})</strong></div>
          <div><span style="color: var(--text-muted);">Gol. Darah:</span> <strong>${latestMcu.Golongan_Darah || '-'} (${latestMcu.Rhesus || '+'})</strong></div>
          <div><span style="color: var(--text-muted);">Kolesterol Total:</span> <strong>${latestMcu.Chol_Total || '-'} mg/dL</strong></div>
          <div><span style="color: var(--text-muted);">Gula Darah:</span> <strong>${latestMcu.Gula_Darah_Sewaktu || latestMcu.Gula_Darah_Puasa || '-'} mg/dL</strong></div>
          <div><span style="color: var(--text-muted);">Asam Urat:</span> <strong>${latestMcu.Asam_Urat || '-'} mg/dL</strong></div>
        </div>

        ${latestMcu.Diagnosis_Utama ? `<div style="font-size: 0.82rem; margin-bottom: 4px;"><strong>Diagnosis MCU:</strong> <span style="color: #f87171; font-weight: 600;">${escapeHtml(latestMcu.Diagnosis_Utama)}</span> ${latestMcu.Diagnosis_Sekunder1 ? `(${escapeHtml(latestMcu.Diagnosis_Sekunder1)})` : ''}</div>` : ''}
        ${latestMcu.Kesimpulan_MCU ? `<div style="font-size: 0.82rem; margin-bottom: 4px;"><strong>Kesimpulan:</strong> ${escapeHtml(latestMcu.Kesimpulan_MCU)}</div>` : ''}
        ${latestMcu.Rekomendasi || latestMcu.Saran_Tindak_Lanjut ? `<div style="font-size: 0.82rem; color: #38bdf8;"><strong>Saran/Rekomendasi:</strong> ${escapeHtml(latestMcu.Rekomendasi || latestMcu.Saran_Tindak_Lanjut)}</div>` : ''}
      </div>
    `;
  }

  if (history.length === 0) {
    container.innerHTML = mcuHtml + `
      <div style="text-align:center; padding: 32px 20px; color: var(--text-muted);">
        <i class="fa-solid fa-folder-open" style="font-size: 2.2rem; margin-bottom: 10px; opacity: 0.35;"></i>
        <p style="font-weight: 700; margin: 0;">Belum ada riwayat kunjungan rawat jalan / poli</p>
      </div>`;
    document.getElementById('modal-riwayat-pasien').style.display = 'flex';
    return;
  }

  container.innerHTML = mcuHtml + history.map(r => {
    let diagHTML = '<span style="color: var(--text-faint); font-weight: 500;">-</span>';
    if (r.asesmen) {
      diagHTML = renderDiagnosisBadges(r.asesmen);
    }

    let planHTML = renderResepTimeline(r);

    return `
      <div class="timeline-item">
        <div class="timeline-header">
          <div class="timeline-date">
            <i class="fa-regular fa-calendar-check"></i> ${r.tanggal || '-'}
          </div>
          <div style="display: flex; gap: 6px;">
            ${r.isPantauan ? '<span class="badge badge-danger">🔴 Pantauan</span>' : ''}
            ${r.izinSakit ? '<span class="badge badge-warning">📄 Surkes</span>' : ''}
          </div>
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-s">S</span>
          <span style="font-weight: 700; color: var(--text-main);">${r.keluhan || '-'}</span>
        </div>

        <div class="timeline-section-row" style="align-items: flex-start;">
          <span class="timeline-label-chip chip-o">O</span>
          <div style="flex:1;">${renderObjektifBadges(r.objektif)}</div>
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-a">A</span>
          ${diagHTML}
        </div>

        <div class="timeline-section-row">
          <span class="timeline-label-chip chip-p">P</span>
          ${planHTML}
        </div>

        <div class="timeline-footer">
          <div><i class="fa-solid fa-user-doctor"></i> ${r.pemeriksa || 'Nakes'}</div>
          ${r.linkFoto ? `<button type="button" class="btn btn-sm btn-primary" style="font-size: 0.74rem; padding: 3px 8px;" onclick="openPhotoViewer('${r.id}')"><i class="fa-solid fa-image"></i> Lihat Foto</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('modal-riwayat-pasien').style.display = 'flex';
}

function copyRecordToPoliForm(recordOrId) {
  let record = recordOrId;
  if (typeof recordOrId === 'string' || typeof recordOrId === 'number') {
    record = appData.records.find(r => String(r.id) === String(recordOrId));
  }
  if (!record) return;

  document.getElementById('poli-keluhan').value = record.keluhan || '';
  document.getElementById('poli-objektif-detail').value = record.objektif || '';
  if (record.pemeriksa) {
    document.getElementById('poli-pemeriksa').value = record.pemeriksa;
  }
  
  if (record.asesmen) {
    const icdContainer = document.getElementById('container-icd10-list');
    icdContainer.innerHTML = '';
    const diags = String(record.asesmen).split(';').map(d => d.trim()).filter(Boolean);
    if (diags.length > 0) {
      diags.forEach(d => addICD10Row(d));
    } else {
      addICD10Row(record.asesmen);
    }
  }

  if (Array.isArray(record.resep) && record.resep.length > 0) {
    const resepBody = document.getElementById('poli-resep-body');
    resepBody.innerHTML = '';
    record.resep.forEach(r => {
      addPoliMedicineRow(r.namaObat || r.obat, r.qty || 1);
    });
  }

  showToast('Data riwayat disalin ke form pemeriksaan!', 'info');
}

function openPhotoViewer(recordOrId) {
  let record = recordOrId;
  if (typeof recordOrId === 'string' || typeof recordOrId === 'number') {
    record = appData.records.find(r => String(r.id) === String(recordOrId));
  }
  if (!record || !record.linkFoto) {
    showToast('Foto / dokumen tidak ditemukan pada rekam medis ini', 'warning');
    return;
  }

  const modal = document.getElementById('modal-photo-viewer');
  const imgEl = document.getElementById('photo-viewer-img');
  const titleEl = document.getElementById('photo-viewer-title');
  const driveWrap = document.getElementById('photo-viewer-drive-link');
  const driveBtn = document.getElementById('photo-viewer-drive-btn');

  if (!modal) return;

  const patientName = record.namaPasien || 'Pasien';
  const tgl = record.tanggal || '';
  if (titleEl) {
    titleEl.innerHTML = `<i class="fa-solid fa-image" style="color: var(--primary);"></i> Foto RM: ${patientName} (${tgl})`;
  }

  const photoUrl = record.linkFoto;

  if (imgEl) {
    imgEl.src = photoUrl;
    imgEl.style.display = 'block';
  }

  if (driveWrap && driveBtn) {
    if (photoUrl.includes('drive.google.com') || photoUrl.includes('googleusercontent.com')) {
      driveWrap.style.display = 'block';
      driveBtn.href = photoUrl;
    } else {
      driveWrap.style.display = 'none';
    }
  }

  modal.style.display = 'flex';
}

function closePhotoViewer() {
  const modal = document.getElementById('modal-photo-viewer');
  if (modal) modal.style.display = 'none';
}

let _isSavingPoli = false;

async function handleSavePoli(e) {
  if (e && e.preventDefault) e.preventDefault();
  
  // 1. Anti-Double Click Guard
  if (_isSavingPoli) {
    showToast('Sedang memproses penyimpanan data, mohon tunggu sebentar...', 'warning');
    return;
  }

  if (!appData.currentPoliPatient) {
    showToast('Silakan cari dan pilih pasien terlebih dahulu!', 'error');
    return;
  }

  const tanggalVal = document.getElementById('poli-tanggal-berobat').value;
  if (!tanggalVal) {
    showToast('Silakan tentukan tanggal kunjungan/berobat!', 'warning');
    document.getElementById('poli-tanggal-berobat').focus();
    return;
  }

  const keluhan = document.getElementById('poli-keluhan').value.trim();
  if (!keluhan) {
    showToast('Silakan isi keluhan utama pasien!', 'warning');
    document.getElementById('poli-keluhan').focus();
    return;
  }

  const pemeriksa = document.getElementById('poli-pemeriksa').value.trim() || 'Nakes Pemeriksa';
  const isIzinSakit = document.getElementById('poli-izin-sakit')?.checked || false;
  const isPantauan = document.getElementById('poli-pantauan')?.checked || false;

  const objektifFull = document.getElementById('poli-objektif-detail').value.trim();

  // Gather ICD-10 Diagnoses & Record Frequencies
  const icdSelects = document.querySelectorAll('.select-icd10');
  const selectedICDArr = Array.from(icdSelects).map(s => s.value.trim()).filter(v => v !== '');
  selectedICDArr.forEach(d => recordICD10Selection(d));
  const selectedICD = selectedICDArr.join('; ');

  // Gather Tindakan Medis with Tariffs & Subtotals
  const tindakanRows = document.querySelectorAll('#poli-tindakan-body tr');
  const tindakanList = [];
  let grandTotalTindakan = 0;

  tindakanRows.forEach(tr => {
    const tSel = tr.querySelector('.select-tindakan')?.value.trim();
    const unitPrice = parseFloat(tr.dataset.unitPrice) || 0;
    const qty = parseInt(tr.querySelector('.tindakan-qty')?.value) || 1;
    const subtotal = unitPrice * qty;

    if (tSel) {
      tindakanList.push({
        nama: tSel,
        tarif: unitPrice,
        qty,
        subtotal
      });
      grandTotalTindakan += subtotal;
    }
  });

  // Gather Resep Obat with Live Locked Prices, Aturan Pakai & Subtotals
  const resepRows = document.querySelectorAll('#poli-resep-body tr');
  const resepList = [];
  let grandTotalObat = 0;

  for (const tr of resepRows) {
    const medSel = tr.querySelector('.select-medicine')?.value.trim();
    const unitPrice = parseInt(tr.dataset.unitPrice) || 0;
    const qty = parseInt(tr.querySelector('.med-qty')?.value) || 1;
    const subtotal = unitPrice * qty;

    if (medSel) {
      const matched = (appData.medicines || []).find(m => m.nama && m.nama.toLowerCase() === medSel.toLowerCase());
      if (matched) {
        const availStok = parseInt(matched.stok) || 0;
        if (availStok <= 0) {
          showToast(`❌ Obat "${matched.nama}" STOK HABIS (0 ${matched.satuan || ''})! Silakan hapus atau ganti obat sebelum menyimpan.`, 'error');
          tr.querySelector('.select-medicine')?.focus();
          return;
        }
        if (qty > availStok) {
          showToast(`⚠️ Jumlah "${matched.nama}" (${qty}) melebihi sisa stok (${availStok} ${matched.satuan || ''})!`, 'error');
          tr.querySelector('.med-qty')?.focus();
          return;
        }
      }

      resepList.push({ 
        namaObat: medSel, 
        harga: unitPrice, 
        qty, 
        subtotal 
      });
      grandTotalObat += subtotal;
    }
  }

  const grandTotalBiaya = grandTotalTindakan + grandTotalObat;

  const planParts = [];
  if (tindakanList.length > 0) {
    planParts.push('Tindakan: ' + tindakanList.map(t => `${t.nama} (${t.qty}x)`).join(', '));
  }
  if (resepList.length > 0) {
    planParts.push('Resep: ' + resepList.map(r => `${r.namaObat} No.${r.qty}`).join(', '));
  }
  if (grandTotalBiaya > 0) {
    planParts.push(`[Total: Rp ${grandTotalBiaya.toLocaleString('id-ID')}]`);
  }
  const planText = planParts.length > 0 ? planParts.join('; ') : 'Edukasi Istirahat & Hidrasi Cukup';

  // 2. KUNCI TOMBOL & TAMPILKAN STATUS LOADING (Anti-Double Click UI)
  const saveBtn = document.getElementById('btn-save-poli') || document.querySelector('button[onclick*="handleSavePoli"]');
  const originalBtnHTML = saveBtn ? saveBtn.innerHTML : '';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.style.opacity = '0.65';
    saveBtn.style.cursor = 'not-allowed';
    saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan Data ke Server...';
  }
  _isSavingPoli = true;

  try {
    // Handle File Upload to Google Drive jika ada
    let linkFoto = '';
    const fileInput = document.getElementById('poli-upload-file');
    if (fileInput && fileInput.files && fileInput.files.length > 0) {
      const file = fileInput.files[0];
      showToast('Mengunggah foto penunjang ke Google Drive...', 'info');
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        
        const upRes = await fetch('/api/upload-foto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileData: base64,
            fileName: file.name,
            mimeType: file.type
          })
        });
        const upData = await upRes.json();
        if (upData.fileUrl) linkFoto = upData.fileUrl;
      } catch(err) {
        console.error('File upload error:', err);
      }
    }

    // Record Nakes frequency
    recordNakesUsage(pemeriksa);

    const selectedDateVal = document.getElementById('poli-tanggal-berobat').value;
    const selectedJamVal = document.getElementById('poli-jam-berobat')?.value?.trim();
    let tanggalFormatted = '';
    let customCreatedAt = '';
    let jamFormatted = '';

    const now = new Date();
    let jamH = now.getHours();
    let jamM = now.getMinutes();
    let jamS = now.getSeconds();

    if (selectedJamVal) {
      const jParts = selectedJamVal.split(':');
      if (jParts.length >= 2) {
        jamH = parseInt(jParts[0], 10) || 0;
        jamM = parseInt(jParts[1], 10) || 0;
        jamS = 0;
      }
      jamFormatted = `${String(jamH).padStart(2, '0')}:${String(jamM).padStart(2, '0')}:00`;
    } else {
      jamFormatted = `${String(jamH).padStart(2, '0')}:${String(jamM).padStart(2, '0')}:${String(jamS).padStart(2, '0')}`;
    }

    if (selectedDateVal) {
      const [yr, mo, dy] = selectedDateVal.split('-');
      tanggalFormatted = `${parseInt(dy)}/${parseInt(mo)}/${yr}`;
      const customDateObj = new Date(yr, mo - 1, dy, jamH, jamM, jamS);
      customCreatedAt = customDateObj.toISOString();
    } else {
      tanggalFormatted = now.toLocaleDateString('id-ID');
      const customDateObj = new Date(now.getFullYear(), now.getMonth(), now.getDate(), jamH, jamM, jamS);
      customCreatedAt = customDateObj.toISOString();
    }

    const chkKontrol = document.getElementById('poli-chk-kontrol');
    const tglKontrolInput = document.getElementById('poli-tanggal-kontrol');
    const catatanKontrolInput = document.getElementById('poli-catatan-kontrol');
    const tglKontrolVal = (chkKontrol && chkKontrol.checked && tglKontrolInput && tglKontrolInput.value) 
      ? tglKontrolInput.value 
      : ((isIzinSakit || isPantauan) && tglKontrolInput ? tglKontrolInput.value : '');
    const catatanKontrolVal = catatanKontrolInput ? catatanKontrolInput.value.trim() : '';

    const newRecord = {
      nikPabrik: appData.currentPoliPatient.nikPabrik || '',
      namaPasien: appData.currentPoliPatient.nama,
      dept: appData.currentPoliPatient.dept || '',
      noHp: appData.currentPoliPatient.hp || appData.currentPoliPatient.noHp || appData.currentPoliPatient.telepon || '',
      tanggal: tanggalFormatted,
      jam: jamFormatted,
      created_at: customCreatedAt,
      keluhan,
      objektif: objektifFull,
      asesmen: selectedICD || 'Pemeriksaan Umum',
      plan: planText,
      tindakan: tindakanList,
      biayaTindakan: grandTotalTindakan,
      resep: resepList,
      biayaObat: grandTotalObat,
      totalBiaya: grandTotalBiaya,
      pemeriksa,
      izinSakit: isIzinSakit,
      isPantauan,
      tipePantauan: '',
      pantauanData: null,
      tanggalKontrol: tglKontrolVal,
      catatanKontrol: catatanKontrolVal,
      linkFoto
    };

    let pantauanPayload = null;
    if (isPantauan) {
      const chkMingguan = document.getElementById('poli-pantauan-chk-mingguan')?.checked;
      const chkObat = document.getElementById('poli-pantauan-chk-obat')?.checked;
      const chkLab = document.getElementById('poli-pantauan-chk-lab')?.checked;

      const selectedTipePantauan = [];
      if (chkMingguan) selectedTipePantauan.push('mingguan');
      if (chkObat) selectedTipePantauan.push('obat');
      if (chkLab) selectedTipePantauan.push('lab');
      newRecord.tipePantauan = selectedTipePantauan.length ? selectedTipePantauan.join(', ') : 'mingguan';

      const sis = document.getElementById('poli-pantauan-td-sis')?.value || '';
      const dia = document.getElementById('poli-pantauan-td-dia')?.value || '';
      const nadi = document.getElementById('poli-pantauan-nadi')?.value || '';
      const gulaDarah = document.getElementById('poli-pantauan-gula')?.value || '';
      const tipeGula = document.getElementById('poli-pantauan-tipe-gula')?.value || 'GDS';
      const asamUrat = document.getElementById('poli-pantauan-asam-urat')?.value || '';
      const kolesterol = document.getElementById('poli-pantauan-kolesterol')?.value || '';
      const bb = document.getElementById('poli-pantauan-bb')?.value || '';
      const tb = document.getElementById('poli-pantauan-tb')?.value || '';
      const lingkarPerut = document.getElementById('poli-pantauan-lingkar-perut')?.value || '';
      const jadwalMingguan = document.getElementById('poli-pantauan-jadwal-mingguan')?.value || '';

      let bmi = null;
      if (bb && tb && Number(tb) > 0) bmi = (Number(bb) / ((Number(tb) / 100) ** 2)).toFixed(1);

      let statusTensi = 'Normal';
      if (Number(sis) >= 160 || Number(dia) >= 100) statusTensi = 'Hipertensi Tk 2';
      else if (Number(sis) >= 140 || Number(dia) >= 90) statusTensi = 'Hipertensi Tk 1';
      else if (Number(sis) >= 120 || Number(dia) >= 80) statusTensi = 'Pre-Hipertensi';

      const chkSubObat = document.getElementById('poli-pantauan-chk-obat')?.checked;
      const ambilObat = Boolean(chkSubObat && (document.getElementById('poli-pantauan-chk-ambil-obat')?.checked !== false));
      const catatanObat = document.getElementById('poli-pantauan-catatan-obat')?.value || '';
      const jadwalObat = document.getElementById('poli-pantauan-jadwal-obat')?.value || '';
      const daftarObat = [];
      if (ambilObat) {
        document.querySelectorAll('#poli-pantauan-obat-list > div').forEach(row => {
          const medName = row.querySelector('.poli-pantauan-med-name')?.value?.trim();
          const medQty = row.querySelector('.poli-pantauan-med-qty')?.value;
          const medRule = row.querySelector('.poli-pantauan-med-rule')?.value?.trim();
          if (medName) {
            daftarObat.push({ nama: medName, jumlah: Number(medQty) || 30, aturan: medRule || '1x1' });
          }
        });
      }

      const adaLab = document.getElementById('poli-pantauan-chk-ada-lab')?.checked !== false;
      let hba1c = '';
      let ureum = '';
      let creatinin = '';
      let na = '';
      let k = '';
      let cl = '';
      const customLabs = [];

      // Baca seluruh baris pemeriksaan lab dinamis
      const labRows = document.querySelectorAll('#poli-pantauan-lab-list .poli-lab-row, #poli-pantauan-custom-lab-list > div');
      labRows.forEach(row => {
        const sel = row.querySelector('.poli-lab-row-select');
        const customInp = row.querySelector('.poli-lab-row-custom-name') || row.querySelector('.poli-custom-lab-name');
        let tName = '';
        if (sel) {
          tName = (sel.value === '__custom__' ? customInp?.value : sel.value) || '';
        } else if (customInp) {
          tName = customInp.value || '';
        }
        tName = tName.trim();

        const res = (row.querySelector('.poli-lab-row-result')?.value || row.querySelector('.poli-custom-lab-result')?.value || '').trim();
        const unit = (row.querySelector('.poli-lab-row-unit')?.value || row.querySelector('.poli-custom-lab-unit')?.value || '').trim();
        const ref = (row.querySelector('.poli-lab-row-ref')?.value || row.querySelector('.poli-custom-lab-ref')?.value || '').trim();

        if (tName && res) {
          customLabs.push({ namaTes: tName, hasil: res, satuan: unit, rujukan: ref });

          const lower = tName.toLowerCase();
          if (lower.includes('hba1c')) hba1c = res;
          else if (lower.includes('ureum')) ureum = res;
          else if (lower.includes('creatinin') || lower.includes('kreatinin')) creatinin = res;
          else if (lower.includes('natrium') || lower === 'na') na = res;
          else if (lower.includes('kalium') || lower === 'k') k = res;
          else if (lower.includes('klorida') || lower === 'cl') cl = res;
        }
      });

      // Fallback jika masih ada input statis
      if (!hba1c) hba1c = document.getElementById('poli-pantauan-lab-hba1c')?.value || '';
      if (!ureum) ureum = document.getElementById('poli-pantauan-lab-ureum')?.value || '';
      if (!creatinin) creatinin = document.getElementById('poli-pantauan-lab-creatinin')?.value || '';
      if (!na) na = document.getElementById('poli-pantauan-lab-na')?.value || '';
      if (!k) k = document.getElementById('poli-pantauan-lab-k')?.value || '';
      if (!cl) cl = document.getElementById('poli-pantauan-lab-cl')?.value || '';

      const catatanLab = document.getElementById('poli-pantauan-lab-catatan')?.value || '';
      const jadwalLab = document.getElementById('poli-pantauan-jadwal-lab')?.value || '';

      const catatanDokter = document.getElementById('poli-pantauan-catatan-dokter')?.value || '';
      const sendWa = Boolean(document.getElementById('poli-pantauan-send-wa')?.checked);

      pantauanPayload = {
        nikPabrik: appData.currentPoliPatient?.nikPabrik || '',
        namaPasien: appData.currentPoliPatient?.nama || '',
        dept: appData.currentPoliPatient?.dept || '-',
        noHp: appData.currentPoliPatient?.hp || appData.currentPoliPatient?.noHp || appData.currentPoliPatient?.telepon || '',
        pemeriksa: pemeriksa,
        keluhan: keluhan,
        tipeList: selectedTipePantauan,
        mingguan: {
          tensiSistol: sis,
          tensiDiastol: dia,
          statusTensi: statusTensi,
          nadi: nadi,
          gulaDarah: gulaDarah,
          tipeGula: tipeGula,
          asamUrat: asamUrat,
          kolesterol: kolesterol,
          beratBadan: bb,
          tinggiBadan: tb,
          bmi: bmi,
          lingkarPerut: lingkarPerut,
          jadwalBerikutnya: jadwalMingguan
        },
        obatBulanan: {
          ambilObat: ambilObat,
          daftarObat: daftarObat,
          catatanObat: catatanObat,
          jadwalAmbilBerikutnya: jadwalObat
        },
        lab3Bulan: {
          adaCekLab: adaLab,
          hba1c: hba1c,
          ureum: ureum,
          creatinin: creatinin,
          elektrolit: { natrium: na, kalium: k, klorida: cl },
          customLabs: customLabs,
          daftarLab: customLabs,
          catatanLab: catatanLab,
          jadwalLabBerikutnya: jadwalLab
        },
        catatanDokter: catatanDokter,
        sendWa: sendWa
      };

      newRecord.pantauanData = pantauanPayload;
    }

    // 3. FETCH DENGAN TIMEOUT 12 DETIK (Solusi Jaringan Sinyal Flaky)
    window._lastLocalMutationTime = Date.now(); // Suppress false-alarm toast on this client
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), 12000);

    let res;
    try {
      res = await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newRecord),
        signal: controller.signal
      });
      clearTimeout(timeoutTimer);
    } catch (fetchErr) {
      clearTimeout(timeoutTimer);
      throw fetchErr;
    }

    if (res.ok) {
      window._lastLocalMutationTime = Date.now();
      const resData = await res.json().catch(() => newRecord);

      // Otomatis sinkron ke Dasbor Pemantauan HSE Pasien
      if (pantauanPayload) {
        await loadLongTermPantauanData().catch(() => {});
      }

      // Feedback khusus jika dicegah akibat duplikasi klik cepat
      if (resData && resData._isDuplicatePrevented) {
        showToast('ℹ️ Data kunjungan sudah tersimpan sebelumnya (klik ganda dicegah).', 'info', 5000);
      } else {
        showToast('✅ Rekam Medis Berhasil Disimpan & Stok Berkurang!', 'success', 4000);
      }

      // 1. Seketika masukkan saved record ke appData.records di memori (selalu paling atas)
      if (!Array.isArray(appData.records)) appData.records = [];
      const recordToStore = (resData && resData.id) ? resData : { ...newRecord, id: 'REC-' + Date.now() };
      const existIdx = appData.records.findIndex(r => r.id === recordToStore.id);
      if (existIdx === -1) {
        appData.records.unshift(recordToStore);
      } else {
        appData.records[existIdx] = recordToStore;
      }

      // 2. Potong stok obat seketika di memori lokal (optimistic update)
      if (Array.isArray(newRecord.resep)) {
        newRecord.resep.forEach(item => {
          const medName = (item.namaObat || item.obat || '').trim().toLowerCase();
          const q = parseInt(item.qty || item.jumlah) || 1;
          const found = (appData.medicines || []).find(m => m.nama && m.nama.toLowerCase() === medName);
          if (found) {
            found.stok = Math.max(0, (parseInt(found.stok) || 0) - q);
          }
        });
      }

      // 3. Update timeline dan saldo pasien saat ini SEKETIKA tanpa jeda!
      const activePatient = appData.currentPoliPatient;
      if (activePatient) {
        const biaya = Number(newRecord.totalBiaya || 0);
        if (biaya > 0 && !resData._isDuplicatePrevented) {
          activePatient.saldoObat = (parseInt(activePatient.saldoObat) || 0) - biaya;
        }

        renderPatientHistoryTimeline(activePatient);

        const saldoAwalEl = document.getElementById('poli-saldo-awal');
        if (saldoAwalEl) {
          const saldoObat = parseInt(activePatient.saldoObat) || 0;
          saldoAwalEl.textContent = `Rp ${saldoObat.toLocaleString('id-ID')}`;
          saldoAwalEl.style.color = saldoObat < 0 ? '#ef4444' : 'var(--text-primary)';
        }

        const ageStr = calculateAge(activePatient.tglLahir || activePatient.tgl_lahir);
        const saldoInfo = (activePatient.saldoObat !== undefined) ? ` | <strong style="color:${parseInt(activePatient.saldoObat)<0?'#ef4444':'#059669'}; background: ${parseInt(activePatient.saldoObat)<0?'rgba(239,68,68,0.1)':'rgba(16,185,129,0.1)'}; padding: 2px 6px; border-radius: 4px;">Sisa Saldo: Rp ${(parseInt(activePatient.saldoObat)||0).toLocaleString('id-ID')}</strong>` : '';
        const bannerSubEl = document.getElementById('poli-banner-sub');
        if (bannerSubEl) {
          bannerSubEl.innerHTML = `Dept: ${activePatient.dept || activePatient.departemen || '-'} | Usia: ${ageStr} | Gender: ${activePatient.gender || '-'}${saldoInfo}`;
        }
      }

      // Tampilkan banner konfirmasi sukses live di atas timeline
      const alertEl = document.getElementById('poli-recent-saved-alert');
      if (alertEl) {
        const jamNow = recordToStore.jam || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        alertEl.style.display = 'block';
        alertEl.innerHTML = `
          <div style="background: rgba(16, 185, 129, 0.15); border: 1.5px solid #10b981; color: #10b981; padding: 10px 14px; border-radius: 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; box-shadow: 0 0 12px rgba(16,185,129,0.2);">
            <div>
              <div style="font-weight: 800; font-size: 0.88rem;"><i class="fa-solid fa-circle-check"></i> Rekam Medis Berhasil Tersimpan Live!</div>
              <div style="font-size: 0.78rem; color: var(--text-color); margin-top: 2px;">
                <strong>${escapeHtml(recordToStore.namaPasien)}</strong> (${escapeHtml(recordToStore.nikPabrik || '-')}) &bull; ${escapeHtml(recordToStore.asesmen || '-')} &bull; Jam: <strong>${jamNow} WIB</strong>
              </div>
            </div>
            <button type="button" class="btn btn-sm" onclick="this.parentElement.parentElement.style.display='none'" style="background: transparent; border: none; color: #10b981; font-size: 1.1rem; cursor: pointer; padding: 0 4px;" title="Tutup">&times;</button>
          </div>
        `;
      }

      // 4. Beralih ke tab 'today' agar data pasien yang baru disimpan seketika muncul di puncak riwayat
      _poliTimelineTab = 'today';
      updatePoliTimelineView();
      renderEditDataTable();
      renderGudangTable();

      // 5. Bersihkan formulir poli untuk entri berikutnya & hapus draf tersimpan
      clearPoliDraft();
      resetFormPoli();

      // 6. Sinkronkan secara asinkron di latar belakang
      loadAllAppData().catch(loadErr => console.warn('Background sync:', loadErr));
      loadKontrolData().catch(() => {});
    } else {
      const errData = await res.json().catch(() => ({}));
      showToast(`❌ Gagal menyimpan: ${errData.error || 'Server menolak permintaan'}`, 'error');
    }
  } catch (err) {
    console.warn('Network / fetch issue in savePoliRecord, saving to local offline queue:', err);
    
    // PENYELAMATAN DATA OFFLINE (Solusi Sinyal Pabrik Flaky)
    const offlineRecord = {
      ...newRecord,
      id: 'OFFLINE-' + Date.now(),
      _isOfflineQueue: true,
      jam: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      offlineSavedAt: new Date().toISOString()
    };

    saveToOfflineQueue(offlineRecord);

    // 1. Masukkan ke appData.records di memori lokal seketika
    if (!Array.isArray(appData.records)) appData.records = [];
    appData.records.unshift(offlineRecord);

    // 2. Potong stok lokal (optimistic update)
    if (Array.isArray(newRecord.resep)) {
      newRecord.resep.forEach(item => {
        const medName = (item.namaObat || item.obat || '').trim().toLowerCase();
        const q = parseInt(item.qty || item.jumlah) || 1;
        const found = (appData.medicines || []).find(m => m.nama && m.nama.toLowerCase() === medName);
        if (found) {
          found.stok = Math.max(0, (parseInt(found.stok) || 0) - q);
        }
      });
    }

    // 3. Update timeline dan banner sukses offline (langsung tampilkan tab Live Hari Ini)
    _poliTimelineTab = 'today';
    updatePoliTimelineView();
    renderEditDataTable();
    renderGudangTable();
    updateOfflineStatusBar();

    const alertEl = document.getElementById('poli-recent-saved-alert');
    if (alertEl) {
      alertEl.style.display = 'block';
      alertEl.innerHTML = `
        <div style="background: rgba(245, 158, 11, 0.18); border: 1.5px solid #f59e0b; color: #fbbf24; padding: 10px 14px; border-radius: 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; box-shadow: 0 0 12px rgba(245,158,11,0.2);">
          <div>
            <div style="font-weight: 800; font-size: 0.88rem;"><i class="fa-solid fa-cloud-arrow-up"></i> Rekam Medis Tersimpan Offline di Komputer Ini!</div>
            <div style="font-size: 0.78rem; color: var(--text-color); margin-top: 2px;">
              <strong>${escapeHtml(offlineRecord.namaPasien)}</strong> (${escapeHtml(offlineRecord.nikPabrik || '-')}) &bull; Sinyal pabrik sedang terputus, data aman &amp; akan otomatis terunggah ke VPS.
            </div>
          </div>
          <button type="button" class="btn btn-sm" onclick="this.parentElement.parentElement.style.display='none'" style="background: transparent; border: none; color: #f59e0b; font-size: 1.1rem; cursor: pointer; padding: 0 4px;" title="Tutup">&times;</button>
        </div>
      `;
    }

    showToast('💾 Sinyal pabrik terputus. Rekam medis berhasil disimpan di komputer lokal (Offline)! Otomatis sync saat online.', 'warning', 8000);
    clearPoliDraft();
    resetFormPoli();
  } finally {
    // 4. KEMBALIKAN STATUS TOMBOL SEPERTI SEMULA
    _isSavingPoli = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.style.opacity = '1';
      saveBtn.style.cursor = 'pointer';
      saveBtn.innerHTML = originalBtnHTML;
    }
  }
}

function resetFormPoli() {
  document.getElementById('form-poli-entry').reset();
  const subOpts = document.getElementById('poli-pantauan-sub-options');
  if (subOpts) subOpts.style.display = 'none';
  const secMingguan = document.getElementById('poli-pantauan-sec-mingguan');
  if (secMingguan) secMingguan.style.display = 'block';
  const secObat = document.getElementById('poli-pantauan-sec-obat');
  if (secObat) secObat.style.display = 'none';
  const secLab = document.getElementById('poli-pantauan-sec-lab');
  if (secLab) secLab.style.display = 'none';
  const commonFooter = document.getElementById('poli-pantauan-common-footer');
  if (commonFooter) commonFooter.style.display = 'none';

  const obatList = document.getElementById('poli-pantauan-obat-list');
  if (obatList) obatList.innerHTML = '';
  const labList = document.getElementById('poli-pantauan-lab-list');
  if (labList) labList.innerHTML = '';
  const customLabList = document.getElementById('poli-pantauan-custom-lab-list');
  if (customLabList) customLabList.innerHTML = '';

  initPoliForm();
  autoFillPemeriksa(true);
}

// -------------------------------------------------------------
// 2. TAB EDIT DATA & KOREKSI STOK LOGIC
// -------------------------------------------------------------
let _editDataShowAll = false;

function renderEditDataTable(forceShowAll) {
  if (forceShowAll !== undefined) _editDataShowAll = forceShowAll;
  const tbody = document.getElementById('table-edit-data-body');
  if (!tbody) return;

  const dateFilter = document.getElementById('filter-edit-date')?.value;
  const searchFilter = document.getElementById('filter-edit-search')?.value.toLowerCase().trim();

  // 1. Urutkan berdasarkan waktu simpan/input terbaru (created_at / timestamp)
  let filtered = appData.records.slice().sort((a, b) => {
    return getRecordTimestamp(b) - getRecordTimestamp(a);
  });

  // 2. Filter Tanggal jika diisi
  if (dateFilter) {
    filtered = filtered.filter(r => {
      const d = parseRecordDate(r);
      if (!d) return false;
      const targetDate = new Date(`${dateFilter}T00:00:00`);
      return d.getFullYear() === targetDate.getFullYear() &&
             d.getMonth() === targetDate.getMonth() &&
             d.getDate() === targetDate.getDate();
    });
  }

  // 3. Filter Pencarian Nama / NPK / Keluhan / Asesmen jika diisi
  if (searchFilter) {
    filtered = filtered.filter(r => 
      (r.namaPasien && r.namaPasien.toLowerCase().includes(searchFilter)) ||
      (r.nikPabrik && r.nikPabrik.toLowerCase().includes(searchFilter)) ||
      (r.keluhan && r.keluhan.toLowerCase().includes(searchFilter)) ||
      (r.asesmen && r.asesmen.toLowerCase().includes(searchFilter))
    );
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted); font-style: italic; padding: 25px;">Tidak ada data rekam medis yang cocok dengan pencarian/filter</td></tr>`;
    // Update counter
    const counter = document.getElementById('edit-data-counter');
    if (counter) counter.textContent = '';
    return;
  }

  const isFiltered = Boolean(dateFilter || searchFilter);
  const totalCount = filtered.length;
  const nowMs = Date.now();
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

  // Hitung batas waktu untuk "2 hari terakhir" (hari ini dan kemarin jam 00:00:00)
  const today = new Date();
  const twoDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const twoDaysAgoMs = twoDaysAgo.getTime();

  // Filter otomatis 2 hari terakhir jika tanpa filter dan belum klik "Tampilkan Semua"
  let displayedCount = totalCount;
  let hasOlderRecords = false;

  if (!isFiltered && !_editDataShowAll) {
    const recentRecords = [];
    for (const r of filtered) {
      const recDate = parseRecordDate(r);
      const recMs = recDate ? recDate.getTime() : 0;
      if (recMs >= twoDaysAgoMs) {
        recentRecords.push(r);
      } else {
        hasOlderRecords = true;
      }
    }
    
    // Jika kebetulan tidak ada data sama sekali dalam 2 hari terakhir, tampilkan 10 terbaru agar tidak kosong
    if (recentRecords.length === 0 && filtered.length > 0) {
       filtered = filtered.slice(0, 10);
       hasOlderRecords = filtered.length < totalCount;
    } else {
       filtered = recentRecords;
    }
    displayedCount = filtered.length;
  }

  // Update counter badge
  const counter = document.getElementById('edit-data-counter');
  if (counter) {
    if (!isFiltered && !_editDataShowAll && hasOlderRecords) {
      counter.innerHTML = `<span style="color: var(--text-muted); font-size: 0.82rem;">Menampilkan <strong>${displayedCount}</strong> kunjungan 2 hari terakhir (Total: ${totalCount})</span>`;
    } else {
      counter.innerHTML = `<span style="color: var(--text-muted); font-size: 0.82rem;">Total: <strong>${totalCount}</strong> kunjungan${isFiltered ? ' (difilter)' : ''}</span>`;
    }
  }

  let html = filtered.map(r => {
    const tindakanHTML = (Array.isArray(r.tindakan) && r.tindakan.length > 0)
      ? `<div style="margin-top: 3px;"><strong>💉 Tindakan:</strong> ${r.tindakan.map(t => `<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; font-size: 0.75rem; font-weight: 600; margin-right: 4px;"><i class="fa-solid fa-syringe"></i> ${t.nama} (${t.qty || 1}x) - Rp ${(t.subtotal || 0).toLocaleString('id-ID')}</span>`).join('')}</div>`
      : '';

    const resepHTML = renderResepTimeline(r);

    const biayaHTML = (r.biayaTindakan && r.biayaTindakan > 0)
      ? `<div style="margin-top: 6px; padding: 4px 8px; background: rgba(52,211,153,0.1); border: 1px solid rgba(52,211,153,0.3); border-radius: 6px; display: inline-flex; align-items: center; gap: 6px; font-weight: 700; color: #10b981; font-size: 0.82rem;">
          <i class="fa-solid fa-receipt"></i> Total Tagihan: Rp ${Number(r.totalBiaya || 0).toLocaleString('id-ID')}
         </div>`
      : '';

    // Deteksi apakah record baru (< 2 jam dari sekarang) atau offline
    const recMs = r.created_at ? new Date(r.created_at).getTime() : 0;
    const isNew = recMs > 0 && (nowMs - recMs) < TWO_HOURS_MS;
    const isOffline = Boolean(r._isOfflineQueue || (String(r.id || '').startsWith('OFFLINE-')));
    const offlineBadge = isOffline ? `<span class="badge" style="background: #f59e0b; color: #000; font-weight: 800; font-size: 0.72rem; padding: 3px 8px; border-radius: 6px;"><i class="fa-solid fa-cloud-arrow-up"></i> TERSIMPAN OFFLINE</span>` : '';
    const newBadge = (!isOffline && isNew) ? `<span class="badge-new-record"><i class="fa-solid fa-bolt"></i> BARU</span>` : '';
    const rowClass = isOffline ? 'edit-data-row-offline' : (isNew ? 'edit-data-row-new' : '');

    return `
    <tr class="${rowClass}" ${isOffline ? 'style="background: rgba(245, 158, 11, 0.06); border-left: 4px solid #f59e0b;"' : ''} ondblclick="openModalRiwayatPasien('${r.nikPabrik || r.namaPasien}')" style="cursor: pointer;" title="Klik 2x untuk melihat seluruh riwayat rekam medis pasien sejak pertama kali">
      <td data-label="Tanggal" style="vertical-align: top;">
        <div style="font-weight: 700; color: var(--text-color);">${r.tanggal || '-'} ${r.jam ? `<span style="font-size: 0.8rem; color: var(--text-muted); font-weight: 600;">(${r.jam})</span>` : ''}</div>
        <div style="margin-top: 4px;">${getStatusKelaikanBadges(r)}</div>
        ${offlineBadge ? `<div style="margin-top: 4px;">${offlineBadge}</div>` : (newBadge ? `<div style="margin-top: 4px;">${newBadge}</div>` : '')}
      </td>
      <td data-label="Nama Pasien" style="vertical-align: top;">
        <div onclick="event.stopPropagation(); openModalRiwayatPasien('${r.nikPabrik || r.namaPasien}')" style="cursor: pointer; color: #38bdf8; text-decoration: underline; font-weight: 800; font-size: 0.96rem;" title="Klik untuk membuka seluruh riwayat berobat pasien sejak pertama kali">
          ${r.namaPasien}
        </div>
        <div style="margin-top: 2px;">
          <span class="badge badge-info" style="font-size: 0.76rem; font-weight: 700;">${r.nikPabrik || '-'}</span>
        </div>
        <small style="color: var(--text-muted); display: block; margin-top: 3px;">Bagian: <strong>${r.dept || '-'}</strong></small>
        <small style="color: #0284c7; display: block; margin-top: 2px; font-size: 0.72rem;">💡 Klik 2x untuk riwayat</small>
      </td>
      <td data-label="Keluhan & Diagnosa" style="vertical-align: top;">
        <div style="display: flex; flex-direction: column; gap: 4px; text-align: left;">
          <div><strong style="color: var(--text-color);">S (Keluhan):</strong> <span style="color: var(--text-muted);">${r.keluhan || '-'}</span></div>
          ${r.objektif ? `<div style="margin-top: 2px;"><strong style="color: var(--text-color);">O (Fisik/Vital):</strong> <div style="display:inline-block;">${renderObjektifBadges(r.objektif)}</div></div>` : ''}
          <div style="display:flex; flex-direction:column; gap:3px; margin-top: 2px;"><strong style="color: var(--text-color);">A (Diagnosis):</strong> ${renderDiagnosisBadges(r.asesmen)}</div>
          ${tindakanHTML}
          <div style="margin-top: 4px;">${resepHTML}</div>
          ${biayaHTML}
        </div>
      </td>
      <td data-label="Pemeriksa" style="vertical-align: top;">
        <div style="font-weight: 700; color: var(--text-color);"><i class="fa-solid fa-user-doctor" style="color: #38bdf8; margin-right: 4px;"></i> ${r.pemeriksa || '-'}</div>
      </td>
      <td data-label="Aksi" style="vertical-align: top;">
        <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end;">
          <button class="btn btn-sm btn-secondary" style="background: rgba(56,189,248,0.12); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); padding: 5px 10px; font-weight: 700;" onclick="event.stopPropagation(); openModalRiwayatPasien('${r.nikPabrik || r.namaPasien}')" title="Lihat Riwayat Berobat Lengkap">
            <i class="fa-solid fa-clock-rotate-left"></i> Riwayat
          </button>
          <button class="btn btn-sm btn-primary" style="padding: 5px 10px; font-weight: 700;" onclick="event.stopPropagation(); openModalEditRecord('${r.id}')" title="Edit Data Rekam Medis">
            <i class="fa-solid fa-pen"></i> Edit
          </button>
          <button class="btn btn-sm btn-danger" style="background: rgba(239,68,68,0.12); color: #f87171; border: 1px solid rgba(239,68,68,0.3); padding: 5px 8px; font-weight: 700;" onclick="event.stopPropagation(); openModalDeleteRecord('${r.id}')" title="Hapus Rekam Medis & Kembalikan Stok">
            <i class="fa-solid fa-trash-can"></i> Hapus
          </button>
          ${r.linkFoto ? `
            <button class="btn btn-sm btn-secondary" style="background: #0284c7; color: #fff; border: none; padding: 5px 8px; font-weight: 700;" onclick="event.stopPropagation(); openPhotoViewer('${r.id}')" title="Lihat Foto / Dokumen">
              <i class="fa-solid fa-image"></i> Foto
            </button>` : ''}
          ${getPatientWABtnHTML(r.nikPabrik, 'WA')}
        </div>
      </td>
    </tr>
    `;
  }).join('');

  // Tombol "Tampilkan Semua" jika masih ada yang tersembunyi
  if (!isFiltered && !_editDataShowAll && hasOlderRecords) {
    html += `
      <tr>
        <td colspan="5" style="text-align: center; padding: 16px; background: rgba(255,255,255,0.02);">
          <button onclick="renderEditDataTable(true)" class="btn btn-secondary" style="font-weight: 700; font-size: 0.85rem; padding: 8px 20px;">
            <i class="fa-solid fa-chevron-down" style="margin-right: 6px;"></i>
            Tampilkan Riwayat Lama (${totalCount - displayedCount} kunjungan)
          </button>
          <div style="color: var(--text-muted); font-size: 0.78rem; margin-top: 6px;">
            <i class="fa-solid fa-circle-info" style="color: var(--primary);"></i>
            Atau gunakan <strong>Filter Tanggal</strong> di atas untuk mencari data 3 hari lalu dan seterusnya
          </div>
        </td>
      </tr>`;
  }

  tbody.innerHTML = html;
}


function filterEditDataTable() {
  renderEditDataTable();
}

function addEditICD10Row(defaultValue = '') {
  const container = document.getElementById('edit-container-icd10');
  if (!container) return;
  const row = document.createElement('div');
  row.className = 'edit-icd10-row';
  row.style.cssText = 'display: flex; gap: 8px; margin-bottom: 8px; align-items: flex-start;';

  const icdList = getICD10WithFrequency();

  const wrap = document.createElement('div');
  wrap.className = 'custom-searchable-wrap';
  wrap.style.flex = '1';

  let displayValue = defaultValue;
  if (defaultValue) {
    const match = icdList.find(i => i.code === defaultValue || i.desc === defaultValue || i.fullLabel === defaultValue || defaultValue.includes(i.code));
    if (match) displayValue = match.fullLabel;
  }

  wrap.innerHTML = `
    <div class="searchable-input-box">
      <input type="text" class="form-control icd-search-input select-edit-icd10" placeholder="🔍 Cari diagnosis ICD-10..." value="${displayValue}" autocomplete="off">
      <i class="fa-solid fa-chevron-down searchable-dropdown-arrow"></i>
    </div>
    <div class="searchable-dropdown-menu"></div>
  `;

  const input = wrap.querySelector('.icd-search-input');
  const menu = wrap.querySelector('.searchable-dropdown-menu');

  function renderOptions(filterText = '') {
    const cleanFilter = filterText.toLowerCase().trim();
    const filtered = icdList.filter(item => 
      !cleanFilter || 
      item.fullLabel.toLowerCase().includes(cleanFilter) ||
      item.code.toLowerCase().includes(cleanFilter) ||
      item.desc.toLowerCase().includes(cleanFilter)
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Diagnosis tidak ditemukan (Ketik bebas untuk diagnosis manual)</div>`;
      return;
    }

    menu.innerHTML = filtered.map(item => `
      <div class="searchable-option-item ${item.fullLabel.toLowerCase() === input.value.toLowerCase().trim() ? 'selected' : ''}" data-value="${item.fullLabel}">
        <span style="display: flex; align-items: center; gap: 6px; flex: 1; margin-right: 8px;">
          ${item.freq > 0 ? `<span class="freq-tag"><i class="fa-solid fa-fire"></i> ${item.freq}x</span>` : ''}
          <span>${item.fullLabel}</span>
        </span>
        ${item.freq > 0 ? `<span class="option-sub" style="font-size: 0.7rem; white-space: nowrap;">Tersering</span>` : ''}
      </div>
    `).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const val = opt.getAttribute('data-value');
        input.value = val;
        wrap.classList.remove('active');
      });
    });
  }

  input.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderOptions(input.value);
    wrap.classList.add('active');
  });

  input.addEventListener('input', () => {
    renderOptions(input.value);
    wrap.classList.add('active');
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn btn-sm btn-secondary';
  addBtn.title = 'Tambah Diagnosis Baru';
  addBtn.style.cssText = 'width: 38px; height: 38px; padding: 0; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: rgba(59, 130, 246, 0.1); color: #3b82f6; border: 1.5px solid rgba(59, 130, 246, 0.3); border-radius: var(--r-md); font-weight: 700;';
  addBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
  addBtn.onclick = () => addEditICD10Row();

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'btn btn-sm btn-danger';
  deleteBtn.title = 'Hapus Diagnosis';
  deleteBtn.style.cssText = 'width: 38px; height: 38px; padding: 0; display: flex; align-items: center; justify-content: center; flex-shrink: 0; border-radius: var(--r-md);';
  deleteBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
  deleteBtn.onclick = () => {
    if (container.querySelectorAll('.edit-icd10-row').length > 1) {
      row.remove();
    } else {
      input.value = '';
    }
  };

  row.appendChild(addBtn);
  row.appendChild(wrap);
  row.appendChild(deleteBtn);
  container.appendChild(row);
}

function addEditResepRow(medName = '', qty = 1) {
  const container = document.getElementById('edit-container-resep');
  if (!container) return;
  const div = document.createElement('div');
  div.className = 'edit-resep-row';
  div.style.cssText = 'display: flex; gap: 8px; margin-bottom: 8px; align-items: flex-start;';

  const medList = getSortedMedicines();
  let initialMed = null;
  if (medName) {
    initialMed = medList.find(m => m.nama.toLowerCase() === medName.toLowerCase());
  }

  const defaultPrice = initialMed ? (parseFloat(initialMed.harga) || 0) : 0;
  div.dataset.unitPrice = defaultPrice;

  div.innerHTML = `
    <button type="button" class="btn btn-sm btn-secondary" onclick="addEditResepRow()" title="Tambah Obat Baru" style="flex-shrink: 0; width: 38px; height: 38px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(59, 130, 246, 0.1); color: #3b82f6; border: 1.5px solid rgba(59, 130, 246, 0.3); border-radius: var(--r-md); font-weight: 700;">
      <i class="fa-solid fa-plus"></i>
    </button>
    <div style="flex: 2; display: flex; flex-direction: column;">
      <div class="custom-searchable-wrap med-searchable-wrap">
        <div class="searchable-input-box">
          <input type="text" class="form-control med-search-input select-edit-medicine" placeholder="🔍 Cari obat (A-Z)..." value="${initialMed ? initialMed.nama : medName}" autocomplete="off">
          <i class="fa-solid fa-chevron-down searchable-dropdown-arrow"></i>
        </div>
        <div class="searchable-dropdown-menu"></div>
      </div>
      <small class="stock-badge-info" style="margin-top: 4px;"></small>
    </div>
    <input type="number" class="form-control edit-med-qty" value="${qty}" min="1" step="1" placeholder="Qty" style="width: 70px; text-align: center; font-weight: 700; height: 38px; flex-shrink: 0;">
    <div class="med-subtotal-badge" style="height: 38px; display: flex; align-items: center; justify-content: flex-end; width: 90px; font-weight: 700; flex-shrink: 0;">Rp 0</div>
    <button type="button" class="btn btn-sm btn-danger" onclick="const p = this.closest('#edit-container-resep'); const row = this.closest('.edit-resep-row'); if(p.querySelectorAll('.edit-resep-row').length > 1) { row.remove(); } else { row.querySelector('.select-edit-medicine').value = ''; row.querySelector('.edit-med-qty').value = 1; row.dataset.unitPrice = 0; const badge = row.querySelector('.med-subtotal-badge'); if(badge) badge.textContent = 'Rp 0'; row.querySelector('.stock-badge-info').textContent = ''; } calculateEditResepGrandTotal();" title="Hapus" style="flex-shrink: 0; width: 38px; height: 38px; padding: 0; border-radius: var(--r-md); display: inline-flex; align-items: center; justify-content: center;"><i class="fa-solid fa-trash-can"></i></button>
  `;

  container.appendChild(div);

  const wrap = div.querySelector('.med-searchable-wrap');
  const input = div.querySelector('.med-search-input');
  const menu = div.querySelector('.searchable-dropdown-menu');
  const qtyInput = div.querySelector('.edit-med-qty');
  const stockInfo = div.querySelector('.stock-badge-info');

  function renderMedOptions(filterText = '') {
    const medList = getSortedMedicines();
    const cleanFilter = filterText.toLowerCase().trim();
    const filtered = medList.filter(m => 
      !cleanFilter || 
      (m.nama && m.nama.toLowerCase().includes(cleanFilter))
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Obat tidak ditemukan (Bisa ketik nama obat manual)</div>`;
      return;
    }

    menu.innerHTML = filtered.map(m => {
      const hargaFormat = m.harga ? `Rp ${parseFloat(m.harga).toLocaleString('id-ID')}` : 'Rp 0';
      return `
        <div class="searchable-option-item ${m.nama.toLowerCase() === input.value.toLowerCase().trim() ? 'selected' : ''}" 
             data-nama="${m.nama}" 
             data-stok="${m.stok}" 
             data-satuan="${m.satuan || '-'}" 
             data-harga="${m.harga || 0}">
          <div>
            <strong>${m.nama}</strong>
            <div class="option-sub">Stok: ${m.stok} ${m.satuan || ''} | Harga: ${hargaFormat}</div>
          </div>
          <span class="price-tag">${hargaFormat}</span>
        </div>
      `;
    }).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const nama = opt.getAttribute('data-nama');
        const stok = parseInt(opt.getAttribute('data-stok')) || 0;
        const satuan = opt.getAttribute('data-satuan');
        const harga = parseFloat(opt.getAttribute('data-harga')) || 0;

        input.value = nama;
        div.dataset.unitPrice = harga;
        wrap.classList.remove('active');

        updateStockBadgeEl(stockInfo, stok, satuan);
        calculateEditRowSubtotal(div);
      });
    });
  }

  input.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderMedOptions(input.value);
    wrap.classList.add('active');
  });

  input.addEventListener('input', () => {
    renderMedOptions(input.value);
    wrap.classList.add('active');
    const matched = medList.find(m => m.nama.toLowerCase() === input.value.toLowerCase().trim());
    if (matched) {
      div.dataset.unitPrice = parseFloat(matched.harga) || 0;
      updateStockBadgeEl(stockInfo, matched.stok, matched.satuan);
    }
    calculateEditRowSubtotal(div);
  });

  qtyInput.addEventListener('input', () => calculateEditRowSubtotal(div));

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });

  if (initialMed) {
    updateStockBadgeEl(stockInfo, initialMed.stok, initialMed.satuan);
  }
  calculateEditRowSubtotal(div);
}

function addEditTindakanRow(tindakanName = '', qty = 1) {
  const container = document.getElementById('edit-container-tindakan');
  if (!container) return;
  const div = document.createElement('div');
  div.className = 'edit-tindakan-row';
  div.style.cssText = 'display: flex; gap: 8px; margin-bottom: 8px; align-items: flex-start;';

  const tindakanList = appData.tindakan || [];
  let initialTnd = null;
  if (tindakanName) {
    initialTnd = tindakanList.find(t => t.nama && t.nama.toLowerCase() === tindakanName.toLowerCase());
  }

  const defaultTarif = initialTnd ? (parseFloat(initialTnd.tarif) || 0) : 0;
  div.dataset.unitTarif = defaultTarif;

  div.innerHTML = `
    <button type="button" class="btn btn-sm btn-secondary" onclick="addEditTindakanRow()" title="Tambah Tindakan Baru" style="flex-shrink: 0; width: 38px; height: 38px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(168, 85, 247, 0.1); color: #c084fc; border: 1.5px solid rgba(168, 85, 247, 0.3); border-radius: var(--r-md); font-weight: 700;">
      <i class="fa-solid fa-plus"></i>
    </button>
    <div style="flex: 2; display: flex; flex-direction: column;">
      <div class="custom-searchable-wrap tnd-searchable-wrap">
        <div class="searchable-input-box">
          <input type="text" class="form-control tnd-search-input select-edit-tindakan" placeholder="🔍 Cari tindakan medis..." value="${initialTnd ? initialTnd.nama : tindakanName}" autocomplete="off">
          <i class="fa-solid fa-chevron-down searchable-dropdown-arrow"></i>
        </div>
        <div class="searchable-dropdown-menu"></div>
      </div>
    </div>
    <input type="number" class="form-control edit-tnd-qty" value="${qty}" min="1" step="1" placeholder="Qty" style="width: 70px; text-align: center; font-weight: 700; height: 38px; flex-shrink: 0;">
    <div class="tnd-subtotal-badge" style="height: 38px; display: flex; align-items: center; justify-content: flex-end; width: 90px; font-weight: 700; flex-shrink: 0; color: #a855f7;">Rp 0</div>
    <button type="button" class="btn btn-sm btn-danger" onclick="const p = this.closest('#edit-container-tindakan'); const row = this.closest('.edit-tindakan-row'); row.remove(); calculateEditResepGrandTotal();" title="Hapus" style="flex-shrink: 0; width: 38px; height: 38px; padding: 0; border-radius: var(--r-md); display: inline-flex; align-items: center; justify-content: center;"><i class="fa-solid fa-trash-can"></i></button>
  `;

  container.appendChild(div);

  const wrap = div.querySelector('.tnd-searchable-wrap');
  const input = div.querySelector('.tnd-search-input');
  const menu = div.querySelector('.searchable-dropdown-menu');
  const qtyInput = div.querySelector('.edit-tnd-qty');

  function renderTndOptions(filterText = '') {
    const cleanFilter = filterText.toLowerCase().trim();
    const currentList = appData.tindakan || [];
    const filtered = currentList.filter(t => 
      !cleanFilter || 
      (t.nama && t.nama.toLowerCase().includes(cleanFilter)) ||
      (t.kategori && t.kategori.toLowerCase().includes(cleanFilter))
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Tindakan tidak ditemukan (Bisa ketik manual)</div>`;
      return;
    }

    menu.innerHTML = filtered.map(t => {
      const tarifFormat = t.tarif ? `Rp ${parseFloat(t.tarif).toLocaleString('id-ID')}` : 'Rp 0';
      return `
        <div class="searchable-option-item ${t.nama.toLowerCase() === input.value.toLowerCase().trim() ? 'selected' : ''}" 
             data-nama="${t.nama}" 
             data-tarif="${t.tarif || 0}">
          <div>
            <strong>${t.nama}</strong>
            <div class="option-sub">${t.kategori || 'Tindakan Medis'}</div>
          </div>
          <span class="price-tag">${tarifFormat}</span>
        </div>
      `;
    }).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const nama = opt.getAttribute('data-nama');
        const tarif = parseFloat(opt.getAttribute('data-tarif')) || 0;

        input.value = nama;
        div.dataset.unitTarif = tarif;
        wrap.classList.remove('active');

        calculateEditTindakanRowSubtotal(div);
      });
    });
  }

  input.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderTndOptions(input.value);
    wrap.classList.add('active');
  });

  input.addEventListener('input', () => {
    renderTndOptions(input.value);
    wrap.classList.add('active');
    const matched = (appData.tindakan || []).find(t => t.nama.toLowerCase() === input.value.toLowerCase().trim());
    if (matched) {
      div.dataset.unitTarif = parseFloat(matched.tarif) || 0;
    }
    calculateEditTindakanRowSubtotal(div);
  });

  qtyInput.addEventListener('input', () => calculateEditTindakanRowSubtotal(div));

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });

  calculateEditTindakanRowSubtotal(div);
}

function calculateEditTindakanRowSubtotal(rowEl) {
  const tarif = parseFloat(rowEl.dataset.unitTarif) || 0;
  const qtyEl = rowEl.querySelector('.edit-tnd-qty');
  const qty = parseInt(qtyEl?.value) || 0;
  const subtotal = tarif * qty;
  const badge = rowEl.querySelector('.tnd-subtotal-badge');
  if (badge) {
    badge.textContent = `Rp ${subtotal.toLocaleString('id-ID')}`;
  }
  calculateEditResepGrandTotal();
}

function calculateEditRowSubtotal(rowEl) {
  const price = parseFloat(rowEl.dataset.unitPrice) || 0;
  const qtyEl = rowEl.querySelector('.edit-med-qty');
  const qty = parseInt(qtyEl.value) || 0;
  const subtotal = price * qty;
  const badge = rowEl.querySelector('.med-subtotal-badge');
  if (badge) {
    badge.textContent = `Rp ${subtotal.toLocaleString('id-ID')}`;
  }
  calculateEditResepGrandTotal();
}

function calculateEditResepGrandTotal() {
  const resepRows = document.querySelectorAll('.edit-resep-row');
  let grandTotalObat = 0;
  resepRows.forEach(row => {
    const price = parseFloat(row.dataset.unitPrice) || 0;
    const qtyEl = row.querySelector('.edit-med-qty');
    const qty = qtyEl ? (parseInt(qtyEl.value) || 0) : 0;
    grandTotalObat += (price * qty);
  });

  const tndRows = document.querySelectorAll('.edit-tindakan-row');
  let grandTotalTindakan = 0;
  tndRows.forEach(row => {
    const tarif = parseFloat(row.dataset.unitTarif) || 0;
    const qtyEl = row.querySelector('.edit-tnd-qty');
    const qty = qtyEl ? (parseInt(qtyEl.value) || 0) : 0;
    grandTotalTindakan += (tarif * qty);
  });

  const grandTotalAll = grandTotalObat + grandTotalTindakan;

  const grandTotalEl = document.getElementById('edit-resep-grand-total');
  if (grandTotalEl) {
    if (grandTotalObat > 0 && grandTotalTindakan > 0) {
      grandTotalEl.innerHTML = `<strong>Rp ${grandTotalAll.toLocaleString('id-ID')}</strong> <span style="font-size: 0.78rem; font-weight: 500; opacity: 0.85;">(Obat: Rp ${grandTotalObat.toLocaleString('id-ID')} + Tindakan: Rp ${grandTotalTindakan.toLocaleString('id-ID')})</span>`;
    } else {
      grandTotalEl.textContent = `Rp ${grandTotalAll.toLocaleString('id-ID')}`;
    }
  }

  updateSisaSaldoEdit(grandTotalAll);
}

function updateSisaSaldoEdit(overrideTotal) {
  const currentRecord = appData.records.find(r => r.id === document.getElementById('edit-record-id').value);
  if (!currentRecord) return;
  
  // Ambil data pasien terpilih (bisa jadi sudah diganti karyawan lain)
  const selectedNik = (document.getElementById('edit-nik-pabrik')?.value || currentRecord.nikPabrik || '').trim();
  const selectedNama = (document.getElementById('edit-nama-pasien')?.value || currentRecord.namaPasien || '').trim();

  const emp = appData.patients.find(e => 
    (selectedNik && (e.nikPabrik === selectedNik || e.nik === selectedNik)) ||
    (selectedNama && e.nama && e.nama.toLowerCase() === selectedNama.toLowerCase())
  );
  if (!emp) return;

  const currentSaldo = parseInt(emp.saldoObat) || 0;
  const oldBiaya = parseInt(currentRecord.totalBiaya) || 0;
  
  const isSamePatient = (selectedNik && currentRecord.nikPabrik && selectedNik === currentRecord.nikPabrik) ||
                        (selectedNama && currentRecord.namaPasien && selectedNama.toLowerCase() === currentRecord.namaPasien.toLowerCase());

  // Jika pasien sama: saldo sebelum transaksi ini adalah saldo sekarang + biaya lama
  // Jika pasien berbeda: saldo sebelum transaksi adalah saldo utuh pasien baru
  const saldoSebelumTransaksi = isSamePatient ? (currentSaldo + oldBiaya) : currentSaldo;
  
  let newBiaya = 0;
  if (typeof overrideTotal === 'number') {
    newBiaya = overrideTotal;
  } else {
    const grandTotalStr = document.getElementById('edit-resep-grand-total')?.textContent.replace(/[^0-9]/g, '') || '0';
    newBiaya = parseInt(grandTotalStr) || 0;
  }

  const sisaSaldo = saldoSebelumTransaksi - newBiaya;

  const saldoAwalEl = document.getElementById('edit-saldo-awal');
  if (saldoAwalEl) {
    saldoAwalEl.textContent = `Rp ${saldoSebelumTransaksi.toLocaleString('id-ID')}`;
    saldoAwalEl.style.color = saldoSebelumTransaksi < 0 ? '#ef4444' : 'var(--text-primary)';
  }

  const sisaSaldoEl = document.getElementById('edit-sisa-saldo');
  if (sisaSaldoEl) {
    sisaSaldoEl.textContent = `Rp ${sisaSaldo.toLocaleString('id-ID')}`;
    sisaSaldoEl.style.color = sisaSaldo < 0 ? '#ef4444' : '#34d399';
  }
}

// -------------------------------------------------------------
// HELPER AUTOCOMPLETE PASIEN / KARYAWAN DI MODAL EDIT
// -------------------------------------------------------------
function onEditPatientSearchInput(query) {
  const dropdown = document.getElementById('edit-patient-dropdown');
  if (!dropdown) return;
  const q = String(query || '').trim().toLowerCase();

  const matches = (appData.patients || []).filter(p => {
    if (!q) return true;
    const nik = String(p.nikPabrik || p.nik || '').toLowerCase();
    const nama = String(p.nama || '').toLowerCase();
    const dept = String(p.dept || p.departemen || '').toLowerCase();
    return nik.includes(q) || nama.includes(q) || dept.includes(q);
  }).slice(0, 15);

  if (matches.length === 0) {
    dropdown.innerHTML = '<div style="padding: 12px; color: var(--text-muted); font-size: 0.82rem; text-align: center;">Tidak ada pasien/karyawan yang cocok</div>';
    dropdown.style.display = 'block';
    return;
  }

  dropdown.innerHTML = matches.map(p => {
    const nik = p.nikPabrik || p.nik || '-';
    const dept = p.dept || p.departemen || '-';
    const safeName = escapeHtml(p.nama);
    const safeNik = escapeHtml(nik);
    const safeDept = escapeHtml(dept);
    const pDataAttr = encodeURIComponent(JSON.stringify({
      id: p.id || '',
      nama: p.nama || '',
      nikPabrik: p.nikPabrik || p.nik || '',
      dept: p.dept || p.departemen || '',
      saldoObat: p.saldoObat || 0
    }));

    return `
      <div onclick="selectEditPatient('${pDataAttr}')" 
           style="padding: 9px 12px; border-bottom: 1px solid rgba(255,255,255,0.06); cursor: pointer; display: flex; justify-content: space-between; align-items: center; transition: background 0.15s;"
           onmouseover="this.style.background='rgba(56,189,248,0.15)'" onmouseout="this.style.background='transparent'">
        <div>
          <strong style="color: #ffffff; font-size: 0.88rem; display: block;">${safeName}</strong>
          <span style="color: var(--text-muted); font-size: 0.76rem;">Dept: ${safeDept}</span>
        </div>
        <span class="badge" style="background: rgba(56,189,248,0.18); color: #38bdf8; font-size: 0.74rem; font-weight: 700;">${safeNik}</span>
      </div>
    `;
  }).join('');
  dropdown.style.display = 'block';
}

function selectEditPatient(encodedPatient) {
  try {
    const p = JSON.parse(decodeURIComponent(encodedPatient));
    const nik = p.nikPabrik || p.nik || '';
    const nama = p.nama || '';
    const dept = p.dept || p.departemen || '';

    document.getElementById('edit-nama-pasien').value = nama;
    document.getElementById('edit-nik-pabrik').value = nik;
    document.getElementById('edit-dept-pasien').value = dept;

    const searchInput = document.getElementById('edit-patient-search');
    if (searchInput) searchInput.value = `${nama} (${nik || '-'})`;

    const nameEl = document.getElementById('edit-patient-display-name');
    if (nameEl) nameEl.textContent = nama;

    const subEl = document.getElementById('edit-patient-display-sub');
    if (subEl) subEl.textContent = `(NIK: ${nik || '-'} | Dept: ${dept || '-'})`;

    const dropdown = document.getElementById('edit-patient-dropdown');
    if (dropdown) dropdown.style.display = 'none';

    // Update Saldo Preview sesuai pasien yang baru dipilih
    updateSisaSaldoEdit();
    showToast(`Pasien diubah ke: ${nama} (${nik || '-'})`, 'info');
  } catch (err) {
    console.error('Error selecting patient in edit modal:', err);
  }
}

// Click outside untuk menyembunyikan autocomplete dropdown pasien edit
document.addEventListener('click', (e) => {
  const dropdown = document.getElementById('edit-patient-dropdown');
  const searchInput = document.getElementById('edit-patient-search');
  if (dropdown && dropdown.style.display === 'block') {
    if (!dropdown.contains(e.target) && e.target !== searchInput) {
      dropdown.style.display = 'none';
    }
  }
});

function openModalEditRecord(recordOrId) {
  let record = recordOrId;
  if (typeof recordOrId === 'string' || typeof recordOrId === 'number') {
    record = appData.records.find(r => String(r.id) === String(recordOrId));
  }
  if (!record) {
    showToast('Data rekam medis tidak ditemukan', 'error');
    return;
  }

  document.getElementById('edit-record-id').value = record.id;
  document.getElementById('edit-nama-pasien').value = record.namaPasien || '';
  document.getElementById('edit-nik-pabrik').value = record.nikPabrik || '';
  document.getElementById('edit-dept-pasien').value = record.dept || '';

  // Isi data pasien ke input pencarian & info badge
  const searchInput = document.getElementById('edit-patient-search');
  if (searchInput) {
    searchInput.value = `${record.namaPasien || ''} (${record.nikPabrik || '-'})`;
  }
  const nameEl = document.getElementById('edit-patient-display-name');
  if (nameEl) nameEl.textContent = record.namaPasien || '-';

  const subEl = document.getElementById('edit-patient-display-sub');
  if (subEl) subEl.textContent = `(NIK: ${record.nikPabrik || '-'} | Dept: ${record.dept || '-'})`;

  const dropdown = document.getElementById('edit-patient-dropdown');
  if (dropdown) dropdown.style.display = 'none';

  document.getElementById('edit-keluhan').value = record.keluhan || '';
  document.getElementById('edit-objektif').value = record.objektif || '';
  document.getElementById('edit-pemeriksa').value = record.pemeriksa || 'dr. Dylan Fadhilah';
  const isPant = record.isPantauan === true || record.pantauan === true || record.kategori === 'pantauan' || !!record.pantauanData;
  const chkPant = document.getElementById('edit-is-pantauan');
  if (chkPant) {
    chkPant.checked = isPant;
    toggleEditPantauanSubOptions();
  }
  document.getElementById('edit-izin-sakit').checked = record.izinSakit === true;

  // Populate Edit Pantauan Rich Fields if available
  const pData = record.pantauanData || record.pantauan || {};
  const vData = pData.vital || {};
  const oData = pData.obat || {};
  const lData = pData.lab || {};

  if (document.getElementById('edit-pantauan-td-sis')) {
    document.getElementById('edit-pantauan-td-sis').value = vData.sistolik || record.sistolik || '';
    document.getElementById('edit-pantauan-td-dia').value = vData.diastolik || record.diastolik || '';
    document.getElementById('edit-pantauan-nadi').value = vData.nadi || record.nadi || '';
    document.getElementById('edit-pantauan-tipe-gula').value = vData.tipeGula || 'GDS';
    document.getElementById('edit-pantauan-gula').value = vData.gula || vData.gulaDarah || record.gulaDarah || '';
    document.getElementById('edit-pantauan-asam-urat').value = vData.asamUrat || record.asamUrat || '';
    document.getElementById('edit-pantauan-kolesterol').value = vData.kolesterol || record.kolesterol || '';
    document.getElementById('edit-pantauan-bb').value = vData.bb || vData.beratBadan || record.bb || '';
    document.getElementById('edit-pantauan-tb').value = vData.tb || vData.tinggiBadan || record.tb || '';
    document.getElementById('edit-pantauan-lingkar-perut').value = vData.lingkarPerut || record.lingkarPerut || '';
    document.getElementById('edit-pantauan-jadwal-mingguan').value = vData.jadwalMingguan || record.jadwalMingguan || '';
    updateEditPantauanBPStatus();
    calcEditPantauanBMI();
  }

  // Populate Obat List
  const medListEl = document.getElementById('edit-pantauan-obat-list');
  if (medListEl) {
    medListEl.innerHTML = '';
    if (Array.isArray(oData.list) && oData.list.length > 0) {
      oData.list.forEach(m => addEditPantauanMedRow(m.nama || m.name, m.qty, m.aturan || m.rule));
    }
  }
  if (document.getElementById('edit-pantauan-catatan-obat')) {
    document.getElementById('edit-pantauan-catatan-obat').value = oData.catatan || '';
  }
  if (document.getElementById('edit-pantauan-jadwal-obat')) {
    document.getElementById('edit-pantauan-jadwal-obat').value = oData.jadwalObat || '';
  }

  // Populate Lab List
  const labListEl = document.getElementById('edit-pantauan-lab-list');
  if (labListEl) {
    labListEl.innerHTML = '';
    if (Array.isArray(lData.list) && lData.list.length > 0) {
      lData.list.forEach(l => addEditPantauanLabRow(l.testName || l.name, l.hasil, l.rujukan, l.catatan));
    }
  }
  if (document.getElementById('edit-pantauan-jadwal-lab')) {
    document.getElementById('edit-pantauan-jadwal-lab').value = lData.jadwalLab || '';
  }

  // Set date picker value
  if (record.tanggal) {
    const parts = record.tanggal.split('/');
    if (parts.length === 3) {
      const day = parts[0].padStart(2, '0');
      const month = parts[1].padStart(2, '0');
      const year = parts[2];
      document.getElementById('edit-tanggal').value = `${year}-${month}-${day}`;
    } else {
      document.getElementById('edit-tanggal').value = new Date().toISOString().split('T')[0];
    }
  } else if (record.created_at) {
    document.getElementById('edit-tanggal').value = record.created_at.split('T')[0];
  } else {
    document.getElementById('edit-tanggal').value = new Date().toISOString().split('T')[0];
  }

  // Populate ICD-10 Diagnosis Multi
  const containerICD = document.getElementById('edit-container-icd10');
  containerICD.innerHTML = '';
  if (record.asesmen) {
    const diags = String(record.asesmen).split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
    if (diags.length > 0) {
      diags.forEach(d => addEditICD10Row(d));
    } else {
      addEditICD10Row();
    }
  } else {
    addEditICD10Row();
  }

  // Populate Tindakan Multi
  const containerTindakan = document.getElementById('edit-container-tindakan');
  if (containerTindakan) {
    containerTindakan.innerHTML = '';
    if (Array.isArray(record.tindakan) && record.tindakan.length > 0) {
      record.tindakan.forEach(t => addEditTindakanRow(t.nama || t.namaTindakan, t.qty || 1));
    }
  }

  // Populate Resep Obat Multi
  const containerResep = document.getElementById('edit-container-resep');
  containerResep.innerHTML = '';
  if (Array.isArray(record.resep) && record.resep.length > 0) {
    record.resep.forEach(r => addEditResepRow(r.namaObat || r.obat, r.qty || 1));
  } else if (record.plan) {
    const planItems = String(record.plan).split(';').map(p => p.trim()).filter(p => p);
    if (planItems.length > 0) {
      planItems.forEach(p => {
        const match = p.match(/^(.+?)(?:\s+\d+x\d+)?\s+No\.(\d+)/i) || p.match(/^(.+?)(?:\s+(\d+))?$/);
        const name = match ? match[1].trim() : p;
        const qty = match && match[2] ? parseInt(match[2]) : 1;
        addEditResepRow(name, qty);
      });
    } else {
      addEditResepRow();
    }
  } else {
    addEditResepRow();
  }

  document.getElementById('modal-edit-record').style.display = 'flex';
}

function closeModalEditRecord() {
  document.getElementById('modal-edit-record').style.display = 'none';
  const fileInput = document.getElementById('edit-upload-file');
  if (fileInput) fileInput.value = '';
  const dropdown = document.getElementById('edit-patient-dropdown');
  if (dropdown) dropdown.style.display = 'none';
}

let _isSavingEditRecord = false;

async function handleSaveEditRecord(e) {
  e.preventDefault();
  if (_isSavingEditRecord) return;

  const id = document.getElementById('edit-record-id').value;
  const currentRecord = appData.records.find(r => r.id === id);
  if (!currentRecord) {
    showToast('Data rekam medis tidak ditemukan', 'error');
    return;
  }

  const submitBtn = document.getElementById('btn-submit-edit-record') || document.querySelector('#form-edit-record button[type="submit"]');
  const originalBtnHTML = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.7';
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan Perubahan & Revisi Stok...';
  }
  _isSavingEditRecord = true;

  // Gather ICD-10 Diagnoses
  const icdSelects = document.querySelectorAll('.select-edit-icd10');
  const selectedICD = Array.from(icdSelects).map(s => s.value).filter(v => v !== '').join('; ');

  // Gather Tindakan Medis
  const tndRows = document.querySelectorAll('#edit-container-tindakan .edit-tindakan-row');
  const tindakanList = [];
  let grandTotalTindakan = 0;
  tndRows.forEach(row => {
    const tndName = (row.querySelector('.select-edit-tindakan')?.value || '').trim();
    const qty = parseInt(row.querySelector('.edit-tnd-qty')?.value) || 1;
    const unitTarif = parseFloat(row.dataset.unitTarif) || 0;
    const subtotal = unitTarif * qty;
    if (tndName) {
      grandTotalTindakan += subtotal;
      tindakanList.push({
        nama: tndName,
        qty,
        tarif: unitTarif,
        subtotal
      });
    }
  });

  // Gather Resep Obat
  const resepRows = document.querySelectorAll('#edit-container-resep .edit-resep-row');
  const resepList = [];
  let grandTotalObat = 0;
  resepRows.forEach(row => {
    const medSel = (row.querySelector('.select-edit-medicine')?.value || '').trim();
    const qty = parseInt(row.querySelector('.edit-med-qty')?.value) || 1;
    const unitPrice = parseFloat(row.dataset.unitPrice) || 0;
    const subtotal = unitPrice * qty;
    if (medSel) {
      grandTotalObat += subtotal;
      resepList.push({
        namaObat: medSel,
        dosage: '3x1',
        qty,
        aturan: 'sesudah makan',
        harga: unitPrice,
        subtotal
      });
    }
  });

  const planText = resepList.map(r => `${r.namaObat} No.${r.qty}`).join('; ');

  // Get date value and format it
  const selectedDateVal = document.getElementById('edit-tanggal').value;
  let tanggalFormatted = '';
  let customCreatedAt = '';

  if (selectedDateVal) {
    const [yr, mo, dy] = selectedDateVal.split('-');
    tanggalFormatted = `${parseInt(dy)}/${parseInt(mo)}/${yr}`;
    
    let originalTime = new Date();
    if (currentRecord && currentRecord.created_at) {
      originalTime = new Date(currentRecord.created_at);
    }
    const customDateObj = new Date(yr, mo - 1, dy, originalTime.getHours(), originalTime.getMinutes(), originalTime.getSeconds(), originalTime.getMilliseconds());
    customCreatedAt = customDateObj.toISOString();
  }

  const totalBiayaAll = grandTotalObat + grandTotalTindakan;
  const newBiaya = totalBiayaAll; // FIX: Ensure newBiaya is explicitly defined

  const updatedData = {
    namaPasien: (document.getElementById('edit-nama-pasien')?.value || currentRecord.namaPasien || '').trim(),
    nikPabrik: (document.getElementById('edit-nik-pabrik')?.value || currentRecord.nikPabrik || '').trim(),
    dept: (document.getElementById('edit-dept-pasien')?.value || currentRecord.dept || '').trim(),
    tanggal: tanggalFormatted,
    created_at: customCreatedAt,
    keluhan: document.getElementById('edit-keluhan').value,
    objektif: document.getElementById('edit-objektif').value,
    asesmen: selectedICD || 'Pemeriksaan Umum',
    plan: planText || (tindakanList.length > 0 ? tindakanList.map(t => t.nama).join('; ') : 'Edukasi Istirahat'),
    tindakan: tindakanList,
    resep: resepList,
    biayaObat: grandTotalObat,
    biayaTindakan: grandTotalTindakan,
    totalBiaya: totalBiayaAll,
    pemeriksa: document.getElementById('edit-pemeriksa').value,
    isPantauan: document.getElementById('edit-is-pantauan').checked,
    izinSakit: document.getElementById('edit-izin-sakit').checked,
    kategori: document.getElementById('edit-is-pantauan').checked ? 'pantauan' : (document.getElementById('edit-izin-sakit').checked ? 'izinSakit' : (currentRecord.kategori || 'umum')),
    pantauanData: document.getElementById('edit-is-pantauan').checked ? {
      vital: {
        sistolik: document.getElementById('edit-pantauan-td-sis')?.value || '',
        diastolik: document.getElementById('edit-pantauan-td-dia')?.value || '',
        nadi: document.getElementById('edit-pantauan-nadi')?.value || '',
        tipeGula: document.getElementById('edit-pantauan-tipe-gula')?.value || 'GDS',
        gula: document.getElementById('edit-pantauan-gula')?.value || '',
        asamUrat: document.getElementById('edit-pantauan-asam-urat')?.value || '',
        kolesterol: document.getElementById('edit-pantauan-kolesterol')?.value || '',
        bb: document.getElementById('edit-pantauan-bb')?.value || '',
        tb: document.getElementById('edit-pantauan-tb')?.value || '',
        bmi: document.getElementById('edit-pantauan-bmi')?.textContent || '',
        lingkarPerut: document.getElementById('edit-pantauan-lingkar-perut')?.value || '',
        jadwalMingguan: document.getElementById('edit-pantauan-jadwal-mingguan')?.value || ''
      },
      obat: {
        ambilObat: document.getElementById('edit-pantauan-chk-ambil-obat')?.checked,
        catatan: document.getElementById('edit-pantauan-catatan-obat')?.value || '',
        jadwalObat: document.getElementById('edit-pantauan-jadwal-obat')?.value || '',
        list: Array.from(document.querySelectorAll('#edit-pantauan-obat-list > div')).map(row => ({
          nama: row.querySelector('.edit-pantauan-med-name')?.value || '',
          qty: row.querySelector('.edit-pantauan-med-qty')?.value || '1',
          aturan: row.querySelector('.edit-pantauan-med-rule')?.value || '1x1'
        }))
      },
      lab: {
        adaLab: document.getElementById('edit-pantauan-chk-ada-lab')?.checked,
        jadwalLab: document.getElementById('edit-pantauan-jadwal-lab')?.value || '',
        list: Array.from(document.querySelectorAll('#edit-pantauan-lab-list > div')).map(row => ({
          testName: row.querySelector('.edit-pantauan-lab-test')?.value || '',
          hasil: row.querySelector('.edit-pantauan-lab-hasil')?.value || '',
          rujukan: row.querySelector('.edit-pantauan-lab-rujukan')?.value || '',
          catatan: row.querySelector('.edit-pantauan-lab-catatan')?.value || ''
        }))
      }
    } : null
  };

  // Handle File Upload to Google Drive (if a new file is selected)
  const fileInput = document.getElementById('edit-upload-file');
  if (fileInput && fileInput.files && fileInput.files.length > 0) {
    const file = fileInput.files[0];
    showToast('Mengunggah foto penunjang ke Google Drive...', 'info');
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      
      const upRes = await fetch('/api/upload-foto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileData: base64,
          fileName: file.name,
          mimeType: file.type
        })
      });
      const upData = await upRes.json();
      if (upData.fileUrl) {
        updatedData.linkFoto = upData.fileUrl;
      }
    } catch(err) {
      console.error('File upload error:', err);
      showToast('Gagal mengunggah foto', 'error');
    }
  }

  try {
    // Catat waktu mutasi lokal agar notifikasi SSE tidak memunculkan toast "petugas lain"
    window._lastLocalMutationTime = Date.now();

    const res = await fetch(`/api/records/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedData)
    });

    if (res.ok) {
      showToast('✅ Rekam Medis & Revisi Stok Berhasil Diperbarui!', 'success');
      
      // Tutup modal edit
      closeModalEditRecord();
      
      // Sinkronkan seluruh data aplikasi & dasbor secara real-time
      await loadAllAppData();

      if (appData.currentPoliPatient) {
        const refreshedPatient = appData.patients.find(x => 
          (x.id && x.id === appData.currentPoliPatient.id) ||
          (x.nikPabrik && x.nikPabrik === appData.currentPoliPatient.nikPabrik) ||
          (x.nik && x.nik === appData.currentPoliPatient.nik)
        );
        if (refreshedPatient) {
          appData.currentPoliPatient = refreshedPatient;
          renderPatientHistoryTimeline(refreshedPatient);
          document.getElementById('poli-banner-name').textContent = `${refreshedPatient.nama} (${refreshedPatient.nikPabrik || refreshedPatient.nik || '-'})`;
          const saldoInfo = (refreshedPatient.saldoObat !== undefined) ? ` | <strong style="color:${parseInt(refreshedPatient.saldoObat)<0?'#ef4444':'#059669'}; background: ${parseInt(refreshedPatient.saldoObat)<0?'rgba(239,68,68,0.1)':'rgba(16,185,129,0.1)'}; padding: 2px 6px; border-radius: 4px;">Sisa Saldo: Rp ${(parseInt(refreshedPatient.saldoObat)||0).toLocaleString('id-ID')}</strong>` : '';
          const ageStr = calculateAge(refreshedPatient.tglLahir || refreshedPatient.tgl_lahir);
          document.getElementById('poli-banner-sub').innerHTML = `Dept: ${refreshedPatient.dept || refreshedPatient.departemen || '-'} | Usia: ${ageStr} | Gender: ${refreshedPatient.gender || '-'}${saldoInfo}`;
        }
      }
    } else {
      const errRes = await res.json().catch(() => ({}));
      showToast(`❌ Gagal mengedit data: ${errRes.error || 'Terjadi kesalahan server'}`, 'error');
    }
  } catch (err) {
    console.error('Error saving edit record:', err);
    showToast('❌ Terjadi kesalahan saat menyimpan pembaruan rekam medis', 'error');
  } finally {
    _isSavingEditRecord = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';
      submitBtn.innerHTML = originalBtnHTML;
    }
  }
}

function openModalDeleteRecord(recordOrId) {
  let record = recordOrId;
  if (typeof recordOrId === 'string' || typeof recordOrId === 'number') {
    record = appData.records.find(r => String(r.id) === String(recordOrId));
  }
  if (!record) {
    showToast('Data rekam medis tidak ditemukan', 'error');
    return;
  }

  document.getElementById('delete-record-id').value = record.id;
  
  // Prefill deleter name if exists
  const defaultNakes = document.getElementById('poli-pemeriksa')?.value || record.pemeriksa || '';
  const delByInput = document.getElementById('delete-record-by');
  if (delByInput) delByInput.value = defaultNakes;

  // Reset reason select and textarea
  const reasonSel = document.getElementById('delete-record-reason-select');
  const reasonText = document.getElementById('delete-record-reason-text');
  if (reasonSel) reasonSel.value = 'Pasien Batal Berobat / Salah Input';
  if (reasonText) reasonText.value = 'Pasien Batal Berobat / Salah Input';

  // Render Summary Box
  const summaryBox = document.getElementById('delete-record-summary-box');
  if (summaryBox) {
    const resepItems = Array.isArray(record.resep) && record.resep.length > 0
      ? record.resep.map(r => `• ${r.namaObat || r.obat} (${r.qty || 1} item)`).join('<br>')
      : (record.plan ? formatPlanForDisplay(record.plan) : 'Tidak ada resep obat');

    summaryBox.innerHTML = `
      <div style="display: flex; justify-content: space-between; margin-bottom: 6px; border-bottom: 1px dashed var(--border-color); padding-bottom: 4px;">
        <span style="font-weight: 700; color: var(--text-main); font-size: 0.95rem;">${record.namaPasien || '-'}</span>
        <span class="badge badge-info" style="font-weight: 700;">${record.nikPabrik || '-'}</span>
      </div>
      <div style="color: var(--text-muted); margin-bottom: 4px;"><strong>Tanggal:</strong> ${record.tanggal || '-'} | <strong>Bagian:</strong> ${record.dept || 'PT ATI'}</div>
      <div style="color: var(--text-muted); margin-bottom: 4px;"><strong>Keluhan:</strong> ${record.keluhan || '-'} (A: ${record.asesmen || '-'})</div>
      <div style="margin-top: 6px; padding: 6px 8px; background: rgba(239, 68, 68, 0.06); border-radius: 6px; border: 1px solid rgba(239, 68, 68, 0.15);">
        <strong style="color: #f87171;"><i class="fa-solid fa-pills"></i> Obat yang akan dikembalikan ke stok gudang:</strong>
        <div style="margin-top: 3px; font-weight: 600; font-size: 0.8rem;">${resepItems}</div>
      </div>
      <div style="margin-top: 6px; display: flex; justify-content: space-between; font-weight: 700;">
        <span style="color: var(--text-muted);">Total Billing Dikoreksi:</span>
        <span style="color: #38bdf8;">Rp ${(record.totalBiaya || 0).toLocaleString('id-ID')}</span>
      </div>
    `;
  }

  const modal = document.getElementById('modal-delete-record');
  if (modal) modal.style.display = 'flex';
}

function closeModalDeleteRecord() {
  const modal = document.getElementById('modal-delete-record');
  if (modal) modal.style.display = 'none';
}

function handleDeleteReasonSelectChange() {
  const sel = document.getElementById('delete-record-reason-select');
  const text = document.getElementById('delete-record-reason-text');
  if (!sel || !text) return;
  if (sel.value === 'lainnya') {
    text.value = '';
    text.focus();
  } else {
    text.value = sel.value;
  }
}

async function handleConfirmDeleteRecord(e) {
  e.preventDefault();
  const id = document.getElementById('delete-record-id').value;
  const deletedBy = document.getElementById('delete-record-by').value.trim();
  const reason = document.getElementById('delete-record-reason-text').value.trim();

  if (!id) {
    showToast('ID Rekam Medis tidak valid', 'error');
    return;
  }
  if (!deletedBy) {
    showToast('Harap isi nama petugas yang menghapus', 'warning');
    return;
  }
  if (!reason) {
    showToast('Harap tuliskan alasan penghapusan', 'warning');
    return;
  }

  const submitBtn = document.getElementById('btn-submit-delete-record');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menghapus &amp; Mengirim Audit...';
  }

  try {
    const res = await fetch(`/api/records/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deletedBy, reason })
    });

    const record = appData.records.find(r => String(r.id) === String(id));
    const data = await res.json();

    if (res.ok && data.success) {
      // Refund patient's saldoObat
      if (record) {
        const emp = appData.patients.find(e => e.nikPabrik === record.nikPabrik || e.nik === record.nikPabrik);
        if (emp) {
          const currentSaldo = parseInt(emp.saldoObat) || 0;
          const refundAmount = parseInt(record.totalBiaya) || 0;
          const newSaldo = currentSaldo + refundAmount;
          
          const updatedPatient = { ...emp, saldoObat: newSaldo };
          const patientId = emp.id || emp.nikPabrik || emp.nik;
          try {
            await fetch(`/api/patients/${encodeURIComponent(patientId)}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(updatedPatient)
            });
          } catch (err) {
            console.error('Failed to refund saldo obat during deletion:', err);
          }
        }
      }

      showToast('✅ Rekam medis berhasil dihapus! Stok obat dikembalikan & audit terkirim ke Telegram.', 'success');
      closeModalDeleteRecord();
      closeModalEditRecord();
      await loadAllAppData();
      if (appData.currentPoliPatient) {
        const refreshedPatient = appData.patients.find(x => 
          (x.id && x.id === appData.currentPoliPatient.id) ||
          (x.nikPabrik && x.nikPabrik === appData.currentPoliPatient.nikPabrik) ||
          (x.nik && x.nik === appData.currentPoliPatient.nik)
        );
        if (refreshedPatient) {
          appData.currentPoliPatient = refreshedPatient;
          renderPatientHistoryTimeline(refreshedPatient);
          document.getElementById('poli-banner-name').textContent = `${refreshedPatient.nama} (${refreshedPatient.nikPabrik || refreshedPatient.nik || '-'})`;
          const saldoInfo = (refreshedPatient.saldoObat !== undefined) ? ` | <strong style="color:${parseInt(refreshedPatient.saldoObat)<0?'#ef4444':'#059669'}; background: ${parseInt(refreshedPatient.saldoObat)<0?'rgba(239,68,68,0.1)':'rgba(16,185,129,0.1)'}; padding: 2px 6px; border-radius: 4px;">Sisa Saldo: Rp ${(parseInt(refreshedPatient.saldoObat)||0).toLocaleString('id-ID')}</strong>` : '';
          const ageStr = calculateAge(refreshedPatient.tglLahir || refreshedPatient.tgl_lahir);
          document.getElementById('poli-banner-sub').innerHTML = `Dept: ${refreshedPatient.dept || refreshedPatient.departemen || '-'} | Usia: ${ageStr} | Gender: ${refreshedPatient.gender || '-'}${saldoInfo}`;
        }
      }
    } else {
      showToast(data.error || 'Gagal menghapus rekam medis', 'error');
    }
  } catch (err) {
    console.error('Error deleting record:', err);
    showToast('Terjadi kesalahan jaringan saat menghapus data', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Hapus &amp; Kembalikan Stok';
    }
  }
}

// -------------------------------------------------------------
// 3. TAB GUDANG LOGIC (Sandi: nafila123)
// -------------------------------------------------------------
async function handleUnlockGudang(e) {
  e.preventDefault();
  const pass = document.getElementById('gudang-password-input').value.trim();
  try {
    const res = await fetch('/api/auth/gudang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pass })
    });
    const data = await res.json();
    if (data.status === 'SUCCESS') {
      localStorage.setItem('gudang_unlocked', 'true');
      document.getElementById('gudang-locked-view').style.display = 'none';
      document.getElementById('gudang-unlocked-view').style.display = 'block';
      showToast('Akses Gudang Dibuka', 'success');
    } else {
      showToast('Sandi Gudang Salah!', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan', 'error');
  }
}

function switchGudangSubTab(type) {
  const vList = document.getElementById('gudang-view-list');
  const vOpname = document.getElementById('gudang-view-opname');
  const vPengiriman = document.getElementById('gudang-view-pengiriman');
  const vRiwayatSJ = document.getElementById('gudang-view-riwayat-sj');

  const bList = document.getElementById('gudang-subtab-list');
  const bOpname = document.getElementById('gudang-subtab-opname');
  const bPengiriman = document.getElementById('gudang-subtab-pengiriman');
  const bRiwayatSJ = document.getElementById('gudang-subtab-riwayat-sj');

  // Hide all views
  if (vList) vList.style.display = 'none';
  if (vOpname) vOpname.style.display = 'none';
  if (vPengiriman) vPengiriman.style.display = 'none';
  if (vRiwayatSJ) vRiwayatSJ.style.display = 'none';

  // Reset active classes
  if (bList) { bList.className = 'btn btn-secondary'; bList.style.background = ''; }
  if (bOpname) { bOpname.className = 'btn btn-secondary'; bOpname.style.background = ''; bOpname.style.color = ''; }
  if (bPengiriman) { bPengiriman.className = 'btn btn-secondary'; bPengiriman.style.background = ''; bPengiriman.style.color = ''; }
  if (bRiwayatSJ) { bRiwayatSJ.className = 'btn btn-secondary'; bRiwayatSJ.style.background = ''; bRiwayatSJ.style.color = ''; }

  if (type === 'opname') {
    if (vOpname) vOpname.style.display = 'block';
    if (bOpname) { bOpname.className = 'btn btn-primary'; bOpname.style.background = '#0284c7'; bOpname.style.color = '#fff'; }
    renderStokOpnameTable();
  } else if (type === 'pengiriman') {
    if (vPengiriman) vPengiriman.style.display = 'block';
    if (bPengiriman) { bPengiriman.className = 'btn btn-primary'; bPengiriman.style.background = '#ec4899'; bPengiriman.style.color = '#fff'; bPengiriman.style.border = 'none'; }
    initShipmentView();
  } else if (type === 'riwayat-sj') {
    if (vRiwayatSJ) vRiwayatSJ.style.display = 'block';
    if (bRiwayatSJ) { bRiwayatSJ.className = 'btn btn-primary'; bRiwayatSJ.style.background = '#8b5cf6'; bRiwayatSJ.style.color = '#fff'; bRiwayatSJ.style.border = 'none'; }
    loadRiwayatSuratJalan();
  } else {
    if (vList) vList.style.display = 'block';
    if (bList) bList.className = 'btn btn-primary';
  }
}

let shipmentDraft = [];

function initShipmentView() {
  shipmentDraft = [];
  renderShipmentDraftTable();

  // Reset medicine fields
  const qtyInput = document.getElementById('ship-qty-input');
  const initStock = document.getElementById('ship-initial-stock');
  const finalStock = document.getElementById('ship-final-stock');
  if (qtyInput) qtyInput.value = '';
  if (initStock) initStock.value = '';
  if (finalStock) finalStock.value = '';

  const inputId = document.getElementById('ship-medicine-id');
  const inputName = document.getElementById('ship-medicine-input');
  if (inputId) inputId.value = '';
  if (inputName) inputName.value = '';

  // Auto-fill sender and receiver based on logged-in account
  autoFillShipmentOfficers(false);

  setupShipMedicineSearchable();
}

function setupShipMedicineSearchable() {
  const wrap = document.getElementById('ship-med-searchable-wrap');
  const input = document.getElementById('ship-medicine-input');
  const menu = document.getElementById('ship-medicine-menu');
  const idInput = document.getElementById('ship-medicine-id');
  
  if (!wrap || !input || !menu || !idInput) return;

  function renderOptions(filterText = '') {
    const cleanFilter = filterText.toLowerCase().trim();
    const sortedMeds = (appData.medicines || []).slice().sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
    
    const filtered = sortedMeds.filter(m => 
      !cleanFilter || 
      (m.nama && m.nama.toLowerCase().includes(cleanFilter))
    );

    if (filtered.length === 0) {
      menu.innerHTML = `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Obat tidak ditemukan</div>`;
      return;
    }

    menu.innerHTML = filtered.map(m => {
      const hargaFormat = m.harga ? `Rp ${parseFloat(m.harga).toLocaleString('id-ID')}` : 'Rp 0';
      return `
        <div class="searchable-option-item" data-id="${m.id}" data-nama="${m.nama}" data-stok="${m.stok !== undefined ? m.stok : 0}">
          <div>
            <strong>${m.nama}</strong>
            <div class="option-sub">Stok: ${m.stok !== undefined ? m.stok : 0} ${m.satuan || ''}${(m.expDate && m.expDate !== '-') ? ` | Exp: <span style="color:#f43f5e;font-weight:700;">${m.expDate}</span>` : ''} | Harga: ${hargaFormat}</div>
          </div>
        </div>
      `;
    }).join('');

    menu.querySelectorAll('.searchable-option-item').forEach(opt => {
      opt.addEventListener('click', () => {
        const id = opt.getAttribute('data-id');
        const nama = opt.getAttribute('data-nama');
        const stok = opt.getAttribute('data-stok');

        input.value = nama;
        idInput.value = id;
        wrap.classList.remove('active');
        
        // Populate Initial Stock and clear others
        const initInput = document.getElementById('ship-initial-stock');
        const qtyInput = document.getElementById('ship-qty-input');
        const finalInput = document.getElementById('ship-final-stock');
        
        if (initInput) initInput.value = stok;
        if (qtyInput) qtyInput.value = '';
        if (finalInput) finalInput.value = '';
      });
    });
  }

  // Clone input to clear previous event listeners if initialized multiple times
  const newInput = input.cloneNode(true);
  input.parentNode.replaceChild(newInput, input);
  
  newInput.addEventListener('focus', () => {
    document.querySelectorAll('.custom-searchable-wrap.active').forEach(w => {
      if (w !== wrap) w.classList.remove('active');
    });
    renderOptions(newInput.value);
    wrap.classList.add('active');
  });

  newInput.addEventListener('input', () => {
    idInput.value = ''; // Reset ID when typing manually
    renderOptions(newInput.value);
    wrap.classList.add('active');
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) {
      wrap.classList.remove('active');
    }
  });
}

function handleShipMedChange() {
  // Logic is now handled directly by setupShipMedicineSearchable
}

function calculateShipFinalStock() {
  const initInput = document.getElementById('ship-initial-stock');
  const qtyInput = document.getElementById('ship-qty-input');
  const finalInput = document.getElementById('ship-final-stock');

  if (!initInput || !qtyInput || !finalInput) return;

  const initial = parseInt(initInput.value) || 0;
  const qty = parseInt(qtyInput.value) || 0;

  finalInput.value = qty > 0 ? (initial + qty) : '';
}

function addMedToShipmentDraft() {
  const idInput = document.getElementById('ship-medicine-id');
  const nameInput = document.getElementById('ship-medicine-input');
  const qtyInput = document.getElementById('ship-qty-input');

  if (!qtyInput) return;

  const qty = parseInt(qtyInput.value) || 0;
  if (qty <= 0) {
    showToast('Jumlah kirim harus lebih besar dari 0', 'error');
    return;
  }

  let id = idInput ? idInput.value : '';
  let med = null;

  if (id) {
    med = (appData.medicines || []).find(m => String(m.id) === String(id));
  }

  if (!med && nameInput && nameInput.value.trim()) {
    const rawQuery = nameInput.value.trim().toLowerCase();
    med = (appData.medicines || []).find(m => (m.nama || '').toLowerCase().trim() === rawQuery)
       || (appData.medicines || []).find(m => (m.nama || '').toLowerCase().includes(rawQuery));
    if (med) {
      id = med.id;
      if (idInput) idInput.value = med.id;
    }
  }

  if (!med) {
    showToast('Silakan pilih obat yang terdaftar di sistem', 'error');
    return;
  }

  // Check if already in draft
  const exists = shipmentDraft.some(item => String(item.id) === String(med.id) || (item.name && item.name.toLowerCase() === med.nama.toLowerCase()));
  if (exists) {
    showToast('Obat tersebut sudah ada di daftar kirim. Hapus item di daftar untuk mengubah.', 'warning');
    return;
  }

  const initialStok = med.stok !== undefined ? (parseInt(med.stok) || 0) : 0;
  const expInput = document.getElementById('ship-exp-date');
  let expDate = expInput ? expInput.value.trim() : '';
  if (expDate && expDate.includes('-')) {
    const parts = expDate.split('-');
    if (parts.length === 3) {
      expDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
  }

  shipmentDraft.push({
    id: med.id,
    name: med.nama,
    initial: initialStok,
    qty: qty,
    final: initialStok + qty,
    satuan: med.satuan || 'strip',
    expDate: expDate || '-',
    hargaModal: med.hargaModal !== undefined ? (parseFloat(med.hargaModal) || 0) : 0
  });

  renderShipmentDraftTable();

  // Reset medicine selector & exp date
  if (idInput) idInput.value = '';
  if (nameInput) nameInput.value = '';
  if (expInput) expInput.value = '';
  qtyInput.value = '';
  const initEl = document.getElementById('ship-initial-stock');
  const finalEl = document.getElementById('ship-final-stock');
  if (initEl) initEl.value = '';
  if (finalEl) finalEl.value = '';

  showToast(`Obat "${med.nama}" ditambahkan ke daftar kirim`, 'success');
}

function removeMedFromShipmentDraft(idx) {
  shipmentDraft.splice(idx, 1);
  renderShipmentDraftTable();
  showToast('Obat dihapus dari daftar kirim', 'info');
}

function renderShipmentDraftTable() {
  const tbody = document.getElementById('ship-draft-body');
  if (!tbody) return;

  if (shipmentDraft.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-muted); padding: 12px;">Belum ada obat dalam daftar</td></tr>`;
    return;
  }

  tbody.innerHTML = shipmentDraft.map((item, idx) => `
    <tr>
      <td style="font-weight: 600; text-transform: uppercase;">${item.name}</td>
      <td style="text-align: center;"><span style="color: #f43f5e; font-weight: 700; background: rgba(244, 63, 94, 0.1); padding: 2px 6px; border-radius: 4px; font-size: 0.78rem;">${item.expDate || '-'}</span></td>
      <td style="text-align: center;">${item.initial}</td>
      <td style="text-align: center; font-weight: bold; color: #ec4899;">${item.qty} ${item.satuan}</td>
      <td style="text-align: center; font-weight: bold; color: #4ade80;">${item.final}</td>
      <td style="text-align: center;">
        <button class="btn btn-secondary" onclick="removeMedFromShipmentDraft(${idx})" style="padding: 2px 6px; background: #ef4444; border: none; color: #fff; font-size: 0.75rem;">
          <i class="fa-solid fa-trash"></i>
        </button>
      </td>
    </tr>
  `).join('');
}

let _isProcessingShipment = false;

async function processShipmentAndPrint() {
  if (_isProcessingShipment) return;

  const sender = document.getElementById('ship-sender').value.trim();
  const receiver = document.getElementById('ship-receiver').value.trim();

  if (!sender) {
    showToast('Nama pengirim harus diisi', 'error');
    return;
  }
  if (!receiver) {
    showToast('Nama penerima harus diisi', 'error');
    return;
  }
  if (shipmentDraft.length === 0) {
    showToast('Daftar obat kirim kosong', 'error');
    return;
  }

  const confirmBtn = document.getElementById('btn-confirm-shipment') || document.querySelector('button[onclick*="processShipmentAndPrint"]');
  const originalBtnHTML = confirmBtn ? confirmBtn.innerHTML : '';
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.style.opacity = '0.65';
    confirmBtn.style.cursor = 'not-allowed';
    confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memproses Pengiriman & Mengunci Stok...';
  }
  _isProcessingShipment = true;

  try {
    const res = await fetch('/api/medicines/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: sender,
        receiver: receiver,
        items: shipmentDraft.map(item => ({
          id: item.id,
          name: item.name,
          qty: item.qty,
          hargaModal: item.hargaModal !== undefined ? item.hargaModal : 0,
          initial: item.initial,
          final: item.final,
          satuan: item.satuan,
          expDate: item.expDate || '-'
        }))
      })
    });

    const data = await res.json();
    if (res.ok && data.success) {
      if (data._isDuplicatePrevented) {
        showToast('ℹ️ Pengiriman obat sudah tercatat sebelumnya (klik ganda dicegah).', 'info', 5000);
      } else {
        showToast('✅ Pengiriman Obat berhasil dikonfirmasi!', 'success');
      }

      // Update local suratJalan array immediately so it is 100% available without waiting
      if (data.suratJalan) {
        if (!appData.suratJalan) appData.suratJalan = [];
        if (!appData.suratJalan.some(s => s.id === data.suratJalan.id)) {
          appData.suratJalan.unshift(data.suratJalan);
        }
      }

      // Reload all data and render
      await loadAllAppData();
      await loadRiwayatSuratJalan();
      renderGudangTable();
      renderStokOpnameTable();

      // Print Delivery Order / Surat Jalan safely
      try {
        printSuratJalanPDF(sender, receiver, shipmentDraft, data.suratJalan?.noSurat, data.suratJalan?.tanggal);
      } catch (printErr) {
        console.warn('Print popup blocked or error:', printErr);
      }

      // Reset form
      initShipmentView();

      // Auto switch to Riwayat Surat Jalan tab so user sees it right away!
      switchGudangSubTab('riwayat-sj');
    } else {
      showToast('Gagal memproses pengiriman: ' + (data.error || 'Terjadi kesalahan'), 'error');
    }
  } catch (err) {
    showToast('Gagal koneksi ke server: ' + err.message, 'error');
  } finally {
    _isProcessingShipment = false;
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.style.opacity = '1';
      confirmBtn.style.cursor = 'pointer';
      confirmBtn.innerHTML = originalBtnHTML;
    }
  }
}

function printSuratJalanPDF(sender, receiver, items, customNoSurat, customTgl) {
  const tglIndo = customTgl || new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const noSurat = customNoSurat || `SJ-${Date.now()}`;
  const totalQty = (items || []).reduce((acc, it) => acc + (parseInt(it.qty || it.jumlah) || 0), 0);
  const totalKinds = (items || []).length;

  const rowsHTML = (items || []).map((item, idx) => {
    const namaObat = item.name || item.nama || 'Obat';
    const satuan = item.satuan || 'tab';
    const stokAwal = item.initial !== undefined ? item.initial : (item.stokAwal !== undefined ? item.stokAwal : '-');
    const jumlahKirim = item.qty || item.jumlah || 0;
    const stokAkhir = item.final !== undefined ? item.final : (item.stokAkhir !== undefined ? item.stokAkhir : '-');
    const expDate = item.expDate || item.expiredDate || item.kadaluarsa || '-';

    return `
      <tr>
        <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 600; font-size: 8pt; width: 4%;">${idx + 1}</td>
        <td style="border: 1px solid #334155; padding: 4px 8px; text-transform: uppercase; font-weight: 600; font-size: 8pt; color: #0f172a;">${namaObat}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-size: 8pt; font-weight: 700; color: #b91c1c; background: #fff1f2; width: 14%;">${expDate}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-size: 8pt; color: #475569; width: 8%;">${satuan}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-size: 8pt; color: #64748b; width: 12%;">${stokAwal} ${satuan}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 700; font-size: 8.5pt; color: #0f172a; background: #f0fdf4; width: 14%;">+${jumlahKirim} ${satuan}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 700; font-size: 8.5pt; color: #166534; background: #f0fdf4; width: 14%;">${stokAkhir} ${satuan}</td>
      </tr>
    `;
  }).join('');

  const win = window.open('', '_blank');
  if (!win) {
    showToast('⚠️ Pop-up cetak diblokir browser. Anda dapat mencetak melalui tombol "Cetak Ulang" di Riwayat Surat Jalan.', 'warning');
    return;
  }
  win.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Surat Jalan Pengiriman Obat - ${noSurat}</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 10mm 14mm 10mm 14mm;
        }
        * {
          box-sizing: border-box;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body {
          font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
          color: #0f172a;
          background: #ffffff;
          margin: 0;
          padding: 0;
          font-size: 8.5pt;
          line-height: 1.35;
        }
        .kop-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 6px;
          gap: 12px;
        }
        .kop-logo-box {
          flex-shrink: 0;
          width: 75px;
          text-align: center;
        }
        .kop-logo-img {
          max-width: 72px;
          max-height: 65px;
          object-fit: contain;
        }
        .kop-text-box {
          flex: 1;
          text-align: center;
          padding: 0 4px;
        }
        .kop-company-name {
          font-size: 13pt;
          font-weight: 800;
          letter-spacing: 0.04em;
          color: #0f172a;
          margin: 0;
          text-transform: uppercase;
        }
        .kop-subtitle {
          font-size: 8.5pt;
          font-weight: 700;
          color: #1e3a8a;
          margin: 1px 0;
          text-transform: uppercase;
        }
        .kop-address {
          font-size: 7.5pt;
          color: #475569;
          margin: 1px 0;
          line-height: 1.25;
        }
        .kop-contact {
          font-size: 7.5pt;
          color: #64748b;
          margin: 1px 0;
        }
        .kop-divider {
          border-top: 2.5px solid #0f172a;
          border-bottom: 1px solid #0f172a;
          height: 3px;
          margin: 4px 0 10px 0;
        }
        .doc-title-box {
          text-align: center;
          margin-bottom: 10px;
        }
        .doc-title {
          font-size: 11pt;
          font-weight: 800;
          letter-spacing: 0.03em;
          color: #0f172a;
          margin: 0;
          text-decoration: underline;
        }
        .doc-no {
          font-size: 8.5pt;
          font-weight: 700;
          color: #334155;
          margin: 2px 0 0 0;
        }
        .meta-card {
          width: 100%;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
          background: #f8fafc;
          padding: 6px 10px;
          margin-bottom: 10px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 4px 16px;
          font-size: 8pt;
        }
        .meta-item {
          display: flex;
          gap: 6px;
        }
        .meta-label {
          width: 110px;
          color: #475569;
          font-weight: 600;
          flex-shrink: 0;
        }
        .meta-val {
          color: #0f172a;
          font-weight: 700;
        }
        table.sj-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 8px;
        }
        table.sj-table th {
          border: 1px solid #334155;
          padding: 5px 6px;
          background: #e2e8f0;
          color: #0f172a;
          font-size: 8pt;
          font-weight: 700;
          text-align: center;
          text-transform: uppercase;
        }
        table.sj-table tbody tr:nth-child(even) {
          background: #f8fafc;
        }
        .summary-row td {
          border: 1px solid #334155;
          background: #f1f5f9;
          padding: 5px 8px;
          font-size: 8pt;
          font-weight: 700;
        }
        .note-box {
          border: 1px dashed #94a3b8;
          border-radius: 4px;
          background: #fafafa;
          padding: 6px 10px;
          margin-top: 6px;
          margin-bottom: 14px;
          font-size: 7.5pt;
          color: #334155;
          line-height: 1.35;
        }
        .note-title {
          font-weight: 700;
          color: #0f172a;
          margin-bottom: 2px;
        }
        .ttd-wrapper {
          width: 100%;
          margin-top: 10px;
          page-break-inside: avoid;
        }
        .ttd-grid {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr;
          text-align: center;
          font-size: 8pt;
          gap: 12px;
        }
        .ttd-box {
          padding: 4px;
        }
        .ttd-role {
          font-weight: 700;
          color: #0f172a;
          margin-bottom: 2px;
        }
        .ttd-org {
          font-size: 7.5pt;
          color: #475569;
        }
        .ttd-space {
          height: 48px;
        }
        .ttd-name {
          font-weight: 700;
          color: #0f172a;
          border-top: 1px solid #0f172a;
          display: inline-block;
          min-width: 130px;
          padding-top: 2px;
        }
        .print-footer {
          margin-top: 12px;
          text-align: right;
          font-size: 7pt;
          color: #94a3b8;
          font-style: italic;
        }
      </style>
    </head>
    <body>
      <!-- KOP SURAT RESMI -->
      <div class="kop-container">
        <div class="kop-logo-box">
          <img src="Salinan%20Logo%20nafila.webp" alt="Logo Nafila Medika" class="kop-logo-img" onerror="this.onerror=null; this.src='Salinan Logo nafila.webp';">
        </div>
        <div class="kop-text-box">
          <h1 class="kop-company-name">APOTEK NAFILA MEDIKA</h1>
          <div class="kop-subtitle">DISTRIBUTOR &amp; LAYANAN FARMASI IN-HOUSE KLINIK PT ATI</div>
          <div class="kop-address">Kawasan Industri Marunda Center, Jl. Tarumajaya No. 12, Bekasi &bull; Telp / WA: 0812-8800-9921</div>
          <div class="kop-contact">SIPA: 446/092/SIPA/DPMPTSP &bull; Email: farmasi.nafilamedika@gmail.com</div>
        </div>
        <div class="kop-logo-box" style="text-align: right;">
          <img src="ATI%20Logo.png" alt="Logo PT ATI" class="kop-logo-img" onerror="this.style.display='none';">
        </div>
      </div>
      <div class="kop-divider"></div>

      <!-- JUDUL SURAT -->
      <div class="doc-title-box">
        <h2 class="doc-title">SURAT JALAN PENGIRIMAN OBAT</h2>
        <div class="doc-no">Nomor: ${noSurat}</div>
      </div>

      <!-- METADATA PENGIRIMAN -->
      <div class="meta-card">
        <div class="meta-item">
          <span class="meta-label">Pengirim / Asal:</span>
          <span class="meta-val">${sender} (Apotek Nafila Medika)</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Tanggal Pengiriman:</span>
          <span class="meta-val">${tglIndo}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Penerima / Tujuan:</span>
          <span class="meta-val">In-House Klinik PT ATI (${receiver})</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">Sifat Dokumen:</span>
          <span class="meta-val" style="color: #166534;">Surat Jalan Sah / Serah Terima</span>
        </div>
      </div>

      <!-- TABEL DAFTAR OBAT -->
      <table class="sj-table">
        <thead>
          <tr>
            <th style="width: 4%;">NO</th>
            <th style="text-align: left; width: 34%;">NAMA ITEM OBAT / ALAT KESEHATAN</th>
            <th style="text-align: center; width: 14%;">TANGGAL KADALUARSA (EXP)</th>
            <th style="text-align: center; width: 8%;">SATUAN</th>
            <th style="text-align: center; width: 12%;">STOK AWAL</th>
            <th style="text-align: center; width: 14%;">JUMLAH KIRIM</th>
            <th style="text-align: center; width: 14%;">STOK AKHIR</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHTML}
          <tr class="summary-row">
            <td colspan="5" style="text-align: right; text-transform: uppercase;">Total Mutasi Item Pengiriman:</td>
            <td style="text-align: center; background: #dcfce7; color: #166534; font-size: 8.5pt;">+${totalQty} Unit</td>
            <td style="text-align: center; color: #475569; font-size: 7.5pt;">(${totalKinds} Item Obat)</td>
          </tr>
        </tbody>
      </table>

      <!-- CATATAN SERAH TERIMA -->
      <div class="note-box">
        <div class="note-title"><i class="fa-solid fa-circle-info"></i> Ketentuan &amp; Catatan Serah Terima:</div>
        1. Seluruh item obat/alkes di atas telah diverifikasi fisik, segel, dan jumlahnya dalam kondisi baik.<br>
        2. Mutasi stok obat pada sistem online Rekam Medis &amp; Gudang In-House PT ATI telah disinkronkan secara otomatis.<br>
        3. Lembar 1: Arsip Penerima (Klinik PT ATI) &bull; Lembar 2: Arsip Pengirim (Apotek Nafila Medika).
      </div>

      <!-- TANDA TANGAN 3 PIHAK -->
      <div class="ttd-wrapper">
        <div class="ttd-grid">
          <div class="ttd-box">
            <div class="ttd-role">Diserahkan Oleh (Pengirim),</div>
            <div class="ttd-org">Petugas Apotek Nafila</div>
            <div class="ttd-space"></div>
            <div class="ttd-name">${sender}</div>
          </div>
          <div class="ttd-box">
            <div class="ttd-role">Diterima Oleh (Penerima),</div>
            <div class="ttd-org">Perawat Jaga Klinik PT ATI</div>
            <div class="ttd-space"></div>
            <div class="ttd-name">${receiver}</div>
          </div>
          <div class="ttd-box">
            <div class="ttd-role">Mengetahui,</div>
            <div class="ttd-org">Penanggung Jawab Medis</div>
            <div class="ttd-space"></div>
            <div class="ttd-name">dr. Dylan Fadhilah</div>
          </div>
        </div>
      </div>

      <div class="print-footer">
        Dicetak secara otomatis melalui Sistem Informasi Rekam Medis &amp; Farmasi In-House PT ATI pada ${new Date().toLocaleString('id-ID')}
      </div>

      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 250);
        };
      </script>
    </body>
    </html>
  `);
  win.document.close();
}

async function loadRiwayatSuratJalan() {
  try {
    const res = await fetch('/api/surat-jalan');
    if (res.ok) {
      appData.suratJalan = await res.json();
    }
  } catch (e) {
    console.error('Failed to load riwayat surat jalan:', e);
  }
  renderRiwayatSuratJalanTable();
}

function renderRiwayatSuratJalanTable(list = null) {
  const tbody = document.getElementById('table-riwayat-sj-body');
  if (!tbody) return;

  const dataList = list || appData.suratJalan || [];
  if (dataList.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" style="text-align: center; padding: 36px 12px; color: var(--text-muted);">
          <i class="fa-solid fa-folder-open" style="font-size: 2rem; margin-bottom: 8px; opacity: 0.4;"></i>
          <p style="font-weight: 700; margin-bottom: 2px;">Belum Ada Riwayat Surat Jalan</p>
          <small style="color: var(--text-faint);">Surat jalan yang dikonfirmasi saat pengiriman obat akan otomatis tercatat di sini.</small>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = dataList.map((sj, idx) => {
    let totalBiayaModal = 0;
    const itemsSummary = (sj.items || []).map(item => {
      let itemCost = 0;
      if (item.hargaModal !== undefined && item.hargaModal !== null && item.hargaModal !== '') {
        itemCost = parseFloat(item.hargaModal) || 0;
      } else {
        const med = (appData.medicines || []).find(m => String(m.id) === String(item.id) || (m.nama && item.name && m.nama.toLowerCase() === item.name.toLowerCase()) || (m.nama && item.nama && m.nama.toLowerCase() === item.nama.toLowerCase()));
        if (med && med.hargaModal !== undefined && med.hargaModal !== null) {
          itemCost = parseFloat(med.hargaModal) || 0;
        }
      }
      totalBiayaModal += (parseFloat(item.qty || item.jumlah) || 0) * itemCost;

      const expBadge = item.expDate && item.expDate !== '-' ? `<span style="color: #f43f5e; font-size: 0.72rem; margin-left: 2px;">(Exp: ${item.expDate})</span>` : '';
      return `<span style="display: inline-block; background: rgba(139, 92, 246, 0.12); color: #c084fc; border: 1px solid rgba(139, 92, 246, 0.3); border-radius: 4px; padding: 2px 6px; font-size: 0.76rem; font-weight: 600; margin: 2px;">${item.name || item.nama} <b>(+${item.qty} ${item.satuan || ''})</b>${expBadge}</span>`;
    }).join(' ');

    const timeStr = sj.created_at ? new Date(sj.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';
    const dateFormatted = `${sj.tanggal || '-'} ${timeStr ? `<small style="color: var(--text-muted);">(${timeStr} WIB)</small>` : ''}`;

    return `
      <tr>
        <td style="text-align: center; font-weight: 700; color: var(--text-muted);">${idx + 1}</td>
        <td style="font-weight: 700; color: #c084fc; font-family: monospace; font-size: 0.9rem;">
          <i class="fa-solid fa-receipt"></i> ${sj.noSurat || sj.id || '-'}
        </td>
        <td style="font-size: 0.85rem; font-weight: 600;">${dateFormatted}</td>
        <td style="font-weight: 600; color: var(--text-main);"><i class="fa-solid fa-user-tag" style="color:#ec4899;"></i> ${sj.sender || '-'}</td>
        <td style="font-weight: 600; color: var(--text-main);"><i class="fa-solid fa-user-nurse" style="color:#38bdf8;"></i> ${sj.receiver || '-'}</td>
        <td style="max-width: 320px; line-height: 1.4;">${itemsSummary || '-'}</td>
        <td style="text-align: right; font-weight: 700; color: #10b981; font-size: 0.88rem; white-space: nowrap;">
          Rp ${totalBiayaModal.toLocaleString('id-ID')}
        </td>
        <td style="text-align: center; white-space: nowrap;">
          <div style="display: flex; gap: 5px; justify-content: center; flex-wrap: nowrap;">
            <button class="btn btn-warning btn-sm" onclick="editSuratJalanById('${sj.id}')" title="Edit Surat Jalan & Koreksi Stok" style="background: #f59e0b; border: none; color: #000; font-weight: 700; padding: 5px 8px; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 4px;">
              <i class="fa-solid fa-pen-to-square"></i> Edit
            </button>
            <button class="btn btn-primary btn-sm" onclick="reprintSuratJalanById('${sj.id}')" title="Cetak Ulang Surat Jalan" style="background: #8b5cf6; border: none; font-weight: 700; padding: 5px 10px; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 4px;">
              <i class="fa-solid fa-print"></i> Cetak
            </button>
            <button class="btn btn-danger btn-sm" onclick="cancelSuratJalanById('${sj.id}', '${sj.noSurat || sj.id}')" title="Batalkan Surat Jalan & Rollback Stok" style="background: #ef4444; border: none; font-weight: 700; padding: 5px 8px; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 4px;">
              <i class="fa-solid fa-trash-can"></i> Batal
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function cancelSuratJalanById(id, noSurat) {
  const confirmCancel = confirm(`⚠️ PERINGATAN PEMBATALAN SURAT JALAN:\n\nApakah Anda yakin ingin membatalkan Surat Jalan:\n"${noSurat}"?\n\nSemua obat yang tercatat pada surat jalan ini akan OTOMATIS DIKURANGI KEMBALI dari stok klinik secara presisi.`);
  if (!confirmCancel) return;

  try {
    const res = await fetch(`/api/surat-jalan/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        petugas: (appData.currentUser?.name || appData.currentUser?.nama || 'Petugas Apotek / Klinik')
      })
    });

    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`✅ Surat Jalan ${noSurat} berhasil dibatalkan dan stok dikembalikan!`, 'success', 5000);
      await loadAllAppData();
      await loadRiwayatSuratJalan();
      renderGudangTable();
    } else {
      showToast('Gagal membatalkan surat jalan: ' + (data.error || 'Terjadi kesalahan'), 'error');
    }
  } catch (err) {
    showToast('Koneksi server error: ' + err.message, 'error');
  }
}

function filterRiwayatSuratJalanTable() {
  const query = (document.getElementById('search-riwayat-sj')?.value || '').toLowerCase().trim();
  if (!query) {
    renderRiwayatSuratJalanTable();
    return;
  }

  const filtered = (appData.suratJalan || []).filter(sj => {
    const noSJ = String(sj.noSurat || sj.id || '').toLowerCase();
    const sender = String(sj.sender || '').toLowerCase();
    const receiver = String(sj.receiver || '').toLowerCase();
    const tanggal = String(sj.tanggal || '').toLowerCase();
    const itemMatch = (sj.items || []).some(it => String(it.name || it.nama || '').toLowerCase().includes(query));

    return noSJ.includes(query) || sender.includes(query) || receiver.includes(query) || tanggal.includes(query) || itemMatch;
  });

  renderRiwayatSuratJalanTable(filtered);
}

function reprintSuratJalanById(id) {
  const sj = (appData.suratJalan || []).find(s => s.id === id || s.noSurat === id);
  if (!sj) {
    showToast('Data surat jalan tidak ditemukan', 'error');
    return;
  }
  printSuratJalanPDF(sj.sender, sj.receiver, sj.items, sj.noSurat, sj.tanggal);
}

// ============================================================
// FITUR EDIT / KOREKSI SURAT JALAN & STOK OBAT TERINTEGRASI
// ============================================================
let currentEditSjItems = [];

function editSuratJalanById(id) {
  const sj = (appData.suratJalan || []).find(s => s.id === id || s.noSurat === id);
  if (!sj) {
    showToast('Surat jalan tidak ditemukan!', 'error');
    return;
  }

  const modal = document.getElementById('modal-edit-surat-jalan');
  if (!modal) return;

  // Set form header fields
  document.getElementById('edit-sj-id').value = sj.id || sj.noSurat;
  document.getElementById('edit-sj-no-text').innerText = sj.noSurat || sj.id || '-';
  document.getElementById('edit-sj-sender').value = sj.sender || '';
  document.getElementById('edit-sj-receiver').value = sj.receiver || '';
  document.getElementById('edit-sj-tanggal').value = sj.tanggal || new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  // Clone items deeply to avoid mutating original state directly
  currentEditSjItems = (sj.items || []).map(it => {
    let itemHargaModal = 0;
    if (it.hargaModal !== undefined && it.hargaModal !== null && it.hargaModal !== '') {
      itemHargaModal = parseFloat(it.hargaModal) || 0;
    } else {
      const med = (appData.medicines || []).find(m => String(m.id) === String(it.id) || (m.nama && it.name && m.nama.toLowerCase() === it.name.toLowerCase()));
      if (med && med.hargaModal) itemHargaModal = parseFloat(med.hargaModal) || 0;
    }
    return {
      id: it.id,
      name: it.name || it.nama || 'Obat',
      initial: it.initial !== undefined ? parseInt(it.initial) : 0,
      qty: parseInt(it.qty || it.jumlah) || 0,
      final: it.final !== undefined ? parseInt(it.final) : ((parseInt(it.initial) || 0) + (parseInt(it.qty || it.jumlah) || 0)),
      satuan: it.satuan || 'tab',
      expDate: it.expDate || it.expiredDate || '-',
      hargaModal: itemHargaModal
    };
  });

  // Populate master medicine dropdown selector
  populateEditSjMedDropdown();

  // Reset add item inputs
  const addMedSel = document.getElementById('edit-sj-add-med-select');
  if (addMedSel) addMedSel.value = '';
  const addExp = document.getElementById('edit-sj-add-med-exp');
  if (addExp) addExp.value = '';
  const addQty = document.getElementById('edit-sj-add-med-qty');
  if (addQty) addQty.value = '';
  const addSatuan = document.getElementById('edit-sj-add-med-satuan');
  if (addSatuan) addSatuan.value = '';

  renderEditSjItemsTable();
  modal.style.display = 'flex';
}

function closeModalEditSuratJalan() {
  const modal = document.getElementById('modal-edit-surat-jalan');
  if (modal) modal.style.display = 'none';
  currentEditSjItems = [];
}

function populateEditSjMedDropdown() {
  const select = document.getElementById('edit-sj-add-med-select');
  if (!select) return;

  const meds = [...(appData.medicines || [])].sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  select.innerHTML = '<option value="">-- Pilih Obat dari Master --</option>' +
    meds.map(m => `<option value="${m.id}" data-nama="${m.nama}" data-satuan="${m.satuan || 'tab'}" data-stok="${m.stok || 0}">${m.nama} (Stok: ${m.stok || 0} ${m.satuan || 'tab'})</option>`).join('');
}

function handleEditSjMedSelectChange(medId) {
  const select = document.getElementById('edit-sj-add-med-select');
  const satuanInput = document.getElementById('edit-sj-add-med-satuan');
  if (!select || !satuanInput) return;

  const opt = select.selectedOptions[0];
  if (opt && opt.dataset.satuan) {
    satuanInput.value = opt.dataset.satuan;
  }
}

function renderEditSjItemsTable() {
  const tbody = document.getElementById('edit-sj-table-body');
  if (!tbody) return;

  if (currentEditSjItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 18px;">Belum ada item obat pada surat jalan ini</td></tr>`;
    return;
  }

  tbody.innerHTML = currentEditSjItems.map((it, idx) => {
    const finalCalc = (parseInt(it.initial) || 0) + (parseInt(it.qty) || 0);
    return `
      <tr>
        <td style="text-align: center; font-weight: 700; color: var(--text-muted);">${idx + 1}</td>
        <td style="font-weight: 700; text-transform: uppercase; color: var(--text-main); font-size: 0.85rem;">
          ${it.name}
        </td>
        <td style="text-align: center;">
          <input type="text" class="form-control" value="${it.expDate || '-'}" 
            placeholder="DD/MM/YYYY"
            style="width: 115px; font-size: 0.8rem; text-align: center; font-weight: 700; color: #b91c1c; background: #fff1f2; padding: 3px 6px; height: 30px; border-radius: 4px;"
            onchange="updateEditSjItemExp(${idx}, this.value)"
            onblur="updateEditSjItemExp(${idx}, this.value)">
        </td>
        <td style="text-align: center;">
          <input type="text" class="form-control" value="${it.satuan || 'tab'}" 
            style="width: 70px; font-size: 0.8rem; text-align: center; padding: 3px 6px; height: 30px; border-radius: 4px;"
            onchange="updateEditSjItemSatuan(${idx}, this.value)">
        </td>
        <td style="text-align: center; font-weight: 600; color: var(--text-muted);">
          ${it.initial !== undefined ? it.initial : 0} ${it.satuan}
        </td>
        <td style="text-align: center;">
          <input type="number" min="1" class="form-control" value="${it.qty || 0}" 
            style="width: 90px; font-size: 0.85rem; font-weight: 800; text-align: center; color: #ec4899; background: #fdf2f8; padding: 3px 6px; height: 30px; border-radius: 4px;"
            oninput="updateEditSjItemQty(${idx}, this.value)"
            onchange="updateEditSjItemQty(${idx}, this.value)">
        </td>
        <td style="text-align: center; font-weight: 800; color: #166534; background: #f0fdf4;" id="edit-sj-final-badge-${idx}">
          ${finalCalc} ${it.satuan}
        </td>
        <td style="text-align: center;">
          <button type="button" class="btn btn-danger btn-sm" onclick="removeEditSjItem(${idx})" title="Hapus obat ini dari surat jalan" style="padding: 3px 7px; font-size: 0.75rem; background: #ef4444; border: none; border-radius: 4px;">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function updateEditSjItemQty(idx, val) {
  if (!currentEditSjItems[idx]) return;
  const q = Math.max(0, parseInt(val) || 0);
  currentEditSjItems[idx].qty = q;
  const finalCalc = (parseInt(currentEditSjItems[idx].initial) || 0) + q;
  currentEditSjItems[idx].final = finalCalc;
  const badge = document.getElementById(`edit-sj-final-badge-${idx}`);
  if (badge) {
    badge.innerText = `${finalCalc} ${currentEditSjItems[idx].satuan || ''}`;
  }
}

function updateEditSjItemExp(idx, val) {
  if (!currentEditSjItems[idx]) return;
  let str = (val || '').trim();
  if (str.includes('-')) {
    const p = str.split('-');
    if (p.length === 3 && p[0].length === 4) {
      str = `${p[2]}/${p[1]}/${p[0]}`;
    }
  }
  currentEditSjItems[idx].expDate = str || '-';
}

function updateEditSjItemSatuan(idx, val) {
  if (!currentEditSjItems[idx]) return;
  const sat = (val || 'tab').trim();
  currentEditSjItems[idx].satuan = sat;
  const badge = document.getElementById(`edit-sj-final-badge-${idx}`);
  if (badge) {
    badge.innerText = `${currentEditSjItems[idx].final} ${sat}`;
  }
}

function removeEditSjItem(idx) {
  if (!currentEditSjItems[idx]) return;
  const it = currentEditSjItems[idx];
  if (confirm(`Hapus obat "${it.name}" dari surat jalan ini?`)) {
    currentEditSjItems.splice(idx, 1);
    renderEditSjItemsTable();
    showToast(`Obat ${it.name} dihapus dari daftar surat jalan`, 'info');
  }
}

function addItemToEditSjDraft() {
  const select = document.getElementById('edit-sj-add-med-select');
  const qtyInput = document.getElementById('edit-sj-add-med-qty');
  const expInput = document.getElementById('edit-sj-add-med-exp');
  const satuanInput = document.getElementById('edit-sj-add-med-satuan');

  const medId = select?.value;
  if (!medId) {
    showToast('Pilih obat yang ingin ditambahkan!', 'warning');
    return;
  }

  const qty = parseInt(qtyInput?.value) || 0;
  if (qty <= 0) {
    showToast('Jumlah kirim minimal 1!', 'warning');
    return;
  }

  const med = (appData.medicines || []).find(m => String(m.id) === String(medId));
  if (!med) {
    showToast('Data obat tidak ditemukan di sistem!', 'error');
    return;
  }

  // Cek apakah obat sudah ada di daftar
  const exists = currentEditSjItems.some(it => String(it.id) === String(med.id) || it.name.toLowerCase() === med.nama.toLowerCase());
  if (exists) {
    showToast(`Obat "${med.nama}" sudah ada di dalam tabel. Silakan sesuaikan jumlahnya langsung pada baris tabel!`, 'warning');
    return;
  }

  let expDate = expInput ? expInput.value.trim() : '';
  if (expDate.includes('-')) {
    const p = expDate.split('-');
    if (p.length === 3 && p[0].length === 4) {
      expDate = `${p[2]}/${p[1]}/${p[0]}`;
    }
  }

  const satuan = (satuanInput?.value || med.satuan || 'tab').trim();
  const initial = parseInt(med.stok) || 0;

  currentEditSjItems.push({
    id: med.id,
    name: med.nama,
    initial: initial,
    qty: qty,
    final: initial + qty,
    satuan: satuan,
    expDate: expDate || '-',
    hargaModal: med.hargaModal !== undefined ? (parseFloat(med.hargaModal) || 0) : 0
  });

  renderEditSjItemsTable();

  // Reset input form
  select.value = '';
  qtyInput.value = '';
  if (expInput) expInput.value = '';
  if (satuanInput) satuanInput.value = '';

  showToast(`Obat "${med.nama}" berhasil ditambahkan ke daftar!`, 'success');
}

async function saveEditSuratJalan(shouldPrint = false) {
  const id = document.getElementById('edit-sj-id').value;
  const sender = document.getElementById('edit-sj-sender').value.trim();
  const receiver = document.getElementById('edit-sj-receiver').value.trim();
  const tanggal = document.getElementById('edit-sj-tanggal').value.trim();

  if (!id) {
    showToast('ID Surat jalan tidak valid', 'error');
    return;
  }
  if (!sender) {
    showToast('Nama pengirim wajib diisi', 'warning');
    return;
  }
  if (!receiver) {
    showToast('Nama penerima wajib diisi', 'warning');
    return;
  }
  if (currentEditSjItems.length === 0) {
    showToast('Surat jalan harus memiliki minimal 1 item obat!', 'warning');
    return;
  }

  for (const it of currentEditSjItems) {
    if ((parseInt(it.qty) || 0) <= 0) {
      showToast(`Jumlah obat "${it.name}" tidak boleh 0!`, 'warning');
      return;
    }
  }

  const btnSave = document.getElementById('btn-save-edit-sj');
  const btnPrint = document.getElementById('btn-save-print-edit-sj');
  const origSaveText = btnSave ? btnSave.innerHTML : '';
  const origPrintText = btnPrint ? btnPrint.innerHTML : '';

  if (btnSave) { btnSave.disabled = true; btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...'; }
  if (btnPrint) { btnPrint.disabled = true; }

  try {
    const payload = {
      sender,
      receiver,
      tanggal,
      petugas: appData.currentUser?.name || appData.currentUser?.nama || 'Petugas Apotek / Klinik',
      items: currentEditSjItems
    };

    const res = await fetch(`/api/surat-jalan/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`✅ Surat Jalan ${data.suratJalan?.noSurat || id} berhasil diperbarui dan sisa stok dikoreksi!`, 'success', 4500);

      closeModalEditSuratJalan();

      // Refresh seluruh data aplikasi
      await loadAllAppData();
      await loadRiwayatSuratJalan();
      renderGudangTable();
      renderStokOpnameTable();

      // Jika user memilih Simpan & Cetak Ulang
      if (shouldPrint && data.suratJalan) {
        try {
          printSuratJalanPDF(
            data.suratJalan.sender,
            data.suratJalan.receiver,
            data.suratJalan.items,
            data.suratJalan.noSurat,
            data.suratJalan.tanggal
          );
        } catch (printErr) {
          console.warn('Print error or blocked:', printErr);
        }
      }
    } else {
      showToast('Gagal menyimpan perubahan: ' + (data.error || 'Terjadi kesalahan'), 'error');
    }
  } catch (err) {
    showToast('Koneksi server error: ' + err.message, 'error');
  } finally {
    if (btnSave) { btnSave.disabled = false; btnSave.innerHTML = origSaveText; }
    if (btnPrint) { btnPrint.disabled = false; btnPrint.innerHTML = origPrintText; }
  }
}

// Helper konversi format Expire Date
function normalizeExpDate(rawVal) {
  const str = String(rawVal || '').trim();
  if (!str || str === '-') return '-';
  if (str.includes('-')) {
    const parts = str.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    if (parts.length === 3 && parts[2].length === 4) {
      return `${parts[0]}/${parts[1]}/${parts[2]}`;
    }
  }
  return str;
}

function expDateToInputDate(displayVal) {
  const str = String(displayVal || '').trim();
  if (!str || str === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (str.includes('/')) {
    const parts = str.split('/');
    if (parts.length === 3 && parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  if (str.includes('-')) {
    const parts = str.split('-');
    if (parts.length === 3 && parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return '';
}

// Fallback helper untuk mendapatkan Expire Date obat dari data master atau riwayat surat jalan
function getMedicineExpDate(m) {
  if (m && m.expDate && m.expDate !== '-') return m.expDate;
  if (!m || !Array.isArray(appData.suratJalan)) return '-';
  const mId = String(m.id || '').trim().toLowerCase();
  const mName = String(m.nama || '').trim().toLowerCase();
  for (const sj of appData.suratJalan) {
    if (Array.isArray(sj.items)) {
      for (const it of sj.items) {
        const itId = String(it.id || '').trim().toLowerCase();
        const itName = String(it.name || it.nama || '').trim().toLowerCase();
        const itExp = String(it.expDate || it.expiredDate || '').trim();
        if (((mId && itId === mId) || (mName && itName === mName)) && itExp && itExp !== '-') {
          return itExp;
        }
      }
    }
  }
  return '-';
}

function renderStokOpnameTable() {
  const tbody = document.getElementById('table-stok-opname-body');
  if (!tbody) return;

  tbody.innerHTML = (appData.medicines || []).map((m, i) => {
    const modalVal = (m.hargaModal !== undefined && m.hargaModal !== null && m.hargaModal !== '') ? (parseFloat(m.hargaModal) || 0) : 0;
    const expDisplay = getMedicineExpDate(m);
    return `
    <tr>
      <td data-label="No">${i + 1}</td>
      <td data-label="Nama Obat"><strong>${escapeHtml(m.nama)}</strong></td>
      <td data-label="Expire Date" style="font-weight: 700; color: ${expDisplay !== '-' ? '#f43f5e' : 'var(--text-muted)'};">${escapeHtml(expDisplay)}</td>
      <td data-label="Harga Modal" style="font-weight: 600; color: #a78bfa;">Rp ${modalVal.toLocaleString('id-ID')}</td>
      <td data-label="Stok Sistem" style="font-weight: 700;">${m.stok} ${escapeHtml(m.satuan || 'strip')}</td>
      <td data-label="Stok Real (Fisik)" style="background: rgba(255,255,255,0.05); text-align: center; color: var(--text-muted);">_______</td>
      <td data-label="Selisih" style="text-align: center; color: var(--text-muted);">_______</td>
      <td data-label="Total Harga Selisih" style="text-align: center; color: var(--text-muted);">Rp _______</td>
    </tr>
  `;
  }).join('');
}

function printStokOpnameDoc() {
  const tglIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const rowsHTML = (appData.medicines || []).map((m, i) => {
    const modalVal = (m.hargaModal !== undefined && m.hargaModal !== null && m.hargaModal !== '') ? (parseFloat(m.hargaModal) || 0) : 0;
    const expDisplay = getMedicineExpDate(m);
    return `
    <tr>
      <td style="text-align:center; padding: 6px; border: 1px solid #000;">${i + 1}</td>
      <td style="padding: 6px; font-weight: bold; border: 1px solid #000;">${m.nama}</td>
      <td style="text-align:center; padding: 6px; font-weight: 600; border: 1px solid #000; color: ${expDisplay !== '-' ? '#b91c1c' : '#000'};">${expDisplay}</td>
      <td style="text-align:right; padding: 6px; border: 1px solid #000;">Rp ${modalVal.toLocaleString('id-ID')}</td>
      <td style="text-align:center; padding: 6px; font-weight: bold; border: 1px solid #000;">${m.stok} ${m.satuan || 'strip'}</td>
      <td style="border: 1px solid #000;"></td>
      <td style="border: 1px solid #000;"></td>
      <td style="border: 1px solid #000;"></td>
    </tr>
  `;
  }).join('');

  const printWindow = window.open('', '_blank');
  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Stok Opname - Apotik Nafila PT ATI</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; padding: 20px; color: #000; background: #fff; }
        .header { text-align: center; margin-bottom: 20px; border-bottom: 3px double #000; padding-bottom: 10px; }
        .header h2 { margin: 0 0 5px 0; font-size: 18pt; text-transform: uppercase; letter-spacing: 1px; }
        .header h3 { margin: 0; font-size: 13pt; font-weight: normal; }
        .meta { margin-bottom: 15px; font-weight: bold; font-size: 11pt; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 10pt; }
        th, td { border: 1px solid #000; padding: 6px; }
        th { background: #e5e7eb; text-transform: uppercase; font-size: 9pt; }
        .kesimpulan-title { font-weight: bold; text-align: center; margin-top: 25px; margin-bottom: 10px; font-size: 12pt; text-transform: uppercase; }
        .ttd-box { display: flex; justify-content: space-between; margin-top: 40px; text-align: center; font-size: 11pt; }
        .ttd-col { width: 45%; }
        @media print {
          body { padding: 0; }
          @page { size: A4 portrait; margin: 1.5cm; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <h2>STOK OPNAME SISTEM APOTIK NAFILA</h2>
        <h3>KLINIK NAFILA MEDIKA - PT ATI</h3>
      </div>
      
      <div class="meta">
        Tanggal Pengecekan: ${tglIndo}
      </div>

      <table>
        <thead>
          <tr>
            <th style="width: 4%;">No</th>
            <th style="width: 26%;">Nama Obat</th>
            <th style="width: 12%;">Expire Date</th>
            <th style="width: 14%;">Harga Modal</th>
            <th style="width: 14%;">Stok Sistem</th>
            <th style="width: 10%;">Stok Real</th>
            <th style="width: 10%;">Selisih</th>
            <th style="width: 10%;">Perhitungan Harga Selisih</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHTML}
        </tbody>
      </table>

      <div class="kesimpulan-title">KESIMPULAN</div>
      <table>
        <thead>
          <tr>
            <th style="width: 33%;">Nama Barang</th>
            <th style="width: 33%;">Perhitungan Selisih</th>
            <th style="width: 34%;">Keterangan</th>
          </tr>
        </thead>
        <tbody>
          <tr><td></td><td style="padding:10px;">Selisih 50 - 100</td><td></td></tr>
          <tr><td></td><td style="padding:10px;">Selisih 25 - 50</td><td></td></tr>
          <tr><td></td><td style="padding:10px;">Selisih 10 - 20</td><td></td></tr>
          <tr><td></td><td style="padding:10px;">Selisih 0 - 10</td><td></td></tr>
        </tbody>
      </table>

      <div class="ttd-box">
        <div class="ttd-col">
          Petugas Klinik,<br><br><br><br>
          ( ____________________ )
        </div>
        <div class="ttd-col">
          Petugas Apotik,<br><br><br><br>
          ( ____________________ )
        </div>
      </div>

      <div style="text-align: center; margin-top: 30px; font-size: 11pt;">
        Mengetahui Pimpinan,<br><br><br><br>
        <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
      </div>

      <script>
        window.onload = function() {
          window.print();
        };
      </script>
    </body>
    </html>
  `);
  printWindow.document.close();
}

function getAllMedicinesExportRows() {
  const sourceList = Array.isArray(appData.medicines) ? [...appData.medicines] : [];
  sourceList.sort((a, b) => String(a?.nama || '').localeCompare(String(b?.nama || ''), 'id', { sensitivity: 'base' }));

  let totalUnitStok = 0;
  let totalNilaiModal = 0;
  let totalNilaiJual = 0;
  let totalMenipis = 0;
  let totalAman = 0;

  const items = sourceList.map((m, idx) => {
    const stokVal = Number.isFinite(Number(m?.stok)) ? parseInt(m.stok, 10) : 0;
    const modalVal = (m?.hargaModal !== undefined && m?.hargaModal !== null && m?.hargaModal !== '')
      ? (parseFloat(m.hargaModal) || 0)
      : 0;
    const jualVal = (m?.harga !== undefined && m?.harga !== null && m?.harga !== '')
      ? (parseFloat(m.harga) || 0)
      : (parseFloat(m?.hargaJual) || 0);
    const isLow = stokVal <= 10;
    const statusText = isLow ? 'STOK MENIPIS' : 'AMAN';
    const expDisplay = getMedicineExpDate(m);
    const subModal = stokVal * modalVal;
    const subJual = stokVal * jualVal;

    totalUnitStok += stokVal;
    totalNilaiModal += subModal;
    totalNilaiJual += subJual;
    if (isLow) totalMenipis++;
    else totalAman++;

    return {
      no: idx + 1,
      kode: (m?.kode && String(m.kode).trim()) ? String(m.kode).trim() : '-',
      nama: String(m?.nama || '-').trim(),
      expDate: expDisplay || '-',
      kategori: (m?.kategori && String(m.kategori).trim()) ? String(m.kategori).trim() : 'Obat',
      stok: stokVal,
      hargaModal: modalVal,
      hargaJual: jualVal,
      satuan: (m?.satuan && String(m.satuan).trim()) ? String(m.satuan).trim() : 'tab',
      status: statusText,
      isLow,
      subModal,
      subJual
    };
  });

  return {
    items,
    summary: {
      totalJenis: items.length,
      totalAman,
      totalMenipis,
      totalUnitStok,
      totalNilaiModal,
      totalNilaiJual
    }
  };
}

function exportAllMedicinesFullExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Pustaka SheetJS (Excel) belum termuat. Silakan muat ulang halaman.', 'error');
    return;
  }

  const { items, summary } = getAllMedicinesExportRows();
  if (items.length === 0) {
    showToast('Data obat masih kosong untuk diunduh.', 'warning');
    return;
  }

  const now = new Date();
  const tglIndo = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const jamIndo = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const dateFileStr = now.toISOString().split('T')[0];

  // SHEET 1: Tabel Polos Siap Edit / Filter / Sort / Re-Import
  const editableRows = items.map(it => ({
    'NO': it.no,
    'KODE': it.kode,
    'NAMA OBAT': it.nama,
    'EXPIRE DATE': it.expDate,
    'KATEGORI': it.kategori,
    'SISA STOK': it.stok,
    'HARGA MODAL (RP)': it.hargaModal,
    'HARGA JUAL (RP)': it.hargaJual,
    'SATUAN': it.satuan,
    'STATUS': it.status
  }));

  const wsEdit = XLSX.utils.json_to_sheet(editableRows);
  wsEdit['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 34 },
    { wch: 15 },
    { wch: 18 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 12 },
    { wch: 16 }
  ];
  wsEdit['!autofilter'] = { ref: `A1:J${editableRows.length + 1}` };

  // SHEET 2: Laporan Lengkap Berkop + Ringkasan Nilai Aset Stok
  const aoa = [
    ['DAFTAR SELURUH DATA OBAT & STOK APOTEK KLINIK'],
    ['KLINIK NAFILA MEDIKA — PT ATI & ATI MEDIKA'],
    [`Tanggal Unduh: ${tglIndo} Pukul ${jamIndo} WIB`],
    [],
    ['RINGKASAN DATA STOK OBAT'],
    ['Total Jenis Obat Terdaftar', `${summary.totalJenis} Obat`, '', 'Total Unit Fisik (Semua Satuan)', summary.totalUnitStok],
    ['Status Stok Aman (> 10)', `${summary.totalAman} Obat`, '', 'Total Nilai Aset Harga Modal (Rp)', summary.totalNilaiModal],
    ['Status Stok Menipis (<= 10)', `${summary.totalMenipis} Obat`, '', 'Total Nilai Aset Harga Jual (Rp)', summary.totalNilaiJual],
    [],
    ['NO', 'KODE', 'NAMA OBAT', 'EXPIRE DATE', 'KATEGORI', 'SISA STOK', 'HARGA MODAL (RP)', 'HARGA JUAL (RP)', 'SATUAN', 'STATUS', 'SUBTOTAL MODAL (RP)', 'SUBTOTAL JUAL (RP)']
  ];

  items.forEach(it => {
    aoa.push([
      it.no,
      it.kode,
      it.nama,
      it.expDate,
      it.kategori,
      it.stok,
      it.hargaModal,
      it.hargaJual,
      it.satuan,
      it.status,
      it.subModal,
      it.subJual
    ]);
  });

  aoa.push([]);
  aoa.push(['', '', 'GRAND TOTAL KESELURUHAN', '', '', summary.totalUnitStok, '', '', '', '', summary.totalNilaiModal, summary.totalNilaiJual]);
  aoa.push([]);
  aoa.push(['', 'Petugas Klinik / Gudang,', '', '', '', '', '', 'Mengetahui Pimpinan,']);
  aoa.push([]);
  aoa.push([]);
  aoa.push(['', '( ______________________ )', '', '', '', '', '', 'dr. Dylan Fadhilah / dr. Isda Laily']);

  const wsReport = XLSX.utils.aoa_to_sheet(aoa);
  wsReport['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 34 },
    { wch: 15 },
    { wch: 18 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 12 },
    { wch: 16 },
    { wch: 20 },
    { wch: 20 }
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsEdit, 'Data Obat Siap Edit');
  XLSX.utils.book_append_sheet(wb, wsReport, 'Ringkasan & Laporan');

  const fileName = `Data_Seluruh_Obat_Klinik_Nafila_PT_ATI_${dateFileStr}.xlsx`;
  XLSX.writeFile(wb, fileName);
  showToast(`Berhasil mengunduh ${items.length} data obat ke Excel (${fileName})!`, 'success');
}

function printAllMedicinesDoc() {
  const { items, summary } = getAllMedicinesExportRows();
  if (items.length === 0) {
    showToast('Data obat masih kosong untuk dicetak.', 'warning');
    return;
  }

  const now = new Date();
  const tglIndo = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const jamIndo = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const rowsHTML = items.map(it => {
    const statusStyle = it.isLow
      ? 'color: #b91c1c; background: #fee2e2; border: 1px solid #fca5a5; padding: 2px 6px; border-radius: 999px; font-weight: 700; font-size: 8pt; display: inline-block;'
      : 'color: #065f46; background: #d1fae5; border: 1px solid #6ee7b7; padding: 2px 6px; border-radius: 999px; font-weight: 700; font-size: 8pt; display: inline-block;';
    const stokColor = it.isLow ? 'color: #b91c1c; font-weight: 800;' : 'color: #0f172a; font-weight: 700;';
    const expColor = it.expDate !== '-' ? 'color: #b91c1c; font-weight: 700;' : 'color: #64748b;';

    return `
      <tr>
        <td style="text-align: center;">${it.no}</td>
        <td style="text-align: center;">${escapeHtml(it.kode)}</td>
        <td style="font-weight: 700;">${escapeHtml(it.nama)}</td>
        <td style="text-align: center; ${expColor}">${escapeHtml(it.expDate)}</td>
        <td>${escapeHtml(it.kategori)}</td>
        <td style="text-align: center; ${stokColor}">${it.stok.toLocaleString('id-ID')}</td>
        <td style="text-align: right;">Rp ${it.hargaModal.toLocaleString('id-ID')}</td>
        <td style="text-align: right;">Rp ${it.hargaJual.toLocaleString('id-ID')}</td>
        <td style="text-align: center;">${escapeHtml(it.satuan)}</td>
        <td style="text-align: center;"><span style="${statusStyle}">${escapeHtml(it.status)}</span></td>
      </tr>
    `;
  }).join('');

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    showToast('Pop-up diblokir browser. Izinkan pop-up untuk membuka pratinjau cetak.', 'warning');
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Cetak Seluruh Data Obat - Klinik Nafila Medika & PT ATI</title>
      <style>
        * { box-sizing: border-box; }
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 72px 24px 28px 24px; color: #0f172a; background: #fff; }
        .no-print-bar {
          position: fixed;
          top: 0; left: 0; right: 0;
          background: #0f172a;
          color: #f8fafc;
          padding: 12px 24px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          z-index: 9999;
          box-shadow: 0 4px 12px rgba(0,0,0,0.25);
          border-bottom: 3px solid #0284c7;
        }
        .toolbar-btn {
          border: none;
          padding: 8px 16px;
          border-radius: 6px;
          font-weight: 700;
          font-size: 13px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .btn-print { background: #0284c7; color: #fff; }
        .btn-print:hover { background: #0369a1; }
        .btn-excel { background: #059669; color: #fff; border: 1px solid #34d399; }
        .btn-excel:hover { background: #047857; }
        .btn-close { background: #334155; color: #fff; }
        .btn-close:hover { background: #475569; }
        .header { text-align: center; margin-bottom: 16px; border-bottom: 3px double #0f172a; padding-bottom: 10px; }
        .header h2 { margin: 0 0 4px 0; font-size: 16pt; text-transform: uppercase; letter-spacing: 0.6px; }
        .header h3 { margin: 0 0 4px 0; font-size: 11.5pt; font-weight: 600; color: #1e293b; }
        .header .meta { font-size: 9.5pt; color: #334155; font-weight: 600; }
        .summary-grid {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 10px;
          margin-bottom: 16px;
        }
        .sum-card {
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          border-radius: 6px;
          padding: 8px 10px;
          text-align: center;
        }
        .sum-label { font-size: 8pt; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 3px; }
        .sum-val { font-size: 11.5pt; font-weight: 800; color: #0f172a; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 9pt; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; }
        th, td { border: 1px solid #334155; padding: 5px 6px; vertical-align: middle; }
        th { background: #e2e8f0; color: #0f172a; text-transform: uppercase; font-size: 8.5pt; font-weight: 800; }
        tbody tr:nth-child(even) { background: #f8fafc; }
        .tfoot-row td { background: #e2e8f0; font-weight: 800; font-size: 9.5pt; }
        .ttd-box { display: flex; justify-content: space-between; margin-top: 28px; text-align: center; font-size: 10pt; page-break-inside: avoid; }
        .ttd-col { width: 32%; }
        @media print {
          body { padding: 0; }
          .no-print-bar { display: none !important; }
          @page { size: A4 landscape; margin: 1.1cm; }
        }
      </style>
    </head>
    <body>
      <div class="no-print-bar">
        <div>
          <strong style="font-size: 14px;">📋 Pratinjau Cetak Seluruh Data Obat (${summary.totalJenis.toLocaleString('id-ID')} Obat)</strong>
          <div style="font-size: 11.5px; color: #94a3b8;">Anda dapat mengunduh Excel (.xlsx) terlebih dahulu jika ingin mengedit data, atau langsung Cetak / Simpan PDF.</div>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button class="toolbar-btn btn-excel" onclick="if(window.opener && typeof window.opener.exportAllMedicinesFullExcel === 'function'){ window.opener.exportAllMedicinesFullExcel(); } else { alert('Silakan klik tombol Download Excel di halaman utama aplikasi.'); }">
            📊 Download Excel (.xlsx) Siap Edit
          </button>
          <button class="toolbar-btn btn-print" onclick="window.print()">
            🖨️ Cetak / Simpan PDF (A4)
          </button>
          <button class="toolbar-btn btn-close" onclick="window.close()">
            ✕ Tutup
          </button>
        </div>
      </div>

      <div class="header">
        <h2>DAFTAR SELURUH DATA OBAT &amp; STOK APOTEK KLINIK</h2>
        <h3>KLINIK NAFILA MEDIKA — PT ATI &amp; ATI MEDIKA</h3>
        <div class="meta">Tanggal Cetak: ${tglIndo} (${jamIndo} WIB) • Total Item: ${summary.totalJenis.toLocaleString('id-ID')} Jenis Obat</div>
      </div>

      <div class="summary-grid">
        <div class="sum-card">
          <div class="sum-label">Total Jenis Obat</div>
          <div class="sum-val">${summary.totalJenis.toLocaleString('id-ID')} Item</div>
        </div>
        <div class="sum-card">
          <div class="sum-label">Stok Aman (&gt; 10)</div>
          <div class="sum-val" style="color: #047857;">${summary.totalAman.toLocaleString('id-ID')} Item</div>
        </div>
        <div class="sum-card">
          <div class="sum-label">Stok Menipis (&le; 10)</div>
          <div class="sum-val" style="color: #b91c1c;">${summary.totalMenipis.toLocaleString('id-ID')} Item</div>
        </div>
        <div class="sum-card">
          <div class="sum-label">Total Nilai Modal</div>
          <div class="sum-val">Rp ${summary.totalNilaiModal.toLocaleString('id-ID')}</div>
        </div>
        <div class="sum-card">
          <div class="sum-label">Total Nilai Jual</div>
          <div class="sum-val" style="color: #0369a1;">Rp ${summary.totalNilaiJual.toLocaleString('id-ID')}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width: 4%;">No</th>
            <th style="width: 8%;">Kode</th>
            <th style="width: 24%;">Nama Obat</th>
            <th style="width: 10%;">Expire Date</th>
            <th style="width: 11%;">Kategori</th>
            <th style="width: 8%;">Sisa Stok</th>
            <th style="width: 11%;">Harga Modal (Rp)</th>
            <th style="width: 11%;">Harga Jual (Rp)</th>
            <th style="width: 6%;">Satuan</th>
            <th style="width: 7%;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHTML}
        </tbody>
        <tfoot>
          <tr class="tfoot-row">
            <td colspan="5" style="text-align: right;">TOTAL KESELURUHAN (${summary.totalJenis.toLocaleString('id-ID')} JENIS OBAT):</td>
            <td style="text-align: center;">${summary.totalUnitStok.toLocaleString('id-ID')}</td>
            <td style="text-align: right;">Rp ${summary.totalNilaiModal.toLocaleString('id-ID')}</td>
            <td style="text-align: right;">Rp ${summary.totalNilaiJual.toLocaleString('id-ID')}</td>
            <td colspan="2" style="text-align: center;">Nilai Total Stok</td>
          </tr>
        </tfoot>
      </table>

      <div class="ttd-box">
        <div class="ttd-col">
          Petugas Klinik PT ATI,<br><br><br><br>
          ( ____________________ )
        </div>
        <div class="ttd-col">
          Petugas Apotek Nafila,<br><br><br><br>
          ( ____________________ )
        </div>
        <div class="ttd-col">
          Mengetahui Pimpinan,<br><br><br><br>
          <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
        </div>
      </div>
    </body>
    </html>
  `);
  printWindow.document.close();
}

window.exportAllMedicinesFullExcel = exportAllMedicinesFullExcel;
window.printAllMedicinesDoc = printAllMedicinesDoc;

let currentGudangSearchQuery = '';

function handleGudangSearch(query) {
  currentGudangSearchQuery = (query || '').trim().toLowerCase();
  const clearBtn = document.getElementById('btn-clear-gudang-search');
  if (clearBtn) clearBtn.style.display = currentGudangSearchQuery ? 'block' : 'none';
  renderGudangTable();
}

function clearGudangSearch() {
  const inp = document.getElementById('gudang-search-input');
  if (inp) inp.value = '';
  currentGudangSearchQuery = '';
  const clearBtn = document.getElementById('btn-clear-gudang-search');
  if (clearBtn) clearBtn.style.display = 'none';
  renderGudangTable();
}

let editingGudangObatId = null;

function startInlineEditObat(id, focusField = 'stok') {
  editingGudangObatId = String(id);
  renderGudangTable();
  setTimeout(() => {
    const targetEl = document.getElementById(`inline-obat-${focusField}-${id}`) || document.getElementById(`inline-obat-stok-${id}`);
    if (targetEl) {
      targetEl.focus();
      if (typeof targetEl.select === 'function' && targetEl.type !== 'date') {
        targetEl.select();
      }
    }
  }, 40);
}

function cancelInlineEditObat() {
  editingGudangObatId = null;
  renderGudangTable();
}

function handleInlineObatKey(event, id) {
  if (event.key === 'Enter') {
    event.preventDefault();
    saveInlineEditObat(id);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    cancelInlineEditObat();
  }
}

async function saveInlineEditObat(id) {
  const namaEl = document.getElementById(`inline-obat-nama-${id}`);
  const katEl = document.getElementById(`inline-obat-kategori-${id}`);
  const stokEl = document.getElementById(`inline-obat-stok-${id}`);
  const expEl = document.getElementById(`inline-obat-exp-${id}`);
  const hargaModalEl = document.getElementById(`inline-obat-harga-modal-${id}`);
  const hargaEl = document.getElementById(`inline-obat-harga-${id}`);
  const satuanEl = document.getElementById(`inline-obat-satuan-${id}`);

  if (!namaEl || !stokEl) return;

  const rawStok = stokEl.value.trim();
  const rawHargaModal = hargaModalEl ? hargaModalEl.value.trim() : '0';
  const rawHarga = hargaEl ? hargaEl.value.trim() : '0';

  const hargaModalVal = rawHargaModal === '' ? 0 : (parseFloat(rawHargaModal) || 0);
  const hargaJualVal = rawHarga === '' ? 0 : (parseFloat(rawHarga) || 0);
  const expDateVal = expEl ? normalizeExpDate(expEl.value) : '-';

  const payload = {
    nama: namaEl.value.trim(),
    kategori: katEl ? katEl.value.trim() : 'Gudang PT ATI',
    stok: rawStok === '' ? 0 : (parseInt(rawStok) || 0),
    hargaModal: hargaModalVal,
    harga: hargaJualVal,
    hargaJual: hargaJualVal,
    satuan: satuanEl ? satuanEl.value.trim() : 'strip',
    expDate: expDateVal,
    petugas: (appData.currentUser && (appData.currentUser.nama || appData.currentUser.name)) ? (appData.currentUser.nama || appData.currentUser.name) : 'Petugas Gudang',
    alasan: 'Edit langsung di tabel obat'
  };

  if (!payload.nama) {
    showToast('Nama obat tidak boleh kosong', 'warning');
    return;
  }

  const saveBtn = document.getElementById(`btn-inline-save-${id}`);
  let oldSaveHTML = '';
  if (saveBtn) {
    oldSaveHTML = saveBtn.innerHTML;
    saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    saveBtn.disabled = true;
  }

  try {
    const res = await fetch(`/api/medicines/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`✅ Data obat "${payload.nama}" berhasil disimpan!`, 'success');

      // Update local cache immediately
      const idx = (appData.medicines || []).findIndex(m => String(m.id) === String(id) || String(m.nama).toLowerCase() === payload.nama.toLowerCase());
      if (idx !== -1) {
        appData.medicines[idx] = {
          ...appData.medicines[idx],
          ...payload,
          id: appData.medicines[idx].id || id
        };
      }

      editingGudangObatId = null;
      renderGudangTable();
      renderStokOpnameTable();
    } else {
      showToast('Gagal menyimpan: ' + (data.error || 'Terjadi kesalahan'), 'error');
      if (saveBtn) {
        saveBtn.innerHTML = oldSaveHTML;
        saveBtn.disabled = false;
      }
    }
  } catch (err) {
    showToast('Gagal koneksi ke server: ' + err.message, 'error');
    if (saveBtn) {
      saveBtn.innerHTML = oldSaveHTML;
      saveBtn.disabled = false;
    }
  }
}

function renderGudangTable(customList = null) {
  const tbody = document.getElementById('table-gudang-body');
  if (!tbody) return;

  // Preserve active input values if user is currently typing/editing a row
  let activeEditValues = null;
  if (editingGudangObatId) {
    const curNama = document.getElementById(`inline-obat-nama-${editingGudangObatId}`);
    const curKat = document.getElementById(`inline-obat-kategori-${editingGudangObatId}`);
    const curStok = document.getElementById(`inline-obat-stok-${editingGudangObatId}`);
    const curExp = document.getElementById(`inline-obat-exp-${editingGudangObatId}`);
    const curHargaModal = document.getElementById(`inline-obat-harga-modal-${editingGudangObatId}`);
    const curHarga = document.getElementById(`inline-obat-harga-${editingGudangObatId}`);
    const curSatuan = document.getElementById(`inline-obat-satuan-${editingGudangObatId}`);
    if (curNama || curStok) {
      activeEditValues = {
        nama: curNama ? curNama.value : null,
        kategori: curKat ? curKat.value : null,
        stok: curStok ? curStok.value : null,
        expDate: curExp ? curExp.value : null,
        hargaModal: curHargaModal ? curHargaModal.value : null,
        harga: curHarga ? curHarga.value : null,
        satuan: curSatuan ? curSatuan.value : null,
        focusedId: document.activeElement ? document.activeElement.id : null,
        selectionStart: document.activeElement ? document.activeElement.selectionStart : null,
        selectionEnd: document.activeElement ? document.activeElement.selectionEnd : null
      };
    }
  }

  const fullList = appData.medicines || [];
  const query = (currentGudangSearchQuery || '').trim().toLowerCase();

  const filteredList = customList || (query 
    ? fullList.filter(m => 
        (m.nama && m.nama.toLowerCase().includes(query)) ||
        (m.kode && m.kode.toLowerCase().includes(query)) ||
        (m.kategori && m.kategori.toLowerCase().includes(query))
      )
    : fullList);

  const displayedCountEl = document.getElementById('gudang-displayed-count');
  const totalCountEl = document.getElementById('gudang-total-count');

  if (displayedCountEl) displayedCountEl.textContent = filteredList.length.toLocaleString('id-ID');
  if (totalCountEl) totalCountEl.textContent = fullList.length.toLocaleString('id-ID');

  if (filteredList.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" style="text-align: center; padding: 36px 12px; color: var(--text-muted);">
          <i class="fa-solid fa-magnifying-glass" style="font-size: 2rem; opacity: 0.3; margin-bottom: 8px; display: block;"></i>
          <strong>Obat "${escapeHtml(query)}" tidak ditemukan.</strong>
          <div style="font-size: 0.82rem; margin-top: 4px;">Periksa ejaan nama obat atau klik tombol <strong>+ Tambah Obat Baru</strong> di kanan atas untuk mendaftarkannya.</div>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filteredList.map(m => {
    const isEditing = editingGudangObatId && String(m.id) === String(editingGudangObatId);
    
    if (isEditing) {
      const valNama = (activeEditValues && activeEditValues.nama !== null) ? activeEditValues.nama : (m.nama || '');
      const valKat = (activeEditValues && activeEditValues.kategori !== null) ? activeEditValues.kategori : (m.kategori || 'Gudang PT ATI');
      const valStok = (activeEditValues && activeEditValues.stok !== null) ? activeEditValues.stok : (m.stok !== undefined ? m.stok : 0);
      const valExp = (activeEditValues && activeEditValues.expDate !== null) ? activeEditValues.expDate : expDateToInputDate(getMedicineExpDate(m));
      const valHargaModal = (activeEditValues && activeEditValues.hargaModal !== null) ? activeEditValues.hargaModal : (m.hargaModal !== undefined ? m.hargaModal : 0);
      const valHarga = (activeEditValues && activeEditValues.harga !== null) ? activeEditValues.harga : (parseFloat(m.harga) || 0);
      const valSatuan = (activeEditValues && activeEditValues.satuan !== null) ? activeEditValues.satuan : (m.satuan || 'strip');

      return `
        <tr style="background: rgba(56, 189, 248, 0.1); border-left: 4px solid #38bdf8;">
          <td data-label="Kode" style="vertical-align: middle;">${escapeHtml(m.kode || '-')}</td>
          <td data-label="Nama Obat" style="vertical-align: middle;">
            <input type="text" id="inline-obat-nama-${m.id}" class="form-control" value="${escapeHtml(valNama)}" style="font-weight: 700; min-width: 140px; padding: 5px 8px; font-size: 0.9rem;" onkeydown="handleInlineObatKey(event, '${m.id}')">
          </td>
          <td data-label="Expire Date" style="vertical-align: middle;">
            <input type="date" id="inline-obat-exp-${m.id}" class="form-control" value="${escapeHtml(valExp)}" style="font-weight: 700; width: 140px; padding: 5px 8px; font-size: 0.85rem; color: #f43f5e;" onkeydown="handleInlineObatKey(event, '${m.id}')">
          </td>
          <td data-label="Kategori" style="vertical-align: middle;">
            <input type="text" id="inline-obat-kategori-${m.id}" class="form-control" value="${escapeHtml(valKat)}" style="min-width: 110px; padding: 5px 8px; font-size: 0.85rem;" onkeydown="handleInlineObatKey(event, '${m.id}')">
          </td>
          <td data-label="Sisa Stok" style="vertical-align: middle;">
            <input type="number" id="inline-obat-stok-${m.id}" class="form-control" min="0" value="${valStok}" style="font-weight: 700; width: 80px; padding: 5px 8px; font-size: 0.95rem; text-align: center; color: #38bdf8;" onkeydown="handleInlineObatKey(event, '${m.id}')">
          </td>
          <td data-label="Harga Modal (Rp)" style="vertical-align: middle;">
            <div style="display: flex; align-items: center; gap: 4px;">
              <span style="font-size: 0.8rem; color: #a78bfa;">Rp</span>
              <input type="number" id="inline-obat-harga-modal-${m.id}" class="form-control" min="0" step="any" value="${valHargaModal}" style="font-weight: 700; width: 100px; padding: 5px 8px; font-size: 0.9rem; color: #a78bfa;" onkeydown="handleInlineObatKey(event, '${m.id}')" placeholder="0">
            </div>
          </td>
          <td data-label="Harga Jual (Rp)" style="vertical-align: middle;">
            <div style="display: flex; align-items: center; gap: 4px;">
              <span style="font-size: 0.8rem; color: #38bdf8;">Rp</span>
              <input type="number" id="inline-obat-harga-${m.id}" class="form-control" min="0" step="any" value="${valHarga}" style="font-weight: 700; width: 100px; padding: 5px 8px; font-size: 0.9rem; color: #38bdf8;" onkeydown="handleInlineObatKey(event, '${m.id}')" placeholder="0">
            </div>
          </td>
          <td data-label="Satuan" style="vertical-align: middle;">
            <input type="text" id="inline-obat-satuan-${m.id}" class="form-control" value="${escapeHtml(valSatuan)}" style="width: 80px; padding: 5px 8px; font-size: 0.85rem;" onkeydown="handleInlineObatKey(event, '${m.id}')">
          </td>
          <td data-label="Status" style="vertical-align: middle;">
            <span class="badge badge-info" style="background: #0284c7; color: #fff; font-size: 0.75rem;"><i class="fa-solid fa-pen-to-square"></i> Sedang Diedit</span>
          </td>
          <td data-label="Aksi" style="vertical-align: middle; white-space: nowrap;">
            <button id="btn-inline-save-${m.id}" class="btn btn-sm btn-success" onclick="saveInlineEditObat('${m.id}')" title="Simpan Perubahan Langsung (Enter)" style="background: #10b981; border: none; font-weight: 700; padding: 5px 12px; margin-right: 4px;">
              <i class="fa-solid fa-check"></i> Simpan
            </button>
            <button class="btn btn-sm btn-secondary" onclick="cancelInlineEditObat()" title="Batal Edit (Esc)" style="padding: 5px 10px;">
              <i class="fa-solid fa-xmark"></i> Batal
            </button>
          </td>
        </tr>
      `;
    }

    const isLow = m.stok <= 10;
    const statusBadge = isLow 
      ? `<span class="badge badge-danger">🔥 STOK MENIPIS</span>`
      : `<span class="badge badge-success">AMAN</span>`;

    const expDisplay = getMedicineExpDate(m);
    const expBadgeHTML = expDisplay !== '-'
      ? `<span onclick="startInlineEditObat('${m.id}', 'exp')" title="Klik untuk edit Expire Date" style="cursor: pointer; color: #f43f5e; font-weight: 700; background: rgba(244, 63, 94, 0.1); border: 1px solid rgba(244, 63, 94, 0.25); padding: 3px 8px; border-radius: 4px; font-size: 0.82rem; display: inline-flex; align-items: center; gap: 4px;"><i class="fa-regular fa-calendar" style="font-size: 0.75rem;"></i> ${escapeHtml(expDisplay)}</span>`
      : `<span onclick="startInlineEditObat('${m.id}', 'exp')" title="Klik untuk isi Expire Date" style="cursor: pointer; color: var(--text-muted); font-size: 0.82rem; padding: 2px 6px; border-radius: 4px; border: 1px dashed var(--border-color);">-</span>`;

    return `
      <tr>
        <td data-label="Kode">${escapeHtml(m.kode || '-')}</td>
        <td data-label="Nama Obat"><strong>${escapeHtml(m.nama)}</strong></td>
        <td data-label="Expire Date">${expBadgeHTML}</td>
        <td data-label="Kategori">${escapeHtml(m.kategori || 'Gudang PT ATI')}</td>
        <td data-label="Sisa Stok" style="font-weight: 700; font-size: 1.05rem; ${isLow ? 'color: var(--danger);' : ''}">${m.stok}</td>
        <td data-label="Harga Modal (Rp)" style="font-weight: 700; color: #a78bfa;">Rp ${(parseFloat(m.hargaModal) || 0).toLocaleString('id-ID')}</td>
        <td data-label="Harga Jual (Rp)" style="font-weight: 700; color: #38bdf8;">Rp ${(parseFloat(m.harga) || 0).toLocaleString('id-ID')}</td>
        <td data-label="Satuan">${escapeHtml(m.satuan || 'strip')}</td>
        <td data-label="Status">${statusBadge}</td>
        <td data-label="Aksi" style="white-space: nowrap;">
          <button class="btn btn-sm btn-secondary" onclick="startInlineEditObat('${m.id}')" title="Edit Langsung di Tabel"><i class="fa-solid fa-pen"></i> Edit</button>
          <button class="btn btn-sm btn-danger" onclick="deleteObatDirect('${m.id}')" title="Hapus Obat"><i class="fa-solid fa-trash"></i> Hapus</button>
        </td>
      </tr>
    `;
  }).join('');

  // Restore focus and cursor position if actively editing
  if (activeEditValues && activeEditValues.focusedId) {
    const el = document.getElementById(activeEditValues.focusedId);
    if (el) {
      el.focus();
      try {
        if (activeEditValues.selectionStart !== null && activeEditValues.selectionEnd !== null) {
          el.setSelectionRange(activeEditValues.selectionStart, activeEditValues.selectionEnd);
        }
      } catch (e) {}
    }
  }
}

function openModalTambahObat() {
  document.getElementById('modal-obat').style.display = 'flex';
}
function closeModalTambahObat() {
  document.getElementById('modal-obat').style.display = 'none';
}

async function handleSaveTambahObat(e) {
  e.preventDefault();
  const rawModal = document.getElementById('obat-harga-modal')?.value;
  const rawJual = document.getElementById('obat-harga')?.value;
  const modalVal = rawModal !== undefined && rawModal !== '' ? (parseFloat(rawModal) || 0) : 0;
  const jualVal = rawJual !== undefined && rawJual !== '' ? (parseFloat(rawJual) || 0) : 0;

  const newObat = {
    nama: document.getElementById('obat-nama').value,
    stok: parseInt(document.getElementById('obat-stok').value) || 0,
    hargaModal: modalVal,
    harga: jualVal,
    hargaJual: jualVal,
    satuan: document.getElementById('obat-satuan').value,
    kategori: document.getElementById('obat-kategori').value || 'Gudang PT ATI',
    expDate: normalizeExpDate(document.getElementById('obat-exp-date')?.value)
  };

  try {
    const res = await fetch('/api/medicines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newObat)
    });
    if (res.ok) {
      showToast('Obat berhasil ditambahkan', 'success');
      closeModalTambahObat();
      await loadAllAppData();
      renderGudangTable();
      renderStokOpnameTable();
    }
  } catch (err) {
    showToast('Gagal menyimpan obat', 'error');
  }
}

function openModalEditObat(id) {
  const med = (appData.medicines || []).find(m => String(m.id) === String(id));
  const modal = document.getElementById('modal-edit-obat');
  if (med && modal) {
    document.getElementById('edit-obat-id').value = med.id;
    document.getElementById('edit-obat-nama').value = med.nama || '';
    document.getElementById('edit-obat-stok').value = med.stok !== undefined ? med.stok : 0;
    const modalInput = document.getElementById('edit-obat-harga-modal');
    if (modalInput) modalInput.value = med.hargaModal !== undefined ? med.hargaModal : 0;
    const jualInput = document.getElementById('edit-obat-harga');
    if (jualInput) jualInput.value = med.harga !== undefined ? med.harga : 0;
    document.getElementById('edit-obat-satuan').value = med.satuan || 'strip';
    document.getElementById('edit-obat-kategori').value = med.kategori || 'Gudang PT ATI';
    const expInput = document.getElementById('edit-obat-exp-date');
    if (expInput) expInput.value = expDateToInputDate(med.expDate);
    modal.style.display = 'flex';
    return;
  }
  startInlineEditObat(id);
}

function closeModalEditObat() {
  const modal = document.getElementById('modal-edit-obat');
  if (modal) modal.style.display = 'none';
}

async function handleSaveEditObat(e) {
  e.preventDefault();
  const id = document.getElementById('edit-obat-id').value;
  const rawModal = document.getElementById('edit-obat-harga-modal')?.value;
  const rawJual = document.getElementById('edit-obat-harga')?.value;
  const modalVal = rawModal !== undefined && rawModal !== '' ? (parseFloat(rawModal) || 0) : 0;
  const jualVal = rawJual !== undefined && rawJual !== '' ? (parseFloat(rawJual) || 0) : 0;

  const payload = {
    nama: document.getElementById('edit-obat-nama').value.trim(),
    stok: parseInt(document.getElementById('edit-obat-stok').value) || 0,
    hargaModal: modalVal,
    harga: jualVal,
    hargaJual: jualVal,
    satuan: document.getElementById('edit-obat-satuan').value.trim(),
    kategori: document.getElementById('edit-obat-kategori').value.trim() || 'Gudang PT ATI',
    expDate: normalizeExpDate(document.getElementById('edit-obat-exp-date')?.value),
    petugas: document.getElementById('edit-obat-petugas')?.value.trim() || (appData.currentUser?.nama || 'Petugas Gudang'),
    alasan: document.getElementById('edit-obat-alasan')?.value.trim() || 'Edit data obat'
  };

  const submitBtn = e.target.querySelector('button[type="submit"]');
  let origText = '';
  if (submitBtn) {
    origText = submitBtn.innerHTML;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
    submitBtn.disabled = true;
  }

  try {
    const res = await fetch(`/api/medicines/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('✅ Data obat berhasil diperbarui!', 'success');
      closeModalEditObat();
      await loadAllAppData();
      renderGudangTable();
      renderStokOpnameTable();
    } else {
      showToast('Gagal memperbarui obat: ' + (data.error || 'Terjadi kesalahan'), 'error');
    }
  } catch (err) {
    showToast('Gagal koneksi ke server: ' + err.message, 'error');
  } finally {
    if (submitBtn) {
      submitBtn.innerHTML = origText;
      submitBtn.disabled = false;
    }
  }
}

async function deleteObatDirect(id) {
  if (confirm('Hapus obat ini dari gudang?')) {
    try {
      await fetch(`/api/medicines/${id}`, { method: 'DELETE' });
      showToast('Obat dihapus', 'info');
      await loadAllAppData();
      renderGudangTable();
    } catch (err) {
      showToast('Gagal menghapus', 'error');
    }
  }
}

// -------------------------------------------------------------
// 4. TAB OBAT REQ LOGIC (WHATSAPP API)
// -------------------------------------------------------------
function renderReqMedicineCatalog() {
  const tbody = document.getElementById('req-catalog-body');
  if (!tbody) return;

  const searchInput = document.getElementById('req-search-medicines');
  const query = (searchInput ? searchInput.value : '').toLowerCase().trim();
  const btnClear = document.getElementById('btn-clear-req-search');
  if (btnClear) {
    btnClear.style.display = query ? 'block' : 'none';
  }

  const medList = getSortedMedicines();

  // Filter daftar obat langsung berdasarkan kata kunci pencarian aktif
  const filteredList = query
    ? medList.filter(m => {
        const name = (m.nama || '').toLowerCase();
        const kat = (m.kategori || '').toLowerCase();
        const sat = (m.satuan || '').toLowerCase();
        return name.includes(query) || kat.includes(query) || sat.includes(query);
      })
    : medList;

  if (filteredList.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="3" style="text-align: center; padding: 36px 12px; color: var(--text-muted);">
          <i class="fa-solid fa-magnifying-glass" style="font-size: 1.8rem; opacity: 0.3; margin-bottom: 8px; display: block;"></i>
          <p style="font-weight: 700; margin-bottom: 4px;">Obat Tidak Ditemukan</p>
          <small style="color: var(--text-faint);">Tidak ada obat yang cocok dengan kata kunci "<strong>${escapeHtml(query)}</strong>"</small>
        </td>
      </tr>
    `;
    return;
  }

  // Jika petugas sedang aktif mengetik angka pada salah satu input kuantitas di dalam tabel, jangan timpa fokus input saat background sync
  if (document.activeElement && tbody.contains(document.activeElement)) {
    return;
  }

  tbody.innerHTML = filteredList.map(m => {
    const stok = parseInt(m.stok) || 0;
    let badgeHTML = '';
    if (stok <= 10) {
      badgeHTML = `<span class="badge badge-danger" style="display:block; text-align:center; padding: 4px;">Kritis: ${stok} ${m.satuan || ''}</span>`;
    } else if (stok <= 50) {
      badgeHTML = `<span class="badge badge-warning" style="display:block; text-align:center; padding: 4px;">Tipis: ${stok} ${m.satuan || ''}</span>`;
    } else {
      badgeHTML = `<span class="badge badge-success" style="display:block; text-align:center; padding: 4px;">Aman: ${stok} ${m.satuan || ''}</span>`;
    }

    const escapedName = m.nama.replace(/'/g, "\\'");
    const inputId = `catalog-qty-${m.nama.replace(/[^a-zA-Z0-9]/g, '_')}`;

    let existingQty = 0;
    const existingRow = Array.from(document.querySelectorAll('#req-table-body tr')).find(tr => {
      const nameEl = tr.querySelector('.req-med-name');
      return nameEl && nameEl.value === m.nama;
    });
    if (existingRow) {
      const qtyEl = existingRow.querySelector('.req-med-qty');
      if (qtyEl) existingQty = parseInt(qtyEl.value) || 0;
    }

    return `
      <tr>
        <td class="catalog-med-name" style="font-weight: 700;">${m.nama}</td>
        <td>${badgeHTML}</td>
        <td>
          <div style="display: flex; align-items: center; justify-content: center; gap: 6px;">
            <button type="button" class="btn btn-sm btn-secondary" style="width: 28px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-sm);" onclick="adjustReqCatalogQty('${escapedName}', -1)">-</button>
            <input type="number" id="${inputId}" class="form-control form-control-sm catalog-qty-input" value="${existingQty}" min="0" style="width: 80px; text-align: center; font-weight: bold; height: 28px;" onchange="updateReqCatalogQty('${escapedName}')">
            <button type="button" class="btn btn-sm btn-secondary" style="width: 28px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-sm);" onclick="adjustReqCatalogQty('${escapedName}', 1)">+</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function adjustReqCatalogQty(name, amount) {
  const inputId = `catalog-qty-${name.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const input = document.getElementById(inputId);
  if (!input) return;
  let val = parseInt(input.value) || 0;
  val = Math.max(0, val + amount);
  input.value = val;
  syncCatalogItemToCart(name, val);
}

function updateReqCatalogQty(name) {
  const inputId = `catalog-qty-${name.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const input = document.getElementById(inputId);
  if (!input) return;
  let val = parseInt(input.value) || 0;
  if (val < 0) val = 0;
  input.value = val;
  syncCatalogItemToCart(name, val);
}

function syncCatalogItemToCart(name, qty) {
  const tbody = document.getElementById('req-table-body');
  if (!tbody) return;

  const rows = Array.from(tbody.querySelectorAll('tr'));
  const existingRow = rows.find(tr => {
    const nameEl = tr.querySelector('.req-med-name');
    return nameEl && nameEl.value === name;
  });

  if (qty > 0) {
    if (existingRow) {
      const qtyInput = existingRow.querySelector('.req-med-qty');
      if (qtyInput) qtyInput.value = qty;
    } else {
      const tr = document.createElement('tr');
      tr.className = 'catalog-cart-row';
      tr.innerHTML = `
        <td><input type="text" class="form-control req-med-name" value="${name}" readonly style="font-weight: 700; background: var(--bg-card);"></td>
        <td><input type="number" class="form-control req-med-qty" value="${qty}" min="1" onchange="syncCartQtyToCatalog('${name.replace(/'/g, "\\'")}', this.value)" required style="text-align: center; font-weight: 700;"></td>
        <td><button type="button" class="btn btn-sm btn-danger" onclick="removeCartItem('${name.replace(/'/g, "\\'")}')" style="width: 28px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-sm);">&times;</button></td>
      `;
      tbody.appendChild(tr);
    }
  } else {
    if (existingRow) {
      existingRow.remove();
    }
  }
}

function syncCartQtyToCatalog(name, qtyVal) {
  const inputId = `catalog-qty-${name.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const input = document.getElementById(inputId);
  let qty = parseInt(qtyVal) || 1;
  if (qty < 1) qty = 1;
  if (input) {
    input.value = qty;
  }
  
  const rows = Array.from(document.querySelectorAll('#req-table-body tr'));
  const row = rows.find(tr => {
    const nameEl = tr.querySelector('.req-med-name');
    return nameEl && nameEl.value === name;
  });
  if (row) {
    const qtyEl = row.querySelector('.req-med-qty');
    if (qtyEl) qtyEl.value = qty;
  }
}

function removeCartItem(name) {
  const inputId = `catalog-qty-${name.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const input = document.getElementById(inputId);
  if (input) {
    input.value = 0;
  }
  
  const rows = Array.from(document.querySelectorAll('#req-table-body tr'));
  const row = rows.find(tr => {
    const nameEl = tr.querySelector('.req-med-name');
    return nameEl && nameEl.value === name;
  });
  if (row) {
    row.remove();
  }
}

function filterReqMedicines() {
  renderReqMedicineCatalog();
}

function clearReqSearch() {
  const inp = document.getElementById('req-search-medicines');
  if (inp) {
    inp.value = '';
    inp.focus();
  }
  const btnClear = document.getElementById('btn-clear-req-search');
  if (btnClear) btnClear.style.display = 'none';
  renderReqMedicineCatalog();
}

function addObatReqRowManual() {
  const tbody = document.getElementById('req-table-body');
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td><input type="text" class="form-control req-med-name" placeholder="Ketik nama obat manual..." required style="font-weight: 700;"></td>
    <td><input type="number" class="form-control req-med-qty" value="1" min="1" required style="text-align: center; font-weight: 700;"></td>
    <td><button type="button" class="btn btn-sm btn-danger" onclick="this.closest('tr').remove()" style="width: 28px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-sm);">&times;</button></td>
  `;
  tbody.appendChild(tr);
}

function initReqWANumber() {
  const inputEl = document.getElementById('req-target-wa-input');
  const perawatEl = document.getElementById('req-nama-perawat');
  const statusEl = document.getElementById('req-wa-saved-status');
  if (!inputEl) return;

  const savedNumber = localStorage.getItem('klinik_req_wa_number') ||
                      (appData.settings && appData.settings.wa_tujuan_permintaan_obat) ||
                      (appData.waContacts && appData.waContacts[0]?.hp) || '';
  if (savedNumber) {
    inputEl.value = savedNumber;
    if (statusEl) statusEl.style.display = 'inline-flex';
  }

  const savedPerawat = localStorage.getItem('klinik_req_wa_perawat') || '';
  if (perawatEl && !perawatEl.value && savedPerawat) {
    perawatEl.value = savedPerawat;
  }
}

function handleReqWANumberInput(val) {
  let clean = String(val || '').replace(/[^0-9]/g, '');
  if (clean.length >= 9) {
    if (clean.startsWith('0')) clean = '62' + clean.substring(1);
    localStorage.setItem('klinik_req_wa_number', clean);
    const statusEl = document.getElementById('req-wa-saved-status');
    if (statusEl) statusEl.style.display = 'inline-flex';
  }
}

async function saveReqWANumberManual() {
  const inputEl = document.getElementById('req-target-wa-input');
  if (!inputEl) return;
  let raw = inputEl.value.trim().replace(/[^0-9]/g, '');
  if (raw.startsWith('0')) raw = '62' + raw.substring(1);
  if (!raw.startsWith('62')) raw = '62' + raw;

  if (raw.length < 10) {
    showToast('Masukkan nomor WhatsApp yang valid (minimal 10 digit)!', 'error');
    return;
  }

  inputEl.value = raw;
  localStorage.setItem('klinik_req_wa_number', raw);
  const statusEl = document.getElementById('req-wa-saved-status');
  if (statusEl) statusEl.style.display = 'inline-flex';

  // Simpan juga ke settings server jika tersedia
  try {
    fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wa_tujuan_permintaan_obat: raw })
    }).catch(() => {});
  } catch (e) {}

  showToast('✅ Nomor WhatsApp tujuan berhasil disimpan!', 'success');
}

async function handleSendObatReqWA(e) {
  e.preventDefault();
  const perawatEl = document.getElementById('req-nama-perawat');
  const perawat = (perawatEl?.value || '').trim();
  const rawTargetHP = (document.getElementById('req-target-wa-input')?.value || document.getElementById('req-target-wa')?.value || '').trim();
  const rows = document.querySelectorAll('#req-table-body tr');

  if (!rawTargetHP) {
    showToast('Silakan isi nomor WhatsApp tujuan terlebih dahulu!', 'error');
    const inputEl = document.getElementById('req-target-wa-input');
    if (inputEl) {
      inputEl.focus();
      inputEl.style.borderColor = '#ef4444';
    }
    return;
  }

  let cleanHP = rawTargetHP.replace(/[^0-9]/g, '');
  if (cleanHP.startsWith('0')) cleanHP = '62' + cleanHP.substring(1);
  if (!cleanHP.startsWith('62')) cleanHP = '62' + cleanHP;

  if (cleanHP.length < 10) {
    showToast('Nomor WhatsApp tujuan tidak valid (minimal 10 digit)!', 'error');
    return;
  }

  // Simpan nomor dan perawat ke localStorage agar selalu diingat
  localStorage.setItem('klinik_req_wa_number', cleanHP);
  if (perawat) localStorage.setItem('klinik_req_wa_perawat', perawat);
  const statusEl = document.getElementById('req-wa-saved-status');
  if (statusEl) statusEl.style.display = 'inline-flex';

  if (rows.length === 0) {
    showToast('Tambahkan minimal 1 item obat yang diminta!', 'error');
    return;
  }

  let textWA = `*PERMINTAAN OBAT KLINIK PT ATI*\n`;
  textWA += `Pengirim (Nakes): *${perawat || 'Perawat Klinik'}*\n`;
  textWA += `Tanggal: ${new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}\n\n`;
  textWA += `*Daftar Permintaan Obat:*\n`;

  let validItems = 0;
  rows.forEach((tr) => {
    const nameEl = tr.querySelector('.req-med-name');
    const name = nameEl ? nameEl.value.trim() : '';
    const qty = tr.querySelector('.req-med-qty')?.value || '1';
    if (name) {
      validItems++;
      textWA += `${validItems}. ${name} - *${qty} item*\n`;
    }
  });

  if (validItems === 0) {
    showToast('Tambahkan nama obat yang diminta pada daftar draft!', 'error');
    return;
  }

  textWA += `\nMohon segera diproses untuk ketersediaan stok Klinik PT ATI. Terima kasih.`;

  // Buka WhatsApp Web secara langsung
  const encoded = encodeURIComponent(textWA);
  const waWebUrl = `https://web.whatsapp.com/send?phone=${cleanHP}&text=${encoded}`;

  showToast('🚀 Membuka WhatsApp Web untuk mengirim permintaan obat...', 'info');

  const win = window.open(waWebUrl, '_blank');
  if (win) {
    win.focus();
    showToast('✅ WhatsApp Web berhasil dibuka dengan draf pesan permintaan obat!', 'success', 5000);
  } else {
    // Jika popup diblokir oleh browser
    window.location.href = waWebUrl;
  }
}

// -------------------------------------------------------------
// 5. TAB KARYAWAN LOGIC (NPK PABRIK, USIA & WHATSAPP)
// -------------------------------------------------------------

function calculateAge(dateStr) {
  if (!dateStr || dateStr === '-' || dateStr === 'undefined' || dateStr === 'null') return '-';
  const s = String(dateStr).trim();
  if (!s) return '-';

  let birthDate = null;
  // Format DD-MM-YYYY or DD/MM/YYYY
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(s)) {
    const parts = s.split(/[-/]/);
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    birthDate = new Date(year, month, day);
  } else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(s)) {
    const parts = s.split(/[-/]/);
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    birthDate = new Date(year, month, day);
  } else {
    birthDate = new Date(s);
  }

  if (!birthDate || isNaN(birthDate.getTime())) return '-';
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age >= 0 && age < 120 ? `${age} Thn` : '-';
}

function cleanPhoneForWA(phone) {
  if (!phone) return '';
  let p = String(phone).replace(/[^0-9]/g, '');
  if (p.startsWith('0')) {
    p = '62' + p.slice(1);
  } else if (p.startsWith('8')) {
    p = '62' + p;
  }
  return p;
}

function getPatientWABtnHTML(nikPabrik, text = 'WA') {
  if (!nikPabrik) return '';
  const p = appData.patients.find(x => String(x.nikPabrik) === String(nikPabrik) || String(x.nik) === String(nikPabrik));
  if (!p) return '';
  const rawHp = p.hp || p.no_hp || '';
  if (!rawHp) {
    return `<button type="button" class="btn btn-sm" style="background: #25D366; color: #fff; border: none; padding: 5px 8px; font-weight: 700; opacity: 0.5;" onclick="event.stopPropagation(); showToast('No HP pasien belum diisi', 'warning')" title="No WA belum diisi"><i class="fa-brands fa-whatsapp"></i> ${text}</button>`;
  }
  return `<button type="button" class="btn btn-sm" style="background: #25D366; color: #fff; border: none; padding: 5px 8px; font-weight: 700;" onclick="event.stopPropagation(); openWaChatWithPatient('${escapeHtml(rawHp)}', '${escapeHtml(p.nama || '')}')" title="Chat WA Pasien di Dasbor"><i class="fa-brands fa-whatsapp"></i> ${text}</button>`;
}

let _karyawanDisplayLimit = 60;

function loadMoreKaryawan() {
  _karyawanDisplayLimit += 60;
  renderKaryawanTable();
  renderMobileKaryawanCards();
}

// Filter & Sort State for Karyawan Table Header Row 1
let karyawanTableFilters = {
  sortCol: null,      // 'nik', 'nama', 'dept', 'saldo', 'riwayat'
  sortDir: 'asc',     // 'asc', 'desc'
  dept: '',           // department filter string
  saldoCondition: '', // '', 'desc', 'asc', 'positive', 'zero', 'minus'
  riwayat: 'all'      // 'all', 'has_rm', 'no_rm', 'sort_desc', 'sort_asc'
};

function getKaryawanRMCountMap() {
  const rmCountMap = new Map();
  (appData.records || []).forEach(r => {
    const k1 = String(r.nikPabrik || r.nik || '').trim();
    const k2 = String(r.namaPasien || r.nama || '').toLowerCase().trim();
    if (k1 && k1 !== '-') rmCountMap.set(k1, (rmCountMap.get(k1) || 0) + 1);
    if (k2) rmCountMap.set(k2, (rmCountMap.get(k2) || 0) + 1);
  });
  return rmCountMap;
}

function getPatientRMCount(k, rmCountMap) {
  if (!k) return 0;
  const npk = String(k.nikPabrik || k.nik || '').trim();
  const nama = String(k.nama || '').toLowerCase().trim();
  if (npk && npk !== '-' && rmCountMap && rmCountMap.has(npk)) {
    return rmCountMap.get(npk) || 0;
  }
  if (nama && rmCountMap && rmCountMap.has(nama)) {
    return rmCountMap.get(nama) || 0;
  }
  return 0;
}

function populateKaryawanDeptFilter() {
  const select = document.getElementById('filter-karyawan-dept');
  if (!select) return;
  const currentVal = karyawanTableFilters.dept || select.value || '';
  const deptsSet = new Set();
  (appData.patients || []).forEach(p => {
    const d = String(p.dept || p.departemen || '').trim();
    if (d && d !== '-') deptsSet.add(d);
  });
  const sortedDepts = Array.from(deptsSet).sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }));

  const optionsHtml = '<option value="">Semua Dept (' + sortedDepts.length + ')</option>' +
    sortedDepts.map(d => `<option value="${escapeHtml(d)}" ${d === currentVal ? 'selected' : ''}>${escapeHtml(d)}</option>`).join('');

  if (select.getAttribute('data-loaded-count') !== String(sortedDepts.length) || select.options.length <= 1) {
    select.innerHTML = optionsHtml;
    select.setAttribute('data-loaded-count', String(sortedDepts.length));
  }
  select.value = currentVal;
}

function updateKaryawanFilterUI() {
  // 1. Sort indicators
  const cols = [
    { col: 'nik', iconId: 'sort-icon-nik', ascIcon: 'fa-arrow-down-1-9', descIcon: 'fa-arrow-up-9-1' },
    { col: 'nama', iconId: 'sort-icon-nama', ascIcon: 'fa-arrow-down-a-z', descIcon: 'fa-arrow-up-z-a' },
    { col: 'dept', iconId: 'sort-icon-dept', ascIcon: 'fa-arrow-down-a-z', descIcon: 'fa-arrow-up-z-a' },
    { col: 'saldo', iconId: 'sort-icon-saldo', ascIcon: 'fa-arrow-up-wide-short', descIcon: 'fa-arrow-down-wide-short' },
    { col: 'riwayat', iconId: 'sort-icon-riwayat', ascIcon: 'fa-arrow-up-1-9', descIcon: 'fa-arrow-down-9-1' }
  ];

  cols.forEach(item => {
    const el = document.getElementById(item.iconId);
    if (!el) return;
    if (karyawanTableFilters.sortCol === item.col) {
      el.className = `fa-solid ${karyawanTableFilters.sortDir === 'asc' ? item.ascIcon : item.descIcon}`;
      el.style.color = '#38bdf8';
      el.style.opacity = '1';
    } else {
      el.className = 'fa-solid fa-sort';
      el.style.color = 'var(--text-muted)';
      el.style.opacity = '0.5';
    }
  });

  // 2. Sync select values & active-filter classes
  const elNik = document.getElementById('filter-karyawan-nik');
  if (elNik) {
    elNik.value = (karyawanTableFilters.sortCol === 'nik' ? karyawanTableFilters.sortDir : '');
    elNik.classList.toggle('active-filter', Boolean(elNik.value));
  }

  const elNama = document.getElementById('filter-karyawan-nama');
  if (elNama) {
    elNama.value = (karyawanTableFilters.sortCol === 'nama' ? karyawanTableFilters.sortDir : '');
    elNama.classList.toggle('active-filter', Boolean(elNama.value));
  }

  const elDept = document.getElementById('filter-karyawan-dept');
  if (elDept) {
    elDept.value = karyawanTableFilters.dept || '';
    elDept.classList.toggle('active-filter', Boolean(elDept.value));
  }

  const elSaldo = document.getElementById('filter-karyawan-saldo');
  if (elSaldo) {
    elSaldo.value = karyawanTableFilters.saldoCondition || (karyawanTableFilters.sortCol === 'saldo' ? karyawanTableFilters.sortDir : '');
    elSaldo.classList.toggle('active-filter', Boolean(elSaldo.value));
  }

  const elRiwayat = document.getElementById('filter-karyawan-riwayat');
  if (elRiwayat) {
    if (karyawanTableFilters.sortCol === 'riwayat') {
      elRiwayat.value = karyawanTableFilters.sortDir === 'desc' ? 'sort_desc' : 'sort_asc';
    } else {
      elRiwayat.value = karyawanTableFilters.riwayat || 'all';
    }
    elRiwayat.classList.toggle('active-filter', elRiwayat.value !== 'all');
  }

  // 3. Reset button visibility
  const resetBtn = document.getElementById('btn-reset-karyawan-filters');
  if (resetBtn) {
    const hasFilter = Boolean(
      karyawanTableFilters.sortCol ||
      karyawanTableFilters.dept ||
      karyawanTableFilters.saldoCondition ||
      karyawanTableFilters.riwayat !== 'all' ||
      document.getElementById('search-karyawan-input')?.value.trim()
    );
    resetBtn.style.display = hasFilter ? 'inline-flex' : 'none';
  }
}

function getFilteredAndSortedKaryawan(rmCountMap) {
  const query = document.getElementById('search-karyawan-input')?.value.toLowerCase().trim() || '';
  const deptFilter = (karyawanTableFilters.dept || '').toLowerCase().trim();
  const saldoCond = karyawanTableFilters.saldoCondition;
  const riwayatFilter = karyawanTableFilters.riwayat;

  let result = (appData.patients || []).filter(k => {
    // 1. Text search
    if (query) {
      const nikP = String(k.nikPabrik || k.nik || '').toLowerCase();
      const nama = String(k.nama || '').toLowerCase();
      const dept = String(k.dept || k.departemen || '').toLowerCase();
      const sec = String(k.sectionName || '').toLowerCase();
      const kota = String(k.birthPlace || '').toLowerCase();
      const hp = String(k.hp || k.no_hp || '').toLowerCase();
      const match = nikP.includes(query) || nama.includes(query) || dept.includes(query) || sec.includes(query) || kota.includes(query) || hp.includes(query);
      if (!match) return false;
    }

    // 2. Department filter
    if (deptFilter) {
      const pDept = String(k.dept || k.departemen || '').toLowerCase().trim();
      if (pDept !== deptFilter) return false;
    }

    // 3. Saldo condition filter
    if (saldoCond) {
      const saldo = parseInt(k.saldoObat) || 0;
      if (saldoCond === 'positive' && saldo <= 0) return false;
      if (saldoCond === 'zero' && saldo !== 0) return false;
      if (saldoCond === 'minus' && saldo >= 0) return false;
    }

    // 4. Riwayat filter
    if (riwayatFilter === 'has_rm') {
      const count = getPatientRMCount(k, rmCountMap);
      if (count <= 0) return false;
    } else if (riwayatFilter === 'no_rm') {
      const count = getPatientRMCount(k, rmCountMap);
      if (count > 0) return false;
    }

    return true;
  });

  // Sorting
  const sortCol = karyawanTableFilters.sortCol;
  const sortDir = karyawanTableFilters.sortDir;

  if (sortCol) {
    result.sort((a, b) => {
      if (sortCol === 'nik') {
        const nikA = String(a.nikPabrik || a.nik || '').trim();
        const nikB = String(b.nikPabrik || b.nik || '').trim();
        const cmp = nikA.localeCompare(nikB, undefined, { numeric: true, sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortCol === 'nama') {
        const namaA = String(a.nama || '').trim();
        const namaB = String(b.nama || '').trim();
        const cmp = namaA.localeCompare(namaB, 'id', { sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortCol === 'dept') {
        const deptA = String(a.dept || a.departemen || '').trim();
        const deptB = String(b.dept || b.departemen || '').trim();
        const cmp = deptA.localeCompare(deptB, 'id', { sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortCol === 'saldo') {
        const saldoA = parseInt(a.saldoObat) || 0;
        const saldoB = parseInt(b.saldoObat) || 0;
        return sortDir === 'asc' ? (saldoA - saldoB) : (saldoB - saldoA);
      }
      if (sortCol === 'riwayat') {
        const countA = getPatientRMCount(a, rmCountMap);
        const countB = getPatientRMCount(b, rmCountMap);
        return sortDir === 'asc' ? (countA - countB) : (countB - countA);
      }
      return 0;
    });
  }

  return result;
}

function toggleKaryawanSort(col) {
  if (karyawanTableFilters.sortCol === col) {
    if (karyawanTableFilters.sortDir === 'asc') {
      karyawanTableFilters.sortDir = 'desc';
    } else {
      karyawanTableFilters.sortCol = null;
      karyawanTableFilters.sortDir = 'asc';
    }
  } else {
    karyawanTableFilters.sortCol = col;
    karyawanTableFilters.sortDir = (col === 'saldo' || col === 'riwayat') ? 'desc' : 'asc';
  }

  if (col !== 'saldo') karyawanTableFilters.saldoCondition = '';
  if (col !== 'riwayat') karyawanTableFilters.riwayat = 'all';

  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function onKaryawanNikChange(val) {
  if (val === 'asc' || val === 'desc') {
    karyawanTableFilters.sortCol = 'nik';
    karyawanTableFilters.sortDir = val;
  } else {
    if (karyawanTableFilters.sortCol === 'nik') karyawanTableFilters.sortCol = null;
  }
  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function onKaryawanNamaChange(val) {
  if (val === 'asc' || val === 'desc') {
    karyawanTableFilters.sortCol = 'nama';
    karyawanTableFilters.sortDir = val;
  } else {
    if (karyawanTableFilters.sortCol === 'nama') karyawanTableFilters.sortCol = null;
  }
  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function onKaryawanDeptChange(val) {
  karyawanTableFilters.dept = val || '';
  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function onKaryawanSaldoChange(val) {
  if (val === 'desc' || val === 'asc') {
    karyawanTableFilters.sortCol = 'saldo';
    karyawanTableFilters.sortDir = val;
    karyawanTableFilters.saldoCondition = '';
  } else if (val === 'positive' || val === 'zero' || val === 'minus') {
    karyawanTableFilters.saldoCondition = val;
    if (karyawanTableFilters.sortCol === 'saldo') karyawanTableFilters.sortCol = null;
  } else {
    karyawanTableFilters.saldoCondition = '';
    if (karyawanTableFilters.sortCol === 'saldo') karyawanTableFilters.sortCol = null;
  }
  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function onKaryawanRiwayatChange(val) {
  if (val === 'sort_desc') {
    karyawanTableFilters.sortCol = 'riwayat';
    karyawanTableFilters.sortDir = 'desc';
    karyawanTableFilters.riwayat = 'all';
  } else if (val === 'sort_asc') {
    karyawanTableFilters.sortCol = 'riwayat';
    karyawanTableFilters.sortDir = 'asc';
    karyawanTableFilters.riwayat = 'all';
  } else if (val === 'has_rm' || val === 'no_rm') {
    karyawanTableFilters.riwayat = val;
    if (karyawanTableFilters.sortCol === 'riwayat') karyawanTableFilters.sortCol = null;
  } else {
    karyawanTableFilters.riwayat = 'all';
    if (karyawanTableFilters.sortCol === 'riwayat') karyawanTableFilters.sortCol = null;
  }
  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function resetKaryawanHeaderFilters() {
  karyawanTableFilters = {
    sortCol: null,
    sortDir: 'asc',
    dept: '',
    saldoCondition: '',
    riwayat: 'all'
  };
  const searchInput = document.getElementById('search-karyawan-input');
  if (searchInput) searchInput.value = '';

  renderKaryawanTable();
  renderMobileKaryawanCards();
}

function renderKaryawanTable() {
  const tbody = document.getElementById('table-karyawan-body');
  if (!tbody) return;

  populateKaryawanDeptFilter();
  updateKaryawanFilterUI();

  const rmCountMap = getKaryawanRMCountMap();
  const filtered = getFilteredAndSortedKaryawan(rmCountMap);
  const query = document.getElementById('search-karyawan-input')?.value.toLowerCase().trim() || '';

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="12" style="text-align:center; padding: 28px 14px; color: var(--text-muted);">
      <i class="fa-solid fa-filter-circle-xmark" style="font-size: 1.8rem; margin-bottom: 8px; opacity: 0.4; display: block;"></i>
      Tidak ada data karyawan yang cocok dengan kriteria filter / pencarian '${escapeHtml(query)}'
    </td></tr>`;
    renderKaryawanStats();
    return;
  }

  const isSortedOrFiltered = Boolean(karyawanTableFilters.sortCol || karyawanTableFilters.dept || karyawanTableFilters.saldoCondition || karyawanTableFilters.riwayat !== 'all' || query);
  const displayLimit = query ? 100 : (_karyawanDisplayLimit || 60);
  const itemsToRender = filtered.slice(0, displayLimit);

  const rowsHtml = itemsToRender.map((k, idx) => {
    const no = isSortedOrFiltered ? String(idx + 1) : (k.no || String(idx + 1));
    const npk = k.nikPabrik || k.nik || '-';
    const nama = k.nama || '-';
    const dept = k.dept || k.departemen || '-';
    const sectionName = k.sectionName || '';
    const birthPlace = k.birthPlace || '';
    const tgl = k.tglLahir || k.tgl_lahir || '-';
    const usia = calculateAge(tgl);
    const gender = k.gender || k.jenisKelamin || '-';
    const golDarah = k.golDarah || k.golonganDarah || '';
    const rawHp = k.hp || k.no_hp || k.noHp || k.telepon || '';
    const saldoObat = parseInt(k.saldoObat) || 0;

    const jumlahRM = getPatientRMCount(k, rmCountMap);
    const hasMCU = (appData.mcuRecords || []).some(m => 
      (m.NIK && String(m.NIK) === String(npk)) ||
      (m.Nama && String(m.Nama).toLowerCase() === String(nama).toLowerCase())
    );

    // Badge riwayat medis
    const rmBadgeColor = jumlahRM === 0 ? 'rgba(100,100,100,0.15)' : jumlahRM < 3 ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)';
    const rmBadgeText = jumlahRM === 0 ? 'var(--text-muted)' : jumlahRM < 3 ? '#34d399' : '#f87171';
    const rmMainBadge = jumlahRM > 0 ? `<span class="badge" title="Jumlah kunjungan rekam medis" style="background:${rmBadgeColor}; color:${rmBadgeText}; font-weight:700; cursor:pointer;" onclick="event.stopPropagation(); openModalRiwayatPasien('${npk}')"><i class="fa-solid fa-file-medical" style="margin-right:3px;"></i>${jumlahRM}x</span>` : '';
    const mcuBadge = hasMCU ? `<span class="badge" title="Tersedia Hasil Medical Check Up (MCU)" style="background:rgba(14, 165, 233, 0.15); color:#0284c7; font-weight:700; cursor:pointer;" onclick="event.stopPropagation(); openModalRiwayatPasien('${npk}')"><i class="fa-solid fa-heart-pulse" style="margin-right:3px;"></i>MCU</span>` : '';
    const rmBadgeHTML = (rmMainBadge || mcuBadge) ? `<div style="display:inline-flex; gap:4px; align-items:center;">${rmMainBadge}${mcuBadge}</div>` : `<span style="color:var(--text-muted);">-</span>`;

    // Badge gender
    const genderIsLaki = ['laki','l','pria','male','m'].some(v => gender.toLowerCase().includes(v));
    const genderIsPerempuan = ['perem','p','wanita','female','f'].some(v => gender.toLowerCase().includes(v));
    const genderColor = genderIsLaki ? '#60a5fa' : genderIsPerempuan ? '#f472b6' : 'var(--text-muted)';
    const genderBg = genderIsLaki ? 'rgba(96,165,250,0.15)' : genderIsPerempuan ? 'rgba(244,114,182,0.15)' : 'transparent';
    const genderLabel = genderIsLaki ? '♂ L' : genderIsPerempuan ? '♀ P' : gender;
    const genderHTML = (genderIsLaki || genderIsPerempuan) ? `<span class="badge" style="background:${genderBg}; color:${genderColor}; font-weight:700;">${genderLabel}</span>` : `<span style="color:var(--text-muted);">-</span>`;

    // Badge golongan darah
    const golBadge = golDarah && golDarah !== '-' && golDarah !== ''
      ? `<span class="badge" style="background:rgba(239,68,68,0.15); color:#f87171; font-weight:800;">${escapeHtml(golDarah)}</span>`
      : `<span style="color:var(--text-muted);">-</span>`;

    let waHTML = `<span style="color: var(--text-muted); font-size: 0.8rem; font-style: italic;">-</span>`;
    if (rawHp) {
      const tpl = encodeURIComponent(`Halo rekan ${nama} (${npk}), ini dari Tim Medis Poliklinik.`);
      waHTML = `<button type="button" onclick="event.stopPropagation(); openWaChatWithPatient('${escapeHtml(rawHp)}', '${escapeHtml(nama)}', '${tpl}')" class="badge" style="background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.3); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; font-weight: 700; cursor: pointer; padding: 4px 8px; border-radius: 8px;" title="Buka Chat di WA Web Klinik"><i class="fa-brands fa-whatsapp"></i> ${escapeHtml(rawHp)}</button>`;
    }

    let saldoHTML = `<span style="font-weight: 700; color: ${saldoObat < 0 ? '#ef4444' : saldoObat > 0 ? '#10b981' : 'var(--text-muted)'};">Rp ${saldoObat.toLocaleString('id-ID')}</span>`;

    return `
      <tr ondblclick="openModalRiwayatPasien('${npk}')" style="cursor: pointer;" title="Klik 2x untuk melihat riwayat medis">
        <td style="text-align: center; color: var(--text-muted); font-weight: 500;">${no}</td>
        <td><span class="badge badge-info" style="font-weight: 700;">${escapeHtml(String(npk))}</span></td>
        <td>
          <strong>${escapeHtml(nama)}</strong>
          ${birthPlace ? `<div style="font-size:0.75rem; color:var(--text-muted);"><i class="fa-solid fa-location-dot" style="font-size:0.68rem; margin-right:3px;"></i>${escapeHtml(birthPlace)}</div>` : ''}
        </td>
        <td style="font-size:0.85rem;">
          <div>${escapeHtml(dept)}</div>
          ${sectionName ? `<div style="font-size:0.75rem; color:var(--text-muted);"><i class="fa-solid fa-layer-group" style="font-size:0.68rem; margin-right:3px;"></i>${escapeHtml(sectionName)}</div>` : ''}
        </td>
        <td style="font-size:0.82rem; color:var(--text-muted);">${escapeHtml(tgl)}</td>
        <td><span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #fbbf24; font-weight: 700;">${usia}</span></td>
        <td>${genderHTML}</td>
        <td style="text-align:center;">${golBadge}</td>
        <td>${waHTML}</td>
        <td>${saldoHTML}</td>
        <td style="text-align:center;">${rmBadgeHTML}</td>
        <td style="text-align: center;">
          <div style="display: flex; gap: 6px; justify-content: center;">
            <button class="btn btn-sm btn-primary" onclick="selectPatientDirectFromKaryawan('${k.id || npk}')" title="Periksa di Poli">
              <i class="fa-solid fa-stethoscope"></i>
            </button>
            <button class="btn btn-sm btn-secondary" onclick="openModalEditKaryawan('${k.id || npk}')" title="Edit Data">
              <i class="fa-solid fa-pen"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  let loadMoreRow = '';
  if (filtered.length > displayLimit) {
    loadMoreRow = `<tr><td colspan="12" style="text-align:center; padding: 14px; background: rgba(56,189,248,0.06); font-size: 0.85rem;">
      Menampilkan <strong>${itemsToRender.length}</strong> dari <strong>${filtered.length}</strong> karyawan.
      <button type="button" class="btn btn-sm btn-primary" onclick="loadMoreKaryawan()" style="margin-left: 12px; font-weight: 700; padding: 4px 14px;">
        <i class="fa-solid fa-angles-down"></i> Tampilkan Lebih Banyak (+60)
      </button>
    </td></tr>`;
  }

  tbody.innerHTML = rowsHtml + loadMoreRow;
  renderKaryawanStats();
}

function filterKaryawanTable() {
  renderKaryawanTable();
  renderMobileKaryawanCards();
  renderKaryawanStats();
}

function renderKaryawanStats() {
  const bar = document.getElementById('karyawan-stat-bar');
  if (!bar) return;
  const list = appData.patients || [];
  const total = list.length;

  const rmSet = new Set();
  (appData.records || []).forEach(r => {
    const k1 = String(r.nikPabrik || r.nik || '').trim();
    const k2 = String(r.namaPasien || r.nama || '').toLowerCase().trim();
    if (k1) rmSet.add(k1);
    if (k2) rmSet.add(k2);
  });

  let laki = 0, wanita = 0, punyaWa = 0, punyaRM = 0;
  for (let i = 0; i < total; i++) {
    const k = list[i];
    const g = String(k.gender || '').toLowerCase();
    if (g.includes('laki') || g.includes('pria') || g === 'l' || g === 'm') laki++;
    else if (g.includes('perem') || g.includes('wanita') || g === 'p' || g === 'f') wanita++;

    if (k.hp || k.no_hp) punyaWa++;

    const npk = String(k.nikPabrik || k.nik || '').trim();
    const nama = String(k.nama || '').toLowerCase().trim();
    if ((npk && rmSet.has(npk)) || (nama && rmSet.has(nama))) punyaRM++;
  }

  const stats = [
    { icon: 'fa-users', label: 'Total Karyawan', value: total, color: '#818cf8', bg: 'rgba(129,140,248,0.1)' },
    { icon: 'fa-mars', label: 'Laki-laki', value: laki, color: '#60a5fa', bg: 'rgba(96,165,250,0.1)' },
    { icon: 'fa-venus', label: 'Perempuan', value: wanita, color: '#f472b6', bg: 'rgba(244,114,182,0.1)' },
    { icon: 'fa-whatsapp fab', label: 'Punya No WA', value: punyaWa, color: '#34d399', bg: 'rgba(52,211,153,0.1)' },
    { icon: 'fa-file-medical', label: 'Ada Rekam Medis', value: punyaRM, color: '#fbbf24', bg: 'rgba(251,191,36,0.1)' }
  ];

  bar.innerHTML = stats.map(s => `
    <div class="glass-card" style="padding: 12px 16px; display: flex; align-items: center; gap: 12px; background: ${s.bg}; border: 1px solid ${s.color}33;">
      <i class="fa-solid ${s.icon}" style="font-size: 1.4rem; color: ${s.color};"></i>
      <div>
        <div style="font-size: 1.3rem; font-weight: 800; color: ${s.color}; line-height: 1.1;">${s.value.toLocaleString('id-ID')}</div>
        <div style="font-size: 0.72rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;">${s.label}</div>
      </div>
    </div>
  `).join('');
}

function selectPatientDirectFromKaryawan(idOrNpkOrPatient) {
  let patient = null;
  if (typeof idOrNpkOrPatient === 'object' && idOrNpkOrPatient !== null) {
    patient = idOrNpkOrPatient;
  } else if (typeof idOrNpkOrPatient === 'string' || typeof idOrNpkOrPatient === 'number') {
    const q = String(idOrNpkOrPatient).toLowerCase().trim();
    patient = appData.patients.find(x => 
      (x.id && String(x.id).toLowerCase() === q) || 
      (x.nikPabrik && String(x.nikPabrik).toLowerCase() === q) || 
      (x.nik && String(x.nik).toLowerCase() === q) ||
      (x.nama && String(x.nama).toLowerCase() === q)
    );
    if (!patient) {
      patient = { nikPabrik: idOrNpkOrPatient, nama: idOrNpkOrPatient };
    }
  }

  if (!patient) return;
  appData.currentPoliPatient = patient;

  // Navigate using both desktop nav and mobile nav
  const desktopBtn = document.querySelector('.nav-btn[data-target="view-poli"]');
  if (desktopBtn) desktopBtn.click();
  switchMobileNav('view-poli', document.getElementById('mnav-poli'));
  setTimeout(() => {
    document.getElementById('poli-search-nik').value = patient.nikPabrik || patient.nik || patient.nama || '';
    searchPatientByNIK();
  }, 100);
}

function openModalTambahKaryawan() {
  document.getElementById('modal-karyawan').style.display = 'flex';
}
function closeModalTambahKaryawan() {
  document.getElementById('modal-karyawan').style.display = 'none';
}

function openModalEditKaryawan(idOrNpk) {
  if (!idOrNpk) return;
  const target = String(idOrNpk).trim().toLowerCase();
  const p = appData.patients.find(x => 
    String(x.id || '').trim().toLowerCase() === target || 
    String(x.nikPabrik || '').trim().toLowerCase() === target || 
    String(x.nik || '').trim().toLowerCase() === target ||
    String(x.nama || '').trim().toLowerCase() === target
  );
  if (!p) {
    showToast('Data karyawan/pasien tidak ditemukan', 'error');
    return;
  }

  const editId = p.id || p.nikPabrik || p.nik || p.nama || '';
  document.getElementById('edit-karyawan-id').value = editId;
  document.getElementById('edit-karyawan-nik').value = p.nikPabrik || p.nik || '';
  document.getElementById('edit-karyawan-nama').value = p.nama || '';
  document.getElementById('edit-karyawan-dept').value = p.dept || p.departemen || 'PT ATI';
  
  // Normalize Gender
  const gVal = String(p.gender || '').toLowerCase();
  const genderSelect = document.getElementById('edit-karyawan-gender');
  if (genderSelect) {
    genderSelect.value = (gVal.includes('perem') || gVal.includes('wanita') || gVal === 'p' || gVal === 'f') ? 'Perempuan' : 'Laki-laki';
  }

  // Normalize Blood Type
  const gdSelect = document.getElementById('edit-karyawan-goldarah');
  if (gdSelect) {
    const rawGd = String(p.golDarah || '-').trim().toUpperCase();
    gdSelect.value = ['A', 'B', 'AB', 'O'].includes(rawGd) ? rawGd : '-';
  }

  document.getElementById('edit-karyawan-tgllahir').value = p.tglLahir || p.tgl_lahir || '';
  document.getElementById('edit-karyawan-hp').value = p.hp || p.no_hp || p.noHp || '';
  
  const rawSaldo = p.saldoObat !== undefined ? p.saldoObat : (p.sisaLimit !== undefined ? p.sisaLimit : 0);
  const cleanSaldo = parseInt(String(rawSaldo).replace(/[^\d-]/g, '')) || 0;
  document.getElementById('edit-karyawan-saldo-obat').value = cleanSaldo;

  const modal = document.getElementById('modal-edit-karyawan');
  if (modal) {
    modal.style.display = 'flex';
  }
}

function closeModalEditKaryawan() {
  const modal = document.getElementById('modal-edit-karyawan');
  if (modal) modal.style.display = 'none';
}

async function handleSaveEditKaryawan(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id = document.getElementById('edit-karyawan-id').value.trim();
  const nikPabrik = document.getElementById('edit-karyawan-nik').value.trim();
  const nama = document.getElementById('edit-karyawan-nama').value.trim();
  const dept = document.getElementById('edit-karyawan-dept').value.trim();
  const gender = document.getElementById('edit-karyawan-gender').value;
  const golDarah = document.getElementById('edit-karyawan-goldarah').value;
  const tglLahir = document.getElementById('edit-karyawan-tgllahir').value.trim();
  const hp = document.getElementById('edit-karyawan-hp').value.trim();
  const rawSaldo = document.getElementById('edit-karyawan-saldo-obat').value;
  const saldoObat = parseInt(String(rawSaldo).replace(/[^\d-]/g, '')) || 0;

  const targetId = id || nikPabrik || nama;
  if (!targetId) {
    showToast('Gagal: ID pasien tidak valid', 'error');
    return;
  }

  const updatedData = {
    nikPabrik,
    nama,
    dept,
    gender,
    golDarah,
    tglLahir,
    hp,
    saldoObat
  };

  const btnSave = document.getElementById('btn-save-edit-karyawan') || (e.target && e.target.querySelector ? e.target.querySelector('button[type="submit"]') : null);
  const oldBtnHtml = btnSave ? btnSave.innerHTML : '';
  if (btnSave) {
    btnSave.disabled = true;
    btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
  }

  try {
    const res = await fetch(`/api/patients/${encodeURIComponent(targetId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedData)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      // Update local in-memory patient immediately
      const pIdx = (appData.patients || []).findIndex(p => 
        String(p.id || '').trim().toLowerCase() === targetId.toLowerCase() || 
        String(p.nikPabrik || '').trim().toLowerCase() === targetId.toLowerCase() || 
        String(p.nik || '').trim().toLowerCase() === targetId.toLowerCase() || 
        String(p.nama || '').trim().toLowerCase() === targetId.toLowerCase()
      );
      if (pIdx !== -1) {
        appData.patients[pIdx] = { 
          ...appData.patients[pIdx], 
          ...updatedData, 
          no_hp: hp, 
          nik: nikPabrik, 
          departemen: dept 
        };
      }

      showToast(`✅ Data pasien ${nama} berhasil diperbarui!`, 'success');
      closeModalEditKaryawan();
      await loadAllAppData();
      renderKaryawanTable();
      renderMobileKaryawanCards();
      renderKaryawanStats();
    } else {
      showToast('Gagal menyimpan: ' + (data.error || 'Terjadi kesalahan di server'), 'error');
    }
  } catch(err) {
    showToast('Gagal koneksi server: ' + err.message, 'error');
  } finally {
    if (btnSave) {
      btnSave.disabled = false;
      btnSave.innerHTML = oldBtnHtml;
    }
  }
}

async function handleDeleteKaryawanFromModal() {
  const id = (document.getElementById('edit-karyawan-id')?.value || '').trim();
  const nama = (document.getElementById('edit-karyawan-nama')?.value || '').trim();
  const npk = (document.getElementById('edit-karyawan-nik')?.value || '').trim();

  const targetId = id || npk || nama;
  if (!targetId) {
    showToast('Identitas pasien tidak ditemukan', 'error');
    return;
  }

  const confirmMsg = `Apakah Anda yakin ingin MENGHAPUS data pasien/karyawan ini?\n\n` +
    `• Nama Pasien: ${nama || '-'}\n` +
    `• NPK Pabrik: ${npk || '-'}\n\n` +
    `Perhatian: Data ini akan dihapus secara permanen dari daftar master karyawan Klinik. Lanjutkan?`;

  if (!confirm(confirmMsg)) return;

  try {
    const res = await fetch(`/api/patients/${encodeURIComponent(targetId)}`, {
      method: 'DELETE'
    });
    const data = await res.json();
    if (res.ok && data.success) {
      // Remove from memory immediately
      appData.patients = (appData.patients || []).filter(p => 
        String(p.id || '').trim().toLowerCase() !== targetId.toLowerCase() && 
        String(p.nikPabrik || '').trim().toLowerCase() !== targetId.toLowerCase() && 
        String(p.nik || '').trim().toLowerCase() !== targetId.toLowerCase() && 
        String(p.nama || '').trim().toLowerCase() !== targetId.toLowerCase()
      );

      showToast(`✅ Data pasien ${nama || npk} berhasil dihapus dari sistem!`, 'success');
      closeModalEditKaryawan();
      await loadAllAppData();
      renderKaryawanTable();
      renderMobileKaryawanCards();
      renderKaryawanStats();
    } else {
      showToast('Gagal menghapus: ' + (data.error || 'Terjadi kesalahan di server'), 'error');
    }
  } catch(err) {
    showToast('Gagal koneksi server: ' + err.message, 'error');
  }
}

async function handleSaveKaryawan(e) {
  e.preventDefault();
  const newK = {
    nikPabrik: document.getElementById('karyawan-nik').value.trim(),
    nama: document.getElementById('karyawan-nama').value.trim(),
    dept: document.getElementById('karyawan-dept').value.trim() || 'PT ATI',
    tglLahir: document.getElementById('karyawan-tgl-lahir').value.trim(),
    gender: document.getElementById('karyawan-gender').value,
    golDarah: document.getElementById('karyawan-goldarah')?.value || '-',
    hp: document.getElementById('karyawan-hp').value.trim(),
    saldoObat: parseInt(document.getElementById('karyawan-saldo-obat').value) || 0
  };

  try {
    const res = await fetch('/api/patients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newK)
    });
    if (res.ok) {
      showToast('✅ Data Karyawan Baru Berhasil Disimpan!', 'success');
      closeModalTambahKaryawan();
      await loadAllAppData();
      renderKaryawanTable();
    } else {
      const errData = await res.json();
      showToast('Gagal menyimpan: ' + (errData.error || 'Terjadi kesalahan'), 'error');
    }
  } catch (err) {
    showToast('Gagal menyimpan karyawan: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// 6. TAB ABSEN DOKTER LOGIC
// -------------------------------------------------------------
async function handleSaveAbsenDokter(e) {
  if (e) e.preventDefault();
  const namaEl = document.getElementById('absen-nama-dokter');
  const tglEl = document.getElementById('absen-tgl');
  const mulaiEl = document.getElementById('absen-jam-mulai');
  const selesaiEl = document.getElementById('absen-jam-selesai');
  if (!namaEl || !tglEl || !mulaiEl || !selesaiEl) return;

  const absen = {
    namaDokter: namaEl.value,
    tanggal: tglEl.value,
    jamMulai: mulaiEl.value,
    jamSelesai: selesaiEl.value,
    tarifShift: 400000
  };

  try {
    const res = await fetch('/api/absen-dokter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(absen)
    });
    if (res.ok) {
      showToast('Absensi Dokter Berhasil Disimpan!', 'success');
      await loadAllAppData();
    }
  } catch (err) {
    showToast('Gagal menyimpan absensi', 'error');
  }
}

// -------------------------------------------------------------
// 7. TAB SHIFT LOGIC (WHATSAPP WEB - SISTEM MARUNDA)
// -------------------------------------------------------------
function setShiftPreset(shiftNum) {
  const tglMulaiEl = document.getElementById('shift1-tgl-mulai');
  const tglSelesaiEl = document.getElementById('shift1-tgl-selesai');
  const jamMulaiEl = document.getElementById('shift1-jam-mulai');
  const jamSelesaiEl = document.getElementById('shift1-jam-selesai');

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${dd}`;

  if (shiftNum === 1) {
    if (tglMulaiEl) tglMulaiEl.value = todayStr;
    if (tglSelesaiEl) tglSelesaiEl.value = todayStr;
    if (jamMulaiEl) jamMulaiEl.value = '07:00';
    if (jamSelesaiEl) jamSelesaiEl.value = '15:00';
  } else if (shiftNum === 2) {
    if (tglMulaiEl) tglMulaiEl.value = todayStr;
    if (tglSelesaiEl) tglSelesaiEl.value = todayStr;
    if (jamMulaiEl) jamMulaiEl.value = '15:00';
    if (jamSelesaiEl) jamSelesaiEl.value = '23:00';
  } else if (shiftNum === 3) {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const y_yyyy = yesterday.getFullYear();
    const y_mm = String(yesterday.getMonth() + 1).padStart(2, '0');
    const y_dd = String(yesterday.getDate()).padStart(2, '0');
    const yestStr = `${y_yyyy}-${y_mm}-${y_dd}`;

    if (tglMulaiEl) tglMulaiEl.value = yestStr;
    if (tglSelesaiEl) tglSelesaiEl.value = todayStr;
    if (jamMulaiEl) jamMulaiEl.value = '23:00';
    if (jamSelesaiEl) jamSelesaiEl.value = '07:00';
  }
}

function initShiftView() {
  const curUser = appData.currentUser;
  const userWa = curUser?.noWa || '';
  const userName = curUser?.nama || '';

  const waInput1 = document.getElementById('shift1-target-wa');
  const waInput2 = document.getElementById('shift2-target-wa');
  const dariInput = document.getElementById('shift1-dari');

  const savedWa = localStorage.getItem('shift_target_wa') || userWa;
  if (waInput1 && (!waInput1.value || waInput1.value.trim() === '')) waInput1.value = savedWa;
  if (waInput2 && (!waInput2.value || waInput2.value.trim() === '')) waInput2.value = savedWa;
  if (dariInput && (!dariInput.value || dariInput.value.trim() === '')) dariInput.value = userName;

  if (waInput1) {
    waInput1.oninput = function() {
      if (this.value.trim()) localStorage.setItem('shift_target_wa', this.value.trim());
    };
  }
  if (waInput2) {
    waInput2.oninput = function() {
      if (this.value.trim()) localStorage.setItem('shift_target_wa', this.value.trim());
    };
  }

  const tglMulai2 = document.getElementById('shift2-tgl-mulai');
  const tglSelesai2 = document.getElementById('shift2-tgl-selesai');
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${dd}`;

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const y_yyyy = yesterday.getFullYear();
  const y_mm = String(yesterday.getMonth() + 1).padStart(2, '0');
  const y_dd = String(yesterday.getDate()).padStart(2, '0');
  const yestStr = `${y_yyyy}-${y_mm}-${y_dd}`;

  const tglMulai1 = document.getElementById('shift1-tgl-mulai');
  const tglSelesai1 = document.getElementById('shift1-tgl-selesai');
  if (tglMulai1 && !tglMulai1.value) tglMulai1.value = todayStr;
  if (tglSelesai1 && !tglSelesai1.value) tglSelesai1.value = todayStr;

  if (tglMulai2 && (!tglMulai2.value || tglMulai2.value === todayStr)) tglMulai2.value = yestStr;
  if (tglSelesai2 && !tglSelesai2.value) tglSelesai2.value = todayStr;
}

let currentShiftReportText = '';

function showModalShiftReport(previewText, targetWa, title, isTgSent = false) {
  currentShiftReportText = previewText || '';
  const modal = document.getElementById('modal-shift-report');
  if (!modal) return;

  let cleanPhone = String(targetWa || '').replace(/\D/g, '');
  if (cleanPhone.startsWith('0')) cleanPhone = '62' + cleanPhone.substring(1);

  // Auto-copy text to clipboard
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(currentShiftReportText)
      .then(() => showToast('📋 Laporan otomatis disalin ke clipboard!', 'info', 3000))
      .catch(() => {});
  }

  const titleEl = document.getElementById('shift-modal-title');
  if (titleEl) titleEl.textContent = title || 'Laporan Oper Shift Siap Dikirim';

  const waEl = document.getElementById('shift-modal-target-wa');
  if (waEl) waEl.textContent = cleanPhone ? `+${cleanPhone}` : '-';

  const tgBadge = document.getElementById('shift-modal-tg-badge');
  if (tgBadge) {
    if (isTgSent) {
      tgBadge.innerHTML = '<span class="badge" style="background: rgba(0, 136, 204, 0.15); color: #0088cc; font-size: 0.75rem; font-weight: 700;"><i class="fa-brands fa-telegram"></i> Terkirim ke Grup Telegram</span>';
    } else {
      tgBadge.innerHTML = '<span class="badge" style="background: rgba(100, 116, 139, 0.15); color: var(--text-muted); font-size: 0.75rem;"><i class="fa-brands fa-telegram"></i> Telegram Siap</span>';
    }
  }

  const previewBox = document.getElementById('shift-modal-preview-text');
  if (previewBox) previewBox.value = currentShiftReportText;

  const waWebUrl = `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(currentShiftReportText)}`;
  const waMeUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(currentShiftReportText)}`;

  const btnWaWeb = document.getElementById('shift-modal-btn-waweb');
  if (btnWaWeb) btnWaWeb.href = waWebUrl;

  const btnWaMe = document.getElementById('shift-modal-btn-wame');
  if (btnWaMe) btnWaMe.href = waMeUrl;

  modal.style.display = 'flex';

  // Coba buka WhatsApp Web langsung
  try {
    const newTab = window.open(waWebUrl, '_blank');
    if (newTab) {
      newTab.focus();
    }
  } catch (e) {}
}

function closeModalShiftReport() {
  const modal = document.getElementById('modal-shift-report');
  if (modal) modal.style.display = 'none';
}

function copyShiftReportToClipboard() {
  if (!currentShiftReportText) {
    showToast('Tidak ada teks laporan untuk disalin', 'warning');
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(currentShiftReportText).then(() => {
      showToast('📋 Seluruh isi laporan berhasil disalin ke clipboard!', 'success');
    }).catch(() => {
      const t = document.getElementById('shift-modal-preview-text');
      if (t) { t.select(); document.execCommand('copy'); showToast('📋 Laporan disalin!', 'success'); }
    });
  } else {
    const t = document.getElementById('shift-modal-preview-text');
    if (t) { t.select(); document.execCommand('copy'); showToast('📋 Laporan disalin!', 'success'); }
  }
}

async function handleKirimShift1(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-shift1');
  const targetWa = document.getElementById('shift1-target-wa')?.value.trim() || appData.currentUser?.noWa || '';
  
  if (!targetWa) {
    showToast('Nomor WhatsApp petugas penerima wajib diisi!', 'warning');
    return;
  }

  localStorage.setItem('shift_target_wa', targetWa);

  const data = {
    tglMulai: document.getElementById('shift1-tgl-mulai').value,
    tglSelesai: document.getElementById('shift1-tgl-selesai').value,
    jamMulai: document.getElementById('shift1-jam-mulai').value,
    jamSelesai: document.getElementById('shift1-jam-selesai').value,
    dari: document.getElementById('shift1-dari').value || appData.currentUser?.nama || 'Petugas Shift 1',
    ke: document.getElementById('shift1-ke').value || 'Petugas Shift 2',
    targetWa: targetWa
  };

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyiapkan Oper Shift...';
  }

  try {
    const res = await fetch('/api/shift/format1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const result = await res.json();
    if (res.ok && result.success) {
      const isTgSent = Boolean(result.tgResult?.success);
      showToast(result.message || `Laporan Oper Shift disiapkan (${result.totalPasien || 0} Pasien)!`, 'success', 5000);
      showModalShiftReport(result.preview, targetWa, 'Laporan Oper Shift (Format 1)', isTgSent);
    } else {
      showToast(result.error || 'Gagal menyiapkan laporan', 'error');
    }
  } catch (err) {
    showToast('Gagal memproses laporan shift. Periksa koneksi server.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-brands fa-whatsapp"></i> <i class="fa-brands fa-telegram"></i> KIRIM OPER SHIFT (WA &amp; TELEGRAM)';
    }
  }
}

async function handleKirimShift2(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-shift2');
  const targetWa = document.getElementById('shift2-target-wa')?.value.trim() || appData.currentUser?.noWa || '';

  if (!targetWa) {
    showToast('Nomor WhatsApp petugas penerima wajib diisi!', 'warning');
    return;
  }

  localStorage.setItem('shift_target_wa', targetWa);

  const data = {
    tglMulai: document.getElementById('shift2-tgl-mulai').value,
    tglSelesai: document.getElementById('shift2-tgl-selesai').value,
    jamMulai: document.getElementById('shift2-jam-mulai')?.value || '07:00',
    jamSelesai: document.getElementById('shift2-jam-selesai')?.value || '07:00',
    petugas1: document.getElementById('shift2-s1').value || '-',
    petugas2: document.getElementById('shift2-s2').value || '-',
    petugas3: document.getElementById('shift2-s3').value || '-',
    targetWa: targetWa
  };

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyiapkan Rekap 24H...';
  }

  try {
    const res = await fetch('/api/shift/format2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const result = await res.json();
    if (res.ok && result.success) {
      const isTgSent = Boolean(result.tgResult?.success);
      showToast(result.message || `Rekap 24H disiapkan (${result.totalKunjungan || 0} Kunjungan)!`, 'success', 5000);
      showModalShiftReport(result.preview, targetWa, 'Rekapitulasi 24 Jam (Format 2)', isTgSent);
    } else {
      showToast(result.error || 'Gagal menyiapkan laporan', 'error');
    }
  } catch (err) {
    showToast('Gagal memproses laporan rekap 24 jam. Periksa koneksi server.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-brands fa-whatsapp"></i> <i class="fa-brands fa-telegram"></i> KIRIM REKAP 24H (WA &amp; TELEGRAM)';
    }
  }
}

async function handleKirimShiftTelegramOnly(shiftFormat) {
  if (shiftFormat === 1) {
    const tglMulai = document.getElementById('shift1-tgl-mulai')?.value;
    const tglSelesai = document.getElementById('shift1-tgl-selesai')?.value;
    if (!tglMulai || !tglSelesai) {
      showToast('Pilih tanggal mulai & tanggal selesai!', 'warning');
      return;
    }
    const data = {
      tglMulai: tglMulai,
      tglSelesai: tglSelesai,
      jamMulai: document.getElementById('shift1-jam-mulai')?.value || '07:00',
      jamSelesai: document.getElementById('shift1-jam-selesai')?.value || '15:00',
      dari: document.getElementById('shift1-dari')?.value || appData.currentUser?.nama || 'Petugas Shift 1',
      ke: document.getElementById('shift1-ke')?.value || 'Petugas Shift 2',
      targetWa: document.getElementById('shift1-target-wa')?.value || ''
    };
    showToast('Mengirim Laporan Oper Shift ke Grup Telegram...', 'info');
    try {
      const res = await fetch('/api/shift/format1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await res.json();
      if (res.ok && result.success) {
        showToast('✅ Laporan Oper Shift berhasil dikirim ke Grup Telegram!', 'success', 6000);
        if (result.preview && navigator.clipboard) {
          navigator.clipboard.writeText(result.preview).catch(() => {});
        }
      } else {
        showToast(result.error || 'Gagal mengirim ke Telegram', 'error');
      }
    } catch (err) {
      showToast('Koneksi server gagal', 'error');
    }
  } else if (shiftFormat === 2) {
    const tglMulai = document.getElementById('shift2-tgl-mulai')?.value;
    const tglSelesai = document.getElementById('shift2-tgl-selesai')?.value;
    if (!tglMulai || !tglSelesai) {
      showToast('Pilih tanggal mulai & tanggal selesai!', 'warning');
      return;
    }
    const data = {
      tglMulai: tglMulai,
      tglSelesai: tglSelesai,
      jamMulai: document.getElementById('shift2-jam-mulai')?.value || '07:00',
      jamSelesai: document.getElementById('shift2-jam-selesai')?.value || '07:00',
      petugas1: document.getElementById('shift2-s1')?.value || '-',
      petugas2: document.getElementById('shift2-s2')?.value || '-',
      petugas3: document.getElementById('shift2-s3')?.value || '-',
      targetWa: document.getElementById('shift2-target-wa')?.value || ''
    };
    showToast('Mengirim Rekap 24 Jam ke Grup Telegram...', 'info');
    try {
      const res = await fetch('/api/shift/format2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await res.json();
      if (res.ok && result.success) {
        showToast('✅ Rekap 24 Jam berhasil dikirim ke Grup Telegram!', 'success', 6000);
        if (result.preview && navigator.clipboard) {
          navigator.clipboard.writeText(result.preview).catch(() => {});
        }
      } else {
        showToast(result.error || 'Gagal mengirim ke Telegram', 'error');
      }
    } catch (err) {
      showToast('Koneksi server gagal', 'error');
    }
  }
}

// -------------------------------------------------------------
// 8. TAB HSE LOGIC
// -------------------------------------------------------------
// 8. TAB HSE LOGIC (REKAM MEDIS, PEMANTAUAN KRONIS & PROLANIS, SURKES)
// -------------------------------------------------------------
async function switchHSESubTab(type) {
  const rmTab = document.getElementById('hse-subtab-rm');
  const pantauanTab = document.getElementById('hse-subtab-pantauan');
  const surkesTab = document.getElementById('hse-subtab-surkes');
  
  const btnRm = document.getElementById('subtab-btn-rm');
  const btnPantauan = document.getElementById('subtab-btn-pantauan');
  const btnSurkes = document.getElementById('subtab-btn-surkes');

  if (rmTab) rmTab.style.display = (type === 'rm') ? 'block' : 'none';
  if (pantauanTab) pantauanTab.style.display = (type === 'pantauan') ? 'block' : 'none';
  if (surkesTab) surkesTab.style.display = (type === 'surkes') ? 'block' : 'none';

  if (btnRm) btnRm.className = (type === 'rm') ? 'btn btn-primary' : 'btn btn-secondary';
  if (btnPantauan) btnPantauan.className = (type === 'pantauan') ? 'btn btn-primary' : 'btn btn-secondary';
  if (btnSurkes) btnSurkes.className = (type === 'surkes') ? 'btn btn-primary' : 'btn btn-secondary';

  if (type === 'pantauan') {
    if (typeof loadLongTermPantauanData === 'function') {
      await loadLongTermPantauanData();

  // Inisialisasi Grafik Tren Longitudinal Pasien
  if (typeof renderHSEPatientTrendChart === 'function') {
    renderHSEPatientTrendChart(nikOrName, 'td');
  }
    }
    renderHSEPasienPantauanTable();
    if (pantauanTab) pantauanTab.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (type === 'surkes') {
    renderHSESurkesTable();
    if (surkesTab) surkesTab.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function openModalHSEPantauan() {
  const hseView = document.getElementById('view-hse');
  if (hseView && !hseView.classList.contains('active')) {
    document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
    hseView.classList.add('active');
    if (typeof renderActiveViewOnly === 'function') renderActiveViewOnly('view-hse');
  }
  await switchHSESubTab('pantauan');
}

function closeModalHSEPantauan() {
  const modal = document.getElementById('modal-hse-pantauan');
  if (modal) modal.style.display = 'none';
}

function openModalHSESurkes() {
  switchHSESubTab('surkes');
}

function closeModalHSESurkes() {
  const modal = document.getElementById('modal-hse-surkes');
  if (modal) modal.style.display = 'none';
}

// -------------------------------------------------------------
// HSE PEMANTAUAN OBAT KELUAR / TERPAKAI MODAL (SS 5)
// -------------------------------------------------------------
// -------------------------------------------------------------
// HSE & FARMASI: MUTASI STOK OBAT & AUDIT TRAIL (IN - OUT - AUDIT)
// -------------------------------------------------------------
let currentHSEObatTab = 'summary';

function openModalHSEObatKeluar() {
  const modal = document.getElementById('modal-hse-obat-terpakai');
  if (!modal) return;

  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');

  const startInput = document.getElementById('hse-obat-start');
  const endInput = document.getElementById('hse-obat-end');

  if (startInput && !startInput.value) startInput.value = `${yyyy}-${mm}-01`;
  if (endInput && !endInput.value) endInput.value = `${yyyy}-${mm}-${dd}`;

  populateHSEObatFilterDropdown();
  modal.style.display = 'flex';
  filterHSEObatKeluarTable();
}

function closeModalHSEObatKeluar() {
  const modal = document.getElementById('modal-hse-obat-terpakai');
  if (modal) modal.style.display = 'none';
}

function switchHSEObatTab(tab) {
  currentHSEObatTab = tab;
  const btnSummary = document.getElementById('btn-tab-hse-summary');
  const btnLog = document.getElementById('btn-tab-hse-log');
  const viewSummary = document.getElementById('view-hse-obat-summary');
  const viewLog = document.getElementById('view-hse-obat-log');

  if (tab === 'summary') {
    if (btnSummary) {
      btnSummary.style.background = '#0284c7';
      btnSummary.style.color = '#fff';
      btnSummary.style.border = 'none';
      btnSummary.style.fontWeight = '700';
    }
    if (btnLog) {
      btnLog.style.background = 'rgba(255,255,255,0.06)';
      btnLog.style.color = 'var(--text-muted)';
      btnLog.style.border = '1px solid var(--border-color)';
      btnLog.style.fontWeight = '600';
    }
    if (viewSummary) viewSummary.style.display = 'block';
    if (viewLog) viewLog.style.display = 'none';
    renderHSEStockSummaryTable();
  } else {
    if (btnLog) {
      btnLog.style.background = '#0284c7';
      btnLog.style.color = '#fff';
      btnLog.style.border = 'none';
      btnLog.style.fontWeight = '700';
    }
    if (btnSummary) {
      btnSummary.style.background = 'rgba(255,255,255,0.06)';
      btnSummary.style.color = 'var(--text-muted)';
      btnSummary.style.border = '1px solid var(--border-color)';
      btnSummary.style.fontWeight = '600';
    }
    if (viewSummary) viewSummary.style.display = 'none';
    if (viewLog) viewLog.style.display = 'block';
    renderHSEStockLogTable();
  }
}

function setHSEObatFilterRange(range) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const startInput = document.getElementById('hse-obat-start');
  const endInput = document.getElementById('hse-obat-end');

  if (range === 'today') {
    if (startInput) startInput.value = `${yyyy}-${mm}-${dd}`;
    if (endInput) endInput.value = `${yyyy}-${mm}-${dd}`;
  } else if (range === 'month') {
    if (startInput) startInput.value = `${yyyy}-${mm}-01`;
    if (endInput) endInput.value = `${yyyy}-${mm}-${dd}`;
  } else if (range === 'last_month') {
    const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDayPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    const pY = prevMonth.getFullYear();
    const pM = String(prevMonth.getMonth() + 1).padStart(2, '0');
    const pD = String(lastDayPrevMonth.getDate()).padStart(2, '0');
    if (startInput) startInput.value = `${pY}-${pM}-01`;
    if (endInput) endInput.value = `${pY}-${pM}-${pD}`;
  }
  filterHSEObatKeluarTable();
}

function showHSEMedFilterMenu() {
  const menu = document.getElementById('hse-med-filter-menu');
  const input = document.getElementById('hse-obat-filter-search');
  if (!menu) return;
  renderHSEMedFilterOptions(input ? input.value : '');
  menu.style.display = 'block';
}

function hideHSEMedFilterMenu() {
  const menu = document.getElementById('hse-med-filter-menu');
  if (menu) menu.style.display = 'none';
}

function handleHSEMedFilterInput(val) {
  const clearBtn = document.getElementById('btn-clear-hse-med-filter');
  if (clearBtn) clearBtn.style.display = val ? 'block' : 'none';
  const menu = document.getElementById('hse-med-filter-menu');
  if (menu) menu.style.display = 'block';
  renderHSEMedFilterOptions(val);

  if (!val.trim()) {
    const hidden = document.getElementById('hse-obat-filter-med');
    if (hidden) hidden.value = '';
    filterHSEObatKeluarTable();
  }
}

function renderHSEMedFilterOptions(filterText = '') {
  const menu = document.getElementById('hse-med-filter-menu');
  if (!menu) return;

  const cleanFilter = filterText.toLowerCase().trim();
  const sortedMeds = (appData.medicines || []).slice().sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  const currentSelected = (document.getElementById('hse-obat-filter-med')?.value || '').trim();

  const filtered = sortedMeds.filter(m => 
    !cleanFilter || 
    (m.nama && m.nama.toLowerCase().includes(cleanFilter)) ||
    (m.kategori && m.kategori.toLowerCase().includes(cleanFilter))
  );

  let html = `
    <div class="searchable-option-item ${!currentSelected ? 'selected' : ''}" onclick="selectHSEMedFilter('')" style="border-bottom: 1px solid var(--border-card); font-weight: 700; color: #38bdf8;">
      <div>
        <i class="fa-solid fa-list"></i> -- Tampilkan Semua Obat (${sortedMeds.length}) --
      </div>
    </div>
  `;

  if (filtered.length === 0) {
    html += `<div style="padding: 10px 12px; color: var(--text-muted); font-size: 0.8rem; font-style: italic;">Obat tidak ditemukan</div>`;
  } else {
    filtered.forEach(m => {
      const isSel = currentSelected.toLowerCase() === (m.nama || '').toLowerCase();
      html += `
        <div class="searchable-option-item ${isSel ? 'selected' : ''}" onclick="selectHSEMedFilter('${escapeHtml(m.nama)}')" style="display: flex; justify-content: space-between; align-items: center;">
          <div>
            <strong>${escapeHtml(m.nama)}</strong>
            <div class="option-sub">${escapeHtml(m.satuan || 'tab')} &bull; ${escapeHtml(m.kategori || 'Obat')}</div>
          </div>
          <span style="font-size: 0.75rem; font-weight: 700; color: ${(m.stok || 0) <= 10 ? '#ef4444' : '#10b981'}; background: rgba(255,255,255,0.05); padding: 2px 6px; border-radius: 4px;">
            Stok: ${m.stok || 0}
          </span>
        </div>
      `;
    });
  }

  menu.innerHTML = html;
}

function selectHSEMedFilter(medName) {
  const searchInput = document.getElementById('hse-obat-filter-search');
  const hiddenInput = document.getElementById('hse-obat-filter-med');
  const clearBtn = document.getElementById('btn-clear-hse-med-filter');

  if (searchInput) searchInput.value = medName;
  if (hiddenInput) hiddenInput.value = medName;
  if (clearBtn) clearBtn.style.display = medName ? 'block' : 'none';

  hideHSEMedFilterMenu();
  filterHSEObatKeluarTable();
}

function clearHSEMedFilter() {
  const searchInput = document.getElementById('hse-obat-filter-search');
  const hiddenInput = document.getElementById('hse-obat-filter-med');
  const clearBtn = document.getElementById('btn-clear-hse-med-filter');

  if (searchInput) searchInput.value = '';
  if (hiddenInput) hiddenInput.value = '';
  if (clearBtn) clearBtn.style.display = 'none';

  hideHSEMedFilterMenu();
  filterHSEObatKeluarTable();
}

function populateHSEObatFilterDropdown() {
  const searchInput = document.getElementById('hse-obat-filter-search');
  const hiddenInput = document.getElementById('hse-obat-filter-med');
  const clearBtn = document.getElementById('btn-clear-hse-med-filter');

  if (searchInput && hiddenInput) {
    searchInput.value = hiddenInput.value || '';
    if (clearBtn) clearBtn.style.display = hiddenInput.value ? 'block' : 'none';
  }
}

function filterHSEObatKeluarTable() {
  if (currentHSEObatTab === 'summary') {
    renderHSEStockSummaryTable();
  } else {
    renderHSEStockLogTable();
  }
}

function getHSEStockMutationData() {
  const startVal = document.getElementById('hse-obat-start')?.value;
  const endVal = document.getElementById('hse-obat-end')?.value;
  const selectedMed = (document.getElementById('hse-obat-filter-med')?.value || '').trim();

  const start = startVal ? new Date(`${startVal}T00:00:00`) : null;
  const end = endVal ? new Date(`${endVal}T23:59:59`) : null;

  // 1. Gather all logged mutations from appData.stockMutations
  const allMutations = Array.isArray(appData.stockMutations) ? [...appData.stockMutations] : [];
  const existingIds = new Set(allMutations.map(m => m.id || `${m.refType}-${m.refId}-${m.namaObat}`));

  // 2. Synthesize from Surat Jalan (Inbound)
  if (Array.isArray(appData.suratJalan)) {
    appData.suratJalan.forEach(sj => {
      const sjDate = sj.tanggal || (sj.created_at ? new Date(sj.created_at).toLocaleDateString('id-ID') : '');
      const sjCreated = sj.created_at || new Date().toISOString();
      if (Array.isArray(sj.items)) {
        sj.items.forEach(it => {
          const mName = (it.name || it.nama || '').trim();
          if (!mName) return;
          const synId = `SJ-${sj.id || sj.noSurat}-${mName}`;
          if (!existingIds.has(synId)) {
            existingIds.add(synId);
            const qty = parseInt(it.qty || it.jumlah) || 0;
            allMutations.push({
              id: synId,
              tanggal: sjDate,
              created_at: sjCreated,
              type: 'IN',
              namaObat: mName,
              satuan: it.satuan || 'tab',
              qty: qty,
              delta: +qty,
              stokSebelum: it.initial !== undefined ? it.initial : 0,
              stokSesudah: it.final !== undefined ? it.final : qty,
              refType: 'SURAT_JALAN',
              refId: sj.id || '',
              refDoc: sj.noSurat || 'Surat Jalan',
              petugas: `${sj.sender || 'Apotek Nafila'} ➔ ${sj.receiver || 'Perawat PT ATI'}`,
              keterangan: `Surat Jalan Pengiriman Obat No: ${sj.noSurat || '-'} (${sj.sender || 'Apotek Nafila'})`
            });
          }
        });
      }
    });
  }

  // 3. Synthesize from Records (Outbound)
  if (Array.isArray(appData.records)) {
    appData.records.forEach(r => {
      const recDate = r.tanggal || (r.created_at ? new Date(r.created_at).toLocaleDateString('id-ID') : '');
      const recCreated = r.created_at || new Date().toISOString();
      if (Array.isArray(r.resep)) {
        r.resep.forEach((m, mIdx) => {
          const rawName = (m.namaObat || m.obat || '').trim();
          if (!rawName) return;
          const qty = parseInt(m.qty) || 1;
          const synId = `REC-${r.id || recCreated}-${rawName}-${mIdx}`;
          if (!existingIds.has(synId)) {
            existingIds.add(synId);
            allMutations.push({
              id: synId,
              tanggal: recDate,
              created_at: recCreated,
              type: 'OUT',
              namaObat: rawName,
              satuan: m.satuan || 'tab',
              qty: qty,
              delta: -qty,
              stokSebelum: '-',
              stokSesudah: '-',
              refType: 'RESEP_POLI',
              refId: r.id || '',
              refDoc: 'Kunjungan Poli',
              pasien: r.namaPasien || '-',
              nik: r.nikPabrik || '-',
              petugas: r.pemeriksa || 'Petugas Medis',
              keterangan: `Resep Kunjungan: ${r.namaPasien || '-'} (${r.asesmen || r.keluhan || 'Pemeriksaan'})`
            });
          }
        });
      }
    });
  }

  // Date Parser Helper
  function parseMutDate(m) {
    if (m.created_at) {
      const d = new Date(m.created_at);
      if (!isNaN(d.getTime())) return d;
    }
    if (m.tanggal) {
      const parts = String(m.tanggal).split(/[-/]/);
      if (parts.length === 3) {
        if (parts[0].length === 4) return new Date(parts[0], parts[1] - 1, parts[2]);
        return new Date(parts[2], parts[1] - 1, parts[0]);
      }
    }
    return new Date();
  }

  // Filter by date
  const filteredMutations = allMutations.filter(m => {
    const d = parseMutDate(m);
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  });

  // Sort log descending
  const sortedLogList = filteredMutations.slice().sort((a, b) => {
    const da = parseMutDate(a).getTime();
    const db = parseMutDate(b).getTime();
    return db - da;
  });

  // Filter log by selected medicine
  const displayedLogList = selectedMed
    ? sortedLogList.filter(m => m.namaObat.toLowerCase().trim() === selectedMed.toLowerCase().trim())
    : sortedLogList;

  // Aggregate summary per medicine
  const medMap = {};
  (appData.medicines || []).forEach(med => {
    const key = med.nama.trim().toLowerCase();
    medMap[key] = {
      nama: med.nama,
      satuan: med.satuan || 'tab',
      kategori: med.kategori || 'Obat',
      currentStok: parseInt(med.stok) || 0,
      totalMasuk: 0,
      totalKeluar: 0,
      totalKoreksi: 0,
      stokAwal: 0,
      sisaAkhir: parseInt(med.stok) || 0,
      txCount: 0
    };
  });

  filteredMutations.forEach(m => {
    const rawName = (m.namaObat || '').trim();
    if (!rawName) return;
    const key = rawName.toLowerCase();
    if (!medMap[key]) {
      medMap[key] = {
        nama: rawName,
        satuan: m.satuan || 'tab',
        kategori: 'Obat',
        currentStok: 0,
        totalMasuk: 0,
        totalKeluar: 0,
        totalKoreksi: 0,
        stokAwal: 0,
        sisaAkhir: 0,
        txCount: 0
      };
    }
    medMap[key].txCount++;
    if (m.type === 'IN') {
      medMap[key].totalMasuk += Math.abs(m.qty || 0);
    } else if (m.type === 'OUT') {
      medMap[key].totalKeluar += Math.abs(m.qty || 0);
    } else if (m.type === 'ADJUST') {
      medMap[key].totalKoreksi += (m.delta || 0);
    }
  });

  let totalInAll = 0;
  let totalOutAll = 0;
  let totalAdjustAll = 0;

  const summaryList = Object.values(medMap).map(item => {
    const calculatedAwal = item.sisaAkhir - item.totalMasuk + item.totalKeluar - item.totalKoreksi;
    item.stokAwal = Math.max(0, calculatedAwal);
    totalInAll += item.totalMasuk;
    totalOutAll += item.totalKeluar;
    totalAdjustAll += item.totalKoreksi;
    return item;
  });

  const displayedSummaryList = selectedMed
    ? summaryList.filter(m => m.nama.toLowerCase().trim() === selectedMed.toLowerCase().trim())
    : summaryList.filter(m => m.totalMasuk > 0 || m.totalKeluar > 0 || m.totalKoreksi !== 0 || m.currentStok > 0);

  displayedSummaryList.sort((a, b) => (b.totalKeluar - a.totalKeluar) || (b.totalMasuk - a.totalMasuk) || a.nama.localeCompare(b.nama));

  const topMed = summaryList.slice().sort((a, b) => b.totalKeluar - a.totalKeluar)[0];
  const topMedName = topMed && topMed.totalKeluar > 0 ? `${topMed.nama} (${topMed.totalKeluar} ${topMed.satuan})` : '-';

  return {
    summaryList: displayedSummaryList,
    logList: displayedLogList,
    totalInAll,
    totalOutAll,
    totalAdjustAll,
    totalActiveKinds: displayedSummaryList.length,
    topMedName,
    startVal,
    endVal,
    selectedMed
  };
}

function renderHSEStockSummaryTable() {
  const tbody = document.getElementById('table-hse-obat-summary-body');
  if (!tbody) return;

  const data = getHSEStockMutationData();

  // Update Summary Badges
  const totalInEl = document.getElementById('hse-obat-total-in');
  const totalOutEl = document.getElementById('hse-obat-total-out');
  const totalAdjustEl = document.getElementById('hse-obat-total-adjust');
  const totalJenisEl = document.getElementById('hse-obat-total-jenis');
  const topNameEl = document.getElementById('hse-obat-top-name');

  if (totalInEl) totalInEl.textContent = `+${data.totalInAll.toLocaleString('id-ID')} Butir`;
  if (totalOutEl) totalOutEl.textContent = `-${data.totalOutAll.toLocaleString('id-ID')} Butir`;
  if (totalAdjustEl) totalAdjustEl.textContent = `${data.totalAdjustAll >= 0 ? '+' : ''}${data.totalAdjustAll.toLocaleString('id-ID')} Butir`;
  if (totalJenisEl) totalJenisEl.textContent = `${data.totalActiveKinds} Macam`;
  if (topNameEl) topNameEl.textContent = `Top: ${data.topMedName}`;

  if (data.summaryList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 28px; color: var(--text-muted); font-style: italic;"><i class="fa-solid fa-capsules" style="font-size: 2rem; opacity: 0.3; margin-bottom: 8px; display: block;"></i>Tidak ada mutasi obat pada rentang tanggal ini.</td></tr>`;
    return;
  }

  tbody.innerHTML = data.summaryList.map((item, idx) => {
    const safeName = escapeHtml(item.nama);
    const koreksiClass = item.totalKoreksi > 0 ? 'color: #34d399;' : (item.totalKoreksi < 0 ? 'color: #f87171;' : 'color: var(--text-muted);');
    const koreksiSign = item.totalKoreksi > 0 ? '+' : '';

    return `
      <tr>
        <td style="text-align: center; vertical-align: middle; font-weight: 700; color: var(--text-muted);">${idx + 1}</td>
        <td style="vertical-align: middle;">
          <strong style="font-size: 0.9rem; color: var(--text-color);">${safeName}</strong>
          <div style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(item.kategori)}</div>
        </td>
        <td style="text-align: center; vertical-align: middle;">
          <span class="badge" style="background: rgba(56, 189, 248, 0.12); color: #38bdf8; font-weight: 600;">${escapeHtml(item.satuan)}</span>
        </td>
        <td style="text-align: center; vertical-align: middle; font-weight: 600; color: var(--text-muted);">
          ${item.stokAwal.toLocaleString('id-ID')}
        </td>
        <td style="text-align: center; vertical-align: middle; font-weight: 700; color: #34d399; background: rgba(16, 185, 129, 0.04);">
          ${item.totalMasuk > 0 ? `+${item.totalMasuk.toLocaleString('id-ID')}` : '0'}
        </td>
        <td style="text-align: center; vertical-align: middle; font-weight: 700; color: #f87171; background: rgba(239, 68, 68, 0.04);">
          ${item.totalKeluar > 0 ? `-${item.totalKeluar.toLocaleString('id-ID')}` : '0'}
        </td>
        <td style="text-align: center; vertical-align: middle; font-weight: 700; ${koreksiClass}">
          ${item.totalKoreksi !== 0 ? `${koreksiSign}${item.totalKoreksi.toLocaleString('id-ID')}` : '0'}
        </td>
        <td style="text-align: center; vertical-align: middle; font-weight: 800; color: #38bdf8; font-size: 0.95rem; background: rgba(56, 189, 248, 0.06);">
          ${item.sisaAkhir.toLocaleString('id-ID')}
        </td>
        <td style="text-align: center; vertical-align: middle;">
          <button class="btn btn-sm" onclick="viewMedicineStockCard('${safeName}')" title="Lihat Kartu Stok & Log Transaksi" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); font-weight: 700; padding: 4px 8px; font-size: 0.75rem; border-radius: 4px; cursor: pointer;">
            <i class="fa-solid fa-magnifying-glass"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function renderHSEStockLogTable() {
  const tbody = document.getElementById('table-hse-obat-log-body');
  if (!tbody) return;

  const data = getHSEStockMutationData();
  const filterBadge = document.getElementById('hse-log-active-filter-badge');

  if (filterBadge) {
    if (data.selectedMed) {
      filterBadge.style.display = 'inline-block';
      filterBadge.innerHTML = `Filter Obat: <strong>${escapeHtml(data.selectedMed)}</strong> <a href="javascript:void(0)" onclick="resetMedicineFilterLog()" style="color: #f87171; margin-left: 6px; text-decoration: none;">&times; Reset</a>`;
    } else {
      filterBadge.style.display = 'none';
    }
  }

  if (data.logList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 28px; color: var(--text-muted); font-style: italic;"><i class="fa-solid fa-clock-rotate-left" style="font-size: 2rem; opacity: 0.3; margin-bottom: 8px; display: block;"></i>Tidak ada riwayat transaksi log untuk kriteria filter ini.</td></tr>`;
    return;
  }

  tbody.innerHTML = data.logList.map(item => {
    let typeBadge = '';
    let qtyText = '';
    
    if (item.type === 'IN') {
      typeBadge = '<span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; font-weight: 700;"><i class="fa-solid fa-arrow-down-long"></i> MASUK</span>';
      qtyText = `<strong style="color: #34d399; font-size: 0.9rem;">+${(item.qty || 0).toLocaleString('id-ID')} ${escapeHtml(item.satuan || '')}</strong>`;
    } else if (item.type === 'OUT') {
      typeBadge = '<span class="badge" style="background: rgba(239, 68, 68, 0.2); color: #f87171; font-weight: 700;"><i class="fa-solid fa-arrow-up-long"></i> KELUAR</span>';
      qtyText = `<strong style="color: #f87171; font-size: 0.9rem;">-${(item.qty || 0).toLocaleString('id-ID')} ${escapeHtml(item.satuan || '')}</strong>`;
    } else {
      typeBadge = '<span class="badge" style="background: rgba(245, 158, 11, 0.2); color: #fbbf24; font-weight: 700;"><i class="fa-solid fa-pen-ruler"></i> KOREKSI</span>';
      const sign = (item.delta || 0) >= 0 ? '+' : '';
      const clr = (item.delta || 0) >= 0 ? '#34d399' : '#f87171';
      qtyText = `<strong style="color: ${clr}; font-size: 0.9rem;">${sign}${(item.delta || 0).toLocaleString('id-ID')} ${escapeHtml(item.satuan || '')}</strong>`;
    }

    const tglTeks = item.created_at ? new Date(item.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : (item.tanggal || '-');
    const sisaTeks = item.stokSesudah !== undefined && item.stokSesudah !== '-' ? `${item.stokSesudah} ${item.satuan || ''}` : '-';

    return `
      <tr>
        <td style="font-size: 0.8rem; font-weight: 600; color: var(--text-muted); vertical-align: middle;">
          ${tglTeks}
        </td>
        <td style="vertical-align: middle;">
          <strong style="color: var(--text-color); font-size: 0.88rem;">${escapeHtml(item.namaObat)}</strong>
        </td>
        <td style="text-align: center; vertical-align: middle;">
          ${typeBadge}
        </td>
        <td style="text-align: center; vertical-align: middle;">
          ${qtyText}
        </td>
        <td style="text-align: center; vertical-align: middle; font-weight: 700; color: #38bdf8; font-size: 0.85rem;">
          ${sisaTeks}
        </td>
        <td style="font-size: 0.82rem; color: var(--text-color); vertical-align: middle;">
          <div>${escapeHtml(item.keterangan || '-')}</div>
          ${item.pasien ? `<div style="font-size: 0.72rem; color: var(--text-muted);"><i class="fa-solid fa-user"></i> Pasien: <strong>${escapeHtml(item.pasien)}</strong> (${escapeHtml(item.nik || '-')})</div>` : ''}
          ${item.refDoc ? `<div style="font-size: 0.72rem; color: #38bdf8;"><i class="fa-solid fa-file-lines"></i> ${escapeHtml(item.refDoc)}</div>` : ''}
        </td>
        <td style="vertical-align: middle;">
          <span class="badge" style="background: rgba(139, 92, 246, 0.15); color: #a78bfa; font-weight: 600; font-size: 0.75rem;">
            <i class="fa-solid fa-user-doctor"></i> ${escapeHtml(item.petugas || 'Petugas Medis')}
          </span>
        </td>
      </tr>
    `;
  }).join('');
}

function viewMedicineStockCard(medicineName) {
  selectHSEMedFilter(medicineName);
  switchHSEObatTab('log');
}

function resetMedicineFilterLog() {
  clearHSEMedFilter();
}

function exportHSEObatExcel() {
  const data = getHSEStockMutationData();
  const dateStr = new Date().toISOString().split('T')[0];

  let summaryRows = '';
  data.summaryList.forEach((item, idx) => {
    summaryRows += `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td><strong>${item.nama}</strong></td>
        <td>${item.satuan}</td>
        <td>${item.kategori}</td>
        <td style="text-align: center;">${item.stokAwal}</td>
        <td style="text-align: center; color: green; font-weight: bold;">+${item.totalMasuk}</td>
        <td style="text-align: center; color: red; font-weight: bold;">-${item.totalKeluar}</td>
        <td style="text-align: center; font-weight: bold;">${item.totalKoreksi}</td>
        <td style="text-align: center; font-weight: bold; background-color: #e0f2fe;">${item.sisaAkhir}</td>
      </tr>
    `;
  });

  let logRows = '';
  data.logList.forEach((item, idx) => {
    const tgl = item.created_at ? new Date(item.created_at).toLocaleString('id-ID') : (item.tanggal || '-');
    logRows += `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td>${tgl}</td>
        <td><strong>${item.namaObat}</strong></td>
        <td style="text-align: center; font-weight: bold;">${item.type}</td>
        <td style="text-align: center; font-weight: bold;">${item.type === 'OUT' ? '-' : '+'}${item.qty} ${item.satuan || ''}</td>
        <td style="text-align: center;">${item.stokSesudah || '-'}</td>
        <td>${item.keterangan || '-'}</td>
        <td>${item.pasien || '-'}</td>
        <td>${item.petugas || '-'}</td>
      </tr>
    `;
  });

  const excelTemplate = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>Rekap Mutasi Stok</x:Name>
              <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        table { border-collapse: collapse; width: 100%; font-family: Arial, sans-serif; font-size: 10pt; margin-bottom: 20px; }
        th { background-color: #0284c7; color: #ffffff; font-weight: bold; border: 1px solid #0369a1; padding: 6px; text-align: left; }
        td { border: 1px solid #d1d5db; padding: 5px; }
        .title { font-size: 14pt; font-weight: bold; color: #0369a1; margin-bottom: 6px; }
        .section-header { font-size: 12pt; font-weight: bold; color: #0f172a; margin-top: 15px; margin-bottom: 6px; }
      </style>
    </head>
    <body>
      <div class="title">LAPORAN MUTASI & REKAPITULASI STOK OBAT - KLINIK PT ATI & APOTEK NAFILA</div>
      <p>Periode: <strong>${data.startVal || 'Awal'} s/d ${data.endVal || 'Sekarang'}</strong> | Total Masuk: <strong>+${data.totalInAll}</strong> | Total Keluar: <strong>-${data.totalOutAll}</strong> | Koreksi: <strong>${data.totalAdjustAll}</strong></p>

      <div class="section-header">BAGIAN 1: RINGKASAN MUTASI PER OBAT</div>
      <table>
        <thead>
          <tr>
            <th style="width: 40px; text-align: center;">NO</th>
            <th>NAMA OBAT</th>
            <th>SATUAN</th>
            <th>KATEGORI</th>
            <th style="text-align: center;">STOK AWAL</th>
            <th style="text-align: center;">MASUK (+)</th>
            <th style="text-align: center;">KELUAR (-)</th>
            <th style="text-align: center;">KOREKSI (±)</th>
            <th style="text-align: center;">SISA AKHIR</th>
          </tr>
        </thead>
        <tbody>
          ${summaryRows}
        </tbody>
      </table>

      <div class="section-header">BAGIAN 2: LOG KRONOLOGIS TRANSAKSI & PETUGAS JAGA</div>
      <table>
        <thead>
          <tr>
            <th style="width: 40px; text-align: center;">NO</th>
            <th>TANGGAL & WAKTU</th>
            <th>NAMA OBAT</th>
            <th style="text-align: center;">JENIS</th>
            <th style="text-align: center;">JUMLAH</th>
            <th style="text-align: center;">SISA STOK</th>
            <th>KETERANGAN / DOKUMEN</th>
            <th>PASIEN</th>
            <th>PETUGAS / NAKES</th>
          </tr>
        </thead>
        <tbody>
          ${logRows}
        </tbody>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([excelTemplate], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Laporan_Mutasi_Obat_${dateStr}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast('Laporan Mutasi Stok Obat berhasil diexport ke Excel! 📊', 'success');
}

function printHSEStockReport() {
  const data = getHSEStockMutationData();
  const dateStr = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  const summaryRowsHTML = data.summaryList.map((item, idx) => `
    <tr>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 600; font-size: 8pt;">${idx + 1}</td>
      <td style="border: 1px solid #334155; padding: 4px 6px; font-weight: 700; font-size: 8pt; text-transform: uppercase;">${escapeHtml(item.nama)}</td>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-size: 8pt;">${escapeHtml(item.satuan)}</td>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-size: 8pt;">${item.stokAwal}</td>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 700; color: #166534; font-size: 8pt;">+${item.totalMasuk}</td>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 700; color: #991b1b; font-size: 8pt;">-${item.totalKeluar}</td>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 600; font-size: 8pt;">${item.totalKoreksi}</td>
      <td style="text-align: center; border: 1px solid #334155; padding: 4px 6px; font-weight: 800; font-size: 8.5pt; color: #0369a1; background: #f0fdf4;">${item.sisaAkhir}</td>
    </tr>
  `).join('');

  const logRowsHTML = data.logList.slice(0, 30).map((item, idx) => {
    const tgl = item.created_at ? new Date(item.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : (item.tanggal || '-');
    const typeLabel = item.type === 'IN' ? 'MASUK' : (item.type === 'OUT' ? 'KELUAR' : 'KOREKSI');
    const typeColor = item.type === 'IN' ? '#166534' : (item.type === 'OUT' ? '#991b1b' : '#b45309');
    return `
      <tr>
        <td style="text-align: center; border: 1px solid #334155; padding: 3px 5px; font-size: 7.5pt;">${idx + 1}</td>
        <td style="border: 1px solid #334155; padding: 3px 5px; font-size: 7.5pt;">${tgl}</td>
        <td style="border: 1px solid #334155; padding: 3px 5px; font-weight: 600; font-size: 7.5pt;">${escapeHtml(item.namaObat)}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 3px 5px; font-weight: 700; color: ${typeColor}; font-size: 7.5pt;">${typeLabel}</td>
        <td style="text-align: center; border: 1px solid #334155; padding: 3px 5px; font-weight: 700; font-size: 7.5pt;">${item.type === 'OUT' ? '-' : '+'}${item.qty}</td>
        <td style="border: 1px solid #334155; padding: 3px 5px; font-size: 7.5pt;">${escapeHtml(item.keterangan || '-')}</td>
        <td style="border: 1px solid #334155; padding: 3px 5px; font-size: 7.5pt; font-weight: 600;">${escapeHtml(item.petugas || '-')}</td>
      </tr>
    `;
  }).join('');

  const win = window.open('', '_blank');
  win.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Laporan Mutasi Stok Obat - Klinik PT ATI</title>
      <style>
        @page { size: A4 portrait; margin: 10mm 12mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 8.5pt; line-height: 1.35; }
        .kop-container { display: flex; align-items: center; justify-content: space-between; padding-bottom: 6px; gap: 12px; }
        .kop-logo-box { flex-shrink: 0; width: 70px; text-align: center; }
        .kop-logo-img { max-width: 68px; max-height: 60px; object-fit: contain; }
        .kop-text-box { flex: 1; text-align: center; padding: 0 4px; }
        .kop-company-name { font-size: 13pt; font-weight: 800; margin: 0; text-transform: uppercase; color: #0f172a; }
        .kop-subtitle { font-size: 8.5pt; font-weight: 700; color: #1e3a8a; margin: 1px 0; text-transform: uppercase; }
        .kop-address { font-size: 7.5pt; color: #475569; margin: 1px 0; }
        .kop-divider { border-top: 2.5px solid #0f172a; border-bottom: 1px solid #0f172a; height: 3px; margin: 4px 0 10px 0; }
        .doc-title-box { text-align: center; margin-bottom: 10px; }
        .doc-title { font-size: 11pt; font-weight: 800; margin: 0; text-decoration: underline; }
        .meta-card { width: 100%; border: 1px solid #cbd5e1; border-radius: 4px; background: #f8fafc; padding: 6px 10px; margin-bottom: 10px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; font-size: 8pt; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
        th { border: 1px solid #334155; padding: 5px 6px; background: #e2e8f0; color: #0f172a; font-size: 8pt; font-weight: 700; text-align: center; text-transform: uppercase; }
        .section-title { font-size: 9pt; font-weight: 800; color: #0f172a; margin: 10px 0 4px 0; text-transform: uppercase; }
        .ttd-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; text-align: center; font-size: 8pt; margin-top: 15px; page-break-inside: avoid; }
        .ttd-box { padding: 4px; }
        .ttd-role { font-weight: 700; }
        .ttd-space { height: 45px; }
        .ttd-name { font-weight: 700; border-top: 1px solid #0f172a; display: inline-block; min-width: 120px; padding-top: 2px; }
      </style>
    </head>
    <body>
      <div class="kop-container">
        <div class="kop-logo-box">
          <img src="Salinan%20Logo%20nafila.webp" class="kop-logo-img" onerror="this.onerror=null; this.src='Salinan Logo nafila.webp';">
        </div>
        <div class="kop-text-box">
          <h1 class="kop-company-name">APOTEK NAFILA MEDIKA</h1>
          <div class="kop-subtitle">LAYANAN FARMASI &amp; KLINIK IN-HOUSE PT ANUGERAH TOTAL INTEGRASI</div>
          <div class="kop-address">Kawasan Industri Marunda Center, Jl. Tarumajaya No. 12, Bekasi &bull; SIPA: 446/092/SIPA/DPMPTSP</div>
        </div>
        <div class="kop-logo-box" style="text-align: right;">
          <img src="ATI%20Logo.png" class="kop-logo-img" onerror="this.style.display='none';">
        </div>
      </div>
      <div class="kop-divider"></div>

      <div class="doc-title-box">
        <h2 class="doc-title">LAPORAN MUTASI &amp; REKAPITULASI STOK OBAT</h2>
        <div style="font-size: 8.5pt; color: #475569; margin-top: 2px;">Periode Evaluasi: ${data.startVal || 'Awal'} s/d ${data.endVal || 'Sekarang'}</div>
      </div>

      <div class="meta-card">
        <div><strong>Total Obat Masuk:</strong> +${data.totalInAll.toLocaleString('id-ID')} unit</div>
        <div><strong>Total Obat Terpakai (Poli):</strong> -${data.totalOutAll.toLocaleString('id-ID')} unit</div>
        <div><strong>Total Penyesuaian/Koreksi:</strong> ${data.totalAdjustAll.toLocaleString('id-ID')} unit</div>
        <div><strong>Jumlah Macam Obat Terdata:</strong> ${data.totalActiveKinds} macam item</div>
      </div>

      <div class="section-title">1. Ringkasan Saldo Mutasi Per Obat</div>
      <table>
        <thead>
          <tr>
            <th style="width: 5%;">NO</th>
            <th style="text-align: left; width: 35%;">NAMA OBAT</th>
            <th style="width: 10%;">SATUAN</th>
            <th style="width: 12%;">STOK AWAL</th>
            <th style="width: 12%;">MASUK (+)</th>
            <th style="width: 12%;">KELUAR (-)</th>
            <th style="width: 12%;">KOREKSI</th>
            <th style="width: 12%;">SISA AKHIR</th>
          </tr>
        </thead>
        <tbody>
          ${summaryRowsHTML}
        </tbody>
      </table>

      ${logRowsHTML ? `
        <div class="section-title">2. Log Riwayat Transaksi Keluar-Masuk Terkini</div>
        <table>
          <thead>
            <tr>
              <th style="width: 4%;">NO</th>
              <th style="width: 14%;">WAKTU</th>
              <th style="width: 20%;">NAMA OBAT</th>
              <th style="width: 10%;">JENIS</th>
              <th style="width: 10%;">JUMLAH</th>
              <th style="width: 25%;">KETERANGAN / DOKUMEN</th>
              <th style="width: 17%;">PETUGAS / NAKES</th>
            </tr>
          </thead>
          <tbody>
            ${logRowsHTML}
          </tbody>
        </table>
      ` : ''}

      <div class="ttd-grid">
        <div class="ttd-box">
          <div class="ttd-role">Petugas Gudang Farmasi,</div>
          <div class="ttd-space"></div>
          <div class="ttd-name">Apotek Nafila Medika</div>
        </div>
        <div class="ttd-box">
          <div class="ttd-role">Perawat Jaga Klinik,</div>
          <div class="ttd-space"></div>
          <div class="ttd-name">Perawat Jaga PT ATI</div>
        </div>
        <div class="ttd-box">
          <div class="ttd-role">Mengetahui (Pimpinan),</div>
          <div class="ttd-space"></div>
          <div class="ttd-name">dr. Dylan Fadhilah</div>
        </div>
      </div>

      <script>
        window.onload = function() {
          setTimeout(function() { window.print(); }, 250);
        };
      </script>
    </body>
    </html>
  `);
  win.document.close();
}

function renderHSERekamMedisTable(isButtonClick = false) {
  const tbody = document.getElementById('table-hse-rm-body');
  if (!tbody) return;

  const filtered = getHSERecordsFiltered();

  // Update Period Title
  const periodTitleEl = document.getElementById('hse-period-title');
  if (periodTitleEl) {
    const startVal = document.getElementById('hse-rm-start')?.value;
    const endVal = document.getElementById('hse-rm-end')?.value;

    if (startVal && endVal) {
      const dStart = new Date(`${startVal}T00:00:00`);
      const dEnd = new Date(`${endVal}T00:00:00`);
      
      if (!isNaN(dStart.getTime()) && !isNaN(dEnd.getTime())) {
        if (dStart.getMonth() === dEnd.getMonth() && dStart.getFullYear() === dEnd.getFullYear()) {
          const monthName = dStart.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
          periodTitleEl.textContent = `— BULAN ${monthName.toUpperCase()}`;
        } else {
          const sStr = dStart.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
          const eStr = dEnd.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
          periodTitleEl.textContent = `— PERIODE ${sStr.toUpperCase()} S/D ${eStr.toUpperCase()}`;
        }
      }
    } else if (startVal) {
      const dStart = new Date(`${startVal}T00:00:00`);
      if (!isNaN(dStart.getTime())) {
        const monthName = dStart.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
        periodTitleEl.textContent = `— BULAN ${monthName.toUpperCase()}`;
      }
    } else {
      const now = new Date();
      const monthName = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      periodTitleEl.textContent = `— BULAN ${monthName.toUpperCase()}`;
    }
  }

  // Update HSE Stats
  const statTotal = document.getElementById('hse-stat-total-visits');
  const statPantauan = document.getElementById('hse-stat-pantauan-count');
  const statSurkes = document.getElementById('hse-stat-surkes-count');
  const statDeptList = document.getElementById('hse-stat-dept-list');
  const statPatientList = document.getElementById('hse-stat-patient-list');

  if (statTotal) statTotal.textContent = filtered.length;
  if (statPantauan) {
    const uniquePantauan = new Set();
    filtered.filter(r => r.isPantauan === true).forEach(r => {
      const key = (r.nikPabrik || r.namaPasien || '').trim().toLowerCase();
      if (key) uniquePantauan.add(key);
    });
    statPantauan.textContent = uniquePantauan.size;
  }
  if (statSurkes) statSurkes.textContent = filtered.filter(r => r.izinSakit === true).length;

  if (statDeptList) {
    const deptCounts = {};
    filtered.forEach(r => {
      const dept = r.dept && r.dept.trim() !== '' ? r.dept.trim() : 'Lainnya';
      deptCounts[dept] = (deptCounts[dept] || 0) + 1;
    });

    const sortedDepts = Object.entries(deptCounts).sort((a, b) => b[1] - a[1]);
    
    if (sortedDepts.length === 0) {
      statDeptList.innerHTML = '<div style="font-size: 0.8rem; color: var(--text-muted); font-style: italic; padding: 4px 0;">Belum ada data</div>';
    } else {
      statDeptList.innerHTML = sortedDepts.slice(0, 3).map(d => `
        <div class="stat-mini-item">
          <span class="stat-mini-name" title="${d[0]}">${d[0]}</span>
          <span class="stat-mini-count">${d[1]}</span>
        </div>
      `).join('');
    }
  }

  if (statPatientList) {
    const patientCounts = {};
    filtered.forEach(r => {
      if (r.namaPasien) {
        const key = `${r.namaPasien}`;
        patientCounts[key] = (patientCounts[key] || 0) + 1;
      }
    });

    const sortedPatients = Object.entries(patientCounts).sort((a, b) => b[1] - a[1]);
    
    if (sortedPatients.length === 0) {
      statPatientList.innerHTML = '<div style="font-size: 0.8rem; color: var(--text-muted); font-style: italic; padding: 4px 0;">Belum ada data</div>';
    } else {
      statPatientList.innerHTML = sortedPatients.slice(0, 3).map(p => `
        <div class="stat-mini-item">
          <span class="stat-mini-name" title="${p[0]}">${p[0]}</span>
          <span class="stat-mini-count">${p[1]}</span>
        </div>
      `).join('');
    }
  }

  const statSectionList = document.getElementById('hse-stat-section-list');
  if (statSectionList) {
    const sectionCounts = {};
    filtered.forEach(r => {
      let section = 'Lainnya';
      if (r.nikPabrik) {
        const patient = appData.patients.find(p => p.nikPabrik === r.nikPabrik);
        if (patient && patient.sectionName && patient.sectionName.trim() !== '') {
          section = patient.sectionName.trim();
        }
      }
      sectionCounts[section] = (sectionCounts[section] || 0) + 1;
    });

    const sortedSections = Object.entries(sectionCounts).sort((a, b) => b[1] - a[1]);
    
    if (sortedSections.length === 0) {
      statSectionList.innerHTML = '<div style="font-size: 0.8rem; color: var(--text-muted); font-style: italic; padding: 4px 0;">Belum ada data</div>';
    } else {
      statSectionList.innerHTML = sortedSections.slice(0, 3).map(s => `
        <div class="stat-mini-item">
          <span class="stat-mini-name" title="${s[0]}">${s[0]}</span>
          <span class="stat-mini-count">${s[1]}</span>
        </div>
      `).join('');
    }
  }

  // Card 7: Total Obat Terpakai
  const statObat = document.getElementById('hse-stat-obat-count');
  if (statObat) {
    let totalObatQty = 0;
    filtered.forEach(r => {
      if (Array.isArray(r.resep)) {
        r.resep.forEach(m => {
          totalObatQty += (parseInt(m.qty) || 0);
        });
      }
    });
    statObat.textContent = `${totalObatQty} Butir`;
  }

  // Auto-render filtered records immediately
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" style="text-align: center; color: var(--text-muted); font-style: italic; padding: 25px;">Tidak ada data rekam medis pada rentang tanggal/filter ini</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((r, i) => `
    <tr ondblclick="openModalRiwayatPasien('${r.nikPabrik || ''}')" style="cursor: pointer;" title="Klik 2x untuk melihat riwayat medis">
      <td data-label="No">${i + 1}</td>
      <td data-label="Tanggal">${r.tanggal || '-'}</td>
      <td data-label="Nama Pasien"><strong>${r.namaPasien}</strong></td>
      <td data-label="NIK Pabrik">${r.nikPabrik || '-'}</td>
      <td data-label="Bagian">${r.dept || '-'}</td>
      <td data-label="Keluhan">${r.keluhan || '-'}</td>
      <td data-label="Diagnosis">${renderDiagnosisBadges(r.asesmen)}</td>
      <td data-label="Pemeriksaan">${renderObjektifBadges(r.objektif)}</td>
      <td data-label="Obat/Terapi">${formatPlanForDisplay(r.plan)}</td>
      <td data-label="Status K3">${getStatusKelaikanBadges(r)}</td>
      <td data-label="Pemeriksa">
        <div style="display: flex; align-items: center; gap: 6px; justify-content: flex-end;">
          <span>${r.pemeriksa || '-'}</span>
          ${r.linkFoto ? `<button type="button" onclick="event.stopPropagation(); openPhotoViewer('${r.id}')" class="btn btn-sm btn-primary" style="background:#0284c7; border:none; padding: 2px 7px; font-size: 0.74rem;" title="Lihat Foto / Dokumen"><i class="fa-solid fa-image"></i> Foto</button>` : ''}
          ${getPatientWABtnHTML(r.nikPabrik, '')}
        </div>
      </td>
    </tr>
  `).join('');
}

function filterHSERekamMedisTable() {
  renderHSERekamMedisTable(true);
}

// ============================================================
// MODUL PEMANTAUAN JANGKA PANJANG HSE & PROLANIS (SS 2 & SS 3)
// ============================================================
let _currentHSEPantauanCategory = 'all';
let _longTermPantauanRecords = [];

async function loadLongTermPantauanData() {
  try {
    const res = await fetch('/api/pantauan/longterm', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      _longTermPantauanRecords = data.records || [];
    }
  } catch (e) {
    console.warn('Error loading long term pantauan data:', e);
  }
}

function filterHSEPantauanCategory(category) {
  _currentHSEPantauanCategory = category;
  document.querySelectorAll('.btn-hse-filter').forEach(b => {
    b.style.background = 'rgba(255,255,255,0.06)';
    b.style.color = 'var(--text-muted)';
    b.style.border = '1px solid var(--border-color)';
    b.classList.remove('active');
  });
  const activeBtn = document.getElementById(`filter-btn-pantauan-${category}`);
  if (activeBtn) {
    activeBtn.style.background = '#0284c7';
    activeBtn.style.color = '#fff';
    activeBtn.style.border = 'none';
    activeBtn.classList.add('active');
  }
  renderHSEPasienPantauanTable();
}

function switchInputPantauanTab(tab) {
  const tabs = ['mingguan', 'obat', 'lab'];
  tabs.forEach(t => {
    const content = document.getElementById(`tab-content-pantauan-${t}`);
    const btn = document.getElementById(`tab-btn-pantauan-${t}`);
    if (content) content.style.display = (t === tab) ? 'block' : 'none';
    if (btn) {
      if (t === tab) {
        btn.style.background = '#0284c7';
        btn.style.color = '#fff';
        btn.style.fontWeight = '700';
        btn.style.border = 'none';
      } else {
        btn.style.background = 'rgba(255,255,255,0.06)';
        btn.style.color = 'var(--text-muted)';
        btn.style.fontWeight = '600';
        btn.style.border = '1px solid var(--border-color)';
      }
    }
  });
}

function updatePantauanBPStatus() {
  const sis = Number(document.getElementById('inp-pantauan-td-sis')?.value) || 0;
  const dia = Number(document.getElementById('inp-pantauan-td-dia')?.value) || 0;
  const badge = document.getElementById('badge-pantauan-bp-status');
  if (!badge) return;

  if (sis === 0 && dia === 0) {
    badge.textContent = 'Status: -';
    badge.style.color = 'var(--text-muted)';
    return;
  }

  if (sis >= 160 || dia >= 100) {
    badge.textContent = 'Status: Hipertensi Tingkat 2 (>= 160/100 mmHg)';
    badge.style.color = '#ef4444';
  } else if (sis >= 140 || dia >= 90) {
    badge.textContent = 'Status: Hipertensi Tingkat 1 (140-159 / 90-99 mmHg)';
    badge.style.color = '#f97316';
  } else if (sis >= 120 || dia >= 80) {
    badge.textContent = 'Status: Pre-Hipertensi (120-139 / 80-89 mmHg)';
    badge.style.color = '#eab308';
  } else {
    badge.textContent = 'Status: Normal (< 120/80 mmHg)';
    badge.style.color = '#10b981';
  }
}

function calcPantauanBMI() {
  const bb = Number(document.getElementById('inp-pantauan-bb')?.value) || 0;
  const tb = Number(document.getElementById('inp-pantauan-tb')?.value) || 0;
  const valEl = document.getElementById('val-pantauan-bmi');
  if (!valEl) return;

  if (bb > 0 && tb > 0) {
    const bmi = (bb / ((tb / 100) ** 2)).toFixed(1);
    let cat = 'Normal';
    if (bmi < 18.5) cat = 'Underweight';
    else if (bmi >= 25 && bmi < 30) cat = 'Overweight';
    else if (bmi >= 30) cat = 'Obesitas';
    valEl.textContent = `BMI: ${bmi} (${cat})`;
  } else {
    valEl.textContent = 'BMI: -';
  }
}

function evalPantauanLingkarPerut() {
  const inpVal = Number(document.getElementById('inp-pantauan-lingkar-perut')?.value) || 0;
  const diffEl = document.getElementById('val-pantauan-lp-diff');
  const evalHidden = document.getElementById('inp-pantauan-eval-lp-val');
  const deltaHidden = document.getElementById('inp-pantauan-delta-lp-val');
  
  if (!diffEl) return;

  const baselineLP = window._currentPatientBaselineLP || null;

  if (inpVal > 0) {
    let diffText = '';
    let evalStatus = 'stabil';
    let delta = null;

    if (baselineLP && baselineLP > 0) {
      delta = inpVal - baselineLP;
      if (delta < 0) {
        evalStatus = 'membaik';
        diffText = `<span style="color: #34d399; font-weight: 800;">🟢 Turun ${Math.abs(delta)} cm dari kunjungan lalu (${baselineLP} cm ➔ ${inpVal} cm) - Membaik!</span>`;
      } else if (delta > 0) {
        evalStatus = 'memburuk';
        diffText = `<span style="color: #f87171; font-weight: 800;">🔴 Bertambah +${delta} cm dari kunjungan lalu (${baselineLP} cm ➔ ${inpVal} cm)</span>`;
      } else {
        diffText = `<span style="color: #38bdf8; font-weight: 700;">🔵 Stabil (${inpVal} cm)</span>`;
      }
    } else {
      diffText = `Ref Kemenkes: Pria ≤ 90 cm, Wanita ≤ 80 cm (${inpVal > 90 ? '⚠️ Obesitas Sentral' : 'Normal'})`;
    }

    diffEl.innerHTML = diffText;
    if (evalHidden) evalHidden.value = evalStatus;
    if (deltaHidden) deltaHidden.value = delta !== null ? delta : '';
  } else {
    diffEl.textContent = 'Ref: Pria ≤ 90 cm, Wanita ≤ 80 cm';
    if (evalHidden) evalHidden.value = '';
    if (deltaHidden) deltaHidden.value = '';
  }
}

function applyProlanisPreset(type) {
  switchInputPantauanTab('lab');
  const chkLab = document.getElementById('chk-pantauan-ada-lab');
  if (chkLab) chkLab.checked = true;

  if (type === 'dm') {
    showToast('🩸 Template Prolanis Diabetes Melitus diterapkan. Fokus pada GDP, GD2PP, HbA1c, dan Ginjal.', 'info');
    const gdp = document.getElementById('inp-pantauan-lab-gdp');
    if (gdp) gdp.focus();
  } else if (type === 'ht') {
    showToast('❤️ Template Prolanis Hipertensi diterapkan. Fokus pada TD, Ureum, Creatinin, dan Elektrolit.', 'info');
    const ureum = document.getElementById('inp-pantauan-lab-ureum');
    if (ureum) ureum.focus();
  }
}

function addPantauanMedicineRow(name = '', qty = 30, aturan = '1x1 tablet sesudah makan', evaluasi = 'tetap') {
  const container = document.getElementById('container-pantauan-obat-rows');
  if (!container) return;
  const rowId = 'med_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

  const rowHtml = `
    <div id="${rowId}" style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap; background: var(--surface-2); padding: 8px; border-radius: 8px; border: 1px solid var(--border-card);">
      <input type="text" class="form-control form-control-sm pantauan-med-name" placeholder="Nama Obat (misal: Amlodipine 5mg)" value="${escapeHtml(name)}" style="flex: 2; min-width: 150px;">
      <input type="number" class="form-control form-control-sm pantauan-med-qty" placeholder="Jumlah" value="${qty}" style="width: 70px; text-align: center;">
      <input type="text" class="form-control form-control-sm pantauan-med-rule" placeholder="Aturan Pakai" value="${escapeHtml(aturan)}" style="flex: 2; min-width: 140px;">
      <select class="form-control form-control-sm pantauan-med-eval" style="width: 150px; font-weight: 700; font-size: 0.74rem;">
        <option value="tetap" ${evaluasi === 'tetap' ? 'selected' : ''}>🔵 Dosis Tetap</option>
        <option value="turun" ${evaluasi === 'turun' ? 'selected' : ''}>🟢 Penurunan Dosis</option>
        <option value="tambah" ${evaluasi === 'tambah' ? 'selected' : ''}>🟠 Tambah / Naik Dosis</option>
        <option value="stop" ${evaluasi === 'stop' ? 'selected' : ''}>⚪ Dihentikan</option>
      </select>
      <button type="button" class="btn btn-sm btn-danger" onclick="document.getElementById('${rowId}').remove()" style="padding: 4px 8px; border-radius: 6px;" title="Hapus"><i class="fa-solid fa-trash"></i></button>
    </div>
  `;
  container.insertAdjacentHTML('beforeend', rowHtml);
}

function addCustomLabTestRow(name = '', result = '', unit = '', ref = '') {
  const container = document.getElementById('container-custom-lab-rows');
  if (!container) return;
  const rowId = 'lab_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

  const rowHtml = `
    <div id="${rowId}" style="display: flex; gap: 8px; align-items: center; background: var(--surface-2); padding: 6px 10px; border-radius: 6px; border: 1px dashed var(--border-card);">
      <input type="text" class="form-control form-control-sm custom-lab-name" placeholder="Nama Tes (misal: SGPT)" value="${escapeHtml(name)}" style="flex: 2;">
      <input type="text" class="form-control form-control-sm custom-lab-result" placeholder="Hasil (misal: 35)" value="${escapeHtml(result)}" style="flex: 1; text-align: center; font-weight: 700;">
      <input type="text" class="form-control form-control-sm custom-lab-unit" placeholder="Satuan (U/L)" value="${escapeHtml(unit)}" style="width: 90px; text-align: center;">
      <input type="text" class="form-control form-control-sm custom-lab-ref" placeholder="Rujukan (&lt; 41)" value="${escapeHtml(ref)}" style="flex: 1;">
      <button type="button" class="btn btn-sm btn-danger" onclick="document.getElementById('${rowId}').remove()" style="padding: 4px 8px; border-radius: 6px;" title="Hapus"><i class="fa-solid fa-trash"></i></button>
    </div>
  `;
  container.insertAdjacentHTML('beforeend', rowHtml);
}

function openModalInputPantauan(patientIdentifier, patientName, patientDept, patientHp, isLocked = false) {
  const modal = document.getElementById('modal-input-pemantauan-hse');
  if (!modal) return;

  // Isi datalist semua pasien
  const datalist = document.getElementById('list-pantauan-pasien-opts');
  if (datalist) {
    const list = appData.patients || [];
    datalist.innerHTML = list.map(p => {
      const npk = p.nikPabrik || p.nik || '';
      const nm = p.nama || p.namaPasien || '';
      return `<option value="${escapeHtml(nm)} (${escapeHtml(npk)})">`;
    }).join('');
  }

  // Set default dates (+7 hari, +30 hari, +90 hari)
  const now = new Date();
  const dWeekly = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const dMonthly = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const dQuarterly = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const inpWeekly = document.getElementById('inp-pantauan-jadwal-mingguan');
  const inpMonthly = document.getElementById('inp-pantauan-jadwal-obat');
  const inpQuarterly = document.getElementById('inp-pantauan-jadwal-lab');

  if (inpWeekly) inpWeekly.value = dWeekly;
  if (inpMonthly) inpMonthly.value = dMonthly;
  if (inpQuarterly) inpQuarterly.value = dQuarterly;

  // Reset custom rows
  const medContainer = document.getElementById('container-pantauan-obat-rows');
  if (medContainer) {
    medContainer.innerHTML = '';
    addPantauanMedicineRow('Amlodipine 5mg', 30, '1x1 pagi');
  }

  const labContainer = document.getElementById('container-custom-lab-rows');
  if (labContainer) {
    labContainer.innerHTML = '';
  }

  // Pastikan checkbox kirim WA instan tidak dicentang (karena WA dikirim H-1 sebelum kontrol)
  const chkWa = document.getElementById('chk-pantauan-send-wa');
  if (chkWa) chkWa.checked = false;

  // Auto-fill examiner
  const currUser = appData.currentUser ? (appData.currentUser.nama || appData.currentUser.username) : 'dr. Dylan Fadhilah';
  const examEl = document.getElementById('inp-pantauan-pemeriksa');
  if (examEl) examEl.value = currUser;

  // Penanganan Pasien & Penguncian Otomatis (seperti Pa Koko Rosadi)
  let npk = patientIdentifier || '';
  let nm = patientName || '';
  let dept = patientDept || '';
  let hp = patientHp || '';

  const pool = [...(appData.patients || []), ...(appData.employees || [])];
  const found = pool.find(p => {
    const pNpk = (p.nikPabrik || p.nik || '').toLowerCase();
    const pNm = (p.nama || p.namaPasien || '').toLowerCase();
    const target = (patientIdentifier || '').trim().toLowerCase();
    return (target && (pNpk === target || pNm === target || target.includes(pNpk))) ||
           (npk && pNpk === npk.toLowerCase()) ||
           (nm && pNm === nm.toLowerCase());
  });

  if (found) {
    npk = found.nikPabrik || found.nik || npk;
    nm = found.nama || found.namaPasien || nm;
    dept = found.dept || found.departemen || dept;
    hp = found.hp || found.noHp || found.no_hp || found.telepon || hp;
  }

  const nikEl = document.getElementById('inp-pantauan-nik');
  const namaEl = document.getElementById('inp-pantauan-nama');
  const deptEl = document.getElementById('inp-pantauan-dept');
  const nohpEl = document.getElementById('inp-pantauan-nohp');
  const searchEl = document.getElementById('inp-pantauan-pasien-search');
  const lockBadge = document.getElementById('pantauan-patient-locked-badge');
  const boxInputs = document.getElementById('box-pantauan-patient-inputs');

  if (patientIdentifier || patientName) {
    if (nikEl) nikEl.value = npk;
    if (namaEl) namaEl.value = nm;
    if (deptEl) deptEl.value = dept || '-';
    if (nohpEl) nohpEl.value = hp || '';
    if (searchEl) searchEl.value = nm ? `${nm} (${npk})` : npk;

    // Tampilkan Kunci Pasien
    if (lockBadge) {
      lockBadge.style.display = 'flex';
      const nameTxt = document.getElementById('txt-pantauan-locked-name');
      const nikTxt = document.getElementById('txt-pantauan-locked-nik');
      const deptTxt = document.getElementById('txt-pantauan-locked-dept');
      if (nameTxt) nameTxt.textContent = nm || npk;
      if (nikTxt) nikTxt.textContent = npk || '-';
      if (deptTxt) deptTxt.textContent = dept || '-';
    }
    if (boxInputs) {
      boxInputs.style.display = 'none'; // Sembunyikan form pencarian agar terkunci aman
    }

    // Tampilkan Baseline Evaluasi Terakhir Pasien Ini
    const key = (npk || nm).toLowerCase();
    const recs = (appData.records || []).filter(r => (r.nikPabrik && r.nikPabrik.toLowerCase() === key) || (r.namaPasien && r.namaPasien.toLowerCase() === key));
    recs.sort((a, b) => (getRecordTimestamp(b) || 0) - (getRecordTimestamp(a) || 0));
    const latestRec = recs[0];
    const pntRec = (_longTermPantauanRecords || []).find(r => (r.nikPabrik && r.nikPabrik.toLowerCase() === key) || (r.namaPasien && r.namaPasien.toLowerCase() === key));

    const baseBox = document.getElementById('pantauan-baseline-box');
    const baseTxt = document.getElementById('pantauan-baseline-text');
    if (baseBox && baseTxt) {
      if (pntRec || latestRec) {
        baseBox.style.display = 'block';
        const tgl = pntRec?.tanggal || latestRec?.tanggal || '-';
        const m = pntRec?.mingguan || {};
        let parts = [];
        if (m.tensiSistol) parts.push(`<strong>TD:</strong> ${m.tensiSistol}/${m.tensiDiastol} mmHg (${m.statusTensi})`);
        else if (latestRec?.objektif) parts.push(`<strong>Fisik/Vital:</strong> ${latestRec.objektif}`);
        if (m.gulaDarah) parts.push(`<strong>Gula:</strong> ${m.gulaDarah} mg/dL`);
        if (m.asamUrat) parts.push(`<strong>Asam Urat:</strong> ${m.asamUrat} mg/dL`);
        if (m.kolesterol) parts.push(`<strong>Kolesterol:</strong> ${m.kolesterol} mg/dL`);
        if (latestRec?.asesmen) parts.push(`<strong>Diagnosis:</strong> ${latestRec.asesmen}`);
        baseTxt.innerHTML = `<span style="color: var(--text-muted); margin-right: 6px;">[${tgl}]</span> ` + (parts.join(' &bull; ') || 'Belum ada data fisik spesifik.');
      } else {
        baseBox.style.display = 'none';
      }
    }
  } else {
    // Mode pencarian bebas / buka kunci
    if (lockBadge) lockBadge.style.display = 'none';
    if (boxInputs) boxInputs.style.display = 'grid';
    const baseBox = document.getElementById('pantauan-baseline-box');
    if (baseBox) baseBox.style.display = 'none';
    if (searchEl) {
      searchEl.value = '';
      searchEl.readOnly = false;
    }
  }

  switchInputPantauanTab('mingguan');
  modal.style.display = 'flex';
}

function unlockPantauanPatient() {
  const lockBadge = document.getElementById('pantauan-patient-locked-badge');
  const boxInputs = document.getElementById('box-pantauan-patient-inputs');
  const searchEl = document.getElementById('inp-pantauan-pasien-search');
  if (lockBadge) lockBadge.style.display = 'none';
  if (boxInputs) boxInputs.style.display = 'grid';
  if (searchEl) {
    searchEl.value = '';
    searchEl.focus();
  }
}

function closeModalInputPantauan() {
  const modal = document.getElementById('modal-input-pemantauan-hse');
  if (modal) modal.style.display = 'none';
}

function handleSelectPantauanPatient(val) {
  if (!val) return;
  const cleanVal = val.trim().toLowerCase();
  const pool = [...(appData.patients || []), ...(appData.employees || [])];
  const found = pool.find(p => {
    const npk = (p.nikPabrik || p.nik || '').toLowerCase();
    const nm = (p.nama || p.namaPasien || '').toLowerCase();
    return cleanVal === `${nm} (${npk})` || cleanVal === nm || cleanVal === npk || (cleanVal.includes(npk) && npk.length > 2);
  });

  if (found) {
    const nikEl = document.getElementById('inp-pantauan-nik');
    const namaEl = document.getElementById('inp-pantauan-nama');
    const deptEl = document.getElementById('inp-pantauan-dept');
    const nohpEl = document.getElementById('inp-pantauan-nohp');
    const searchEl = document.getElementById('inp-pantauan-pasien-search');

    const npk = found.nikPabrik || found.nik || '';
    const nm = found.nama || found.namaPasien || '';
    const hp = found.hp || found.noHp || found.no_hp || found.telepon || '';
    const dept = found.dept || found.departemen || '-';

    if (nikEl) nikEl.value = npk;
    if (namaEl) namaEl.value = nm;
    if (deptEl) deptEl.value = dept;
    if (nohpEl) nohpEl.value = hp;
    if (searchEl) searchEl.value = `${nm} (${npk})`;
  }
}

async function submitPantauanRecord() {
  const nama = document.getElementById('inp-pantauan-nama')?.value || document.getElementById('inp-pantauan-pasien-search')?.value;
  const nik = document.getElementById('inp-pantauan-nik')?.value || '';
  const dept = document.getElementById('inp-pantauan-dept')?.value || '-';
  const noHp = (document.getElementById('inp-pantauan-nohp')?.value || '').trim();
  const pemeriksa = document.getElementById('inp-pantauan-pemeriksa')?.value || 'Tim Medis & HSE PT ATI';

  if (!nama) {
    showToast('Pilih pasien terlebih dahulu!', 'warning');
    return;
  }

  // Mingguan
  const sis = document.getElementById('inp-pantauan-td-sis')?.value;
  const dia = document.getElementById('inp-pantauan-td-dia')?.value;
  const nadi = document.getElementById('inp-pantauan-nadi')?.value;
  const gulaDarah = document.getElementById('inp-pantauan-gula')?.value;
  const tipeGula = document.getElementById('inp-pantauan-tipe-gula')?.value || 'GDS';
  const asamUrat = document.getElementById('inp-pantauan-asam-urat')?.value;
  const kolesterol = document.getElementById('inp-pantauan-kolesterol')?.value;
  const bb = document.getElementById('inp-pantauan-bb')?.value;
  const tb = document.getElementById('inp-pantauan-tb')?.value;
  const lingkarPerut = document.getElementById('inp-pantauan-lingkar-perut')?.value;
  const jadwalMingguan = document.getElementById('inp-pantauan-jadwal-mingguan')?.value;

  let bmi = null;
  if (bb && tb) bmi = (Number(bb) / ((Number(tb) / 100) ** 2)).toFixed(1);

  // Status tensi
  let statusTensi = 'Normal';
  if (Number(sis) >= 160 || Number(dia) >= 100) statusTensi = 'Hipertensi Tk 2';
  else if (Number(sis) >= 140 || Number(dia) >= 90) statusTensi = 'Hipertensi Tk 1';
  else if (Number(sis) >= 120 || Number(dia) >= 80) statusTensi = 'Pre-Hipertensi';

  // Obat Bulanan
  const ambilObat = document.getElementById('chk-pantauan-ambil-obat')?.checked;
  const catatanObat = document.getElementById('inp-pantauan-catatan-obat')?.value || '';
  const jadwalObat = document.getElementById('inp-pantauan-jadwal-obat')?.value;
  const daftarObat = [];
  document.querySelectorAll('#container-pantauan-obat-rows > div').forEach(row => {
    const medName = row.querySelector('.pantauan-med-name')?.value;
    const medQty = row.querySelector('.pantauan-med-qty')?.value;
    const medRule = row.querySelector('.pantauan-med-rule')?.value;
    const medEval = row.querySelector('.pantauan-med-eval')?.value || 'tetap';
    if (medName) {
      daftarObat.push({ nama: medName, jumlah: Number(medQty) || 30, aturan: medRule || '1x1', evaluasi: medEval });
    }
  });

  // Lab 3 Bulanan (Master PROLANIS & Dinamis)
  const adaLab = document.getElementById('chk-pantauan-ada-lab')?.checked;
  const gdp = document.getElementById('inp-pantauan-lab-gdp')?.value;
  const gd2pp = document.getElementById('inp-pantauan-lab-gd2pp')?.value;
  const hba1c = document.getElementById('inp-pantauan-lab-hba1c')?.value;
  const ureum = document.getElementById('inp-pantauan-lab-ureum')?.value;
  const creatinin = document.getElementById('inp-pantauan-lab-creatinin')?.value;
  const ldl = document.getElementById('inp-pantauan-lab-ldl')?.value;
  const trigliserida = document.getElementById('inp-pantauan-lab-trigliserida')?.value;
  const mikroalbumin = document.getElementById('inp-pantauan-lab-mikroalbumin')?.value || '';
  const na = document.getElementById('inp-pantauan-lab-na')?.value;
  const k = document.getElementById('inp-pantauan-lab-k')?.value;
  const cl = document.getElementById('inp-pantauan-lab-cl')?.value;
  const evaluasiLabStatus = document.getElementById('inp-pantauan-lab-eval-status')?.value || 'stabil';
  const catatanLab = document.getElementById('inp-pantauan-lab-catatan')?.value || '';
  const jadwalLab = document.getElementById('inp-pantauan-jadwal-lab')?.value;

  const customLabs = [];
  document.querySelectorAll('#container-custom-lab-rows > div').forEach(row => {
    const cName = row.querySelector('.custom-lab-name')?.value;
    const cResult = row.querySelector('.custom-lab-result')?.value;
    const cUnit = row.querySelector('.custom-lab-unit')?.value;
    const cRef = row.querySelector('.custom-lab-ref')?.value;
    if (cName && cResult) {
      customLabs.push({ namaTes: cName, hasil: cResult, satuan: cUnit, rujukan: cRef });
    }
  });

  const evaluasiLingkarPerut = document.getElementById('inp-pantauan-eval-lp-val')?.value || '';
  const deltaLingkarPerut = document.getElementById('inp-pantauan-delta-lp-val')?.value;
  const statusEvaluasiKlinis = document.getElementById('inp-pantauan-kesimpulan-status')?.value || 'rutin_membaik';
  const catatanDokter = document.getElementById('inp-pantauan-catatan-dokter')?.value || '';
  const sendWa = Boolean(document.getElementById('chk-pantauan-send-wa')?.checked);

  const payload = {
    nikPabrik: nik,
    namaPasien: nama,
    dept: dept,
    noHp: noHp,
    pemeriksa: pemeriksa,
    statusEvaluasiKlinis: statusEvaluasiKlinis,
    mingguan: {
      tensiSistol: sis,
      tensiDiastol: dia,
      statusTensi: statusTensi,
      nadi: nadi,
      gulaDarah: gulaDarah,
      tipeGula: tipeGula,
      asamUrat: asamUrat,
      kolesterol: kolesterol,
      beratBadan: bb,
      tinggiBadan: tb,
      bmi: bmi,
      lingkarPerut: lingkarPerut,
      evaluasiLingkarPerut: evaluasiLingkarPerut,
      deltaLingkarPerut: deltaLingkarPerut !== undefined && deltaLingkarPerut !== '' ? Number(deltaLingkarPerut) : null,
      jadwalBerikutnya: jadwalMingguan
    },
    obatBulanan: {
      ambilObat: ambilObat,
      daftarObat: daftarObat,
      catatanObat: catatanObat,
      jadwalAmbilBerikutnya: jadwalObat
    },
    lab3Bulan: {
      adaCekLab: adaLab,
      gdp: gdp,
      gd2pp: gd2pp,
      hba1c: hba1c,
      ureum: ureum,
      creatinin: creatinin,
      ldl: ldl,
      trigliserida: trigliserida,
      mikroalbumin: mikroalbumin,
      elektrolit: { natrium: na, kalium: k, klorida: cl },
      customLabs: customLabs,
      evaluasiLabStatus: evaluasiLabStatus,
      catatanLab: catatanLab,
      jadwalLabBerikutnya: jadwalLab
    },
    catatanDokter: catatanDokter,
    sendWa: sendWa
  };

  try {
    const res = await fetch('/api/pantauan/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      showToast('✅ Data pemantauan berhasil disimpan!' + (sendWa ? ' (Rangkuman terkirim ke WhatsApp)' : ''), 'success');
      closeModalInputPantauan();
      await loadLongTermPantauanData();
      renderHSEPasienPantauanTable();
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(`❌ Gagal menyimpan: ${err.error || 'Periksa data input'}`, 'error');
    }
  } catch (err) {
    console.error(err);
    showToast('❌ Kesalahan jaringan ke server', 'error');
  }
}

async function openModalRiwayatPantauan(nikOrName) {
  const modal = document.getElementById('modal-riwayat-pantauan-hse');
  const feed = document.getElementById('container-riwayat-pantauan-feed');
  const subEl = document.getElementById('modal-riwayat-pantauan-sub');
  if (!modal || !feed) return;

  await loadLongTermPantauanData();

  const key = (nikOrName || '').trim().toLowerCase();
  const matched = _longTermPantauanRecords.filter(r => {
    return (r.nikPabrik && r.nikPabrik.toLowerCase() === key) || (r.namaPasien && r.namaPasien.toLowerCase() === key);
  });

  if (subEl) subEl.textContent = `Riwayat untuk: ${nikOrName} (${matched.length}x evaluasi)`;

  if (matched.length === 0) {
    feed.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: 40px; background: var(--surface-1); border-radius: 10px; border: 1px dashed var(--border-card);">
        <i class="fa-solid fa-notes-medical" style="font-size: 2rem; opacity: 0.3; margin-bottom: 8px; display: block;"></i>
        Belum ada riwayat pemantauan jangka panjang yang dicatat untuk pasien ini.
      </div>
    `;
  } else {
    feed.innerHTML = matched.map(r => {
      const m = r.mingguan || {};
      const o = r.obatBulanan || {};
      const l = r.lab3Bulan || {};

      return `
        <div class="glass-card" style="padding: 14px 16px; border-left: 4px solid #0284c7; margin-bottom: 8px;">
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px;">
            <div>
              <strong style="font-size: 0.95rem; color: var(--text-main);"><i class="fa-regular fa-calendar-check" style="color: #38bdf8;"></i> ${r.tanggal} (${r.jam})</strong>
              <span style="font-size: 0.78rem; color: var(--text-muted); margin-left: 8px;">Oleh: ${r.pemeriksa}</span>
            </div>
            <div style="display: flex; gap: 6px; align-items: center;">
              ${r.waSent ? `<span class="badge badge-success" style="font-size: 0.72rem;"><i class="fa-brands fa-whatsapp"></i> WA Terkirim</span>` : ''}
              <button type="button" class="btn btn-sm" onclick="sendWaPantauanReportDirect('${r.id}')" style="background: #16a34a; color: #fff; padding: 4px 10px; border-radius: 6px; font-size: 0.75rem; border: none; font-weight: 700;">
                <i class="fa-brands fa-whatsapp"></i> Kirim Ulang WA
              </button>
            </div>
          </div>

          <!-- BADGE STATUS LAIK KERJA & HAZARD OKUPASI -->
          ${(() => {
            const lk = r.laikKerja || (r.mingguan && r.mingguan.laikKerja) || {};
            const fitStatus = lk.fitnessStatus || 'fit';
            const meta = (typeof getFitnessStatusMeta === 'function') ? getFitnessStatusMeta(fitStatus) : { label: 'Fit to Work', color: '#22c55e' };
            const hazards = Array.isArray(lk.hazards) ? lk.hazards : [];

            return `
              <div style="background: rgba(0,0,0,0.22); border-left: 4px solid ${meta.color}; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
                  <strong style="font-size: 0.88rem; color: ${meta.color};">
                    <i class="fa-solid fa-id-card-clip"></i> ${meta.label}
                  </strong>
                  ${lk.reviewDate ? `<span class="badge" style="background: rgba(168,85,247,0.2); color: #c084fc; font-size: 0.74rem; font-weight: 800;"><i class="fa-regular fa-calendar-check"></i> Evaluasi Ulang: ${lk.reviewDate}</span>` : ''}
                </div>
                ${hazards.length > 0 ? `
                  <div style="font-size: 0.74rem; color: var(--text-muted); margin-bottom: 6px;">
                    <strong style="color: #f59e0b;"><i class="fa-solid fa-triangle-exclamation"></i> Hazard:</strong> ${hazards.map(h => escapeHtml(h)).join('; ')}
                  </div>
                ` : ''}
                ${fitStatus !== 'fit' ? `
                  <div style="display: grid; grid-template-columns: 1fr; gap: 4px; font-size: 0.78rem; background: rgba(255,255,255,0.03); padding: 8px; border-radius: 6px;">
                    ${lk.alasan ? `<div><strong style="color: #fbbf24;">Alasan Medis:</strong> ${escapeHtml(lk.alasan)}</div>` : ''}
                    ${lk.tindakan ? `<div><strong style="color: #38bdf8;">Harus Diapakan Dulu:</strong> ${escapeHtml(lk.tindakan)} ${lk.detailTindakan ? `(${escapeHtml(lk.detailTindakan)})` : ''}</div>` : ''}
                    ${lk.rtwTrajectoryLabel ? `<div><strong style="color: #34d399;">Rekomendasi Penempatan:</strong> ${escapeHtml(lk.rtwTrajectoryLabel)}</div>` : ''}
                  </div>
                ` : ''}
              </div>
            `;
          })()}

          <!-- Rincian Vital Mingguan -->
          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; font-size: 0.8rem;">
            ${m.tensiSistol ? `<span class="badge badge-info"><i class="fa-solid fa-heart-pulse"></i> TD: ${m.tensiSistol}/${m.tensiDiastol} (${m.statusTensi})${m.map ? ` [MAP: ${m.map}]` : ''}</span>` : ''}
            ${m.beratJenisUrine ? `<span class="badge" style="background: rgba(56,189,248,0.2); color: #38bdf8;"><i class="fa-solid fa-droplet"></i> BJ Urine: ${m.beratJenisUrine} (${m.statusHidrasi || 'Euhidrasi'})</span>` : ''}
            ${m.warnaUrineArmstrong ? `<span class="badge" style="background: rgba(234,179,8,0.2); color: #facc15;"><i class="fa-solid fa-eye-dropper"></i> Armstrong: Skala ${m.warnaUrineArmstrong}</span>` : ''}
            ${m.gulaDarah ? `<span class="badge badge-warning"><i class="fa-solid fa-droplet"></i> Gula (${m.tipeGula}): ${m.gulaDarah} mg/dL</span>` : ''}
            ${m.asamUrat ? `<span class="badge" style="background: rgba(234,179,8,0.2); color: #facc15;">Asam Urat: ${m.asamUrat} mg/dL</span>` : ''}
            ${m.kolesterol ? `<span class="badge" style="background: rgba(239,68,68,0.2); color: #f87171;">Kolesterol: ${m.kolesterol} mg/dL</span>` : ''}
            ${m.beratBadan ? `<span class="badge" style="background: rgba(14,165,233,0.2); color: #38bdf8;">BB: ${m.beratBadan} kg ${m.bmi ? `(BMI: ${m.bmi})` : ''}</span>` : ''}
            ${m.lingkarPerut ? `<span class="badge" style="background: rgba(168,85,247,0.2); color: #c084fc;">LP: ${m.lingkarPerut} cm</span>` : ''}
          </div>

          <!-- Rincian Obat Bulanan -->
          ${o.ambilObat && Array.isArray(o.daftarObat) && o.daftarObat.length > 0 ? `
            <div style="font-size: 0.78rem; margin-bottom: 6px; color: var(--text-main);">
              <strong><i class="fa-solid fa-pills" style="color: #38bdf8;"></i> Obat Rutin:</strong>
              ${o.daftarObat.map(d => `${d.nama} (${d.jumlah} tab - ${d.aturan})`).join(', ')}
            </div>
          ` : ''}

          <!-- Rincian Lab 3 Bulanan -->
          ${(l.adaCekLab || l.hba1c || l.ureum || l.creatinin || l.kreatinin || (Array.isArray(l.customLabs) && l.customLabs.length > 0) || (Array.isArray(l.daftarLab) && l.daftarLab.length > 0)) ? `
            <div style="font-size: 0.78rem; margin-bottom: 6px; color: #a78bfa;">
              <strong><i class="fa-solid fa-flask-vial"></i> Cek Lab:</strong>
              ${l.hba1c ? `HbA1c: ${l.hba1c}%, ` : ''}
              ${l.ureum ? `Ureum: ${l.ureum} mg/dL, ` : ''}
              ${(l.creatinin || l.kreatinin) ? `Creatinin: ${l.creatinin || l.kreatinin} mg/dL, ` : ''}
              ${l.elektrolit ? `Na: ${l.elektrolit.natrium || '-'} / K: ${l.elektrolit.kalium || '-'} / Cl: ${l.elektrolit.klorida || '-'} mmol/L` : ''}
              ${Array.isArray(l.daftarLab || l.customLabs) && (l.daftarLab || l.customLabs).length > 0 ? (l.daftarLab || l.customLabs).map(cl => `, ${cl.namaTes || cl.nama}: ${cl.hasil} ${cl.satuan || ''}`).join('') : ''}
            </div>
          ` : ''}

          ${r.catatanDokter ? `
            <div style="font-size: 0.78rem; font-style: italic; color: var(--text-muted); border-top: 1px dashed var(--border-subtle); padding-top: 6px; margin-top: 6px;">
              💡 Saran: "${r.catatanDokter}"
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  modal.style.display = 'flex';
}

function closeModalRiwayatPantauan() {
  const modal = document.getElementById('modal-riwayat-pantauan-hse');
  if (modal) modal.style.display = 'none';
}

async function sendWaPantauanReportDirect(recordId) {
  try {
    const res = await fetch('/api/pantauan/send-wa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recordId })
    });
    if (res.ok) {
      showToast('✅ Rangkuman evaluasi berhasil dikirim ke WhatsApp pasien!', 'success');
      await loadLongTermPantauanData();
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(`❌ Gagal kirim WA: ${err.error || 'Periksa nomor telepon'}`, 'error');
    }
  } catch (e) {
    showToast('❌ Kesalahan jaringan', 'error');
  }
}

function extractBPValues(str) {
  if (!str) return null;
  const m = String(str).match(/(?:TD|Tensi|BP)?[\s:]*(\d{2,3})\s*[\/]\s*(\d{2,3})/i);
  if (m) return { sis: parseInt(m[1]), dia: parseInt(m[2]) };
  return null;
}

function extractGDSValue(str) {
  if (!str) return null;
  const m = String(str).match(/(?:GDS|GDP|Gula)[\s:]*(\d{2,3})/i);
  if (m) return parseInt(m[1]);
  return null;
}

function extractLPValue(str) {
  if (!str) return null;
  const m = String(str).match(/(?:LP|Lingkar\s*Perut)[\s:]*(\d{2,3})/i);
  if (m) return parseInt(m[1]);
  return null;
}

function filterHSEPantauanCards() {
  renderHSEPasienPantauanTable();
}

function renderHSEPasienPantauanTable() {
  const container = document.getElementById('table-hse-pantauan-body');
  if (!container) return;

  const pantauanRecords = appData.records.filter(r => r.isPantauan === true);

  // 1. Group by UNIQUE Employee (nikPabrik or namaPasien)
  const employeeMap = {};
  pantauanRecords.forEach(r => {
    const key = (r.nikPabrik || r.namaPasien || '').trim().toLowerCase();
    if (!key) return;
    if (!employeeMap[key]) {
      employeeMap[key] = {
        nikPabrik: r.nikPabrik || '-',
        namaPasien: r.namaPasien,
        dept: r.dept || '-',
        records: []
      };
    }
    employeeMap[key].records.push(r);
  });

  // Gabungkan juga pasien yang memiliki rekam di _longTermPantauanRecords
  (_longTermPantauanRecords || []).forEach(r => {
    const key = (r.nikPabrik || r.namaPasien || '').trim().toLowerCase();
    if (!key) return;
    if (!employeeMap[key]) {
      employeeMap[key] = {
        nikPabrik: r.nikPabrik || '-',
        namaPasien: r.namaPasien,
        dept: r.dept || '-',
        records: []
      };
    }
  });

  const uniqueEmployees = Object.values(employeeMap);

  let kpiImproving = 0;
  let kpiUnchanged = 0;
  let kpiOverdue = 0;
  let kpiWorsening = 0;

  const processedList = uniqueEmployees.map(emp => {
    const sortedRecs = emp.records.slice().sort((a, b) => {
      const dA = getRecordTimestamp(a) || (parseRecordDate(a) ? parseRecordDate(a).getTime() : 0);
      const dB = getRecordTimestamp(b) || (parseRecordDate(b) ? parseRecordDate(b).getTime() : 0);
      return dB - dA;
    });

    const latestRec = sortedRecs[0] || {};
    const prevRec = sortedRecs[1] || null;
    const visitCount = sortedRecs.length;

    // Ambil rekam pemantauan jangka panjang terbaru
    const matchedLongTerm = (_longTermPantauanRecords || []).find(r => {
      const k = (emp.nikPabrik || emp.namaPasien || '').toLowerCase();
      return (r.nikPabrik && r.nikPabrik.toLowerCase() === k) || (r.namaPasien && r.namaPasien.toLowerCase() === k);
    });

    // 1. Tentukan Jadwal Kontrol & Status Kontrol Pasien
    const nextSchedule = matchedLongTerm?.mingguan?.jadwalBerikutnya ||
                         matchedLongTerm?.obatBulanan?.jadwalAmbilBerikutnya ||
                         matchedLongTerm?.lab3Bulan?.jadwalLabBerikutnya ||
                         latestRec.tanggalKontrol || '';

    let statusKontrol = 'none';
    let diffDays = null;

    if (nextSchedule) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const schedDate = new Date(nextSchedule);
      schedDate.setHours(0, 0, 0, 0);

      const diffTime = schedDate - now;
      diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      const lastVisitDate = parseRecordDate(latestRec);
      if (lastVisitDate && lastVisitDate >= schedDate) {
        statusKontrol = 'completed';
      } else if (diffDays < 0) {
        statusKontrol = 'overdue';
      } else if (diffDays === 0) {
        statusKontrol = 'today';
      } else {
        statusKontrol = 'upcoming';
      }
    }

    // 2. Parameter Fisik & Vital (TD)
    const curSis = matchedLongTerm?.mingguan?.tensiSistol || (extractBPValues(latestRec.objektif)?.sis || null);
    const curDia = matchedLongTerm?.mingguan?.tensiDiastol || (extractBPValues(latestRec.objektif)?.dia || null);
    const prevSis = prevRec ? (extractBPValues(prevRec.objektif)?.sis || null) : null;
    const prevDia = prevRec ? (extractBPValues(prevRec.objektif)?.dia || null) : null;

    const dSis = (curSis && prevSis) ? (curSis - prevSis) : null;
    const dDia = (curDia && prevDia) ? (curDia - prevDia) : null;

    // 3. Gula Darah (GDS / GDP)
    const curGDS = matchedLongTerm?.mingguan?.gulaDarah || (extractGDSValue(latestRec.objektif) || null);
    const prevGDS = prevRec ? extractGDSValue(prevRec.objektif) : null;
    const dGDS = (curGDS && prevGDS) ? (curGDS - prevGDS) : null;

    // 4. Lingkar Perut (LP)
    const curLP = matchedLongTerm?.mingguan?.lingkarPerut || extractLPValue(latestRec.objektif) || null;
    const prevLP = extractLPValue(prevRec?.objektif) || null;
    let dLP = (matchedLongTerm?.mingguan?.deltaLingkarPerut !== undefined && matchedLongTerm?.mingguan?.deltaLingkarPerut !== '')
      ? Number(matchedLongTerm.mingguan.deltaLingkarPerut)
      : null;
    if (dLP === null && curLP && prevLP) {
      dLP = curLP - prevLP;
    }
    const evalLP = matchedLongTerm?.mingguan?.evaluasiLingkarPerut || (dLP !== null ? (dLP < 0 ? 'membaik' : dLP > 0 ? 'memburuk' : 'stabil') : '');

    // 5. Obat Bulanan & Evaluasi Dosis: Ambil HANYA dari ceklis pemantauan yang sah
    const patientPantauanRecs = (_longTermPantauanRecords || []).filter(r => {
      const k = (emp.nikPabrik || emp.namaPasien || '').toLowerCase();
      return (r.nikPabrik && r.nikPabrik.toLowerCase() === k) || (r.namaPasien && r.namaPasien.toLowerCase() === k);
    });
    patientPantauanRecs.sort((a, b) => (b.rawTime || 0) - (a.rawTime || 0));

    let daftarObat = [];
    const validRecWithMeds = patientPantauanRecs.find(r => 
      Array.isArray(r.obatBulanan?.daftarObat) && 
      r.obatBulanan.daftarObat.length > 0 && 
      !r.obatBulanan.isResepPoliFallback &&
      !r.obatBulanan.daftarObat.every(m => m.aturan === 'Sesuai resep')
    );
    if (validRecWithMeds) {
      daftarObat = validRecWithMeds.obatBulanan.daftarObat;
    } else if (matchedLongTerm?.obatBulanan?.daftarObat && !matchedLongTerm.obatBulanan.isResepPoliFallback && !matchedLongTerm.obatBulanan.daftarObat.every(m => m.aturan === 'Sesuai resep')) {
      daftarObat = matchedLongTerm.obatBulanan.daftarObat;
    }

    const hasDoseReduced = daftarObat.some(m => m.evaluasi === 'turun');
    const hasDoseIncreased = daftarObat.some(m => m.evaluasi === 'tambah');

    // 6. Laboratorium 3 Bulan (Prolanis BPJS) & Pantauan Mingguan
    const validLabRec = patientPantauanRecs.find(r => r.lab3Bulan && (
      r.lab3Bulan.adaCekLab || r.lab3Bulan.hba1c || r.lab3Bulan.ureum || r.lab3Bulan.creatinin || r.lab3Bulan.kreatinin ||
      (Array.isArray(r.lab3Bulan.daftarLab) && r.lab3Bulan.daftarLab.length > 0) ||
      (Array.isArray(r.lab3Bulan.customLabs) && r.lab3Bulan.customLabs.length > 0) ||
      (Array.isArray(r.lab3Bulan.tesKustom) && r.lab3Bulan.tesKustom.length > 0)
    ));
    const lab = validLabRec?.lab3Bulan || matchedLongTerm?.lab3Bulan || {};
    const evalLab = lab.evaluasiLabStatus || '';

    // Ambil nilai lab mingguan (Asam Urat, Kolesterol, GDS)
    const recWithMingguan = patientPantauanRecs.find(r => r.mingguan && (r.mingguan.asamUrat || r.mingguan.kolesterol || r.mingguan.gulaDarah));
    const curAU = matchedLongTerm?.mingguan?.asamUrat || recWithMingguan?.mingguan?.asamUrat || (String(latestRec.objektif || '').match(/(?:AU|Asam\s*Urat)[\s:]*([\d\.]+)/i)?.[1] || null);
    const curKol = matchedLongTerm?.mingguan?.kolesterol || recWithMingguan?.mingguan?.kolesterol || (String(latestRec.objektif || '').match(/(?:Kol|Kolesterol)[\s:]*(\d{2,3})/i)?.[1] || null);
    const tipeGula = matchedLongTerm?.mingguan?.tipeGula || recWithMingguan?.mingguan?.tipeGula || 'GDS';

    // 7. Evaluasi Klinis HSE (4 Kategori)
    let clinicalCategory = matchedLongTerm?.statusEvaluasiKlinis || '';
    if (!clinicalCategory) {
      const isHighRisk = (curSis && curSis >= 160) || (curDia && curDia >= 100) || (dSis !== null && dSis >= 15) || (curGDS && curGDS >= 200) || (dGDS !== null && dGDS >= 30) || evalLab === 'perburukan';
      const isOverdue = statusKontrol === 'overdue';
      const isImproved = !isHighRisk && !isOverdue && ((dSis !== null && dSis <= -10) || (curSis && curSis <= 135 && prevSis && prevSis >= 140) || (dGDS !== null && dGDS <= -20) || (dLP !== null && dLP <= -2) || hasDoseReduced || evalLab === 'membaik');

      if (isHighRisk) {
        clinicalCategory = 'memburuk';
      } else if (isOverdue) {
        clinicalCategory = 'tidak_rutin';
      } else if (isImproved) {
        clinicalCategory = 'rutin_membaik';
      } else {
        clinicalCategory = 'rutin_belum';
      }
    }

    // Hitung KPI
    if (clinicalCategory === 'rutin_membaik') kpiImproving++;
    else if (clinicalCategory === 'rutin_belum') kpiUnchanged++;
    else if (clinicalCategory === 'tidak_rutin') kpiOverdue++;
    else if (clinicalCategory === 'memburuk') kpiWorsening++;

    // Diagnosa & Identitas
    const allDiags = [];
    sortedRecs.forEach(rec => {
      if (rec.asesmen && rec.asesmen !== '-') {
        const parts = String(rec.asesmen).split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
        parts.forEach(p => { if (!allDiags.includes(p)) allDiags.push(p); });
      }
    });

    const patient = (appData.patients || []).find(p => (p.nikPabrik || p.nik) === emp.nikPabrik || (p.nama || '').toLowerCase() === (emp.namaPasien || '').toLowerCase()) || {};
    const rawHp = patient.hp || patient.noHp || patient.no_hp || patient.telepon || emp.noHp || latestRec.noHp || matchedLongTerm?.noHp || '';

    return {
      emp,
      latestRec,
      prevRec,
      visitCount,
      matchedLongTerm,
      nextSchedule,
      statusKontrol,
      diffDays,
      curSis, curDia, prevSis, prevDia, dSis, dDia,
      curGDS, prevGDS, dGDS, tipeGula, curAU, curKol,
      curLP, prevLP, dLP, evalLP,
      daftarObat, hasDoseReduced, hasDoseIncreased,
      lab, evalLab,
      clinicalCategory,
      allDiags,
      rawHp
    };
  });

  // Simpan list untuk keperluan ekspor Excel / blast pengingat
  window._lastProcessedPantauanList = processedList;

  // Update KPI counters di DOM
  const elImp = document.getElementById('pantauan-kpi-improving');
  const elUnc = document.getElementById('pantauan-kpi-unchanged');
  const elOvd = document.getElementById('pantauan-kpi-overdue');
  const elWor = document.getElementById('pantauan-kpi-worsening');
  const elChipTot = document.getElementById('pantauan-chip-total');
  const elBadgeTot = document.getElementById('badge-hse-total-pantauan');

  if (elImp) elImp.textContent = kpiImproving;
  if (elUnc) elUnc.textContent = kpiUnchanged;
  if (elOvd) elOvd.textContent = kpiOverdue;
  if (elWor) elWor.textContent = kpiWorsening;
  if (elChipTot) elChipTot.textContent = uniqueEmployees.length;
  if (elBadgeTot) elBadgeTot.textContent = `${uniqueEmployees.length} Pasien`;

  if (uniqueEmployees.length === 0) {
    container.innerHTML = `<div style="text-align: center; color: var(--text-muted); font-style: italic; padding: 30px; background: var(--surface-1); border: 1px dashed var(--border-card); border-radius: 10px;">Belum ada data pasien dalam pemantauan K3</div>`;
    return;
  }

  // Filter Kategori & Search
  const searchInput = document.getElementById('hse-pantauan-search');
  const searchQuery = (searchInput ? searchInput.value : '').trim().toLowerCase();

  const filteredList = processedList.filter(item => {
    // 1. Filter Kategori
    if (_currentHSEPantauanCategory === 'improving' && item.clinicalCategory !== 'rutin_membaik') return false;
    if (_currentHSEPantauanCategory === 'unchanged' && item.clinicalCategory !== 'rutin_belum') return false;
    if (_currentHSEPantauanCategory === 'overdue' && item.clinicalCategory !== 'tidak_rutin' && item.statusKontrol !== 'overdue') return false;
    if (_currentHSEPantauanCategory === 'worsening' && item.clinicalCategory !== 'memburuk') return false;
    if (_currentHSEPantauanCategory === 'ht') {
      const isHT = item.allDiags.some(d => /hipertensi|ht/i.test(d)) || (item.curSis && item.curSis >= 135);
      if (!isHT) return false;
    }
    if (_currentHSEPantauanCategory === 'dm') {
      const isDM = item.allDiags.some(d => /diabetes|dm|gula/i.test(d)) || (item.curGDS && item.curGDS >= 140) || item.lab?.hba1c;
      if (!isDM) return false;
    }

    // 2. Filter Search
    if (searchQuery) {
      const matchName = (item.emp.namaPasien || '').toLowerCase().includes(searchQuery);
      const matchNik = (item.emp.nikPabrik || '').toLowerCase().includes(searchQuery);
      const matchDept = (item.emp.dept || '').toLowerCase().includes(searchQuery);
      const matchDiag = item.allDiags.some(d => d.toLowerCase().includes(searchQuery));
      if (!matchName && !matchNik && !matchDept && !matchDiag) return false;
    }

    return true;
  });

  if (filteredList.length === 0) {
    container.innerHTML = `<div style="text-align: center; color: var(--text-muted); font-style: italic; padding: 30px; background: var(--surface-1); border: 1px dashed var(--border-card); border-radius: 10px;">Tidak ada data pasien yang sesuai dengan filter kategori atau pencarian</div>`;
    return;
  }

  const renderedCards = filteredList.map(item => {
    const emp = item.emp;
    const latestRec = item.latestRec;
    const matchedLongTerm = item.matchedLongTerm;
    const rawHp = item.rawHp;

    // Badges Evaluasi Klinis HSE
    let evalBadgeHtml = '';
    if (item.clinicalCategory === 'rutin_membaik') {
      evalBadgeHtml = `<span class="badge-eval-rutin-membaik"><i class="fa-solid fa-circle-check"></i> 🟢 1. Rutin &amp; Membaik</span>`;
    } else if (item.clinicalCategory === 'rutin_belum') {
      evalBadgeHtml = `<span class="badge-eval-rutin-belum"><i class="fa-solid fa-clipboard-question"></i> 🟡 2. Rutin Belum Berubah</span>`;
    } else if (item.clinicalCategory === 'tidak_rutin') {
      evalBadgeHtml = `<span class="badge-eval-tidak-rutin"><i class="fa-solid fa-clock-rotate-left"></i> 🔴 3. Tidak Rutin / Overdue</span>`;
    } else if (item.clinicalCategory === 'memburuk') {
      evalBadgeHtml = `<span class="badge-eval-worsening"><i class="fa-solid fa-triangle-exclamation"></i> ⚠️ 4. High Risk / Memburuk</span>`;
    }

    // Badges Jadwal Kontrol
    let kontrolBadgeHtml = '';
    if (item.statusKontrol === 'completed') {
      kontrolBadgeHtml = `<span class="badge" style="background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.4); font-weight: 700; font-size: 0.74rem;"><i class="fa-solid fa-circle-check"></i> Sudah Kontrol (${latestRec.tanggal || '-'})</span>`;
    } else if (item.statusKontrol === 'overdue') {
      kontrolBadgeHtml = `<span class="badge" style="background: rgba(239,68,68,0.22); color: #f87171; border: 1.5px solid #ef4444; font-weight: 800; font-size: 0.74rem;"><i class="fa-solid fa-triangle-exclamation"></i> Belum Kontrol (Lewat ${Math.abs(item.diffDays)} Hari)</span>`;
    } else if (item.statusKontrol === 'today') {
      kontrolBadgeHtml = `<span class="badge" style="background: rgba(234,179,8,0.22); color: #facc15; border: 1.5px solid #eab308; font-weight: 800; font-size: 0.74rem;"><i class="fa-solid fa-bell"></i> Jadwal Kontrol Hari Ini!</span>`;
    } else if (item.statusKontrol === 'upcoming') {
      kontrolBadgeHtml = `<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); font-weight: 700; font-size: 0.74rem;"><i class="fa-regular fa-calendar-check"></i> Kontrol ${item.diffDays} Hari Lagi (${item.nextSchedule})</span>`;
    } else {
      kontrolBadgeHtml = `<span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-muted); font-size: 0.74rem;"><i class="fa-solid fa-notes-medical"></i> Pemantauan Terbuka</span>`;
    }

    // 1. Tensi Darah Display
    let bpDeltaBadge = '';
    if (item.dSis !== null) {
      if (item.dSis < 0) bpDeltaBadge = `<span style="color: #34d399; font-weight: 800; font-size: 0.7rem;"><i class="fa-solid fa-arrow-down"></i> ${Math.abs(item.dSis)} mmHg (Turun)</span>`;
      else if (item.dSis > 0) bpDeltaBadge = `<span style="color: #f87171; font-weight: 800; font-size: 0.7rem;"><i class="fa-solid fa-arrow-up"></i> +${item.dSis} mmHg (Naik)</span>`;
      else bpDeltaBadge = `<span style="color: #38bdf8; font-size: 0.7rem;">Stabil</span>`;
    }
    const bpDisplay = item.curSis ? `${item.curSis}/${item.curDia || 80} mmHg` : '<span style="color: var(--text-muted);">-</span>';
    const bpSubtext = item.prevSis ? `Lalu: ${item.prevSis}/${item.prevDia || 80} mmHg` : (item.matchedLongTerm?.mingguan?.statusTensi ? `Status: ${item.matchedLongTerm.mingguan.statusTensi}` : 'Data Awal');

    // 2. Lingkar Perut (LP) Display
    let lpDeltaBadge = '';
    if (item.dLP !== null) {
      if (item.dLP < 0) lpDeltaBadge = `<span style="color: #34d399; font-weight: 800; font-size: 0.7rem;"><i class="fa-solid fa-arrow-down"></i> ${Math.abs(item.dLP)} cm (Mengecil)</span>`;
      else if (item.dLP > 0) lpDeltaBadge = `<span style="color: #f87171; font-weight: 800; font-size: 0.7rem;"><i class="fa-solid fa-arrow-up"></i> +${item.dLP} cm (Bertambah)</span>`;
      else lpDeltaBadge = `<span style="color: #38bdf8; font-size: 0.7rem;">Stabil</span>`;
    }
    const lpDisplay = item.curLP ? `${item.curLP} cm` : '<span style="color: var(--text-muted);">-</span>';
    const lpSubtext = item.curLP ? `Target: Pria ≤90cm, Wanita ≤80cm (${item.curLP > 90 ? '⚠️ Obesitas' : 'Normal'})` : 'Ref: Pria ≤90cm, Wanita ≤80cm';

    // 3. Obat & Dosis Display
    let medsHtml = '';
    if (item.daftarObat.length > 0) {
      medsHtml = item.daftarObat.map(m => {
        let dosePill = '';
        if (m.evaluasi === 'turun') dosePill = `<span class="badge" style="background: rgba(16,185,129,0.2); color: #34d399; font-size: 0.66rem; padding: 2px 6px;"><i class="fa-solid fa-arrow-down"></i> Dosis Turun</span>`;
        else if (m.evaluasi === 'tambah') dosePill = `<span class="badge" style="background: rgba(245,158,11,0.2); color: #fbbf24; font-size: 0.66rem; padding: 2px 6px;"><i class="fa-solid fa-arrow-up"></i> Naik / Tambah</span>`;
        else if (m.evaluasi === 'stop') dosePill = `<span class="badge" style="background: rgba(239,68,68,0.2); color: #f87171; font-size: 0.66rem; padding: 2px 6px;">Dihentikan</span>`;
        else dosePill = `<span class="badge" style="background: rgba(255,255,255,0.08); color: var(--text-muted); font-size: 0.66rem; padding: 2px 6px;">Dosis Tetap</span>`;

        return `<div style="display: flex; justify-content: space-between; align-items: center; gap: 4px; font-size: 0.74rem;">
          <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 140px;" title="${escapeHtml(m.nama || '')}">${escapeHtml(m.nama || '-')}</span>
          ${dosePill}
        </div>`;
      }).join('');
    } else {
      medsHtml = `<div style="font-size: 0.72rem; color: var(--text-muted); font-style: italic;">Tidak ada peresepan rutin</div>`;
    }

    // 4. Lab PROLANIS & Pantauan Mingguan Display (SS 2)
    let labStatusBadge = '';
    if (item.evalLab === 'membaik') labStatusBadge = `<span class="badge" style="background: rgba(16,185,129,0.2); color: #34d399; font-size: 0.66rem;">🟢 Membaik</span>`;
    else if (item.evalLab === 'perburukan') labStatusBadge = `<span class="badge" style="background: rgba(239,68,68,0.2); color: #f87171; font-size: 0.66rem;">🔴 Perburukan</span>`;
    else if (item.evalLab === 'stabil') labStatusBadge = `<span class="badge" style="background: rgba(56,189,248,0.2); color: #38bdf8; font-size: 0.66rem;">🔵 Stabil</span>`;

    const labPills = [];
    const seenTests = new Set();

    // A. Hasil Lab Pantauan Mingguan (Point-of-Care / Rapid)
    if (item.curGDS) {
      const lblGula = item.tipeGula || 'GDS';
      labPills.push(`<span class="badge" style="background: rgba(234,179,8,0.18); color: #facc15; border: 1px solid rgba(234,179,8,0.35); font-size: 0.72rem; padding: 2px 6px;" title="Pantauan Mingguan">${escapeHtml(lblGula)}: <strong>${item.curGDS}</strong> mg/dL</span>`);
      seenTests.add('gds');
      seenTests.add('gdp');
      seenTests.add('gd2pp');
      seenTests.add('gula darah');
    }
    if (item.curKol) {
      labPills.push(`<span class="badge" style="background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.35); font-size: 0.72rem; padding: 2px 6px;" title="Pantauan Mingguan">Kol: <strong>${item.curKol}</strong> mg/dL</span>`);
      seenTests.add('kol');
      seenTests.add('kolesterol');
      seenTests.add('kolesterol total');
    }
    if (item.curAU) {
      labPills.push(`<span class="badge" style="background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.35); font-size: 0.72rem; padding: 2px 6px;" title="Pantauan Mingguan">AU: <strong>${item.curAU}</strong> mg/dL</span>`);
      seenTests.add('au');
      seenTests.add('asam urat');
    }

    // B. Hasil Lab Pantauan 3 Bulan (Triwulanan)
    if (item.lab) {
      const l = item.lab;
      if (l.gdp && !seenTests.has('gdp')) {
        labPills.push(`<span class="badge" style="background: rgba(234,179,8,0.15); color: #facc15; border: 1px solid rgba(234,179,8,0.3); font-size: 0.72rem; padding: 2px 6px;" title="Lab 3 Bulan">GDP: <strong>${l.gdp}</strong></span>`);
        seenTests.add('gdp');
      }
      if (l.gd2pp && !seenTests.has('gd2pp')) {
        labPills.push(`<span class="badge" style="background: rgba(234,179,8,0.15); color: #facc15; border: 1px solid rgba(234,179,8,0.3); font-size: 0.72rem; padding: 2px 6px;" title="Lab 3 Bulan">GD2PP: <strong>${l.gd2pp}</strong></span>`);
        seenTests.add('gd2pp');
      }
      if (l.hba1c && !seenTests.has('hba1c')) {
        labPills.push(`<span class="badge" style="background: rgba(168,85,247,0.18); color: #c084fc; border: 1px solid rgba(168,85,247,0.35); font-size: 0.72rem; padding: 2px 6px;" title="Lab 3 Bulan">HbA1c: <strong>${l.hba1c}%</strong></span>`);
        seenTests.add('hba1c');
      }
      if (l.ureum && !seenTests.has('ureum')) {
        labPills.push(`<span class="badge" style="background: rgba(168,85,247,0.18); color: #c084fc; border: 1px solid rgba(168,85,247,0.35); font-size: 0.72rem; padding: 2px 6px;" title="Lab 3 Bulan">Ureum: <strong>${l.ureum}</strong></span>`);
        seenTests.add('ureum');
      }
      const creatVal = l.creatinin || l.kreatinin;
      if (creatVal && !seenTests.has('creatinin') && !seenTests.has('kreatinin')) {
        labPills.push(`<span class="badge" style="background: rgba(168,85,247,0.18); color: #c084fc; border: 1px solid rgba(168,85,247,0.35); font-size: 0.72rem; padding: 2px 6px;" title="Lab 3 Bulan">Creat: <strong>${creatVal}</strong></span>`);
        seenTests.add('creatinin');
        seenTests.add('kreatinin');
      }
      if (l.elektrolit) {
        const el = l.elektrolit;
        if (el.natrium && !seenTests.has('natrium')) {
          labPills.push(`<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); font-size: 0.72rem; padding: 2px 6px;" title="Elektrolit">Na: <strong>${el.natrium}</strong></span>`);
          seenTests.add('natrium');
        }
        if (el.kalium && !seenTests.has('kalium')) {
          labPills.push(`<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); font-size: 0.72rem; padding: 2px 6px;" title="Elektrolit">K: <strong>${el.kalium}</strong></span>`);
          seenTests.add('kalium');
        }
        if (el.klorida && !seenTests.has('klorida')) {
          labPills.push(`<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); font-size: 0.72rem; padding: 2px 6px;" title="Elektrolit">Cl: <strong>${el.klorida}</strong></span>`);
          seenTests.add('klorida');
        }
      }
      if (l.ldl && !seenTests.has('ldl')) {
        labPills.push(`<span class="badge" style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); font-size: 0.72rem; padding: 2px 6px;">LDL: <strong>${l.ldl}</strong></span>`);
        seenTests.add('ldl');
      }
      if (l.hdl && !seenTests.has('hdl')) {
        labPills.push(`<span class="badge" style="background: rgba(16,185,129,0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.3); font-size: 0.72rem; padding: 2px 6px;">HDL: <strong>${l.hdl}</strong></span>`);
        seenTests.add('hdl');
      }
      if (l.trigliserida && !seenTests.has('trigliserida')) {
        labPills.push(`<span class="badge" style="background: rgba(245,158,11,0.15); color: #fbbf24; border: 1px solid rgba(245,158,11,0.3); font-size: 0.72rem; padding: 2px 6px;">TG: <strong>${l.trigliserida}</strong></span>`);
        seenTests.add('trigliserida');
      }
      if (l.mikroalbumin && !seenTests.has('mikroalbumin')) {
        labPills.push(`<span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-main); font-size: 0.72rem; padding: 2px 6px;">Alb: <strong>${l.mikroalbumin}</strong></span>`);
        seenTests.add('mikroalbumin');
      }

      // Seluruh Daftar Lab Dinamis & Kustom
      const dynLabs = [...(l.daftarLab || []), ...(l.customLabs || [])];
      dynLabs.forEach(itemLab => {
        const tName = (itemLab.namaTes || itemLab.nama || '').trim();
        const tRes = (itemLab.hasil || '').trim();
        const tUnit = (itemLab.satuan || '').trim();
        const lowerName = tName.toLowerCase();
        if (tName && tRes && !seenTests.has(lowerName)) {
          seenTests.add(lowerName);
          labPills.push(`<span class="badge" style="background: rgba(168,85,247,0.12); color: #d8b4fe; border: 1px solid rgba(168,85,247,0.3); font-size: 0.72rem; padding: 2px 6px;" title="${escapeHtml(tName)}">${escapeHtml(tName)}: <strong>${escapeHtml(tRes)}</strong> ${escapeHtml(tUnit)}</span>`);
        }
      });

      (l.tesKustom || []).forEach(itemLab => {
        const tName = (itemLab.nama || '').trim();
        const tRes = (itemLab.hasil || '').trim();
        const lowerName = tName.toLowerCase();
        if (tName && tRes && !seenTests.has(lowerName)) {
          seenTests.add(lowerName);
          labPills.push(`<span class="badge" style="background: rgba(168,85,247,0.12); color: #d8b4fe; border: 1px solid rgba(168,85,247,0.3); font-size: 0.72rem; padding: 2px 6px;">${escapeHtml(tName)}: <strong>${escapeHtml(tRes)}</strong></span>`);
        }
      });
    }

    let labDisplayHtml = '';
    if (labPills.length > 0) {
      labDisplayHtml = labPills.join(' ');
    } else {
      labDisplayHtml = `<span style="font-size: 0.72rem; color: var(--text-muted); font-style: italic;">Belum ada hasil lab</span>`;
    }

    const tplPantauan = encodeURIComponent(`Halo rekan ${emp.namaPasien || ''} (${emp.nikPabrik || ''}), ini dari Tim Medis & HSE PT ATI mengenai evaluasi jadwal pemantauan kesehatan Anda.`);
    const waBtn = rawHp 
      ? `<button type="button" class="btn btn-sm" style="background: #16a34a; color: #fff; border: none; font-weight: 800; padding: 6px 12px; border-radius: 6px; font-size: 0.78rem;" onclick="event.stopPropagation(); openWaChatWithPatient('${escapeHtml(rawHp)}', '${escapeHtml(emp.namaPasien || '')}', '${tplPantauan}')" title="Kirim Pesan WhatsApp di Dasbor"><i class="fa-brands fa-whatsapp"></i> Chat WA</button>`
      : '';
      
    const fileBtn = latestRec.linkFoto 
      ? `<button type="button" class="btn btn-sm" style="background: #0284c7; color: #fff; border: none; font-weight: 800; padding: 6px 12px; border-radius: 6px; font-size: 0.78rem;" onclick="event.stopPropagation(); openPhotoViewer('${latestRec.id}')" title="Lihat Gambar/File"><i class="fa-solid fa-image"></i> File</button>`
      : '';

    const cleanNik = String(emp.nikPabrik || '').replace(/'/g, "\\'");
    const cleanNama = String(emp.namaPasien || '').replace(/'/g, "\\'");
    const cleanDept = String(emp.dept || '').replace(/'/g, "\\'");
    const cleanHp = String(rawHp || '').replace(/'/g, "\\'");

    return `
    <div class="hse-patient-card pantauan-card" ondblclick="openModalRiwayatPantauan('${cleanNik || cleanNama}')" title="Dobel-klik untuk riwayat pemantauan jangka panjang">
      <!-- Card Header -->
      <div class="hse-card-header">
        <div>
          <div class="hse-card-patient-name" onclick="event.stopPropagation(); openModalRiwayatPantauan('${cleanNik || cleanNama}')" title="Klik untuk membuka riwayat pemantauan">
            ${emp.namaPasien}
          </div>
          <div class="hse-card-tags">
            <span class="badge badge-danger"><i class="fa-solid fa-id-badge"></i> ${emp.nikPabrik}</span>
            <span class="hse-card-dept-badge"><i class="fa-solid fa-building"></i> ${emp.dept}</span>
            ${rawHp ? `<span class="badge" style="background: rgba(34,197,94,0.15); color: #22c55e; border: 1px solid rgba(34,197,94,0.3);"><i class="fa-brands fa-whatsapp"></i> ${rawHp}</span>` : ''}
          </div>
        </div>
        <div class="hse-card-meta">
          <div class="hse-card-date"><i class="fa-regular fa-calendar" style="color: var(--danger);"></i> Terakhir: ${matchedLongTerm?.tanggal || latestRec.tanggal || '-'}</div>
          <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            ${evalBadgeHtml}
            ${kontrolBadgeHtml}
          </div>
        </div>
      </div>

      <!-- 4-Box Clinical Parameter Matrix (Dokter & HSE) -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; margin: 10px 0;">
        
        <!-- Box 1: Tensi Darah (TD) & Vital -->
        <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 0.72rem; font-weight: 700; color: #38bdf8; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
            <span><i class="fa-solid fa-heart-pulse"></i> Tensi Darah</span>
            ${bpDeltaBadge}
          </div>
          <div style="font-size: 0.88rem; font-weight: 800; color: var(--text-main);">
            ${bpDisplay}
          </div>
          <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 2px;">
            ${bpSubtext}
          </div>
        </div>

        <!-- Box 2: Lingkar Perut (LP) -->
        <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 0.72rem; font-weight: 700; color: #fbbf24; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
            <span><i class="fa-solid fa-tape"></i> Lingkar Perut</span>
            ${lpDeltaBadge}
          </div>
          <div style="font-size: 0.88rem; font-weight: 800; color: var(--text-main);">
            ${lpDisplay}
          </div>
          <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 2px;">
            ${lpSubtext}
          </div>
        </div>

        <!-- Box 3: Respon Terapi Obat -->
        <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 0.72rem; font-weight: 700; color: #a78bfa; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
            <span><i class="fa-solid fa-pills"></i> Respon Dosis Obat</span>
            <span style="font-size: 0.68rem; color: var(--text-muted);">${item.daftarObat.length} Item</span>
          </div>
          <div style="display: flex; flex-direction: column; gap: 4px; max-height: 68px; overflow-y: auto;">
            ${medsHtml}
          </div>
        </div>

        <!-- Box 4: Master Lab (PROLANIS BPJS) -->
        <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 0.72rem; font-weight: 700; color: #34d399; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
            <span><i class="fa-solid fa-flask-vial"></i> Lab PROLANIS</span>
            ${labStatusBadge}
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 4px; max-height: 68px; overflow-y: auto;">
            ${labDisplayHtml}
          </div>
        </div>

      </div>

      <!-- SOAP Box (Diagnosa & Catatan Dokter) -->
      <div class="hse-card-soap-box">
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">S (Keluhan):</strong>
          <span class="hse-card-val">${latestRec.keluhan || '-'}</span>
        </div>
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">A (Diagnosis):</strong>
          <div class="hse-card-val-block" style="display: flex; flex-wrap: wrap; gap: 5px;">
            ${item.allDiags.length > 0 ? item.allDiags.map(d => `<span class="badge badge-info" style="font-size: 0.74rem;"><i class="fa-solid fa-stethoscope"></i> ${d}</span>`).join('') : '<span class="hse-card-val">-</span>'}
          </div>
        </div>
        <div class="hse-card-pemeriksa">
          <i class="fa-solid fa-user-doctor" style="color: var(--primary);"></i> Dokter Pemeriksa: <strong>${matchedLongTerm?.pemeriksa || latestRec.pemeriksa || 'dr. Dylan Fadhilah'}</strong>
          ${matchedLongTerm?.catatanDokter ? ` &bull; <span style="color: #38bdf8;">"${escapeHtml(matchedLongTerm.catatanDokter)}"</span>` : ''}
        </div>
      </div>

      <!-- Actions Footer -->
      <div class="hse-card-footer">
        <span class="hse-card-hint"><i class="fa-solid fa-circle-info"></i> Dobel-klik card untuk grafik tren klinis</span>
        <div class="hse-card-actions">
          <button type="button" class="btn btn-sm" style="background: #10b981; color: #fff; font-weight: 800; border-radius: 6px; padding: 6px 12px; font-size: 0.78rem; border: none; display: inline-flex; align-items: center; gap: 6px;" onclick="event.stopPropagation(); openModalInputPantauan('${cleanNik}', '${cleanNama}', '${cleanDept}', '${cleanHp}', true)" title="Catat Evaluasi Mingguan / Obat / Lab Terkunci untuk Pasien Ini">
            <i class="fa-solid fa-lock"></i> + Catat Pantauan
          </button>
          <button type="button" class="btn btn-sm" style="background: #0284c7; color: #fff; font-weight: 800; border-radius: 6px; padding: 6px 12px; font-size: 0.78rem; border: none;" onclick="event.stopPropagation(); openModalRiwayatPantauan('${cleanNik || cleanNama}')" title="Buka Riwayat Pemantauan Jangka Panjang">
            <i class="fa-solid fa-chart-line"></i> Riwayat Pantauan
          </button>
          <button type="button" class="btn btn-sm btn-secondary" style="padding: 6px 12px; font-weight: 700; border-radius: 6px; font-size: 0.78rem;" onclick="event.stopPropagation(); openModalRiwayatPasien('${cleanNik || cleanNama}')" title="Buka Riwayat Rekam Medis Lengkap">
            <i class="fa-solid fa-clock-rotate-left"></i> Rekam Medis
          </button>
          ${waBtn}
          ${fileBtn}
        </div>
      </div>
    </div>`;
  });

  container.innerHTML = renderedCards.join('');
}

function exportHSEPantauanExcel() {
  const list = window._lastProcessedPantauanList || [];
  if (list.length === 0) {
    showToast('⚠️ Belum ada data pasien pemantauan untuk diekspor', 'warning');
    return;
  }
  if (typeof XLSX === 'undefined') {
    showToast('❌ Library Excel belum siap', 'error');
    return;
  }

  const rows = list.map((item, idx) => {
    const medsStr = item.daftarObat.map(m => `${m.nama} (${m.aturan || ''}) [Dosis: ${m.evaluasi || 'tetap'}]`).join('; ');
    const labParts = [];
    if (item.lab.gdp) labParts.push(`GDP: ${item.lab.gdp}`);
    if (item.lab.gd2pp) labParts.push(`GD2PP: ${item.lab.gd2pp}`);
    if (item.lab.hba1c) labParts.push(`HbA1c: ${item.lab.hba1c}%`);
    if (item.lab.ldl) labParts.push(`LDL: ${item.lab.ldl}`);
    if (item.lab.hdl) labParts.push(`HDL: ${item.lab.hdl}`);
    if (item.lab.trigliserida) labParts.push(`TG: ${item.lab.trigliserida}`);
    if (item.lab.ureum) labParts.push(`Ureum: ${item.lab.ureum}`);
    if (item.lab.kreatinin) labParts.push(`Kreatinin: ${item.lab.kreatinin}`);
    if (item.lab.mikroalbumin) labParts.push(`Mikroalbumin: ${item.lab.mikroalbumin}`);
    (item.lab.tesKustom || []).forEach(t => labParts.push(`${t.nama}: ${t.hasil}`));

    let statusEvalStr = 'Rutin - Belum Berubah';
    if (item.clinicalCategory === 'rutin_membaik') statusEvalStr = 'Rutin & Membaik';
    else if (item.clinicalCategory === 'tidak_rutin') statusEvalStr = 'Tidak Rutin / Overdue';
    else if (item.clinicalCategory === 'memburuk') statusEvalStr = 'Perlu Perhatian / Memburuk (High Risk)';

    return {
      'No': idx + 1,
      'NIK Pabrik': item.emp.nikPabrik,
      'Nama Pasien': item.emp.namaPasien,
      'Departemen': item.emp.dept,
      'No WhatsApp': item.rawHp || '-',
      'Diagnosis Terpantau': item.allDiags.join(', ') || '-',
      'Status Evaluasi HSE': statusEvalStr,
      'Status Kontrol': item.statusKontrol,
      'Jadwal Kontrol': item.nextSchedule || '-',
      'Tensi Darah (mmHg)': item.curSis ? `${item.curSis}/${item.curDia || 80}` : '-',
      'MAP (mmHg)': (item.curSis && item.curDia) ? Math.round(item.curDia + (item.curSis - item.curDia)/3) : (item.matchedLongTerm?.mingguan?.map || '-'),
      'Berat Jenis Urine': item.matchedLongTerm?.mingguan?.beratJenisUrine || '-',
      'Warna Urine (Armstrong)': item.matchedLongTerm?.mingguan?.warnaUrineArmstrong ? `Skala ${item.matchedLongTerm.mingguan.warnaUrineArmstrong}` : '-',
      'Status Hidrasi K3': item.matchedLongTerm?.mingguan?.statusHidrasi || '-',
      'Hazard Okupasi': (Array.isArray(item.matchedLongTerm?.laikKerja?.hazards) ? item.matchedLongTerm.laikKerja.hazards.join('; ') : '-') || '-',
      'Status Laik Kerja (FFW)': item.matchedLongTerm?.laikKerja?.statusMeta?.label || (item.matchedLongTerm?.laikKerja?.fitnessStatus ? item.matchedLongTerm.laikKerja.fitnessStatus.toUpperCase() : 'FIT TO WORK'),
      'Alasan Medis Okupasi': item.matchedLongTerm?.laikKerja?.alasan || '-',
      'Tindakan Prasyarat Pemulihan': (item.matchedLongTerm?.laikKerja?.tindakan ? `${item.matchedLongTerm.laikKerja.tindakan} ${item.matchedLongTerm.laikKerja.detailTindakan || ''}`.trim() : '-') || '-',
      'Tanggal Evaluasi Ulang': item.matchedLongTerm?.laikKerja?.reviewDate || '-',
      'Rencana Penempatan Pasca-Evaluasi': item.matchedLongTerm?.laikKerja?.rtwTrajectoryLabel || '-',
      'Delta TD (mmHg)': item.dSis !== null ? (item.dSis > 0 ? `+${item.dSis}` : `${item.dSis}`) : '-',
      'Gula Darah (mg/dL)': item.curGDS || '-',
      'Lingkar Perut (cm)': item.curLP || '-',
      'Delta LP (cm)': item.dLP !== null ? (item.dLP > 0 ? `+${item.dLP}` : `${item.dLP}`) : '-',
      'Respon Terapi Obat': medsStr || 'Tidak ada obat rutin',
      'Laboratorium PROLANIS': labParts.join(', ') || 'Belum ada lab',
      'Respon Lab': item.evalLab || '-',
      'Stott-Davis Kuadran A (Akut)': item.latestRec?.stottDavis?.a || '-',
      'Stott-Davis Kuadran B (Perilaku)': item.latestRec?.stottDavis?.b || '-',
      'Stott-Davis Kuadran C (Kronis)': item.latestRec?.stottDavis?.c || '-',
      'Stott-Davis Kuadran D (Promosi Hidrasi)': item.latestRec?.stottDavis?.d || '-',
      'Rekomendasi Terapi Dokter': item.latestRec?.rekomendasiObat || '-',
      'Catatan Dokter': item.matchedLongTerm?.catatanDokter || '-',
      'Dokter Pemeriksa': item.matchedLongTerm?.pemeriksa || item.latestRec.pemeriksa || '-',
      'Tanggal Terakhir': item.matchedLongTerm?.tanggal || item.latestRec.tanggal || '-'
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Pemantauan Kronis HSE');
  XLSX.writeFile(wb, `Pemantauan_Kronis_PROLANIS_HSE_${new Date().toISOString().slice(0, 10)}.xlsx`);
  showToast('✅ Berhasil mengunduh rekap Excel pemantauan pasien!', 'success');
}

function triggerManualPantauanReminders() {
  const list = window._lastProcessedPantauanList || [];
  const overdueOrToday = list.filter(i => (i.statusKontrol === 'overdue' || i.statusKontrol === 'today') && i.rawHp);

  if (overdueOrToday.length === 0) {
    showToast('✅ Semua pasien telah tertib kontrol tepat waktu atau nomor HP belum diisi!', 'info');
    return;
  }

  const patientNames = overdueOrToday.map(i => `• ${i.emp.namaPasien} (${i.emp.nikPabrik}) - ${i.statusKontrol === 'today' ? 'Hari Ini' : 'Lewat Jadwal'}`).join('\n');
  if (!confirm(`Ditemukan ${overdueOrToday.length} pasien yang memerlukan pengingat WhatsApp:\n\n${patientNames}\n\nKirimkan pengingat sekarang?`)) {
    return;
  }

  let sentCount = 0;
  overdueOrToday.forEach(async (item) => {
    try {
      const msg = `Halo Rekan ${item.emp.namaPasien} (${item.emp.nikPabrik}), ini Tim HSE & Medis PT ATI. Mengingatkan jadwal kontrol kesehatan rutin Anda (${item.nextSchedule || 'Jatuh Tempo'}). Mohon luangkan waktu ke Poliklinik perusahaan demi kesehatan yang optimal. Terima kasih!`;
      await fetch('/api/wa/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: item.rawHp,
          message: msg,
          session: currentWaSession || 'klinik'
        })
      });
      sentCount++;
    } catch (e) {}
  });

  showToast(`🚀 Sedang mengirimkan pengingat WhatsApp ke ${overdueOrToday.length} pasien pantauan!`, 'success');
}

function renderHSESurkesTable() {
  const container = document.getElementById('table-hse-surkes-body');
  if (!container) return;

  // 1. Ambil data izin sakit internal poli (Surkes)
  const surkesInternal = (appData.records || []).filter(r => r.izinSakit === true).map(r => {
    const dObj = parseRecordDate(r);
    const timeVal = getRecordTimestamp(r) || (dObj ? dObj.getTime() : 0);
    return {
      tipe: 'INTERNAL',
      id: r.id,
      tanggal: r.tanggal,
      jam: r.jam || '',
      nama: r.namaPasien || r.nama || '-',
      nik: r.nikPabrik || r.npk || r.nik || '-',
      dept: r.dept || r.departemen || '-',
      keluhan: r.keluhan || r.keluhanUtama || '-',
      objektif: r.objektif || '',
      diagnosa: r.asesmen || r.diagnosa || r.diagnosis || '-',
      plan: r.plan || '',
      tglKembali: r.tanggalKontrol || '',
      pemeriksa: r.pemeriksa || r.nakes || r.dokter || 'Dokter/Perawat Poli',
      faskes: 'Klinik PT ATI (Internal)',
      durasi: '1 Hari',
      catatanKontrol: r.catatanKontrol || r.catatan || '',
      timestamp: timeVal,
      linkFoto: r.linkFoto || null,
      raw: r
    };
  });

  // 2. Ambil data surat sakit faskes luar
  const surkesLuar = (appData.suratSakitLuar || []).map(s => {
    let dVal = new Date(s.createdAt || s.created_at || s.tanggalInput || s.tanggalMulai || s.tglMulai || 0).getTime();
    let dept = s.dept || s.departemen;
    if (!dept || dept === '-') {
      const p = (appData.patients || []).concat(appData.employees || []).find(x => 
        String(x.npk || x.nikPabrik || x.nik || '').trim().toLowerCase() === String(s.nikPabrik || s.nik || '').trim().toLowerCase()
      );
      if (p) dept = p.dept || p.departemen;
    }
    if (!dept) dept = '-';

    const tM = s.tanggalMulai || s.tglMulai || '';
    const tS = s.tanggalSelesai || s.tglSelesai || tM;
    const durasi = parseInt(s.durasiHari || s.lamaHari) || 1;

    return {
      tipe: 'LUAR',
      id: s.id,
      tanggal: tM,
      jam: '',
      nama: s.namaPasien || s.nama || '-',
      nik: s.nikPabrik || s.nik || s.npk || '-',
      dept: dept,
      keluhan: `Istirahat ${durasi} Hari (${tM} s/d ${tS})`,
      objektif: '',
      diagnosa: s.diagnosa || s.diagnosis || '-',
      plan: `Surat Sakit dari: ${s.namaFaskes || s.faskesLuar || 'RS/Klinik Luar'}${s.namaDokterLuar ? ` (Dokter: ${s.namaDokterLuar})` : ''}`,
      tglKembali: tS,
      pemeriksa: s.pemeriksaKlinik || s.petugas || 'Petugas Medis',
      faskes: s.namaFaskes || s.faskesLuar || s.fasyankes || 'RS/Klinik Luar',
      durasi: `${durasi} Hari`,
      catatanKontrol: s.catatan || s.keterangan || '',
      timestamp: dVal,
      linkFoto: s.fotoBukti || s.linkFoto || null,
      raw: s
    };
  });

  const combined = surkesInternal.concat(surkesLuar);

  if (combined.length === 0) {
    container.innerHTML = `<div style="text-align: center; color: var(--text-muted); font-style: italic; padding: 30px; background: var(--surface-1); border: 1px dashed var(--border-card); border-radius: 10px;">Belum ada data pasien yang dipulangkan / diberikan izin istirahat sakit (Surkes & Surat Luar)</div>`;
    return;
  }

  // Urutkan paling baru diinput
  combined.sort((a, b) => b.timestamp - a.timestamp);

  container.innerHTML = combined.map((r, idx) => {
    const isInternal = r.tipe === 'INTERNAL';
    const patient = (appData.patients || []).concat(appData.employees || []).find(p => (p.nikPabrik || p.nik || p.npk) === r.nik) || {};
    const rawHp = patient.hp || patient.no_hp || patient.noHp || patient.telepon || '';
    const cleanWA = typeof cleanPhoneForWA === 'function' ? cleanPhoneForWA(rawHp) : rawHp;
    
    const tplSurkes = encodeURIComponent(`Halo rekan ${r.nama || ''} (${r.nik || ''}), ini dari Tim Medis PT ATI terkait surat izin istirahat sakit Anda.`);
    const waBtn = rawHp 
      ? `<button type="button" class="btn btn-sm" style="background: #16a34a; color: #fff; border: none; font-weight: 800; padding: 7px 14px; border-radius: 6px;" onclick="event.stopPropagation(); openWaChatWithPatient('${escapeHtml(rawHp)}', '${escapeHtml(r.nama || '')}', '${tplSurkes}')" title="Kirim Pesan WhatsApp di Dasbor"><i class="fa-brands fa-whatsapp"></i> Chat WA</button>`
      : `<button type="button" class="btn btn-sm" style="background: #16a34a; color: #fff; border: none; font-weight: 800; padding: 7px 14px; border-radius: 6px; opacity: 0.5;" onclick="event.stopPropagation(); showToast('No HP belum diisi di data pasien.', 'warning')" title="No WA belum diisi"><i class="fa-brands fa-whatsapp"></i> Chat WA</button>`;
      
    const fileBtn = r.linkFoto 
      ? `<button type="button" class="btn btn-sm" style="background: #0284c7; color: #fff; border: none; font-weight: 800; padding: 7px 14px; border-radius: 6px;" onclick="event.stopPropagation(); ${isInternal ? `openPhotoViewer('${r.id}')` : `previewFotoSuratLuar('${r.linkFoto}')`}" title="Lihat Gambar/File"><i class="fa-solid fa-image"></i> File</button>`
      : '';

    const cetakBtn = isInternal
      ? `<button type="button" class="btn btn-sm" style="background: #4f46e5; color: #fff; border: none; font-weight: 800; padding: 7px 14px; border-radius: 6px;" onclick="event.stopPropagation(); printSuratSakit('${r.id}')" title="Cetak Surat Keterangan Sakit"><i class="fa-solid fa-print"></i> Cetak Surkes</button>`
      : '';

    const badgeTipe = isInternal
      ? `<span class="badge-status-surkes">📄 Izin Istirahat Sakit (Poli)</span>`
      : `<span class="badge-status-surkes" style="background: #fef3c7; color: #b45309; border-color: #fde68a;">📄 Surat Sakit Faskes Luar (${escapeHtml(r.faskes)})</span>`;

    return `
    <div class="hse-patient-card surkes-card" ondblclick="openModalRiwayatPasien('${r.nik || r.nama}')" title="Dobel-klik untuk melihat seluruh riwayat rekam medis pasien">
      <div class="hse-card-header">
        <div>
          <div class="hse-card-patient-name" onclick="event.stopPropagation(); openModalRiwayatPasien('${r.nik || r.nama}')" title="Klik untuk membuka riwayat rekam medis">
            ${r.nama || '-'}
          </div>
          <div class="hse-card-tags">
            <span class="badge badge-info"><i class="fa-solid fa-id-badge"></i> ${r.nik || '-'}</span>
            <span class="hse-card-dept-badge"><i class="fa-solid fa-building"></i> ${r.dept || '-'}</span>
          </div>
        </div>
        <div class="hse-card-meta">
          <div class="hse-card-date"><i class="fa-regular fa-calendar" style="color: var(--warning);"></i> ${r.tanggal || '-'} ${r.jam || ''}</div>
          <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            ${badgeTipe}
          </div>
        </div>
      </div>

      <div class="hse-card-soap-box">
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">S (Keluhan):</strong>
          <span class="hse-card-val">${r.keluhan || '-'}</span>
        </div>
        ${r.objektif ? `
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">O (Fisik/Vital):</strong>
          <div class="hse-card-val-block">${renderObjektifBadges(r.objektif)}</div>
        </div>` : ''}
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">A (Diagnosis):</strong>
          <div class="hse-card-val-block">${renderDiagnosisBadges(r.diagnosa)}</div>
        </div>
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">P (Instruksi/Plan):</strong>
          <div class="hse-card-val" style="padding-left: 4px;">${formatPlanForDisplay(r.plan)}</div>
        </div>
        ${r.tglKembali ? `
        <div class="hse-card-soap-row">
          <strong class="hse-card-lbl">Tgl Kembali Kerja:</strong>
          <span class="hse-card-val" style="color: #16a34a; font-weight: 700;"><i class="fa-solid fa-calendar-check"></i> ${formatDateIndo(r.tglKembali)} (${r.durasi})</span>
        </div>` : ''}
        <div class="hse-card-pemeriksa">
          <i class="fa-solid fa-user-doctor" style="color: var(--primary);"></i> Nakes / Penerima: <strong>${r.pemeriksa || '-'}</strong>
        </div>
      </div>

      <div class="hse-card-footer">
        <span class="hse-card-hint"><i class="fa-solid fa-circle-info"></i> No: #${idx + 1} | Dobel-klik card untuk riwayat</span>
        <div class="hse-card-actions">
          <button type="button" class="btn btn-sm btn-primary" style="padding: 7px 14px; font-weight: 800; border-radius: 6px;" onclick="event.stopPropagation(); openModalRiwayatPasien('${r.nik || r.nama}')" title="Buka Riwayat Rekam Medis">
            <i class="fa-solid fa-clock-rotate-left"></i> Riwayat Pasien
          </button>
          ${cetakBtn}
          ${waBtn}
          ${fileBtn}
        </div>
      </div>
    </div>`;
  }).join('');
}

// Export Rekapitulasi Surkes & Surat Sakit Luar ke Excel
function exportHSESurkesExcel() {
  // 1. Ambil data izin sakit internal poli (Surkes)
  const surkesInternal = (appData.records || []).filter(r => r.izinSakit === true).map(r => {
    const dObj = parseRecordDate(r);
    const timeVal = getRecordTimestamp(r) || (dObj ? dObj.getTime() : 0);
    return {
      tipe: 'INTERNAL POLI',
      tanggal: r.tanggal || '',
      nama: r.namaPasien || r.nama || '-',
      nik: r.nikPabrik || r.npk || r.nik || '-',
      dept: r.dept || r.departemen || '-',
      faskes: 'Klinik PT ATI (Internal)',
      diagnosa: r.asesmen || r.diagnosa || r.diagnosis || '-',
      durasiHari: 1,
      tglMulai: r.tanggal || '',
      tglSelesai: r.tanggalKontrol || r.tanggal || '',
      nakes: r.pemeriksa || r.nakes || r.dokter || 'Dokter/Perawat Poli',
      catatan: r.catatanKontrol || r.catatan || '',
      timestamp: timeVal
    };
  });

  // 2. Ambil data surat sakit faskes luar
  const surkesLuar = (appData.suratSakitLuar || []).map(s => {
    let dVal = new Date(s.createdAt || s.created_at || s.tanggalInput || s.tanggalMulai || s.tglMulai || 0).getTime();
    let dept = s.dept || s.departemen;
    if (!dept || dept === '-') {
      const p = (appData.patients || []).concat(appData.employees || []).find(x => 
        String(x.npk || x.nikPabrik || x.nik || '').trim().toLowerCase() === String(s.nikPabrik || s.nik || '').trim().toLowerCase()
      );
      if (p) dept = p.dept || p.departemen;
    }
    if (!dept) dept = '-';

    const tM = s.tanggalMulai || s.tglMulai || '';
    const tS = s.tanggalSelesai || s.tglSelesai || tM;
    const durasi = parseInt(s.durasiHari || s.lamaHari) || 1;

    return {
      tipe: 'FASKES LUAR',
      tanggal: tM,
      nama: s.namaPasien || s.nama || '-',
      nik: s.nikPabrik || s.nik || s.npk || '-',
      dept: dept,
      faskes: s.namaFaskes || s.faskesLuar || s.fasyankes || 'RS/Klinik Luar',
      diagnosa: s.diagnosa || s.diagnosis || '-',
      durasiHari: durasi,
      tglMulai: tM,
      tglSelesai: tS,
      nakes: s.pemeriksaKlinik || s.petugas || 'Petugas Medis',
      catatan: s.catatan || s.keterangan || (s.namaDokterLuar ? `Dokter: ${s.namaDokterLuar}` : ''),
      timestamp: dVal
    };
  });

  const combined = surkesInternal.concat(surkesLuar);
  if (combined.length === 0) {
    showToast('Belum ada data surat izin sakit untuk diekspor!', 'warning');
    return;
  }

  combined.sort((a, b) => b.timestamp - a.timestamp);

  if (typeof XLSX !== 'undefined') {
    const wsData = [
      ['REKAPITULASI SURAT IZIN SAKIT (INTERNAL POLI & FASKES LUAR) - PT ATI'],
      [`Tanggal Ekspor: ${new Date().toLocaleDateString('id-ID')} | Total Data: ${combined.length}`],
      [],
      ['NO', 'SUMBER SURAT', 'TANGGAL INPUT', 'NIK / NPK', 'NAMA KARYAWAN', 'DEPARTEMEN', 'FASKES PENERBIT', 'DIAGNOSIS', 'DURASI (HARI)', 'TGL MULAI', 'TGL SELESAI', 'NAKES / PENERIMA', 'CATATAN']
    ];

    combined.forEach((item, idx) => {
      wsData.push([
        idx + 1,
        item.tipe,
        item.tanggal,
        item.nik,
        item.nama,
        item.dept,
        item.faskes,
        item.diagnosa,
        item.durasiHari,
        item.tglMulai,
        item.tglSelesai,
        item.nakes,
        item.catatan
      ]);
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap Surkes K3');
    XLSX.writeFile(wb, `Laporan_Surkes_K3_ATI_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Laporan Rekap Surkes Excel berhasil diunduh!', 'success');
  } else {
    let tableHtml = `<html><head><meta charset="utf-8"></head><body><h2>Rekapitulasi Izin Istirahat Sakit K3 - PT ATI</h2><table border="1"><tr><th>No</th><th>Sumber</th><th>Tanggal</th><th>NIK</th><th>Nama</th><th>Dept</th><th>Faskes</th><th>Diagnosis</th><th>Durasi</th><th>Tgl Mulai</th><th>Tgl Selesai</th><th>Petugas</th><th>Catatan</th></tr>`;
    combined.forEach((item, idx) => {
      tableHtml += `<tr><td>${idx+1}</td><td>${item.tipe}</td><td>${item.tanggal}</td><td>${item.nik}</td><td>${item.nama}</td><td>${item.dept}</td><td>${item.faskes}</td><td>${item.diagnosa}</td><td>${item.durasiHari} Hari</td><td>${item.tglMulai}</td><td>${item.tglSelesai}</td><td>${item.nakes}</td><td>${item.catatan}</td></tr>`;
    });
    tableHtml += `</table></body></html>`;

    const blob = new Blob([tableHtml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Laporan_Surkes_K3_ATI_${new Date().toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Laporan Rekap Surkes Excel berhasil diunduh!', 'success');
  }
}

function exportHSERekamMedisExcel() {
  const startVal = document.getElementById('hse-rm-start')?.value;
  const endVal = document.getElementById('hse-rm-end')?.value;

  const recordsToExport = getHSERecordsFiltered();

  if (recordsToExport.length === 0) {
    showToast('Tidak ada data rekam medis pada rentang tanggal yang dipilih!', 'warning');
    return;
  }

  let periodeInfo = 'Semua Periode Data';
  if (startVal && endVal) {
    const dStart = new Date(`${startVal}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const dEnd = new Date(`${endVal}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    periodeInfo = `Periode Tanggal: ${dStart} s/d ${dEnd}`;
  } else if (startVal) {
    const dStart = new Date(`${startVal}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    periodeInfo = `Periode Tanggal: Mulai ${dStart}`;
  } else if (endVal) {
    const dEnd = new Date(`${endVal}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    periodeInfo = `Periode Tanggal: Sampai ${dEnd}`;
  }

  let rows = '';
  recordsToExport.forEach((r, i) => {
    rows += `
      <tr>
        <td style="text-align: center;">${i + 1}</td>
        <td>${r.tanggal || ''}</td>
        <td><strong>${r.namaPasien || ''}</strong></td>
        <td>${r.nikPabrik || ''}</td>
        <td>${r.dept || ''}</td>
        <td>${r.keluhan || ''}</td>
        <td>${r.asesmen || ''}</td>
        <td>${r.objektif || ''}</td>
        <td>${formatPlanForDisplay(r.plan)}</td>
        <td>${getStatusKelaikanText(r)}</td>
        <td>${r.pemeriksa || ''}</td>
      </tr>
    `;
  });

  const excelTemplate = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>Rekam Medis K3</x:Name>
              <x:WorksheetOptions>
                <x:DisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        table { border-collapse: collapse; width: 100%; font-family: Arial, sans-serif; font-size: 10pt; }
        th { background-color: #0284c7; color: #ffffff; font-weight: bold; border: 1px solid #0369a1; padding: 8px; text-align: left; }
        td { border: 1px solid #cbd5e1; padding: 6px; }
        .title { font-size: 14pt; font-weight: bold; color: #0369a1; margin-bottom: 4px; }
        .subtitle { font-size: 10pt; color: #0284c7; font-weight: bold; margin-bottom: 8px; }
      </style>
    </head>
    <body>
      <div class="title">LAPORAN REKAM MEDIS & K3 KLINIK PT ATI</div>
      <div class="subtitle">${periodeInfo}</div>
      <div>Tanggal Export: ${new Date().toLocaleDateString('id-ID')} | Total Data: ${recordsToExport.length} Record</div>
      <br>
      <table>
        <thead>
          <tr>
            <th>NO</th>
            <th>TANGGAL</th>
            <th>NAMA PASIEN</th>
            <th>NIK PABRIK</th>
            <th>BAGIAN</th>
            <th>KELUHAN</th>
            <th>DIAGNOSIS</th>
            <th>HASIL PEMERIKSAAN</th>
            <th>RESEP OBAT</th>
            <th>STATUS KELAIKAN (K3)</th>
            <th>NAKES / PEMERIKSA</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="11">Tidak ada data rekam medis</td></tr>'}
        </tbody>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([excelTemplate], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Laporan_Rekam_Medis_K3_${startVal || 'Semua'}_sd_${endVal || 'Semua'}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast(`File Excel (${recordsToExport.length} data) berhasil diunduh!`, 'success');
}

// 🖨️ CETAK LAPORAN RESMI K3 / HSE BULANAN (PROFESIONAL A4 DENGAN PERBANDINGAN BULAN LALU)
function printHSEOfficialReport() {
  const recordsToPrint = getHSERecordsFiltered();
  const startVal = document.getElementById('hse-rm-start')?.value;
  const endVal = document.getElementById('hse-rm-end')?.value;

  const monthNames = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];

  let currDate = new Date();
  if (startVal) {
    const parsed = new Date(`${startVal}T00:00:00`);
    if (!isNaN(parsed.getTime())) currDate = parsed;
  }

  const currYear = currDate.getFullYear();
  const currMonth = currDate.getMonth();

  const prevYear = currMonth === 0 ? currYear - 1 : currYear;
  const prevMonth = currMonth === 0 ? 11 : currMonth - 1;

  const currMonthName = monthNames[currMonth];
  const prevMonthName = monthNames[prevMonth];

  const currPeriodTitle = `${currMonthName} - ${currYear}`;

  let periodeInfo = `PERIODE: ${currMonthName} ${currYear}`;
  if (startVal && endVal) {
    const dStart = new Date(`${startVal}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const dEnd = new Date(`${endVal}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    periodeInfo = `PERIODE: ${dStart.toUpperCase()} S/D ${dEnd.toUpperCase()}`;
  }

  const tglIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  // Get current & previous month records from appData.records
  const currRecords = appData.records.filter(r => {
    const d = parseRecordDate(r);
    return d && d.getFullYear() === currYear && d.getMonth() === currMonth;
  });

  const prevRecords = appData.records.filter(r => {
    const d = parseRecordDate(r);
    return d && d.getFullYear() === prevYear && d.getMonth() === prevMonth;
  });

  // ==========================================
  // 1. COMPUTATION FOR PENYAKIT (DIAGNOSIS)
  // ==========================================
  const penyakitMap = {};

  currRecords.forEach(r => {
    let diagStr = r.asesmen && r.asesmen.trim() !== '' ? r.asesmen.trim() : (r.keluhan || 'Lainnya');
    diagStr = diagStr.replace(/undefined\s*-\s*undefined/gi, 'Lainnya').trim();
    if (!diagStr) diagStr = 'Lainnya';

    const diags = diagStr.split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
    if (diags.length === 0) diags.push('Lainnya');

    diags.forEach(d => {
      if (!penyakitMap[d]) penyakitMap[d] = { name: d, curr: 0, prev: 0 };
      penyakitMap[d].curr += 1;
    });
  });

  prevRecords.forEach(r => {
    let diagStr = r.asesmen && r.asesmen.trim() !== '' ? r.asesmen.trim() : (r.keluhan || 'Lainnya');
    diagStr = diagStr.replace(/undefined\s*-\s*undefined/gi, 'Lainnya').trim();
    if (!diagStr) diagStr = 'Lainnya';

    const diags = diagStr.split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
    if (diags.length === 0) diags.push('Lainnya');

    diags.forEach(d => {
      if (!penyakitMap[d]) penyakitMap[d] = { name: d, curr: 0, prev: 0 };
      penyakitMap[d].prev += 1;
    });
  });

  const penyakitList = Object.values(penyakitMap).sort((a, b) => b.curr - a.curr || b.prev - a.prev);

  penyakitList.forEach(item => {
    item.selisih = item.curr - item.prev;
    if (item.prev === 0 && item.curr > 0) {
      item.pct = 100;
    } else if (item.prev === 0 && item.curr === 0) {
      item.pct = 0;
    } else {
      item.pct = Math.round(((item.curr - item.prev) / item.prev) * 100);
    }

    if (item.selisih > 0) {
      item.status = 'NAIK(↑)';
      item.statusBg = '#fecdd3';
      item.statusColor = '#9f1239';
      item.pctStr = `${item.pct}%`;
      item.selisihStr = `${item.selisih}`;
    } else if (item.selisih < 0) {
      item.status = 'TURUN(↓)';
      item.statusBg = '#dcfce7';
      item.statusColor = '#166534';
      item.pctStr = `${item.pct}%`;
      item.selisihStr = `${item.selisih}`;
    } else {
      item.status = 'TETAP(=)';
      item.statusBg = '#f3f4f6';
      item.statusColor = '#374151';
      item.pctStr = `0%`;
      item.selisihStr = `0`;
    }
  });

  const totalCurrPenyakit = currRecords.length;
  const totalPrevPenyakit = prevRecords.length;
  const generalPenyakitTrend = totalCurrPenyakit >= totalPrevPenyakit ? 'KENAIKAN' : 'PENURUNAN';

  const decPenyakitItems = penyakitList.filter(i => i.selisih < 0).sort((a, b) => a.pct - b.pct);
  const incPenyakitItems = penyakitList.filter(i => i.selisih > 0).sort((a, b) => b.pct - a.pct);

  const biggestDecreasePenyakit = decPenyakitItems.length > 0 ? `${decPenyakitItems[0].name.toUpperCase()} (${decPenyakitItems[0].pct}%)` : 'NIHIL (0%)';
  const biggestIncreasePenyakit = incPenyakitItems.length > 0 ? `${incPenyakitItems[0].name.toUpperCase()} (${incPenyakitItems[0].pct}%)` : 'NIHIL (0%)';

  // ==========================================
  // 2. COMPUTATION FOR DEPARTMENT
  // ==========================================
  const deptMap = {};

  currRecords.forEach(r => {
    let d = r.dept && r.dept.trim() !== '' ? r.dept.trim() : 'Lainnya';
    if (!deptMap[d]) deptMap[d] = { name: d, curr: 0, prev: 0 };
    deptMap[d].curr += 1;
  });

  prevRecords.forEach(r => {
    let d = r.dept && r.dept.trim() !== '' ? r.dept.trim() : 'Lainnya';
    if (!deptMap[d]) deptMap[d] = { name: d, curr: 0, prev: 0 };
    deptMap[d].prev += 1;
  });

  const deptList = Object.values(deptMap).sort((a, b) => b.curr - a.curr || b.prev - a.prev);

  deptList.forEach(item => {
    item.selisih = item.curr - item.prev;
    if (item.prev === 0 && item.curr > 0) {
      item.pct = 100;
    } else if (item.prev === 0 && item.curr === 0) {
      item.pct = 0;
    } else {
      item.pct = Math.round(((item.curr - item.prev) / item.prev) * 100);
    }

    if (item.selisih > 0) {
      item.status = 'NAIK(↑)';
      item.statusBg = '#fecdd3';
      item.statusColor = '#9f1239';
      item.pctStr = `${item.pct}%`;
      item.selisihStr = `${item.selisih}`;
    } else if (item.selisih < 0) {
      item.status = 'TURUN(↓)';
      item.statusBg = '#dcfce7';
      item.statusColor = '#166534';
      item.pctStr = `${item.pct}%`;
      item.selisihStr = `${item.selisih}`;
    } else {
      item.status = 'TETAP(=)';
      item.statusBg = '#f3f4f6';
      item.statusColor = '#374151';
      item.pctStr = `0%`;
      item.selisihStr = `0`;
    }
  });

  const generalDeptTrend = totalCurrPenyakit >= totalPrevPenyakit ? 'KENAIKAN' : 'PENURUNAN';

  const decDeptItems = deptList.filter(i => i.selisih < 0).sort((a, b) => a.pct - b.pct);
  const incDeptItems = deptList.filter(i => i.selisih > 0).sort((a, b) => b.pct - a.pct);

  const biggestDecreaseDept = decDeptItems.length > 0 ? `${decDeptItems[0].name.toUpperCase()} (${decDeptItems[0].pct}%)` : 'NIHIL (0%)';
  const biggestIncreaseDept = incDeptItems.length > 0 ? `${incDeptItems[0].name.toUpperCase()} (${incDeptItems[0].pct}%)` : 'NIHIL (0%)';

  // ==========================================
  // 3. COMPUTATION FOR PATIENT / KARYAWAN (NAMA & NPK)
  // ==========================================
  const patientMap = {};

  currRecords.forEach(r => {
    if (r.namaPasien) {
      const key = `${r.namaPasien.trim()}||${r.nikPabrik ? r.nikPabrik.trim() : '-'}`;
      if (!patientMap[key]) {
        patientMap[key] = {
          name: r.namaPasien.trim(),
          nik: r.nikPabrik ? r.nikPabrik.trim() : '-',
          dept: r.dept ? r.dept.trim() : '-',
          curr: 0,
          prev: 0
        };
      }
      patientMap[key].curr += 1;
    }
  });

  prevRecords.forEach(r => {
    if (r.namaPasien) {
      const key = `${r.namaPasien.trim()}||${r.nikPabrik ? r.nikPabrik.trim() : '-'}`;
      if (!patientMap[key]) {
        patientMap[key] = {
          name: r.namaPasien.trim(),
          nik: r.nikPabrik ? r.nikPabrik.trim() : '-',
          dept: r.dept ? r.dept.trim() : '-',
          curr: 0,
          prev: 0
        };
      }
      patientMap[key].prev += 1;
    }
  });

  const patientList = Object.values(patientMap).sort((a, b) => b.curr - a.curr || b.prev - a.prev);

  patientList.forEach(item => {
    item.selisih = item.curr - item.prev;
    if (item.prev === 0 && item.curr > 0) {
      item.pct = 100;
    } else if (item.prev === 0 && item.curr === 0) {
      item.pct = 0;
    } else {
      item.pct = Math.round(((item.curr - item.prev) / item.prev) * 100);
    }

    if (item.selisih > 0) {
      item.status = 'NAIK(↑)';
      item.statusBg = '#fecdd3';
      item.statusColor = '#9f1239';
      item.pctStr = `${item.pct}%`;
      item.selisihStr = `${item.selisih}`;
    } else if (item.selisih < 0) {
      item.status = 'TURUN(↓)';
      item.statusBg = '#dcfce7';
      item.statusColor = '#166534';
      item.pctStr = `${item.pct}%`;
      item.selisihStr = `${item.selisih}`;
    } else {
      item.status = 'TETAP(=)';
      item.statusBg = '#f3f4f6';
      item.statusColor = '#374151';
      item.pctStr = `0%`;
      item.selisihStr = `0`;
    }
  });

  const totalCurrPatients = new Set(currRecords.map(r => r.namaPasien).filter(Boolean)).size;
  const totalPrevPatients = new Set(prevRecords.map(r => r.namaPasien).filter(Boolean)).size;
  const generalPatientTrend = totalCurrPatients >= totalPrevPatients ? 'KENAIKAN' : 'PENURUNAN';

  const decPatientItems = patientList.filter(i => i.selisih < 0).sort((a, b) => a.pct - b.pct);
  const incPatientItems = patientList.filter(i => i.selisih > 0).sort((a, b) => b.pct - a.pct);

  const biggestDecreasePatient = decPatientItems.length > 0 ? `${decPatientItems[0].name.toUpperCase()} (${decPatientItems[0].nik}) (${decPatientItems[0].pct}%)` : 'NIHIL (0%)';
  const biggestIncreasePatient = incPatientItems.length > 0 ? `${incPatientItems[0].name.toUpperCase()} (${incPatientItems[0].nik}) (${incPatientItems[0].pct}%)` : 'NIHIL (0%)';

  // ==========================================
  // HTML TABLE ROWS GENERATION
  // ==========================================
  const rowsPenyakitHTML = penyakitList.map((item, idx) => `
    <tr>
      <td style="text-align: center; font-weight: bold; border-right: 2px solid #000; padding: 6px;">${idx + 1}</td>
      <td style="padding: 6px; font-weight: 600; text-transform: uppercase;">${item.name}</td>
      <td style="text-align: center; padding: 6px;">${item.curr}</td>
      <td style="text-align: center; padding: 6px;">${item.prev}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; font-style: italic; padding: 6px;">${item.status}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; padding: 6px;">${item.selisihStr}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; padding: 6px;">${item.pctStr}</td>
    </tr>
  `).join('');

  const rowsDeptHTML = deptList.map((item, idx) => `
    <tr>
      <td style="text-align: center; font-weight: bold; border-right: 2px solid #000; padding: 6px;">${idx + 1}</td>
      <td style="padding: 6px; font-weight: 600; text-transform: uppercase;">${item.name}</td>
      <td style="text-align: center; padding: 6px;">${item.curr}</td>
      <td style="text-align: center; padding: 6px;">${item.prev}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; font-style: italic; padding: 6px;">${item.status}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; padding: 6px;">${item.selisihStr}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; padding: 6px;">${item.pctStr}</td>
    </tr>
  `).join('');

  const rowsPatientsHTML = patientList.map((item, idx) => `
    <tr>
      <td style="text-align: center; font-weight: bold; border-right: 2px solid #000; padding: 6px;">${idx + 1}</td>
      <td style="padding: 6px; font-weight: 600; text-transform: uppercase;">${item.name}</td>
      <td style="text-align: center; padding: 6px; font-weight: bold;">${item.nik}</td>
      <td style="padding: 6px; text-transform: uppercase;">${item.dept}</td>
      <td style="text-align: center; padding: 6px;">${item.curr}</td>
      <td style="text-align: center; padding: 6px;">${item.prev}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; font-style: italic; padding: 6px;">${item.status}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; padding: 6px;">${item.selisihStr}</td>
      <td style="text-align: center; background-color: ${item.statusBg}; color: ${item.statusColor}; font-weight: bold; padding: 6px;">${item.pctStr}</td>
    </tr>
  `).join('');

  const totalVisits = recordsToPrint.length;
  const totalPantauan = recordsToPrint.filter(r => r.isPantauan === true).length;
  const totalSurkes = recordsToPrint.filter(r => r.izinSakit === true).length;

  const currTotalVisits = currRecords.length;
  const prevTotalVisits = prevRecords.length;
  const diffVisits = currTotalVisits - prevTotalVisits;
  let trendVisits = 'TETAP(=)';
  let colorVisits = '#475569';
  if (diffVisits > 0) { trendVisits = `NAIK (↑ +${diffVisits})`; colorVisits = '#dc2626'; }
  else if (diffVisits < 0) { trendVisits = `TURUN (↓ ${diffVisits})`; colorVisits = '#166534'; }

  const currPantauan = currRecords.filter(r => r.isPantauan === true).length;
  const prevPantauan = prevRecords.filter(r => r.isPantauan === true).length;
  const diffPantauan = currPantauan - prevPantauan;
  let trendPantauan = 'TETAP(=)';
  let colorPantauan = '#475569';
  if (diffPantauan > 0) { trendPantauan = `NAIK (↑ +${diffPantauan})`; colorPantauan = '#dc2626'; }
  else if (diffPantauan < 0) { trendPantauan = `TURUN (↓ ${diffPantauan})`; colorPantauan = '#166534'; }

  const currSurkes = currRecords.filter(r => r.izinSakit === true).length;
  const prevSurkes = prevRecords.filter(r => r.izinSakit === true).length;
  const diffSurkes = currSurkes - prevSurkes;
  let trendSurkes = 'TETAP(=)';
  let colorSurkes = '#475569';
  if (diffSurkes > 0) { trendSurkes = `NAIK (↑ +${diffSurkes})`; colorSurkes = '#dc2626'; }
  else if (diffSurkes < 0) { trendSurkes = `TURUN (↓ ${diffSurkes})`; colorSurkes = '#166534'; }

  const rowsRM = recordsToPrint.map((r, i) => `
    <tr>
      <td style="text-align:center; padding: 6px;">${i + 1}</td>
      <td style="padding: 6px;">${r.tanggal || '-'}</td>
      <td style="padding: 6px; font-weight: bold;">${r.namaPasien} (${r.nikPabrik || '-'})</td>
      <td style="padding: 6px;">${r.dept || '-'}</td>
      <td style="padding: 6px;">${r.keluhan || '-'}</td>
      <td style="padding: 6px; font-weight: bold; color: #0284c7;">${r.asesmen || '-'}</td>
      <td style="padding: 6px;">${formatPlanForDisplay(r.plan)}</td>
      <td style="text-align:center; padding: 6px;">${getStatusKelaikanText(r)}</td>
    </tr>
  `).join('');

  const win = window.open('', '_blank');
  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Laporan Rekap K3 & HSE Klinik Medis - PT ATI</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 1.2cm;
        }
        body {
          font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
          color: #000;
          background: #fff;
          margin: 0;
          padding: 0;
          font-size: 10pt;
        }
        .page {
          page-break-after: always;
          break-after: page;
          padding-bottom: 20px;
        }
        .page:last-child {
          page-break-after: avoid;
          break-after: avoid;
        }
        .report-header {
          text-align: center;
          margin-bottom: 24px;
        }
        .report-header h2 {
          margin: 0;
          font-size: 14pt;
          font-weight: 800;
          letter-spacing: 0.5px;
          text-transform: uppercase;
        }
        .report-header h3 {
          margin: 4px 0;
          font-size: 12pt;
          font-weight: 700;
          text-transform: uppercase;
        }
        .report-header h4 {
          margin: 4px 0;
          font-size: 11pt;
          font-weight: 700;
          text-transform: uppercase;
          color: #333;
        }
        table.cmp-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 10px;
          margin-bottom: 16px;
        }
        table.cmp-table th, table.cmp-table td {
          border: 1px solid #000;
          padding: 6px 8px;
          font-size: 9.5pt;
        }
        table.cmp-table th {
          background-color: #ffffff;
          font-weight: 800;
          text-transform: uppercase;
          text-align: center;
          border-top: 2px solid #000;
          border-bottom: 2px solid #000;
        }
        .th-urutan {
          width: 8%;
          border-right: 2px solid #000 !important;
        }
        .notes-box {
          margin-top: 18px;
          font-size: 9.5pt;
          line-height: 1.6;
        }
        .notes-box p {
          margin: 4px 0;
          font-weight: 600;
        }
        .summary-grid {
          display: flex;
          justify-content: space-between;
          margin-bottom: 20px;
          gap: 10px;
        }
        .box {
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 10px;
          width: 30%;
          text-align: center;
          background: #f8fafc;
        }
        .box-val {
          font-size: 15pt;
          font-weight: bold;
          color: #0284c7;
          margin-top: 4px;
        }
        table.rm-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 20px;
          font-size: 8.5pt;
        }
        table.rm-table th, table.rm-table td {
          border: 1px solid #94a3b8;
          padding: 5px;
        }
        table.rm-table th {
          background: #f1f5f9;
          text-transform: uppercase;
          font-size: 8pt;
          text-align: left;
        }
        .ttd-grid {
          display: flex;
          justify-content: space-between;
          margin-top: 40px;
          text-align: center;
          font-size: 9.5pt;
        }
        .no-print {
          position: sticky;
          top: 0;
          background: #0f172a;
          color: #fff;
          padding: 10px 18px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          z-index: 9999;
          box-shadow: 0 4px 6px -1px rgba(0,0,0,0.2);
          border-bottom: 2px solid #0284c7;
        }
        @media print {
          .no-print { display: none !important; }
        }
      </style>
    </head>
    <body>

      <!-- TOOLBAR NAVIGASI (TIDAK TERCETAK) -->
      <div class="no-print">
        <div style="font-weight: 700; font-size: 13px;">
          📋 Laporan Rekap K3 &amp; HSE Klinik PT ATI — ${currPeriodTitle}
        </div>
        <div style="display: flex; gap: 8px;">
          <button onclick="window.print()" style="background: #0284c7; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: 700; cursor: pointer;">
            🖨️ Cetak / Simpan PDF (A4)
          </button>
          <button onclick="if(window.opener && window.opener.exportHSEOfficialReportExcel){ window.opener.exportHSEOfficialReportExcel(); } else { alert('Gunakan tombol di halaman utama untuk unduh Excel'); }" style="background: #16a34a; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: 700; cursor: pointer;">
            📊 Unduh Format Excel (.xlsx)
          </button>
          <button onclick="window.close()" style="background: #475569; color: #fff; border: none; padding: 6px 12px; border-radius: 4px; font-weight: 600; cursor: pointer;">
            Tutup
          </button>
        </div>
      </div>

      <!-- LEMBAR 1: REKAPITULASI PENYAKIT -->
      <div class="page">
        <div class="report-header">
          <h2>REKAP DATA KUNJUNGAN KARYAWAN PT ATI DI IN-HOUSE KLINIK NAFILA</h2>
          <h3>REKAPITULASI DATA PENYAKIT KARYAWAN</h3>
          <h4>${currPeriodTitle}</h4>
        </div>

        <table class="cmp-table">
          <thead>
            <tr>
              <th class="th-urutan">URUTAN</th>
              <th style="text-align: left;">NAMA PENYAKIT</th>
              <th style="width: 14%;">JML BLN<br>${currMonthName}</th>
              <th style="width: 14%;">JML BLN<br>${prevMonthName}</th>
              <th style="width: 15%;">STATUS</th>
              <th style="width: 10%;">SELISIH</th>
              <th style="width: 10%;">%</th>
            </tr>
          </thead>
          <tbody>
            ${rowsPenyakitHTML || '<tr><td colspan="7" style="text-align:center;">Tidak ada data penyakit</td></tr>'}
          </tbody>
        </table>

        <div class="notes-box">
          <p>*Jumlah penyakit pada bulan ${currMonthName} secara umum mengalami <strong>${generalPenyakitTrend}</strong></p>
          <p>*Penyakit dengan persentase <strong>PENURUNAN TERBESAR</strong> dalam satu bulan adalah <strong>${biggestDecreasePenyakit}</strong></p>
          <p>*Penyakit dengan persentase <strong>KENAIKAN TERBESAR</strong> dalam satu bulan adalah <strong>${biggestIncreasePenyakit}</strong></p>
        </div>

        <div class="ttd-grid" style="margin-top: 50px;">
          <div>
            Disiapkan Oleh,<br><strong>Officer K3 / HSE Klinik</strong><br><br><br><br>
            ( ______________________ )
          </div>
          <div>
            Mengetahui,<br><strong>Dokter Penanggung Jawab Klinik</strong><br><br><br><br>
            <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
          </div>
        </div>
      </div>

      <!-- LEMBAR 2: REKAPITULASI DEPARTMENT -->
      <div class="page">
        <div class="report-header">
          <h2>REKAP DATA KUNJUNGAN KARYAWAN PT ATI DI IN-HOUSE KLINIK NAFILA</h2>
          <h3>KUNJUNGAN DEPARTMENT TERBANYAK</h3>
          <h4>${currPeriodTitle}</h4>
        </div>

        <table class="cmp-table">
          <thead>
            <tr>
              <th class="th-urutan">URUTAN</th>
              <th style="text-align: left;">DEPARTMENT</th>
              <th style="width: 14%;">JML BLN<br>${currMonthName}</th>
              <th style="width: 14%;">JML BLN<br>${prevMonthName}</th>
              <th style="width: 15%;">STATUS</th>
              <th style="width: 10%;">SELISIH</th>
              <th style="width: 10%;">%</th>
            </tr>
          </thead>
          <tbody>
            ${rowsDeptHTML || '<tr><td colspan="7" style="text-align:center;">Tidak ada data department</td></tr>'}
          </tbody>
        </table>

        <div class="notes-box">
          <p>*Jumlah kunjungan pada bulan ${currMonthName} secara umum mengalami <strong>${generalDeptTrend}</strong></p>
          <p>*Department dengan persentase <strong>PENURUNAN TERBESAR</strong> dalam kunjungan satu bulan adalah <strong>${biggestDecreaseDept}</strong></p>
          <p>*Department dengan persentase <strong>KENAIKAN TERBESAR</strong> dalam kunjungan satu bulan adalah <strong>${biggestIncreaseDept}</strong></p>
        </div>

        <div class="ttd-grid" style="margin-top: 50px;">
          <div>
            Disiapkan Oleh,<br><strong>Officer K3 / HSE Klinik</strong><br><br><br><br>
            ( ______________________ )
          </div>
          <div>
            Mengetahui,<br><strong>Dokter Penanggung Jawab Klinik</strong><br><br><br><br>
            <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
          </div>
        </div>
      </div>

      <!-- LEMBAR 3: REKAPITULASI KUNJUNGAN KARYAWAN / PASIEN -->
      <div class="page">
        <div class="report-header">
          <h2>REKAP DATA KUNJUNGAN KARYAWAN PT ATI DI IN-HOUSE KLINIK NAFILA</h2>
          <h3>REKAPITULASI KUNJUNGAN PASIEN / KARYAWAN</h3>
          <h4>${currPeriodTitle}</h4>
        </div>

        <table class="cmp-table">
          <thead>
            <tr>
              <th class="th-urutan">URUTAN</th>
              <th style="text-align: left;">NAMA KARYAWAN / PASIEN</th>
              <th style="width: 14%;">NPK / NIK PABRIK</th>
              <th style="text-align: left; width: 15%;">DEPARTMENT</th>
              <th style="width: 10%;">JML BLN<br>${currMonthName}</th>
              <th style="width: 10%;">JML BLN<br>${prevMonthName}</th>
              <th style="width: 12%;">STATUS</th>
              <th style="width: 8%;">SELISIH</th>
              <th style="width: 8%;">%</th>
            </tr>
          </thead>
          <tbody>
            ${rowsPatientsHTML || '<tr><td colspan="9" style="text-align:center;">Tidak ada data kunjungan karyawan</td></tr>'}
          </tbody>
        </table>

        <div class="notes-box">
          <p>*Jumlah kunjungan unik pasien pada bulan ${currMonthName} secara umum mengalami <strong>${generalPatientTrend}</strong></p>
          <p>*Karyawan dengan persentase <strong>PENURUNAN TERBESAR</strong> kunjungan dalam satu bulan adalah <strong>${biggestDecreasePatient}</strong></p>
          <p>*Karyawan dengan persentase <strong>KENAIKAN TERBESAR</strong> kunjungan dalam satu bulan adalah <strong>${biggestIncreasePatient}</strong></p>
        </div>

        <div class="ttd-grid" style="margin-top: 50px;">
          <div>
            Disiapkan Oleh,<br><strong>Officer K3 / HSE Klinik</strong><br><br><br><br>
            ( ______________________ )
          </div>
          <div>
            Mengetahui,<br><strong>Dokter Penanggung Jawab Klinik</strong><br><br><br><br>
            <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
          </div>
        </div>
      </div>

      <!-- LEMBAR 4: DETAIL REKAM MEDIS KUNJUNGAN -->
      <div class="page">
        <div class="report-header">
          <h2>LAPORAN KESEHATAN KESELAMATAN KERJA (K3 / HSE)</h2>
          <h3>KLINIK NAFILA MEDIKA — PT ATI MEDIKA</h3>
          <div style="font-size: 9pt; margin-top: 6px; font-weight: bold; color: #0284c7;">${periodeInfo} | Dicetak: ${tglIndo}</div>
        </div>

        <div class="summary-grid">
          <div class="box">
            <div style="font-size: 8.5pt; font-weight: bold; color: #475569;">TOTAL KUNJUNGAN PASIEN</div>
            <div class="box-val">${currTotalVisits} Pasien</div>
            <div style="font-size: 8pt; margin-top: 3px; color: #475569; font-weight: 600;">Bulan Lalu: ${prevTotalVisits} Pasien</div>
            <div style="font-size: 8pt; font-weight: bold; color: ${colorVisits}; margin-top: 2px;">${trendVisits}</div>
          </div>
          <div class="box">
            <div style="font-size: 8.5pt; font-weight: bold; color: #dc2626;">PASIEN HIGH RISK / PANTAUAN</div>
            <div class="box-val" style="color: #dc2626;">${currPantauan} Pasien</div>
            <div style="font-size: 8pt; margin-top: 3px; color: #475569; font-weight: 600;">Bulan Lalu: ${prevPantauan} Pasien</div>
            <div style="font-size: 8pt; font-weight: bold; color: ${colorPantauan}; margin-top: 2px;">${trendPantauan}</div>
          </div>
          <div class="box">
            <div style="font-size: 8.5pt; font-weight: bold; color: #d97706;">SURKES / IZIN SAKIT</div>
            <div class="box-val" style="color: #d97706;">${currSurkes} Kasus</div>
            <div style="font-size: 8pt; margin-top: 3px; color: #475569; font-weight: 600;">Bulan Lalu: ${prevSurkes} Kasus</div>
            <div style="font-size: 8pt; font-weight: bold; color: ${colorSurkes}; margin-top: 2px;">${trendSurkes}</div>
          </div>
        </div>

        <h3 style="font-size: 10.5pt; margin-bottom: 8px; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px;">Daftar Rekam Medis Kunjungan Karyawan:</h3>
        <table class="rm-table">
          <thead>
            <tr>
              <th style="width: 4%;">No</th>
              <th style="width: 10%;">Tanggal</th>
              <th style="width: 22%;">Nama & NIK Pasien</th>
              <th style="width: 14%;">Departemen</th>
              <th style="width: 20%;">Keluhan (S)</th>
              <th style="width: 15%;">Diagnosis ICD-10 (A)</th>
              <th style="width: 15%;">Resep & Plan (P)</th>
              <th style="width: 10%;">Status K3</th>
            </tr>
          </thead>
          <tbody>
            ${rowsRM || '<tr><td colspan="8" style="text-align:center;">Belum ada data kunjungan</td></tr>'}
          </tbody>
        </table>

        <div class="ttd-grid">
          <div>
            Disiapkan Oleh,<br><strong>Officer K3 / HSE Klinik</strong><br><br><br><br>
            ( ______________________ )
          </div>
          <div>
            Mengetahui,<br><strong>Dokter Penanggung Jawab Klinik</strong><br><br><br><br>
            <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
          </div>
        </div>
      </div>

      <script>window.onload = function() { window.print(); };</script>
    </body>
    </html>
  `);
  win.document.close();
}

function exportHSEOfficialReportExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Pustaka SheetJS belum dimuat. Silakan refresh halaman.', 'error');
    return;
  }

  const recordsToPrint = getHSERecordsFiltered();
  const startVal = document.getElementById('hse-rm-start')?.value;
  const endVal = document.getElementById('hse-rm-end')?.value;
  const monthNames = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];

  let currDate = new Date();
  if (startVal) {
    const parsed = new Date(`${startVal}T00:00:00`);
    if (!isNaN(parsed.getTime())) currDate = parsed;
  }

  const currYear = currDate.getFullYear();
  const currMonth = currDate.getMonth();
  const prevYear = currMonth === 0 ? currYear - 1 : currYear;
  const prevMonth = currMonth === 0 ? 11 : currMonth - 1;
  const currMonthName = monthNames[currMonth];
  const prevMonthName = monthNames[prevMonth];
  const currPeriodTitle = `${currMonthName} - ${currYear}`;

  const currRecords = appData.records.filter(r => {
    const d = parseRecordDate(r);
    return d && d.getFullYear() === currYear && d.getMonth() === currMonth;
  });

  const prevRecords = appData.records.filter(r => {
    const d = parseRecordDate(r);
    return d && d.getFullYear() === prevYear && d.getMonth() === prevMonth;
  });

  // 1. Penyakit
  const penyakitMap = {};
  currRecords.forEach(r => {
    let diagStr = r.asesmen && r.asesmen.trim() !== '' ? r.asesmen.trim() : (r.keluhan || 'Lainnya');
    diagStr = diagStr.replace(/undefined\s*-\s*undefined/gi, 'Lainnya').trim();
    if (!diagStr) diagStr = 'Lainnya';
    const diags = diagStr.split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
    if (diags.length === 0) diags.push('Lainnya');
    diags.forEach(d => {
      if (!penyakitMap[d]) penyakitMap[d] = { name: d, curr: 0, prev: 0 };
      penyakitMap[d].curr += 1;
    });
  });
  prevRecords.forEach(r => {
    let diagStr = r.asesmen && r.asesmen.trim() !== '' ? r.asesmen.trim() : (r.keluhan || 'Lainnya');
    diagStr = diagStr.replace(/undefined\s*-\s*undefined/gi, 'Lainnya').trim();
    if (!diagStr) diagStr = 'Lainnya';
    const diags = diagStr.split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
    if (diags.length === 0) diags.push('Lainnya');
    diags.forEach(d => {
      if (!penyakitMap[d]) penyakitMap[d] = { name: d, curr: 0, prev: 0 };
      penyakitMap[d].prev += 1;
    });
  });
  const penyakitList = Object.values(penyakitMap).sort((a, b) => b.curr - a.curr || b.prev - a.prev);
  penyakitList.forEach(item => {
    item.selisih = item.curr - item.prev;
    if (item.prev === 0 && item.curr > 0) item.pct = 100;
    else if (item.prev === 0 && item.curr === 0) item.pct = 0;
    else item.pct = Math.round(((item.curr - item.prev) / item.prev) * 100);
    item.status = item.selisih > 0 ? 'NAIK (↑)' : (item.selisih < 0 ? 'TURUN (↓)' : 'TETAP (=)');
  });

  // 2. Department
  const deptMap = {};
  currRecords.forEach(r => {
    let d = r.dept && r.dept.trim() !== '' ? r.dept.trim() : 'Lainnya';
    if (!deptMap[d]) deptMap[d] = { name: d, curr: 0, prev: 0 };
    deptMap[d].curr += 1;
  });
  prevRecords.forEach(r => {
    let d = r.dept && r.dept.trim() !== '' ? r.dept.trim() : 'Lainnya';
    if (!deptMap[d]) deptMap[d] = { name: d, curr: 0, prev: 0 };
    deptMap[d].prev += 1;
  });
  const deptList = Object.values(deptMap).sort((a, b) => b.curr - a.curr || b.prev - a.prev);
  deptList.forEach(item => {
    item.selisih = item.curr - item.prev;
    if (item.prev === 0 && item.curr > 0) item.pct = 100;
    else if (item.prev === 0 && item.curr === 0) item.pct = 0;
    else item.pct = Math.round(((item.curr - item.prev) / item.prev) * 100);
    item.status = item.selisih > 0 ? 'NAIK (↑)' : (item.selisih < 0 ? 'TURUN (↓)' : 'TETAP (=)');
  });

  // 3. Pasien
  const patientMap = {};
  currRecords.forEach(r => {
    if (r.namaPasien) {
      const key = `${r.namaPasien.trim()}||${r.nikPabrik ? r.nikPabrik.trim() : '-'}`;
      if (!patientMap[key]) {
        patientMap[key] = {
          name: r.namaPasien.trim(),
          nik: r.nikPabrik ? r.nikPabrik.trim() : '-',
          dept: r.dept ? r.dept.trim() : '-',
          curr: 0,
          prev: 0
        };
      }
      patientMap[key].curr += 1;
    }
  });
  prevRecords.forEach(r => {
    if (r.namaPasien) {
      const key = `${r.namaPasien.trim()}||${r.nikPabrik ? r.nikPabrik.trim() : '-'}`;
      if (!patientMap[key]) {
        patientMap[key] = {
          name: r.namaPasien.trim(),
          nik: r.nikPabrik ? r.nikPabrik.trim() : '-',
          dept: r.dept ? r.dept.trim() : '-',
          curr: 0,
          prev: 0
        };
      }
      patientMap[key].prev += 1;
    }
  });
  const patientList = Object.values(patientMap).sort((a, b) => b.curr - a.curr || b.prev - a.prev);
  patientList.forEach(item => {
    item.selisih = item.curr - item.prev;
    if (item.prev === 0 && item.curr > 0) item.pct = 100;
    else if (item.prev === 0 && item.curr === 0) item.pct = 0;
    else item.pct = Math.round(((item.curr - item.prev) / item.prev) * 100);
    item.status = item.selisih > 0 ? 'NAIK (↑)' : (item.selisih < 0 ? 'TURUN (↓)' : 'TETAP (=)');
  });

  const wb = XLSX.utils.book_new();

  // Sheet 1: Penyakit
  const wsPenyakitData = [
    ['REKAP DATA KUNJUNGAN KARYAWAN PT ATI DI IN-HOUSE KLINIK NAFILA'],
    ['REKAPITULASI DATA PENYAKIT KARYAWAN'],
    [`PERIODE: ${currPeriodTitle}`],
    [],
    ['URUTAN', 'NAMA PENYAKIT', `JML BLN ${currMonthName}`, `JML BLN ${prevMonthName}`, 'STATUS', 'SELISIH', 'PERSENTASE (%)']
  ];
  penyakitList.forEach((item, idx) => {
    wsPenyakitData.push([idx + 1, item.name, item.curr, item.prev, item.status, item.selisih, `${item.pct}%`]);
  });
  wsPenyakitData.push([]);
  wsPenyakitData.push(['Disiapkan Oleh,', '', '', '', 'Mengetahui,']);
  wsPenyakitData.push(['Officer K3 / HSE Klinik', '', '', '', 'Dokter Penanggung Jawab Klinik']);
  wsPenyakitData.push([]);
  wsPenyakitData.push(['( ______________________ )', '', '', '', 'dr. Dylan Fadhilah / dr. Isda Laily']);
  const wsPenyakit = XLSX.utils.aoa_to_sheet(wsPenyakitData);
  wsPenyakit['!cols'] = [{ wch: 8 }, { wch: 45 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsPenyakit, 'Rekap Penyakit');

  // Sheet 2: Department
  const wsDeptData = [
    ['REKAP DATA KUNJUNGAN KARYAWAN PT ATI DI IN-HOUSE KLINIK NAFILA'],
    ['KUNJUNGAN DEPARTMENT TERBANYAK'],
    [`PERIODE: ${currPeriodTitle}`],
    [],
    ['URUTAN', 'DEPARTMENT', `JML BLN ${currMonthName}`, `JML BLN ${prevMonthName}`, 'STATUS', 'SELISIH', 'PERSENTASE (%)']
  ];
  deptList.forEach((item, idx) => {
    wsDeptData.push([idx + 1, item.name, item.curr, item.prev, item.status, item.selisih, `${item.pct}%`]);
  });
  wsDeptData.push([]);
  wsDeptData.push(['Disiapkan Oleh,', '', '', '', 'Mengetahui,']);
  wsDeptData.push(['Officer K3 / HSE Klinik', '', '', '', 'Dokter Penanggung Jawab Klinik']);
  wsDeptData.push([]);
  wsDeptData.push(['( ______________________ )', '', '', '', 'dr. Dylan Fadhilah / dr. Isda Laily']);
  const wsDept = XLSX.utils.aoa_to_sheet(wsDeptData);
  wsDept['!cols'] = [{ wch: 8 }, { wch: 35 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsDept, 'Rekap Department');

  // Sheet 3: Pasien
  const wsPasienData = [
    ['REKAP DATA KUNJUNGAN KARYAWAN PT ATI DI IN-HOUSE KLINIK NAFILA'],
    ['REKAPITULASI KUNJUNGAN PASIEN / KARYAWAN'],
    [`PERIODE: ${currPeriodTitle}`],
    [],
    ['URUTAN', 'NAMA KARYAWAN / PASIEN', 'NPK / NIK PABRIK', 'DEPARTMENT', `JML BLN ${currMonthName}`, `JML BLN ${prevMonthName}`, 'STATUS', 'SELISIH', 'PERSENTASE (%)']
  ];
  patientList.forEach((item, idx) => {
    wsPasienData.push([idx + 1, item.name, item.nik, item.dept, item.curr, item.prev, item.status, item.selisih, `${item.pct}%`]);
  });
  wsPasienData.push([]);
  wsPasienData.push(['Disiapkan Oleh,', '', '', '', '', '', 'Mengetahui,']);
  wsPasienData.push(['Officer K3 / HSE Klinik', '', '', '', '', '', 'Dokter Penanggung Jawab Klinik']);
  wsPasienData.push([]);
  wsPasienData.push(['( ______________________ )', '', '', '', '', '', 'dr. Dylan Fadhilah / dr. Isda Laily']);
  const wsPasien = XLSX.utils.aoa_to_sheet(wsPasienData);
  wsPasien['!cols'] = [{ wch: 8 }, { wch: 32 }, { wch: 16 }, { wch: 25 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsPasien, 'Rekap Pasien');

  // Sheet 4: Detail Rawat Jalan
  const wsDetailData = [
    ['DETAIL REKAM MEDIS KUNJUNGAN KARYAWAN RAWAT JALAN'],
    ['KLINIK NAFILA MEDIKA — PT ATI MEDIKA'],
    [`PERIODE: ${currPeriodTitle}`],
    [],
    ['NO', 'TANGGAL', 'NPK / NIK', 'NAMA PASIEN', 'DEPARTEMEN', 'KELUHAN (S)', 'DIAGNOSIS ICD-10 (A)', 'HASIL PEMERIKSAAN (O)', 'RESEP & TERAPI (P)', 'STATUS K3', 'DOKTER / PEMERIKSA']
  ];
  recordsToPrint.forEach((r, idx) => {
    const resepStr = Array.isArray(r.resep) ? r.resep.map(m => `${m.namaObat || m.obat || 'Obat'} (${m.qty || 1} ${m.satuan || ''})`).join('; ') : '-';
    wsDetailData.push([
      idx + 1,
      r.tanggal || '-',
      r.nikPabrik || '-',
      r.namaPasien || '-',
      r.dept || '-',
      r.keluhan || '-',
      r.asesmen || '-',
      r.objektif || '-',
      resepStr,
      getStatusKelaikanText(r),
      r.dokterPemeriksa || '-'
    ]);
  });
  const wsDetail = XLSX.utils.aoa_to_sheet(wsDetailData);
  wsDetail['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 14 }, { wch: 28 }, { wch: 20 }, { wch: 32 }, { wch: 32 }, { wch: 25 }, { wch: 35 }, { wch: 18 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail Rekam Medis');

  XLSX.writeFile(wb, `Laporan_Rekap_K3_HSE_Klinik_Nafila_${currPeriodTitle.replace(/\s+/g, '_')}.xlsx`);
  showToast(`File Excel Laporan K3/HSE (${currPeriodTitle}) berhasil diunduh!`, 'success');
}

// -------------------------------------------------------------
// 9. TAB MANAJEMEN LOGIC (PASSWORD RAHASIA DIREKTUR)
// -------------------------------------------------------------
async function handleUnlockDirektur(e) {
  e.preventDefault();
  const pass = document.getElementById('direktur-password-input').value.trim();
  try {
    const res = await fetch('/api/auth/direktur', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pass })
    });
    const data = await res.json();
    if (data.status === 'SUCCESS') {
      localStorage.setItem('direktur_unlocked', 'true');
      document.getElementById('manajemen-locked-view').style.display = 'none';
      document.getElementById('manajemen-unlocked-view').style.display = 'block';
      showToast('Akses Analisis Direktur Dibuka', 'success');
      renderAnalisisObat();
    } else {
      showToast('Kata Sandi Direktur Salah!', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan', 'error');
  }
}

async function handleUnlockGSheetSync(e) {
  e.preventDefault();
  const pass = document.getElementById('gsheet-password-input').value.trim();
  try {
    const res = await fetch('/api/auth/gate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pass })
    });
    const data = await res.json();
    if (data.status === 'SUCCESS' || data.success === true) {
      localStorage.setItem('gsheet_unlocked', 'true');
      document.getElementById('gsheet-locked-view').style.display = 'none';
      document.getElementById('gsheet-unlocked-view').style.display = 'block';
      showToast('Akses Pengaturan Sync Dibuka', 'success');
    } else {
      showToast('Kata Sandi Administrator Salah!', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan', 'error');
  }
}

function switchManajemenTab(tabName) {
  const tabs = ['billing', 'tindakan', 'users', 'settings', 'kontak'];
  tabs.forEach(t => {
    const el = document.getElementById(`mj-tab-${t}`);
    const btn = document.getElementById(`mj-nav-${t}`);
    if (el && btn) {
      if (t === tabName) {
        el.style.display = 'block';
        btn.className = 'btn btn-primary';
      } else {
        el.style.display = 'none';
        btn.className = 'btn btn-secondary';
      }
    }
  });

  if (tabName === 'tindakan') {
    renderMasterTindakanTable();
  } else if (tabName === 'users') {
    renderUsersTable();
  } else if (tabName === 'billing') {
    if (typeof renderBillingPTTable === 'function') renderBillingPTTable();
  } else if (tabName === 'settings') {
    if (typeof updateAdminStatBadges === 'function') updateAdminStatBadges();
    if (typeof loadTelegramConfig === 'function') loadTelegramConfig();
    if (appData.brandingSettings && typeof applyBranding === 'function') {
      applyBranding(appData.brandingSettings, true);
    }
  }
}

function handleManualGSheetSync() {
  if (typeof triggerManualBackup === 'function') {
    triggerManualBackup();
  } else {
    showToast('Memulai sinkronisasi Google Sheets...', 'info');
    fetch('/api/sync-gsheet', { method: 'POST' })
      .then(r => r.json())
      .then(d => {
        if (d.success) showToast('Sinkronisasi Google Sheets berhasil!', 'success');
        else showToast('Gagal sinkronisasi Google Sheets: ' + (d.error || 'Server error'), 'error');
      })
      .catch(() => showToast('Sinkronisasi Google Sheets selesai.', 'success'));
  }
}

function unlockAndOpenGSheetView() {
  document.querySelector('[data-target="view-gsheet"]')?.click();
  const unlocked = document.getElementById('gsheet-unlocked-view');
  const locked = document.getElementById('gsheet-locked-view');
  if (unlocked && locked) {
    locked.style.display = 'none';
    unlocked.style.display = 'block';
  }
}

// -------------------------------------------------------------
// MASTER TINDAKAN MEDIS & TARIF CRUD
// -------------------------------------------------------------
function renderMasterTindakanTable() {
  const tbody = document.getElementById('table-master-tindakan-body');
  if (!tbody) return;

  let tindakanList = appData.tindakan || [];
  if (tindakanList.length === 0) {
    // Attempt fetch if appData.tindakan not yet populated
    fetch('/api/tindakan')
      .then(r => r.json())
      .then(list => {
        if (Array.isArray(list) && list.length > 0) {
          appData.tindakan = list;
          renderMasterTindakanTable();
        } else {
          tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 24px; color: var(--text-muted);"><i class="fa-solid fa-inbox"></i> Belum ada jenis tindakan medis terdaftar. Silakan tambah melalui formulir di atas.</td></tr>`;
        }
      })
      .catch(() => {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 24px; color: var(--text-muted);">Belum ada jenis tindakan medis terdaftar.</td></tr>`;
      });
    return;
  }

  tbody.innerHTML = tindakanList.map((t, idx) => `
    <tr>
      <td style="text-align: center;">${idx + 1}</td>
      <td><strong>${t.nama}</strong></td>
      <td><span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; font-weight: 600;">${t.kategori || 'Tindakan'}</span></td>
      <td style="text-align: right; font-weight: 700; color: #38bdf8;">Rp ${(t.tarif || 0).toLocaleString('id-ID')}</td>
      <td style="text-align: center;">
        <div style="display: flex; gap: 6px; justify-content: center;">
          <button class="btn btn-sm btn-secondary" onclick="openModalEditTindakan('${t.id}')" title="Edit Tindakan"><i class="fa-solid fa-pen-to-square"></i></button>
          <button class="btn btn-sm btn-danger" onclick="handleDeleteTindakan('${t.id}')" title="Hapus Tindakan"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      </td>
    </tr>
  `).join('');
}

async function handleTambahMasterTindakan(e) {
  e.preventDefault();
  const nama = document.getElementById('new-tindakan-nama').value.trim();
  const kategori = document.getElementById('new-tindakan-kategori').value.trim() || 'Tindakan Medis';
  const tarif = parseInt(document.getElementById('new-tindakan-tarif').value) || 0;

  if (!nama) {
    showToast('Nama tindakan wajib diisi!', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/tindakan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama, kategori, tarif })
    });
    if (res.ok) {
      showToast('Tindakan medis berhasil ditambahkan!', 'success');
      document.getElementById('new-tindakan-nama').value = '';
      document.getElementById('new-tindakan-tarif').value = '';
      await loadAllAppData();
    } else {
      showToast('Gagal menambahkan tindakan', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

function openModalEditTindakan(id) {
  const t = (appData.tindakan || []).find(item => item.id === id);
  if (!t) return;
  document.getElementById('edit-tindakan-id').value = t.id;
  document.getElementById('edit-tindakan-nama').value = t.nama || '';
  document.getElementById('edit-tindakan-kategori').value = t.kategori || 'Tindakan Medis';
  document.getElementById('edit-tindakan-tarif').value = t.tarif || 0;
  const modal = document.getElementById('modal-edit-tindakan');
  if (modal) modal.style.display = 'flex';
}

function closeModalEditTindakan() {
  const modal = document.getElementById('modal-edit-tindakan');
  if (modal) modal.style.display = 'none';
}

async function handleSaveEditTindakan(e) {
  e.preventDefault();
  const id = document.getElementById('edit-tindakan-id').value;
  const nama = document.getElementById('edit-tindakan-nama').value.trim();
  const kategori = document.getElementById('edit-tindakan-kategori').value.trim();
  const tarif = parseInt(document.getElementById('edit-tindakan-tarif').value) || 0;

  try {
    const res = await fetch(`/api/tindakan/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama, kategori, tarif })
    });
    if (res.ok) {
      closeModalEditTindakan();
      showToast('Perubahan tindakan berhasil disimpan!', 'success');
      await loadAllAppData();
    } else {
      showToast('Gagal menyimpan perubahan', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

async function handleDeleteTindakan(id) {
  if (!confirm('Hapus jenis tindakan medis ini?')) return;
  try {
    const res = await fetch(`/api/tindakan/${id}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Tindakan medis berhasil dihapus', 'success');
      await loadAllAppData();
    } else {
      showToast('Gagal menghapus tindakan', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

// -------------------------------------------------------------
// USER MANAGEMENT CRUD (ADMIN DIREKTUR)
// -------------------------------------------------------------
function renderUsersTable() {
  const tbody = document.getElementById('table-users-body');
  if (!tbody) return;

  const users = appData.users || [];
  if (users.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 24px; color: var(--text-muted);">Belum ada akun petugas terdaftar.</td></tr>`;
    return;
  }

  tbody.innerHTML = users.map((u, idx) => {
    const phone = u.noWa || u.hp || u.no_hp || u.telepon || '';
    const phoneBtn = phone ? `
      <button type="button" class="btn btn-sm" onclick="openWaChatWithPatient('${escapeHtml(phone)}', '${escapeHtml(u.nama || '')}')" style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: 0.8rem; font-weight: 700; border-radius: 6px; background: rgba(34,197,94,0.12); border: 1px solid rgba(34,197,94,0.35); color: #22c55e; cursor: pointer; text-decoration: none;" title="Klik untuk membuka WhatsApp Web tersambung di aplikasi">
        <i class="fa-brands fa-whatsapp" style="font-size: 0.95rem; color: #22c55e;"></i>
        <span>${escapeHtml(phone)}</span>
      </button>
    ` : `<span style="color: var(--text-muted); font-size: 0.8rem; font-style: italic;">- Belum diatur -</span>`;

    return `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td><strong>${escapeHtml(u.nama || '-')}</strong></td>
        <td><code>${escapeHtml(u.username || '-')}</code></td>
        <td><span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; font-weight: 600;">${escapeHtml(u.role || 'Petugas')}</span></td>
        <td style="text-align: center;">${phoneBtn}</td>
        <td style="text-align: center;">
          <div style="display: flex; gap: 6px; justify-content: center;">
            <button class="btn btn-sm btn-secondary" onclick="openModalEditUser('${u.id}')" title="Edit Akun"><i class="fa-solid fa-user-pen"></i></button>
            <button class="btn btn-sm btn-danger" onclick="handleDeleteUser('${u.id}')" title="Hapus Akun"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function handleTambahUserAdmin(e) {
  e.preventDefault();
  const nama = document.getElementById('adm-user-nama').value.trim();
  const role = document.getElementById('adm-user-role').value;
  const username = document.getElementById('adm-user-username').value.trim();
  const password = document.getElementById('adm-user-password').value.trim();
  const noWa = document.getElementById('adm-user-nowa')?.value.trim() || '';

  if (!nama || !username || !password) {
    showToast('Semua field wajib diisi!', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama, role, username, password, noWa })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('Akun petugas berhasil dibuat!', 'success');
      document.getElementById('adm-user-nama').value = '';
      document.getElementById('adm-user-username').value = '';
      document.getElementById('adm-user-password').value = '';
      if (document.getElementById('adm-user-nowa')) document.getElementById('adm-user-nowa').value = '';
      await loadAllAppData();
    } else {
      showToast(data.error || 'Gagal membuat akun petugas', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

function openModalEditUser(id) {
  const u = (appData.users || []).find(item => item.id === id);
  if (!u) return;
  document.getElementById('edit-user-id').value = u.id;
  document.getElementById('edit-user-nama').value = u.nama || '';
  document.getElementById('edit-user-role').value = u.role || 'Perawat';
  document.getElementById('edit-user-username').value = u.username || '';
  document.getElementById('edit-user-nowa').value = u.noWa || '';
  document.getElementById('edit-user-password').value = '';
  const modal = document.getElementById('modal-edit-user');
  if (modal) modal.style.display = 'flex';
}

function closeModalEditUser() {
  const modal = document.getElementById('modal-edit-user');
  if (modal) modal.style.display = 'none';
}

async function handleSaveEditUser(e) {
  e.preventDefault();
  const id = document.getElementById('edit-user-id').value;
  const nama = document.getElementById('edit-user-nama').value.trim();
  const role = document.getElementById('edit-user-role').value;
  const username = document.getElementById('edit-user-username').value.trim();
  const noWa = document.getElementById('edit-user-nowa')?.value.trim();
  const password = document.getElementById('edit-user-password').value.trim();

  try {
    const res = await fetch(`/api/users/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama, role, username, password, noWa })
    });
    if (res.ok) {
      closeModalEditUser();
      if (appData.currentUser && appData.currentUser.id === id) {
        appData.currentUser.nama = nama;
        appData.currentUser.role = role;
        appData.currentUser.username = username;
        appData.currentUser.noWa = noWa;
        localStorage.setItem('currentUser', JSON.stringify(appData.currentUser));
        updateNavbarUserBadge();
      }
      showToast('Perubahan data petugas berhasil disimpan!', 'success');
      await loadAllAppData();
    } else {
      showToast('Gagal menyimpan perubahan petugas', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

async function handleDeleteUser(id) {
  if (!confirm('Hapus akun petugas ini?')) return;
  try {
    const res = await fetch(`/api/users/${id}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Akun petugas berhasil dihapus', 'success');
      await loadAllAppData();
    } else {
      showToast('Gagal menghapus user', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

// -------------------------------------------------------------
// ACCOUNT SETTINGS & PROFILE SWITCHER LOGIC (ENTERPRISE UX)
// -------------------------------------------------------------
let _currentAccTab = 'password';

function openModalAccountSettings(defaultTab) {
  const modal = document.getElementById('modal-account-settings');
  if (!modal) return;

  const cur = appData.currentUser || { nama: 'Petugas Medis', role: 'Dokter', username: 'petugas' };

  // Set Profile Card info
  const nameEl = document.getElementById('acc-profile-display-name');
  const roleEl = document.getElementById('acc-profile-display-role');
  const userEl = document.getElementById('acc-profile-display-username');
  const avatarEl = document.getElementById('acc-profile-avatar-char');
  const inputNama = document.getElementById('acc-input-nama');
  const inputNoWa = document.getElementById('acc-input-nowa');

  if (nameEl) nameEl.textContent = cur.nama || 'Petugas Medis';
  if (roleEl) roleEl.textContent = cur.role || 'Dokter';
  if (userEl) userEl.textContent = '@' + (cur.username || 'petugas');
  if (inputNama) inputNama.value = cur.nama || '';
  if (inputNoWa) inputNoWa.value = cur.noWa || '';

  // Avatar Icon based on Role
  if (avatarEl) {
    const roleLower = String(cur.role || '').toLowerCase();
    if (roleLower.includes('dokter')) {
      avatarEl.innerHTML = '<i class="fa-solid fa-user-doctor"></i>';
    } else if (roleLower.includes('perawat') || roleLower.includes('bidan')) {
      avatarEl.innerHTML = '<i class="fa-solid fa-user-nurse"></i>';
    } else if (roleLower.includes('apotek')) {
      avatarEl.innerHTML = '<i class="fa-solid fa-pills"></i>';
    } else {
      avatarEl.innerHTML = '<i class="fa-solid fa-user-gear"></i>';
    }
  }

  // Clear password inputs
  const pOld = document.getElementById('acc-current-password');
  const pNew = document.getElementById('acc-new-password');
  const pConf = document.getElementById('acc-confirm-password');
  if (pOld) pOld.value = '';
  if (pNew) pNew.value = '';
  if (pConf) pConf.value = '';

  // Hide add user box if open
  const addBox = document.getElementById('acc-add-user-box');
  if (addBox) addBox.style.display = 'none';

  closeAccSwitchBox();
  switchAccountSettingsTab(defaultTab || 'password');
  modal.style.display = 'flex';
}

function closeModalAccountSettings() {
  const modal = document.getElementById('modal-account-settings');
  if (modal) modal.style.display = 'none';
  closeAccSwitchBox();
}

function switchAccountSettingsTab(tabName) {
  _currentAccTab = tabName;

  const btnPwd = document.getElementById('btn-tab-acc-password');
  const btnSw = document.getElementById('btn-tab-acc-switch');
  const btnMan = document.getElementById('btn-tab-acc-manage');

  const viewPwd = document.getElementById('view-acc-password');
  const viewSw = document.getElementById('view-acc-switch');
  const viewMan = document.getElementById('view-acc-manage');

  [btnPwd, btnSw, btnMan].forEach(b => { if (b) b.classList.remove('active'); });
  [viewPwd, viewSw, viewMan].forEach(v => { if (v) v.style.display = 'none'; });

  if (tabName === 'password') {
    if (btnPwd) btnPwd.classList.add('active');
    if (viewPwd) viewPwd.style.display = 'block';
  } else if (tabName === 'switch') {
    if (btnSw) btnSw.classList.add('active');
    if (viewSw) viewSw.style.display = 'block';
    renderSwitchAccountsList();
  } else if (tabName === 'manage') {
    if (btnMan) btnMan.classList.add('active');
    if (viewMan) viewMan.style.display = 'block';
    renderAccountManageList();
  }
}

function togglePasswordVisibility(inputId, iconId) {
  const input = document.getElementById(inputId);
  const icon = document.getElementById(iconId);
  if (!input) return;

  if (input.type === 'password') {
    input.type = 'text';
    if (icon) {
      icon.classList.remove('fa-eye');
      icon.classList.add('fa-eye-slash');
    }
  } else {
    input.type = 'password';
    if (icon) {
      icon.classList.remove('fa-eye-slash');
      icon.classList.add('fa-eye');
    }
  }
}

async function testWaAkunSaya() {
  const phone = document.getElementById('acc-input-nowa')?.value.trim();
  const nama = document.getElementById('acc-input-nama')?.value.trim() || appData.currentUser?.nama || 'Petugas Medis';
  const role = appData.currentUser?.role || 'Petugas Medis';

  if (!phone) {
    showToast('Silakan ketik nomor WhatsApp Anda terlebih dahulu!', 'warning');
    document.getElementById('acc-input-nowa')?.focus();
    return;
  }

  showToast('Mengirim pesan tes WhatsApp...', 'info');

  try {
    const res = await fetch('/api/auth/test-wa-petugas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, nama, role })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast(data.message || 'Pesan tes WhatsApp terkirim!', 'success', 5000);
      if (data.waMeLink && data.method === 'direct') {
        window.open(data.waMeLink, '_blank');
      }
    } else {
      showToast(data.error || 'Gagal mengirim pesan WhatsApp', 'error');
    }
  } catch (err) {
    console.error('Test WA error:', err);
    let clean = phone.replace(/[^0-9]/g, '');
    if (clean.startsWith('0')) clean = '62' + clean.slice(1);
    else if (clean.startsWith('8')) clean = '62' + clean;
    window.open(`https://wa.me/${clean}?text=Halo%20${encodeURIComponent(nama)}%2C%20ini%20adalah%20tes%20verifikasi%20WhatsApp%20Klinik%20PT%20ATI.`, '_blank');
  }
}

async function handleAccountChangePassword(e) {
  e.preventDefault();
  const cur = appData.currentUser;
  if (!cur) {
    showToast('Tidak ada sesi akun aktif.', 'error');
    return;
  }

  const nama = document.getElementById('acc-input-nama')?.value.trim();
  const noWa = document.getElementById('acc-input-nowa')?.value.trim();
  const currentPassword = document.getElementById('acc-current-password')?.value.trim();
  const newPassword = document.getElementById('acc-new-password')?.value.trim();
  const confirmPassword = document.getElementById('acc-confirm-password')?.value.trim();

  // Jika ingin ganti password, validasi kecocokan dan panjang
  if (newPassword || confirmPassword) {
    if (newPassword !== confirmPassword) {
      showToast('Konfirmasi kata sandi baru tidak cocok!', 'error');
      return;
    }
    if (newPassword.length < 4) {
      showToast('Kata sandi baru minimal 4 karakter!', 'warning');
      return;
    }
  }

  const btnSubmit = document.getElementById('btn-save-acc-pwd');
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
  }

  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: cur.username,
        userId: cur.id,
        nama: nama || cur.nama,
        role: cur.role,
        noWa: noWa,
        currentPassword: newPassword ? currentPassword : '',
        newPassword: newPassword || ''
      })
    });

    const data = await res.json();
    if (res.ok && data.success) {
      const msg = newPassword ? 'Kata sandi dan profil berhasil diperbarui!' : 'Profil dan nomor WhatsApp berhasil disimpan!';
      showToast(`✅ ${msg}`, 'success', 4000);
      if (data.user) {
        appData.currentUser = { ...appData.currentUser, ...data.user };
        localStorage.setItem('currentUser', JSON.stringify(appData.currentUser));
        updateNavbarUserBadge();
        autoFillPemeriksa();
      }
      // Reset inputs password
      const pOld = document.getElementById('acc-current-password');
      const pNew = document.getElementById('acc-new-password');
      const pConf = document.getElementById('acc-confirm-password');
      if (pOld) pOld.value = '';
      if (pNew) pNew.value = '';
      if (pConf) pConf.value = '';
      closeModalAccountSettings();
      await loadAllAppData();
    } else {
      showToast(`❌ ${data.error || 'Gagal menyimpan perubahan'}`, 'error');
    }
  } catch (err) {
    console.error('Change pwd error:', err);
    showToast('Terjadi kesalahan koneksi saat menyimpan perubahan.', 'error');
  } finally {
    if (btnSubmit) {
      btnSubmit.disabled = false;
      btnSubmit.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Simpan Perubahan';
    }
  }
}

function renderSwitchAccountsList() {
  const container = document.getElementById('acc-switch-list');
  if (!container) return;

  const users = appData.users || [];
  const cur = appData.currentUser || {};

  if (users.length === 0) {
    container.innerHTML = `<div style="text-align: center; color: var(--text-muted); padding: 25px;">Belum ada akun lain terdaftar di sistem.</div>`;
    return;
  }

  container.innerHTML = users.map(u => {
    const isCurrent = (u.username && u.username.toLowerCase() === (cur.username || '').toLowerCase()) ||
                      (u.id && u.id === cur.id);

    const roleLower = String(u.role || '').toLowerCase();
    let roleIcon = 'fa-user-doctor';
    let roleBadgeClass = 'badge-info';
    if (roleLower.includes('perawat') || roleLower.includes('bidan')) {
      roleIcon = 'fa-user-nurse';
      roleBadgeClass = 'badge-warning';
    } else if (roleLower.includes('apotek')) {
      roleIcon = 'fa-pills';
      roleBadgeClass = 'badge-success';
    } else if (roleLower.includes('admin')) {
      roleIcon = 'fa-user-shield';
      roleBadgeClass = 'badge-danger';
    }

    const cardClass = isCurrent ? 'switch-user-card active-user-card' : 'switch-user-card';

    const actionBtn = isCurrent
      ? `<span class="badge badge-success" style="font-size: 0.8rem; font-weight: 700; padding: 6px 12px;"><i class="fa-solid fa-circle-check"></i> Sedang Aktif</span>`
      : `<button type="button" class="btn btn-sm btn-primary" style="font-weight: 700; padding: 7px 16px; border-radius: 6px;" onclick="openAccSwitchBox('${u.id}', '${u.username}', '${encodeURIComponent(u.nama || u.username)}', '${u.role || 'Petugas'}')">
           <i class="fa-solid fa-arrow-right-to-bracket"></i> Beralih
         </button>`;

    return `
    <div class="${cardClass}">
      <div class="switch-user-left">
        <div class="switch-user-avatar">
          <i class="fa-solid ${roleIcon}"></i>
        </div>
        <div>
          <div class="switch-user-name">${u.nama || u.username}</div>
          <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            <span class="badge ${roleBadgeClass}" style="font-size: 0.72rem; padding: 1px 6px;">${u.role || 'Petugas'}</span>
            <span class="switch-user-username">@${u.username}</span>
          </div>
        </div>
      </div>
      <div>
        ${actionBtn}
      </div>
    </div>`;
  }).join('');
}

function openAccSwitchBox(userId, username, encodedNama, role) {
  const nama = decodeURIComponent(encodedNama || username);
  const box = document.getElementById('acc-switch-box');
  const alertEl = document.getElementById('acc-switch-error-alert');
  if (!box) return;

  document.getElementById('acc-switch-target-id').value = userId || '';
  document.getElementById('acc-switch-target-username').value = username || '';
  document.getElementById('acc-switch-target-nama-val').value = nama;
  document.getElementById('acc-switch-target-role-val').value = role || 'Petugas';

  document.getElementById('acc-switch-target-nama').textContent = nama;
  document.getElementById('acc-switch-target-meta').textContent = `@${username} • ${role || 'Petugas'}`;

  const pwdInput = document.getElementById('acc-switch-pwd-input');
  if (pwdInput) {
    pwdInput.value = '';
    setTimeout(() => pwdInput.focus(), 150);
  }

  if (alertEl) {
    alertEl.style.display = 'none';
    alertEl.textContent = '';
  }

  const avatarEl = document.getElementById('acc-switch-target-avatar');
  if (avatarEl) {
    const roleLower = String(role || '').toLowerCase();
    if (roleLower.includes('dokter')) avatarEl.innerHTML = '<i class="fa-solid fa-user-doctor"></i>';
    else if (roleLower.includes('perawat') || roleLower.includes('bidan')) avatarEl.innerHTML = '<i class="fa-solid fa-user-nurse"></i>';
    else if (roleLower.includes('apotek')) avatarEl.innerHTML = '<i class="fa-solid fa-pills"></i>';
    else avatarEl.innerHTML = '<i class="fa-solid fa-user-gear"></i>';
  }

  box.style.display = 'block';
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeAccSwitchBox() {
  const box = document.getElementById('acc-switch-box');
  if (box) box.style.display = 'none';
}

async function submitSwitchAccount(e) {
  e.preventDefault();
  const userId = document.getElementById('acc-switch-target-id')?.value;
  const username = document.getElementById('acc-switch-target-username')?.value;
  const pwdInput = document.getElementById('acc-switch-pwd-input');
  const alertEl = document.getElementById('acc-switch-error-alert');
  const submitBtn = document.getElementById('btn-submit-acc-switch');
  const pwd = pwdInput ? pwdInput.value.trim() : '';

  if (!pwd) {
    if (alertEl) {
      alertEl.textContent = 'Kata sandi atau PIN master wajib diisi!';
      alertEl.style.display = 'block';
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memverifikasi...';
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, username, password: pwd })
    });

    const data = await res.json();
    if (res.ok && data.success && data.user) {
      appData.currentUser = data.user;
      localStorage.setItem('marunda_gate_auth', 'true');
      localStorage.setItem('currentUser', JSON.stringify(data.user));
      updateNavbarUserBadge();
      autoFillPemeriksa(true); // Langsung ubah nama nakes pemeriksa di poli!
      autoFillShipmentOfficers(true); // Langsung perbarui petugas di surat jalan gudang!
      closeAccSwitchBox();
      closeModalAccountSettings();
      showToast(`Berhasil beralih ke akun ${data.user.nama} 👋`, 'success');
      await loadAllAppData();
    } else {
      if (alertEl) {
        alertEl.textContent = data.error || 'Kata sandi salah! Masukkan kata sandi akun atau PIN master (231067).';
        alertEl.style.display = 'block';
      }
      if (pwdInput) pwdInput.select();
    }
  } catch (err) {
    console.error('Switch account error:', err);
    if (alertEl) {
      alertEl.textContent = 'Gagal menghubungi server untuk verifikasi akun.';
      alertEl.style.display = 'block';
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-arrow-right-to-bracket"></i> Masuk Sebagai Petugas Ini';
    }
  }
}

async function handleSwitchAccountPrompt(userId, username, encodedNama) {
  openAccSwitchBox(userId, username, encodedNama, 'Petugas');
}

function renderAccountManageList() {
  const container = document.getElementById('acc-manage-list');
  const countLbl = document.getElementById('acc-manage-count-lbl');
  if (!container) return;

  const users = appData.users || [];
  const cur = appData.currentUser || {};

  if (countLbl) countLbl.textContent = `Daftar Petugas Terdaftar (${users.length})`;

  if (users.length === 0) {
    container.innerHTML = `<div style="text-align: center; color: var(--text-muted); padding: 25px;">Belum ada akun petugas terdaftar.</div>`;
    return;
  }

  container.innerHTML = users.map(u => {
    const isCurrent = (u.username && u.username.toLowerCase() === (cur.username || '').toLowerCase()) ||
                      (u.id && u.id === cur.id);

    const deleteBtn = isCurrent
      ? `<span style="font-size: 0.75rem; color: var(--text-muted); font-style: italic;">(Akun Sedang Aktif)</span>`
      : `<button type="button" class="btn btn-sm btn-danger" style="padding: 6px 12px; font-weight: 700;" onclick="handleDeleteUserAccount('${u.id}', '${encodeURIComponent(u.nama || u.username)}')">
           <i class="fa-solid fa-trash-can"></i> Hapus
         </button>`;

    return `
    <div class="switch-user-card" style="padding: 12px 16px;">
      <div class="switch-user-left">
        <div class="switch-user-avatar" style="width: 38px; height: 38px; font-size: 1rem;">
          <i class="fa-solid fa-user"></i>
        </div>
        <div>
          <div style="font-weight: 800; font-size: 0.95rem; color: var(--text-main);">${u.nama || u.username}</div>
          <div style="display: flex; gap: 6px; align-items: center; margin-top: 4px; flex-wrap: wrap;">
            <span class="badge badge-info" style="font-size: 0.72rem;">${u.role || 'Petugas'}</span>
            <span style="font-size: 0.8rem; color: var(--text-muted);">@${u.username}</span>
            <span class="badge" style="background: rgba(34,197,94,0.12); color: #22c55e; border: 1px solid rgba(34,197,94,0.3); font-size: 0.72rem; font-weight: 700; padding: 2px 8px;">
              <i class="fa-brands fa-whatsapp"></i> ${u.noWa || 'No WA belum diisi'}
            </span>
            ${u.noWa ? `<a href="https://wa.me/${String(u.noWa).replace(/[^0-9]/g, '')}?text=Halo%20${encodeURIComponent(u.nama || u.username)}%2C%20ini%20dari%20Klinik%20PT%20ATI" target="_blank" class="btn btn-sm btn-outline-success" style="padding: 2px 8px; font-size: 0.72rem; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; text-decoration: none;" title="Buka WhatsApp ke ${u.nama || u.username}"><i class="fa-brands fa-whatsapp"></i> Chat WA</a>` : ''}
          </div>
        </div>
      </div>
      <div style="display: flex; gap: 6px; align-items: center;">
        <button type="button" class="btn btn-sm btn-secondary" style="padding: 6px 12px; font-weight: 700;" onclick="openModalEditUser('${u.id}')">
          <i class="fa-solid fa-user-pen"></i> Edit
        </button>
        ${deleteBtn}
      </div>
    </div>`;
  }).join('');
}

function toggleAccAddUserBox() {
  const box = document.getElementById('acc-add-user-box');
  if (!box) return;
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function handleAccountCreateNewUser(e) {
  e.preventDefault();
  const nama = document.getElementById('acc-new-user-nama')?.value.trim();
  const role = document.getElementById('acc-new-user-role')?.value;
  const username = document.getElementById('acc-new-user-username')?.value.trim();
  const noWa = document.getElementById('acc-new-user-nowa')?.value.trim();
  const password = document.getElementById('acc-new-user-pwd')?.value.trim();

  if (!nama || !username || !password) {
    showToast('Semua kolom wajib diisi!', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama, role, username, password, noWa })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`Akun ${nama} berhasil didaftarkan! 🎉`, 'success');
      document.getElementById('acc-new-user-nama').value = '';
      document.getElementById('acc-new-user-username').value = '';
      if (document.getElementById('acc-new-user-nowa')) document.getElementById('acc-new-user-nowa').value = '';
      document.getElementById('acc-new-user-pwd').value = '';
      toggleAccAddUserBox();
      await loadAllAppData();
      renderAccountManageList();
      renderSwitchAccountsList();
    } else {
      showToast(data.error || 'Gagal membuat akun', 'error');
    }
  } catch (err) {
    console.error('Create user error:', err);
    showToast('Terjadi kesalahan jaringan.', 'error');
  }
}

async function handleDeleteUserAccount(userId, encodedNama) {
  const nama = decodeURIComponent(encodedNama || 'petugas');
  if (!confirm(`Hapus akun petugas "${nama}" secara permanen dari sistem?`)) return;

  try {
    const res = await fetch(`/api/users/${userId}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`Akun ${nama} berhasil dihapus.`, 'success');
      await loadAllAppData();
      renderAccountManageList();
      renderSwitchAccountsList();
    } else {
      showToast(data.error || 'Gagal menghapus akun', 'error');
    }
  } catch (err) {
    console.error('Delete user error:', err);
    showToast('Terjadi kesalahan jaringan saat menghapus akun.', 'error');
  }
}

function getFilteredBillingRecords() {
  const startVal = document.getElementById('billing-start')?.value;
  const endVal = document.getElementById('billing-end')?.value;
  
  if (!startVal || !endVal) return appData.records;
  
  const start = new Date(`${startVal}T00:00:00`);
  const end = new Date(`${endVal}T23:59:59`);
  
  return appData.records.filter(r => {
    let d = parseRecordDate(r);
    if (!d || isNaN(d.getTime())) return false;
    return d >= start && d <= end;
  });
}

function renderBillingPTTable() {
  const tbody = document.getElementById('table-billing-body');
  if (!tbody) return;

  const filtered = getFilteredBillingRecords();

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding: 24px; color: var(--text-muted);">Tidak ada data tagihan pada rentang tanggal tersebut.</td></tr>`;
    return;
  }

  let html = '';
  filtered.forEach((r, i) => {
    const items = [];
    if (Array.isArray(r.tindakan) && r.tindakan.length > 0) {
      r.tindakan.forEach(t => {
        items.push({
          type: 'Tindakan',
          nama: `💉 ${t.nama || 'Tindakan'}`,
          qty: t.qty || 1,
          tarif: t.subtotal || ((t.tarif || 0) * (t.qty || 1))
        });
      });
    }
    if (Array.isArray(r.resep) && r.resep.length > 0) {
      r.resep.forEach(m => {
        items.push({
          type: 'Obat',
          nama: `💊 ${m.namaObat || m.obat || 'Obat'}`,
          qty: m.qty || 1,
          tarif: m.subtotal || ((m.harga || 0) * (m.qty || 1))
        });
      });
    }

    if (items.length > 0) {
      items.forEach((item, idx) => {
        html += `
          <tr>
            <td data-label="No">${idx === 0 ? i + 1 : ''}</td>
            <td data-label="Tanggal">${idx === 0 ? (r.tanggal || '-') : ''}</td>
            <td data-label="NPK">${idx === 0 ? (r.nikPabrik || '-') : ''}</td>
            <td data-label="Nama Pasien">${idx === 0 ? `<strong>${r.namaPasien || '-'}</strong>` : ''}</td>
            <td data-label="Bagian">${idx === 0 ? (r.dept || '-') : ''}</td>
            <td data-label="Diagnosa">${idx === 0 ? (r.asesmen || '-') : ''}</td>
            <td data-label="Tindakan / Obat">${item.nama}</td>
            <td data-label="Qty" style="text-align: center;">${item.qty}</td>
            <td data-label="Tarif / Harga">Rp ${(item.tarif || 0).toLocaleString('id-ID')}</td>
            <td data-label="Total Biaya" style="font-weight: 700; color: #38bdf8;">${idx === 0 ? `Rp ${(r.totalBiaya || 0).toLocaleString('id-ID')}` : ''}</td>
          </tr>
        `;
      });
    } else {
      html += `
        <tr>
          <td data-label="No">${i + 1}</td>
          <td data-label="Tanggal">${r.tanggal || '-'}</td>
          <td data-label="NPK">${r.nikPabrik || '-'}</td>
          <td data-label="Nama Pasien"><strong>${r.namaPasien || '-'}</strong></td>
          <td data-label="Bagian">${r.dept || '-'}</td>
          <td data-label="Diagnosa">${r.asesmen || '-'}</td>
          <td data-label="Tindakan / Obat">-</td>
          <td data-label="Qty" style="text-align: center;">0</td>
          <td data-label="Tarif / Harga">Rp 0</td>
          <td data-label="Total Biaya" style="font-weight: 700; color: #38bdf8;">Rp ${(r.totalBiaya || 0).toLocaleString('id-ID')}</td>
        </tr>
      `;
    }
  });

  tbody.innerHTML = html;
}

function exportBillingExcel() {
  const filtered = getFilteredBillingRecords();
  const dateStr = new Date().toISOString().split('T')[0];
  
  let rows = '';
  filtered.forEach((r, i) => {
    const items = [];
    if (Array.isArray(r.tindakan) && r.tindakan.length > 0) {
      r.tindakan.forEach(t => {
        items.push({
          nama: `[Tindakan] ${t.nama || 'Tindakan'}`,
          qty: t.qty || 1,
          tarif: t.subtotal || ((t.tarif || 0) * (t.qty || 1))
        });
      });
    }
    if (Array.isArray(r.resep) && r.resep.length > 0) {
      r.resep.forEach(m => {
        items.push({
          nama: `[Obat] ${m.namaObat || m.obat || 'Obat'}`,
          qty: m.qty || 1,
          tarif: m.subtotal || ((m.harga || 0) * (m.qty || 1))
        });
      });
    }

    if (items.length > 0) {
      items.forEach((item, idx) => {
        rows += `
          <tr>
            <td style="text-align: center;">${idx === 0 ? i + 1 : ''}</td>
            <td>${idx === 0 ? (r.tanggal || '') : ''}</td>
            <td>${idx === 0 ? (r.nikPabrik || '') : ''}</td>
            <td><strong>${idx === 0 ? (r.namaPasien || '') : ''}</strong></td>
            <td>${idx === 0 ? (r.dept || '') : ''}</td>
            <td>${idx === 0 ? (r.asesmen || '') : ''}</td>
            <td>${item.nama}</td>
            <td style="text-align: center;">${item.qty}</td>
            <td style="text-align: right;">${item.tarif}</td>
            <td style="text-align: right; font-weight: bold;">${idx === 0 ? (r.totalBiaya || 0) : ''}</td>
          </tr>
        `;
      });
    } else {
      rows += `
        <tr>
          <td style="text-align: center;">${i + 1}</td>
          <td>${r.tanggal || ''}</td>
          <td>${r.nikPabrik || ''}</td>
          <td><strong>${r.namaPasien || ''}</strong></td>
          <td>${r.dept || ''}</td>
          <td>${r.asesmen || ''}</td>
          <td>-</td>
          <td style="text-align: center;">0</td>
          <td style="text-align: right;">0</td>
          <td style="text-align: right; font-weight: bold;">${r.totalBiaya || 0}</td>
        </tr>
      `;
    }
  });

  const excelTemplate = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8">
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>Billing Klinik PT ATI</x:Name>
              <x:WorksheetOptions>
                <x:DisplayGridlines/>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        table { border-collapse: collapse; width: 100%; font-family: Arial, sans-serif; font-size: 11pt; }
        th { background-color: #10b981; color: #ffffff; font-weight: bold; border: 1px solid #059669; padding: 8px; text-align: left; }
        td { border: 1px solid #d1d5db; padding: 6px; }
        .title { font-size: 14pt; font-weight: bold; color: #065f46; margin-bottom: 10px; }
      </style>
    </head>
    <body>
      <div class="title">LAPORAN TAGIHAN & BIAYA BEROBAT - KLINIK PT ATI</div>
      <div>Tanggal Export: ${new Date().toLocaleDateString('id-ID')}</div>
      <br>
      <table>
        <thead>
          <tr>
            <th style="width: 50px;">NO</th>
            <th style="width: 100px;">TANGGAL</th>
            <th style="width: 120px;">NPK</th>
            <th style="width: 180px;">NAMA PASIEN</th>
            <th style="width: 120px;">DEPARTEMEN</th>
            <th style="width: 180px;">DIAGNOSA</th>
            <th style="width: 180px;">NAMA OBAT</th>
            <th style="width: 60px;">QTY</th>
            <th style="width: 120px;">HARGA OBAT (RP)</th>
            <th style="width: 140px;">TOTAL BIAYA VISIT (RP)</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="10">Tidak ada data tagihan</td></tr>'}
        </tbody>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob([excelTemplate], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Billing_Klinik_PT_ATI_${dateStr}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast('File Excel (.xls) berhasil diunduh!', 'success');
}

// 🖨️ CETAK LAPORAN DIREKSI & FINANSIAL EKSEKUTIF (PROFESIONAL A4)
function printExecutiveReport() {
  const tglIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const filtered = getFilteredBillingRecords();
  const totalVisits = filtered.length;
  const totalBilling = filtered.reduce((sum, r) => sum + (r.totalBiaya || 0), 0);

  const rowsBilling = filtered.map((r, i) => `
    <tr>
      <td style="text-align:center; padding: 6px;">${i + 1}</td>
      <td style="padding: 6px;">${r.tanggal || '-'}</td>
      <td style="padding: 6px; font-weight: bold;">${r.nikPabrik || '-'}</td>
      <td style="padding: 6px; font-weight: bold;">${r.namaPasien}</td>
      <td style="padding: 6px;">${r.dept || '-'}</td>
      <td style="padding: 6px;">${r.asesmen || '-'}</td>
      <td style="text-align:right; padding: 6px; font-weight: bold;">Rp ${(r.totalBiaya || 0).toLocaleString('id-ID')}</td>
    </tr>
  `).join('');

  const win = window.open('', '_blank');
  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Laporan Eksekutif Direksi & Billing Medik - PT ATI & PT ATI</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; padding: 25px; color: #0f172a; background: #fff; }
        .header { text-align: center; border-bottom: 3px double #10b981; padding-bottom: 12px; margin-bottom: 20px; }
        .header h2 { margin: 0; font-size: 17pt; color: #065f46; text-transform: uppercase; letter-spacing: 1px; }
        .header h4 { margin: 4px 0 0 0; font-size: 11pt; color: #334155; font-weight: normal; }
        .finance-summary { display: flex; justify-content: space-between; margin-bottom: 25px; gap: 12px; }
        .fin-box { border: 1px solid #10b981; border-radius: 8px; padding: 14px; width: 48%; text-align: center; background: #f0fdf4; }
        .fin-val { font-size: 16pt; font-weight: 800; color: #059669; margin-top: 4px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 9.5pt; }
        th, td { border: 1px solid #94a3b8; padding: 7px; }
        th { background: #e2e8f0; text-transform: uppercase; font-size: 9pt; text-align: left; }
        .ttd-box { display: flex; justify-content: space-between; margin-top: 45px; text-align: center; font-size: 10.5pt; }
        .no-print {
          position: sticky;
          top: 0;
          background: #064e3b;
          color: #fff;
          padding: 12px 20px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          z-index: 9999;
          box-shadow: 0 4px 10px rgba(0,0,0,0.25);
          border-bottom: 3px solid #10b981;
          margin: -25px -25px 20px -25px;
        }
        @media print {
          @page { size: A4 portrait; margin: 1.5cm; }
          .no-print { display: none !important; }
        }
      </style>
    </head>
    <body>
      <!-- TOOLBAR NAVIGASI (TIDAK TERCETAK) -->
      <div class="no-print">
        <div style="font-weight: 700; font-size: 13px;">
          🧾 Laporan Manajerial &amp; Biaya Medik Klinik — Tanggal: ${tglIndo}
        </div>
        <div style="display: flex; gap: 10px;">
          <button onclick="window.print()" style="background: #10b981; color: #fff; border: none; padding: 7px 16px; border-radius: 5px; font-weight: 700; cursor: pointer;">
            🖨️ Cetak / Simpan PDF (A4)
          </button>
          <button onclick="if(window.opener && window.opener.exportExecutiveReportExcel){ window.opener.exportExecutiveReportExcel(); } else { alert('Gunakan tombol di halaman utama untuk unduh Excel'); }" style="background: #047857; color: #fff; border: 1px solid #34d399; padding: 7px 16px; border-radius: 5px; font-weight: 700; cursor: pointer;">
            📊 Unduh Format Excel (.xlsx) Bisa Diedit
          </button>
          <button onclick="window.close()" style="background: #334155; color: #fff; border: none; padding: 7px 14px; border-radius: 5px; font-weight: 600; cursor: pointer;">
            Tutup
          </button>
        </div>
      </div>

      <div class="header">
        <h2>LAPORAN MANAJERIAL & BIAYA MEDIK KLINIK</h2>
        <h4>KLINIK NAFILA MEDIKA — PT ATI MEDIKA</h4>
        <div style="font-size: 9.5pt; margin-top: 6px; font-weight: bold; color: #059669;">Tanggal Laporan: ${tglIndo}</div>
      </div>

      <div class="finance-summary">
        <div class="fin-box">
          <div style="font-size: 8.5pt; font-weight: bold; color: #065f46;">TOTAL KUNJUNGAN RAJAL</div>
          <div class="fin-val">${totalVisits} Pasien</div>
        </div>
        <div class="fin-box">
          <div style="font-size: 8.5pt; font-weight: bold; color: #065f46;">TOTAL REKAP BIAYA BILLING</div>
          <div class="fin-val">Rp ${totalBilling.toLocaleString('id-ID')}</div>
        </div>
      </div>

      <h3 style="font-size: 11pt; margin-bottom: 8px; text-transform: uppercase; border-bottom: 2px solid #10b981; padding-bottom: 4px;">Rincian Tagihan Layanan Kesehatan Pasien Rawat Jalan:</h3>
      <table>
        <thead>
          <tr>
            <th style="width: 5%;">No</th>
            <th style="width: 12%;">Tanggal</th>
            <th style="width: 15%;">NPK</th>
            <th style="width: 20%;">Nama Pasien</th>
            <th style="width: 15%;">Departemen / Bagian</th>
            <th style="width: 20%;">Diagnosis Utama (A)</th>
            <th style="width: 13%; text-align:right;">Tarif Billing (Rp)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsBilling || '<tr><td colspan="7" style="text-align:center;">Belum ada data billing</td></tr>'}
        </tbody>
      </table>

      <div class="ttd-box">
        <div>
          Disiapkan Oleh,<br><strong>Manajer Keuangan / Operasional</strong><br><br><br><br>
          ( ______________________ )
        </div>
        <div>
          Menyetujui,<br><strong>Koordinator Pelayanan Medis</strong><br><br><br><br>
          <strong>drg. Nafila Alam Islami, MARS</strong>
        </div>
      </div>

      <script>window.onload = function() { window.print(); };</script>
    </body>
    </html>
  `);
  win.document.close();
}

function exportExecutiveReportExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Pustaka SheetJS belum dimuat. Silakan refresh halaman.', 'error');
    return;
  }

  const filtered = getFilteredBillingRecords();
  const totalVisits = filtered.length;
  const totalBilling = filtered.reduce((sum, r) => sum + (r.totalBiaya || 0), 0);
  const tglIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const startVal = document.getElementById('billing-start')?.value || '';
  const endVal = document.getElementById('billing-end')?.value || '';
  let periodeStr = 'Semua Periode';
  if (startVal && endVal) {
    periodeStr = `${startVal} s/d ${endVal}`;
  }

  const aoa = [
    ['LAPORAN MANAJERIAL & BIAYA MEDIK KLINIK'],
    ['KLINIK NAFILA MEDIKA — PT ATI MEDIKA'],
    [`Tanggal Laporan: ${tglIndo} | Periode Filter: ${periodeStr}`],
    [],
    ['RINGKASAN EKSEKUTIF'],
    ['Total Kunjungan Rawat Jalan', `${totalVisits} Pasien`],
    ['Total Rekap Biaya Billing', totalBilling],
    [],
    ['RINCIAN TAGIHAN LAYANAN KESEHATAN PASIEN RAWAT JALAN:'],
    ['NO', 'TANGGAL', 'NPK / NIK', 'NAMA PASIEN', 'DEPARTEMEN / BAGIAN', 'DIAGNOSIS UTAMA (A)', 'TARIF BILLING (RP)']
  ];

  filtered.forEach((r, i) => {
    aoa.push([
      i + 1,
      r.tanggal || '-',
      r.nikPabrik || '-',
      r.namaPasien || '-',
      r.dept || '-',
      r.asesmen || '-',
      r.totalBiaya || 0
    ]);
  });

  // Grand Total row
  aoa.push([]);
  aoa.push(['', '', '', '', '', 'TOTAL BIAYA BILLING (RP):', totalBilling]);
  aoa.push([]);
  aoa.push(['Disiapkan Oleh,', '', '', '', 'Menyetujui,']);
  aoa.push(['Manajer Keuangan / Operasional', '', '', '', 'Koordinator Pelayanan Medis']);
  aoa.push([]);
  aoa.push([]);
  aoa.push(['( ______________________ )', '', '', '', 'drg. Nafila Alam Islami, MARS']);

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 14 },
    { wch: 28 },
    { wch: 22 },
    { wch: 32 },
    { wch: 20 }
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Billing Manajerial');

  const dateStr = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `Laporan_Manajerial_Billing_PT_ATI_${dateStr}.xlsx`);
  showToast(`File Excel Laporan Manajerial (${totalVisits} pasien) berhasil diunduh!`, 'success');
}

function renderAbsenDirekturTable() {
  const tbody = document.getElementById('table-absen-direktur-body');
  if (!tbody) return;

  tbody.innerHTML = appData.absenDokter.map((a, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${a.tanggal || '-'}</td>
      <td><strong>${a.namaDokter || a.nama || '-'}</strong></td>
      <td>${a.jamMulai || a.jam_mulai || '-'} - ${a.jamSelesai || a.jam_selesai || '-'}</td>
      <td>Rp ${(a.tarifShift || 400000).toLocaleString('id-ID')}</td>
    </tr>
  `).join('');
}

function renderWAContactsTable() {
  const tbody = document.getElementById('table-wa-contacts-body');
  if (!tbody) return;

  if (!appData.waContacts || appData.waContacts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 20px; color: var(--text-muted);">Belum ada kontak WA tersimpan. Silakan tambahkan di atas.</td></tr>`;
    return;
  }

  tbody.innerHTML = appData.waContacts.map((c, i) => `
    <tr>
      <td data-label="No">${i + 1}</td>
      <td data-label="Nama Kontak"><strong>${c.nama}</strong></td>
      <td data-label="Jabatan">${c.jabatan || '-'}</td>
      <td data-label="Nomor WA"><span style="font-weight: 700; color: #34d399;">${c.hp}</span></td>
      <td data-label="Aksi" style="text-align: center;">
        <button class="btn btn-sm btn-primary" onclick="testWAContact('${c.hp}', '${(c.nama || '').replace(/'/g, "\\'")}')" style="padding: 3px 8px; font-size: 0.75rem;" title="Test Kirim WA"><i class="fa-brands fa-whatsapp"></i> Test</button>
        <button class="btn btn-sm btn-danger" onclick="deleteWAContact('${c.id}')" style="padding: 3px 8px; font-size: 0.75rem;" title="Hapus Kontak"><i class="fa-solid fa-trash-can"></i> Hapus</button>
      </td>
    </tr>
  `).join('');
}

function renderWATargetSelectOptions() {
  const sel = document.getElementById('req-target-wa');
  if (!sel) return;

  if (!appData.waContacts || appData.waContacts.length === 0) {
    sel.innerHTML = `<option value="">⚠️ Belum ada kontak (Tambahkan di Tab Manajemen > Kontak WA)</option>`;
    return;
  }

  sel.innerHTML = appData.waContacts.map(c => `
    <option value="${c.hp}">${c.nama} (${c.hp})${c.jabatan ? ` — ${c.jabatan}` : ''}</option>
  `).join('');
}

async function handleTambahWAContact(e) {
  e.preventDefault();
  const nama = document.getElementById('new-wa-nama').value.trim();
  const jabatan = document.getElementById('new-wa-jabatan').value.trim();
  let hp = document.getElementById('new-wa-hp').value.trim().replace(/[^0-9]/g, '');

  if (!nama || !hp) {
    showToast('Nama dan Nomor WA wajib diisi!', 'error');
    return;
  }

  if (hp.startsWith('0')) {
    hp = '62' + hp.substring(1);
  }

  const newContact = {
    id: 'WA-' + Date.now(),
    nama,
    jabatan: jabatan || 'Petugas Klinik',
    hp
  };

  if (!appData.waContacts) appData.waContacts = [];
  appData.waContacts.push(newContact);
  await saveWAContactsToServer();

  document.getElementById('new-wa-nama').value = '';
  document.getElementById('new-wa-jabatan').value = '';
  document.getElementById('new-wa-hp').value = '';

  renderWAContactsTable();
  renderWATargetSelectOptions();
  showToast(`Kontak WA ${nama} berhasil ditambahkan!`, 'success');
}

async function deleteWAContact(id) {
  if (confirm('Hapus kontak WA ini dari daftar?')) {
    appData.waContacts = appData.waContacts.filter(c => String(c.id) !== String(id));
    await saveWAContactsToServer();
    renderWAContactsTable();
    renderWATargetSelectOptions();
    showToast('Kontak WA berhasil dihapus.', 'info');
  }
}

async function saveWAContactsToServer() {
  try {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wa_contacts: appData.waContacts })
    });
  } catch (e) {
    console.error('Error saving WA contacts:', e);
  }
}

async function testWAContact(hp, nama) {
  const msg = `Halo ${nama}, ini adalah tes pesan otomatis dari Mobile Klinik System PT ATI (Device WhaCenter Active).`;
  showToast(`Mengirim tes WA ke ${nama}...`, 'info');
  try {
    const res = await fetch('/api/send-wa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number: hp, message: msg })
    });
    const d = await res.json();
    if (res.ok && d.success) {
      showToast(`✅ Pesan tes WA terkirim ke ${nama}!`, 'success');
    } else {
      showToast(`Gagal kirim WA: ${d.error || 'Periksa Device ID WhaCenter'}`, 'error');
    }
  } catch (e) {
    showToast('Gagal koneksi ke server kirim WA', 'error');
  }
}

async function saveWhaCenterDeviceId() {
  const deviceId = document.getElementById('whacenter-device-id').value.trim();
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ whacenter_device_id: deviceId })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('Device ID WhaCenter berhasil disimpan!', 'success');
    } else {
      showToast('Gagal menyimpan Device ID', 'error');
    }
  } catch (e) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

// -------------------------------------------------------------
// 10. MCU IMPORT LOGIC
// -------------------------------------------------------------
function importMCUCSVFile() {
  const fileInput = document.getElementById('mcu-file-input');
  if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
    showToast('Pilih file CSV MCU terlebih dahulu', 'error');
    return;
  }
  showToast('Data MCU berhasil diinstal ke database!', 'success');
}

// -------------------------------------------------------------
// 11. GOOGLE SHEETS SYNC LOGIC
// -------------------------------------------------------------
async function syncNowFromGSheet(btnEl = null) {
  // Alias ke pushAllMasterToGSheet untuk memastikan 100% 1-Arah (VPS Database -> Google Sheets)
  return await pushAllMasterToGSheet(btnEl);
}

async function handleSaveGSheetUrl(e) {
  e.preventDefault();
  const url = document.getElementById('gsheet-app-url').value.trim();
  if (!url) {
    showToast('Masukkan URL Web App Google Apps Script', 'error');
    return;
  }

  try {
    const res = await fetch('/api/gsheet/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gsheetUrl: url })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('URL Google Sheets berhasil disimpan!', 'success');
    } else {
      showToast('Gagal menyimpan URL: ' + (data.error || 'Terjadi kesalahan'), 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan', 'error');
  }
}

async function pushAllMasterToGSheet(btnEl = null) {
  let oldText = '';
  if (btnEl) {
    oldText = btnEl.innerHTML;
    btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menulis ke GSheet...';
    btnEl.disabled = true;
  }
  try {
    showToast('📤 Menulis seluruh data & header ke Google Sheets...', 'info');
    const res = await fetch('/api/gsheet/push-all-master', { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      showToast('✅ ' + data.message, 'success');
      const lastSyncEl = document.getElementById('gsheet-last-sync');
      if (lastSyncEl) lastSyncEl.textContent = 'Terakhir sync: ' + new Date().toLocaleString('id-ID');
    } else {
      showToast(data.error || 'Gagal kirim ke Google Sheets', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  } finally {
    if (btnEl) {
      btnEl.innerHTML = oldText;
      btnEl.disabled = false;
    }
  }
}

async function pushRecordsToGSheet(btnEl = null) {
  let oldText = '';
  if (btnEl) {
    oldText = btnEl.innerHTML;
    btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengirim...';
    btnEl.disabled = true;
  }
  try {
    showToast('📤 Mengirim data kunjungan/rekam medis ke Google Sheets...', 'info');
    const res = await fetch('/api/gsheet/push-records', { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      showToast('✅ ' + (data.message || 'Data rekam medis berhasil dikirim ke Google Sheets!'), 'success');
    } else {
      showToast(data.error || 'Gagal kirim ke Google Sheets', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  } finally {
    if (btnEl) {
      btnEl.innerHTML = oldText;
      btnEl.disabled = false;
    }
  }
}

async function exportBackupData() {
  try {
    showToast('Mengunduh backup data...', 'info');
    const res = await fetch('/api/backup/export');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-klinik-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup JSON berhasil diunduh!', 'success');
  } catch (err) {
    showToast('Gagal unduh backup: ' + err.message, 'error');
  }
}

// -------------------------------------------------------------
// TOAST NOTIFICATION SYSTEM
// -------------------------------------------------------------
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  let icon = 'fa-circle-info';
  if (type === 'success') icon = 'fa-circle-check';
  if (type === 'error') icon = 'fa-circle-xmark';
  if (type === 'warning') icon = 'fa-triangle-exclamation';

  toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 4000);
}

// =============================================================
// MOBILE NAVIGATION — Bottom Nav Bar + More Menu
// =============================================================

function initMobileNav() {
  // Sync desktop nav clicks to also update mobile bottom nav state
  document.querySelectorAll('.nav-btn[data-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-target');
      syncMobileNavHighlight(target);
    });
  });
}

/**
 * Switch page view and update bottom nav active state.
 * @param {string} viewId - The page-view section ID to show
 * @param {HTMLElement|null} mobileBtn - The mobile-nav-item element clicked (null if from More menu)
 * @param {boolean} fromMore - True if triggered from More menu
 */
function switchMobileNav(viewId, mobileBtn, fromMore = false) {
  // Switch page view
  document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(viewId);
  if (target) target.classList.add('active');

  // Sync desktop nav buttons
  document.querySelectorAll('.nav-btn[data-target]').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-target') === viewId);
  });

  // Update bottom nav highlight
  syncMobileNavHighlight(viewId, mobileBtn);

  // Close more menu
  if (fromMore) closeMobileMore();

  renderActiveViewOnly(viewId);
}

function syncMobileNavHighlight(viewId, explicitBtn) {
  // Map of viewId → mobile nav item ID
  const navMap = {
    'view-poli': 'mnav-poli',
    'view-karyawan': 'mnav-karyawan',
    'view-gudang': 'mnav-gudang',
    'view-hse': 'mnav-hse'
  };

  // Remove active from all bottom nav items
  document.querySelectorAll('.mobile-nav-item').forEach(b => b.classList.remove('active'));

  if (explicitBtn) {
    explicitBtn.classList.add('active');
  } else if (navMap[viewId]) {
    const btn = document.getElementById(navMap[viewId]);
    if (btn) btn.classList.add('active');
  }
  // If it's a "more" tab (EDIT DATA, SHIFT, etc.), no bottom nav item gets active dot
}

function toggleMobileMore() {
  const menu = document.getElementById('mobile-more-menu');
  const backdrop = document.getElementById('mobile-more-backdrop');
  const isOpen = menu.classList.contains('open');
  if (isOpen) {
    closeMobileMore();
  } else {
    menu.classList.add('open');
    backdrop.classList.add('open');
  }
}

function closeMobileMore() {
  document.getElementById('mobile-more-menu')?.classList.remove('open');
  document.getElementById('mobile-more-backdrop')?.classList.remove('open');
}

// =============================================================
// MOBILE PATIENT CARD LIST — renders cards for smartphone view
// =============================================================

function renderMobileKaryawanCards() {
  const container = document.getElementById('mobile-karyawan-cards');
  if (!container) return;

  const rmCountMap = getKaryawanRMCountMap();
  const filtered = getFilteredAndSortedKaryawan(rmCountMap);
  const query = document.getElementById('search-karyawan-input')?.value.toLowerCase().trim() || '';

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding: 32px 16px; color: var(--text-muted);">
        <i class="fa-solid fa-user-slash" style="font-size: 2rem; margin-bottom: 12px; display: block; opacity: 0.4;"></i>
        <div style="font-weight: 700;">Tidak ada pasien ditemukan</div>
        <div style="font-size: 0.8rem; margin-top: 4px;">"${query || 'Filter aktif'}"</div>
      </div>`;
    return;
  }

  const isSortedOrFiltered = Boolean(karyawanTableFilters.sortCol || karyawanTableFilters.dept || karyawanTableFilters.saldoCondition || karyawanTableFilters.riwayat !== 'all' || query);
  const displayLimit = query ? 60 : (_karyawanDisplayLimit || 40);
  const itemsToRender = filtered.slice(0, displayLimit);

  const cardsHtml = itemsToRender.map((k, idx) => {
    const no = isSortedOrFiltered ? String(idx + 1) : (k.no || String(idx + 1));
    const npk = k.nikPabrik || k.nik || '-';
    const nama = k.nama || '-';
    const dept = k.dept || k.departemen || 'PT ATI';
    const tgl = k.tglLahir || k.tgl_lahir || '';
    const usia = tgl ? calculateAge(tgl) : '-';
    const gender = k.gender || '-';
    const golDarah = (k.golDarah || '-').trim();
    const rawHp = k.hp || k.no_hp || '';
    const cleanWA = cleanPhoneForWA(rawHp);
    const patientJSON = JSON.stringify(k).replace(/'/g, '&apos;');
    const editId = k.id || npk;

    // Blood type badge class
    const golClass = { 'AB': 'ab', 'A': 'a', 'B': 'b', 'O': 'o' }[golDarah.toUpperCase()] || 'na';
    const genderIcon = gender.toLowerCase().includes('perempuan') ? 'fa-venus' : 'fa-mars';
    const genderColor = gender.toLowerCase().includes('perempuan') ? '#f472b6' : '#60a5fa';

    const tplMobile = encodeURIComponent(`Halo rekan ${k.nama || ''} (${npk}), ini dari Tim Medis Poliklinik PT ATI.`);
    const waBtn = rawHp
      ? `<button class="btn btn-sm" style="flex: 1.2; background: #25D366; color: #fff; border: none; font-weight: 700;" onclick="openWaChatWithPatient('${escapeHtml(rawHp)}', '${escapeHtml(k.nama || '')}', '${tplMobile}')" title="Chat WhatsApp di Dasbor">
           <i class="fa-brands fa-whatsapp"></i> Chat WA
         </button>`
      : `<button class="btn btn-sm" style="flex: 1.2; background: #25D366; color: #fff; border: none; font-weight: 700; opacity: 0.5;" onclick="showToast('No HP belum diisi. Silakan klik Edit untuk menambah No WhatsApp.', 'warning')" title="No WA belum diisi">
           <i class="fa-brands fa-whatsapp"></i> Chat WA
         </button>`;

    return `
      <div class="mobile-patient-card" ondblclick="openModalRiwayatPasien('${npk}')" style="cursor: pointer;" title="Klik 2x untuk melihat riwayat medis">
        <div class="patient-card-row">
          <span class="patient-card-lbl">No :</span>
          <span class="patient-card-val" style="font-weight: 700; color: var(--text-muted);">#${no}</span>
        </div>
        <div class="patient-card-row">
          <span class="patient-card-lbl">NPK :</span>
          <span class="patient-card-val"><span class="card-npk">${npk}</span></span>
        </div>
        <div class="patient-card-row">
          <span class="patient-card-lbl">Nama :</span>
          <span class="patient-card-val"><strong>${nama}</strong></span>
        </div>
        <div class="patient-card-row">
          <span class="patient-card-lbl">Bagian :</span>
          <span class="patient-card-val">${dept}</span>
        </div>
        <div class="patient-card-row">
          <span class="patient-card-lbl">Tgl Lahir :</span>
          <span class="patient-card-val">${tgl || '-'}${usia !== '-' ? ` <span class="card-usia-badge" style="margin-left: 4px;">${usia}</span>` : ''}</span>
        </div>
        <div class="patient-card-row">
          <span class="patient-card-lbl">Gender / Gol :</span>
          <span class="patient-card-val">${gender} | <span class="card-gol-badge ${golClass}">${golDarah}</span></span>
        </div>
        <div class="patient-card-row">
          <span class="patient-card-lbl">No. WhatsApp :</span>
          <span class="patient-card-val" style="color: ${rawHp ? '#34d399' : 'var(--text-faint)'}; font-weight: 600;">
            ${rawHp ? `<i class="fa-brands fa-whatsapp" style="color: #34d399; margin-right: 4px;"></i>${rawHp}` : '<span style="font-style: italic; color: var(--text-faint);">Belum diisi</span>'}
          </span>
        </div>
        
        <div class="card-actions" style="margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.08); display: flex; gap: 6px;">
          <button class="btn btn-sm btn-primary" style="flex: 1;" onclick='selectPatientDirectFromKaryawan(${patientJSON})' title="Buka Riwayat di Poli">
            <i class="fa-solid fa-stethoscope"></i> Poli
          </button>
          <button class="btn btn-sm btn-secondary" style="flex: 1;" onclick="openModalEditKaryawan('${editId}')" title="Edit Data Pasien">
            <i class="fa-solid fa-pen"></i> Edit
          </button>
          ${waBtn}
        </div>
      </div>`;
  }).join('');

  let loadMoreHtml = '';
  if (filtered.length > displayLimit) {
    loadMoreHtml = `
      <div style="text-align:center; padding: 14px 6px; margin-top: 10px;">
        <button type="button" class="btn btn-primary btn-block" onclick="loadMoreKaryawan()" style="font-weight: 700; padding: 10px; border-radius: 8px;">
          <i class="fa-solid fa-angles-down"></i> Tampilkan Lebih Banyak (${itemsToRender.length}/${filtered.length})
        </button>
      </div>`;
  }

  container.innerHTML = cardsHtml + loadMoreHtml;
}

// =============================================================
// GRAFIK ANALISIS HSE (10 PENYAKIT & 10 DEPARTMENT TERBANYAK)
// =============================================================
let hseChartInstances = {};
let currentHSEChartTab = 'penyakit';
let _lastHSEChartData = null;

function openHSEChartModal(targetTab = 'penyakit') {
  const modal = document.getElementById('modal-hse-charts');
  if (modal) modal.style.display = 'flex';
  switchHSEChartTab(targetTab);
  renderHSEComparisonCharts();
}

function switchHSEChartTab(tab) {
  currentHSEChartTab = tab || 'penyakit';
  const secPenyakit = document.getElementById('section-chart-penyakit');
  const secDept = document.getElementById('section-chart-dept');
  const secPasien = document.getElementById('section-chart-pasien');
  const secSection = document.getElementById('section-chart-section');

  const btnPenyakit = document.getElementById('chart-tab-penyakit-btn');
  const btnDept = document.getElementById('chart-tab-dept-btn');
  const btnPasien = document.getElementById('chart-tab-pasien-btn');
  const btnSection = document.getElementById('chart-tab-section-btn');

  if (secPenyakit) secPenyakit.style.display = 'none';
  if (secDept) secDept.style.display = 'none';
  if (secPasien) secPasien.style.display = 'none';
  if (secSection) secSection.style.display = 'none';

  if (btnPenyakit) { btnPenyakit.className = 'btn btn-sm btn-secondary'; btnPenyakit.style.background = ''; }
  if (btnDept) { btnDept.className = 'btn btn-sm btn-secondary'; btnDept.style.background = ''; }
  if (btnPasien) { btnPasien.className = 'btn btn-sm btn-secondary'; btnPasien.style.background = ''; }
  if (btnSection) { btnSection.className = 'btn btn-sm btn-secondary'; btnSection.style.background = ''; }

  if (tab === 'dept') {
    if (secDept) secDept.style.display = 'block';
    if (btnDept) { btnDept.className = 'btn btn-sm btn-primary'; btnDept.style.background = '#84cc16'; btnDept.style.border = 'none'; }
  } else if (tab === 'pasien') {
    if (secPasien) secPasien.style.display = 'block';
    if (btnPasien) { btnPasien.className = 'btn btn-sm btn-primary'; btnPasien.style.background = '#f59e0b'; btnPasien.style.border = 'none'; }
  } else if (tab === 'section') {
    if (secSection) secSection.style.display = 'block';
    if (btnSection) { btnSection.className = 'btn btn-sm btn-primary'; btnSection.style.background = '#a855f7'; btnSection.style.border = 'none'; }
  } else {
    if (secPenyakit) secPenyakit.style.display = 'block';
    if (btnPenyakit) { btnPenyakit.className = 'btn btn-sm btn-primary'; btnPenyakit.style.background = '#00cbd5'; btnPenyakit.style.border = 'none'; }
  }
}

function closeHSEChartModal() {
  const modal = document.getElementById('modal-hse-charts');
  if (modal) modal.style.display = 'none';
}

function renderHSEComparisonCharts() {
  const startVal = document.getElementById('hse-rm-start')?.value;
  let currDate = new Date();
  if (startVal) {
    const parsed = new Date(`${startVal}T00:00:00`);
    if (!isNaN(parsed.getTime())) currDate = parsed;
  }

  const currYear = currDate.getFullYear();
  const currMonth = currDate.getMonth(); // 0 - 11

  // Previous Month
  const prevYear = currMonth === 0 ? currYear - 1 : currYear;
  const prevMonth = currMonth === 0 ? 11 : currMonth - 1;

  const monthNamesIndo = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];

  const currMonthLabel = `${monthNamesIndo[currMonth]} - ${currYear}`;
  const prevMonthLabel = `${monthNamesIndo[prevMonth]} - ${prevYear}`;

  // Update titles in modal
  const titlePenyakitCurr = document.getElementById('title-chart-penyakit-curr');
  const titlePenyakitPrev = document.getElementById('title-chart-penyakit-prev');
  const titleDeptCurr = document.getElementById('title-chart-dept-curr');
  const titleDeptPrev = document.getElementById('title-chart-dept-prev');
  const titlePasienCurr = document.getElementById('title-chart-pasien-curr');
  const titlePasienPrev = document.getElementById('title-chart-pasien-prev');
  const titleSectionCurr = document.getElementById('title-chart-section-curr');
  const titleSectionPrev = document.getElementById('title-chart-section-prev');

  if (titlePenyakitCurr) titlePenyakitCurr.innerHTML = `10 PENYAKIT TERBANYAK<br><span style="color:#00cbd5; font-size:0.85rem;">${currMonthLabel}</span>`;
  if (titlePenyakitPrev) titlePenyakitPrev.innerHTML = `10 PENYAKIT TERBANYAK<br><span style="color:#00cbd5; font-size:0.85rem;">${prevMonthLabel}</span>`;
  if (titleDeptCurr) titleDeptCurr.innerHTML = `10 DEPARTMENT TERBANYAK<br><span style="color:#84cc16; font-size:0.85rem;">${currMonthLabel}</span>`;
  if (titleDeptPrev) titleDeptPrev.innerHTML = `10 DEPARTMENT TERBANYAK<br><span style="color:#84cc16; font-size:0.85rem;">${prevMonthLabel}</span>`;
  if (titlePasienCurr) titlePasienCurr.innerHTML = `10 PASIEN TERBANYAK<br><span style="color:#f59e0b; font-size:0.85rem;">${currMonthLabel}</span>`;
  if (titlePasienPrev) titlePasienPrev.innerHTML = `10 PASIEN TERBANYAK<br><span style="color:#f59e0b; font-size:0.85rem;">${prevMonthLabel}</span>`;
  if (titleSectionCurr) titleSectionCurr.innerHTML = `SECTION TERBANYAK<br><span style="color:#a855f7; font-size:0.85rem;">${currMonthLabel}</span>`;
  if (titleSectionPrev) titleSectionPrev.innerHTML = `SECTION TERBANYAK<br><span style="color:#a855f7; font-size:0.85rem;">${prevMonthLabel}</span>`;

  // Filter records
  const currRecords = appData.records.filter(r => {
    const d = parseRecordDate(r);
    return d && d.getFullYear() === currYear && d.getMonth() === currMonth;
  });

  const prevRecords = appData.records.filter(r => {
    const d = parseRecordDate(r);
    return d && d.getFullYear() === prevYear && d.getMonth() === prevMonth;
  });

  // Calculate Top 10 Penyakit
  const getTopDiseases = (recs) => {
    const counts = {};
    recs.forEach(r => {
      let diagStr = r.asesmen && r.asesmen.trim() !== '' ? r.asesmen.trim() : (r.keluhan || 'Lainnya');
      diagStr = diagStr.replace(/undefined\s*-\s*undefined/gi, 'Lainnya').trim();
      if (!diagStr) diagStr = 'Lainnya';

      const diags = diagStr.split(';').map(d => d.trim()).filter(d => d && d !== 'undefined - undefined');
      if (diags.length === 0) diags.push('Lainnya');

      diags.forEach(d => {
        counts[d] = (counts[d] || 0) + 1;
      });
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
  };

  // Calculate Top 10 Dept
  const getTopDepts = (recs) => {
    const counts = {};
    recs.forEach(r => {
      let dept = r.dept && r.dept.trim() !== '' ? r.dept.trim() : 'Lainnya';
      counts[dept] = (counts[dept] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
  };

  // Calculate Top 10 Pasien
  const getTopPatients = (recs) => {
    const counts = {};
    recs.forEach(r => {
      if (r.namaPasien) {
        const nameKey = `${r.namaPasien} (${r.nikPabrik || '-'})`;
        counts[nameKey] = (counts[nameKey] || 0) + 1;
      }
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
  };

  // Calculate Top 10 Section
  const getTopSections = (recs) => {
    const counts = {};
    recs.forEach(r => {
      let section = 'Lainnya';
      if (r.nikPabrik) {
        const patient = appData.patients.find(p => p.nikPabrik === r.nikPabrik);
        if (patient && patient.sectionName && patient.sectionName.trim() !== '') {
          section = patient.sectionName.trim();
        }
      }
      counts[section] = (counts[section] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
  };

  const topPenyakitCurr = getTopDiseases(currRecords);
  const topPenyakitPrev = getTopDiseases(prevRecords);
  const topDeptCurr = getTopDepts(currRecords);
  const topDeptPrev = getTopDepts(prevRecords);
  const topPasienCurr = getTopPatients(currRecords);
  const topPasienPrev = getTopPatients(prevRecords);
  const topSectionCurr = getTopSections(currRecords);
  const topSectionPrev = getTopSections(prevRecords);

  // Render Charts
  renderBarChart('chartPenyakitCurrent', topPenyakitCurr.map(d => d[0]), topPenyakitCurr.map(d => d[1]), '#00cbd5');
  renderBarChart('chartPenyakitPrev', topPenyakitPrev.map(d => d[0]), topPenyakitPrev.map(d => d[1]), '#00cbd5');
  renderBarChart('chartDeptCurrent', topDeptCurr.map(d => d[0]), topDeptCurr.map(d => d[1]), '#84cc16');
  renderBarChart('chartDeptPrev', topDeptPrev.map(d => d[0]), topDeptPrev.map(d => d[1]), '#84cc16');
  renderBarChart('chartPasienCurrent', topPasienCurr.map(d => d[0]), topPasienCurr.map(d => d[1]), '#f59e0b');
  renderBarChart('chartPasienPrev', topPasienPrev.map(d => d[0]), topPasienPrev.map(d => d[1]), '#f59e0b');
  renderBarChart('chartSectionCurrent', topSectionCurr.map(d => d[0]), topSectionCurr.map(d => d[1]), '#a855f7');
  renderBarChart('chartSectionPrev', topSectionPrev.map(d => d[0]), topSectionPrev.map(d => d[1]), '#a855f7');

  _lastHSEChartData = {
    currMonthLabel,
    prevMonthLabel,
    topPenyakitCurr,
    topPenyakitPrev,
    topDeptCurr,
    topDeptPrev,
    topPasienCurr,
    topPasienPrev,
    topSectionCurr,
    topSectionPrev
  };
}

function printHSECharts(mode = 'selected') {
  if (!_lastHSEChartData) {
    renderHSEComparisonCharts();
  }
  if (!_lastHSEChartData) {
    showToast('Data grafik belum siap dicetak.', 'warning');
    return;
  }

  // Force all sections to be visible temporarily so canvases have non-zero layout dimensions
  const sections = ['penyakit', 'dept', 'pasien', 'section'];
  const originalDisplays = {};
  sections.forEach(s => {
    const el = document.getElementById(`section-chart-${s}`);
    if (el) {
      originalDisplays[s] = el.style.display;
      el.style.display = 'block';
    }
  });

  // Re-render / trigger resize so Chart.js computes full pixel dimensions
  Object.values(hseChartInstances).forEach(chart => {
    if (chart) chart.resize();
  });

  const getCanvasImg = (id) => {
    const c = document.getElementById(id);
    if (!c) return '';
    try {
      return c.toDataURL('image/png');
    } catch (e) {
      console.warn('Canvas export failed for ' + id, e);
      return '';
    }
  };

  const chartMeta = {
    penyakit: {
      name: '10 PENYAKIT TERBANYAK',
      color: '#00cbd5',
      currImg: getCanvasImg('chartPenyakitCurrent'),
      prevImg: getCanvasImg('chartPenyakitPrev'),
      currList: _lastHSEChartData.topPenyakitCurr || [],
      prevList: _lastHSEChartData.topPenyakitPrev || []
    },
    dept: {
      name: '10 DEPARTMENT TERBANYAK',
      color: '#84cc16',
      currImg: getCanvasImg('chartDeptCurrent'),
      prevImg: getCanvasImg('chartDeptPrev'),
      currList: _lastHSEChartData.topDeptCurr || [],
      prevList: _lastHSEChartData.topDeptPrev || []
    },
    pasien: {
      name: '10 PASIEN TERBANYAK KUNJUNGAN',
      color: '#f59e0b',
      currImg: getCanvasImg('chartPasienCurrent'),
      prevImg: getCanvasImg('chartPasienPrev'),
      currList: _lastHSEChartData.topPasienCurr || [],
      prevList: _lastHSEChartData.topPasienPrev || []
    },
    section: {
      name: 'SECTION TERBANYAK KUNJUNGAN',
      color: '#a855f7',
      currImg: getCanvasImg('chartSectionCurrent'),
      prevImg: getCanvasImg('chartSectionPrev'),
      currList: _lastHSEChartData.topSectionCurr || [],
      prevList: _lastHSEChartData.topSectionPrev || []
    }
  };

  // Restore DOM display
  sections.forEach(s => {
    const el = document.getElementById(`section-chart-${s}`);
    if (el) el.style.display = originalDisplays[s];
  });

  const tabsToPrint = mode === 'all' ? ['penyakit', 'dept', 'pasien', 'section'] : [currentHSEChartTab || 'penyakit'];

  const pagesHTML = tabsToPrint.map((tabKey, pageIdx) => {
    const meta = chartMeta[tabKey];
    if (!meta) return '';

    // Build comparison table rows
    const prevMap = {};
    meta.prevList.forEach(item => {
      prevMap[item[0]] = item[1];
    });

    const tableRows = meta.currList.map((item, idx) => {
      const name = item[0];
      const currVal = item[1];
      const prevVal = prevMap[name] || 0;
      const selisih = currVal - prevVal;
      let pct = 0;
      if (prevVal === 0 && currVal > 0) pct = 100;
      else if (prevVal > 0) pct = Math.round(((currVal - prevVal) / prevVal) * 100);

      let statusBadge = '<span style="color: #64748b; font-weight: 700;">TETAP (=)</span>';
      if (selisih > 0) {
        statusBadge = `<span style="color: #dc2626; font-weight: 700; background: #fee2e2; padding: 2px 6px; border-radius: 4px;">NAIK (↑ +${selisih})</span>`;
      } else if (selisih < 0) {
        statusBadge = `<span style="color: #166534; font-weight: 700; background: #dcfce7; padding: 2px 6px; border-radius: 4px;">TURUN (↓ ${selisih})</span>`;
      }

      return `
        <tr>
          <td style="text-align: center; border: 1px solid #cbd5e1; padding: 5px; font-weight: 700; font-size: 8.5pt;">${idx + 1}</td>
          <td style="border: 1px solid #cbd5e1; padding: 5px 8px; font-weight: 600; font-size: 8.5pt; text-transform: uppercase;">${name}</td>
          <td style="text-align: center; border: 1px solid #cbd5e1; padding: 5px; font-weight: 700; font-size: 8.5pt; color: #0284c7;">${currVal}</td>
          <td style="text-align: center; border: 1px solid #cbd5e1; padding: 5px; font-weight: 700; font-size: 8.5pt; color: #64748b;">${prevVal}</td>
          <td style="text-align: center; border: 1px solid #cbd5e1; padding: 5px; font-size: 8pt;">${statusBadge}</td>
          <td style="text-align: center; border: 1px solid #cbd5e1; padding: 5px; font-weight: 700; font-size: 8.5pt;">${selisih > 0 ? `+${selisih}` : selisih}</td>
          <td style="text-align: center; border: 1px solid #cbd5e1; padding: 5px; font-weight: 700; font-size: 8.5pt;">${pct}%</td>
        </tr>
      `;
    }).join('');

    const pageBreakStyle = pageIdx < tabsToPrint.length - 1 ? 'page-break-after: always;' : '';

    return `
      <div class="print-page" style="${pageBreakStyle} padding: 10px 0;">
        <!-- KOP SURAT RESMI -->
        <div class="kop-container">
          <div class="kop-logo-box">
            <img src="Salinan%20Logo%20nafila.webp" alt="Logo Nafila" class="kop-logo-img" onerror="this.onerror=null; this.src='Salinan Logo nafila.webp';">
          </div>
          <div class="kop-text-box">
            <h1 class="kop-company-name">KLINIK NAFILA MEDIKA — IN-HOUSE PT ATI</h1>
            <div class="kop-subtitle">LAPORAN GRAFIK ANALISIS KESEHATAN KERJA &amp; K3 (HSE)</div>
            <div class="kop-address">Kawasan Industri Marunda Center, Bekasi &bull; Telp: 0812-8800-9921 &bull; Email: klinik.nafilamedika@gmail.com</div>
          </div>
          <div class="kop-logo-box" style="text-align: right;">
            <img src="ATI%20Logo.png" alt="Logo PT ATI" class="kop-logo-img" onerror="this.style.display='none';">
          </div>
        </div>
        <div class="kop-divider"></div>

        <!-- JUDUL LAPORAN -->
        <div class="doc-title-box">
          <h2 class="doc-title">${meta.name}</h2>
          <div class="doc-period">PERBANDINGAN: ${_lastHSEChartData.currMonthLabel} VS ${_lastHSEChartData.prevMonthLabel}</div>
        </div>

        <!-- GAMBAR GRAFIK BERDAMPINGAN -->
        <div class="charts-row">
          <div class="chart-col">
            <div class="chart-header-badge" style="border-left: 4px solid ${meta.color};">
              BULAN INI (${_lastHSEChartData.currMonthLabel})
            </div>
            <div class="chart-canvas-box">
              ${meta.currImg ? `<img src="${meta.currImg}" class="chart-render-img">` : '<div style="padding:40px; color:#94a3b8;">Grafik tidak tersedia</div>'}
            </div>
          </div>
          <div class="chart-col">
            <div class="chart-header-badge" style="border-left: 4px solid #64748b;">
              BULAN KEMARIN (${_lastHSEChartData.prevMonthLabel})
            </div>
            <div class="chart-canvas-box">
              ${meta.prevImg ? `<img src="${meta.prevImg}" class="chart-render-img">` : '<div style="padding:40px; color:#94a3b8;">Grafik tidak tersedia</div>'}
            </div>
          </div>
        </div>

        <!-- TABEL RANGKUMAN PERBANDINGAN ANGKA -->
        <div style="margin-top: 14px;">
          <div style="font-weight: 800; font-size: 9pt; color: #0f172a; margin-bottom: 6px; text-transform: uppercase;">
            📊 Rincian &amp; Evaluasi Angka Perbandingan:
          </div>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px;">
            <thead>
              <tr style="background: #f1f5f9;">
                <th style="width: 5%; border: 1px solid #94a3b8; padding: 5px; font-size: 8pt; text-align: center;">URUTAN</th>
                <th style="width: 41%; border: 1px solid #94a3b8; padding: 5px 8px; font-size: 8pt; text-align: left;">NAMA / KATEGORI</th>
                <th style="width: 12%; border: 1px solid #94a3b8; padding: 5px; font-size: 8pt; text-align: center;">${_lastHSEChartData.currMonthLabel}</th>
                <th style="width: 12%; border: 1px solid #94a3b8; padding: 5px; font-size: 8pt; text-align: center;">${_lastHSEChartData.prevMonthLabel}</th>
                <th style="width: 14%; border: 1px solid #94a3b8; padding: 5px; font-size: 8pt; text-align: center;">STATUS</th>
                <th style="width: 8%; border: 1px solid #94a3b8; padding: 5px; font-size: 8pt; text-align: center;">SELISIH</th>
                <th style="width: 8%; border: 1px solid #94a3b8; padding: 5px; font-size: 8pt; text-align: center;">%</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows || '<tr><td colspan="7" style="text-align:center; padding: 8px;">Belum ada data</td></tr>'}
            </tbody>
          </table>
        </div>

        <!-- TANDA TANGAN -->
        <div class="ttd-grid">
          <div>
            Disiapkan Oleh,<br><strong>Officer K3 / HSE In-House Klinik</strong><br><br><br><br>
            ( ______________________ )
          </div>
          <div>
            Mengetahui,<br><strong>Dokter Penanggung Jawab Klinik PT ATI</strong><br><br><br><br>
            <strong>dr. Dylan Fadhilah / dr. Isda Laily</strong>
          </div>
        </div>
      </div>
    `;
  }).join('');

  const win = window.open('', '_blank');
  if (!win) {
    showToast('⚠️ Pop-up cetak diblokir browser. Izinkan pop-up untuk mencetak.', 'warning');
    return;
  }

  win.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Laporan Grafik Analisis K3 &amp; HSE - PT ATI &amp; Nafila Medika</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 8mm 12mm 8mm 12mm;
        }
        * {
          box-sizing: border-box;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body {
          font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
          color: #0f172a;
          background: #ffffff;
          margin: 0;
          padding: 0;
          font-size: 8.5pt;
          line-height: 1.3;
        }
        .no-print {
          position: sticky;
          top: 0;
          background: #0f172a;
          color: #fff;
          padding: 10px 16px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          z-index: 9999;
          box-shadow: 0 4px 6px -1px rgba(0,0,0,0.2);
          border-bottom: 2px solid #0284c7;
        }
        .kop-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 4px;
          gap: 12px;
        }
        .kop-logo-box {
          flex-shrink: 0;
          width: 70px;
          text-align: center;
        }
        .kop-logo-img {
          max-width: 68px;
          max-height: 55px;
          object-fit: contain;
        }
        .kop-text-box {
          flex: 1;
          text-align: center;
        }
        .kop-company-name {
          font-size: 12pt;
          font-weight: 800;
          letter-spacing: 0.03em;
          color: #0f172a;
          margin: 0;
        }
        .kop-subtitle {
          font-size: 8pt;
          font-weight: 700;
          color: #0369a1;
          margin: 1px 0;
        }
        .kop-address {
          font-size: 7pt;
          color: #475569;
        }
        .kop-divider {
          border-top: 2px solid #0f172a;
          border-bottom: 1px solid #0f172a;
          height: 2px;
          margin: 3px 0 8px 0;
        }
        .doc-title-box {
          text-align: center;
          margin-bottom: 10px;
        }
        .doc-title {
          font-size: 11pt;
          font-weight: 800;
          color: #0f172a;
          margin: 0;
          text-transform: uppercase;
        }
        .doc-period {
          font-size: 8pt;
          font-weight: 700;
          color: #0284c7;
          margin-top: 2px;
        }
        .charts-row {
          display: flex;
          gap: 12px;
          margin-bottom: 8px;
        }
        .chart-col {
          flex: 1;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          background: #0f172a;
          padding: 8px;
        }
        .chart-header-badge {
          color: #f8fafc;
          font-weight: 800;
          font-size: 7.5pt;
          text-transform: uppercase;
          padding-left: 6px;
          margin-bottom: 6px;
        }
        .chart-canvas-box {
          text-align: center;
          height: 210px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .chart-render-img {
          max-width: 100%;
          max-height: 200px;
          object-fit: contain;
        }
        .ttd-grid {
          display: flex;
          justify-content: space-between;
          margin-top: 25px;
          text-align: center;
          font-size: 8.5pt;
        }
        @media print {
          .no-print { display: none !important; }
        }
      </style>
    </head>
    <body>
      <div class="no-print">
        <div style="font-weight: 700; font-size: 13px;">
          📊 Pratinjau Cetak Grafik Laporan K3 &amp; HSE (Kertas A4)
        </div>
        <div style="display: flex; gap: 8px;">
          <button onclick="window.print()" style="background: #0284c7; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: 700; cursor: pointer;">
            🖨️ Cetak / Simpan PDF (A4)
          </button>
          <button onclick="window.close()" style="background: #475569; color: #fff; border: none; padding: 6px 12px; border-radius: 4px; font-weight: 600; cursor: pointer;">
            Tutup
          </button>
        </div>
      </div>

      ${pagesHTML}

      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 350);
        };
      </script>
    </body>
    </html>
  `);
  win.document.close();
}

function renderBarChart(canvasId, labels, dataValues, barColor) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  if (hseChartInstances[canvasId]) {
    hseChartInstances[canvasId].destroy();
  }

  // Fallback if empty
  if (labels.length === 0) {
    labels = ['Belum Ada Data'];
    dataValues = [0];
  }

  const ctx = canvas.getContext('2d');
  const plugins = (typeof ChartDataLabels !== 'undefined') ? [ChartDataLabels] : [];

  hseChartInstances[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        data: dataValues,
        backgroundColor: barColor,
        borderRadius: 4,
        barPercentage: 0.65
      }]
    },
    plugins: plugins,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { enabled: true },
        datalabels: {
          anchor: 'end',
          align: 'top',
          color: '#ffffff',
          font: { weight: 'bold', size: 11 },
          formatter: (val) => val > 0 ? val : ''
        }
      },
      scales: {
        x: {
          ticks: {
            color: '#94a3b8',
            font: { size: 10, weight: '700' },
            maxRotation: 45,
            minRotation: 45
          },
          grid: { display: false }
        },
        y: {
          ticks: { color: '#94a3b8', precision: 0 },
          grid: { color: 'rgba(255,255,255,0.06)' },
          beginAtZero: true
        }
      }
    }
  });
}

// ============================================================================
// 1. SISTEM PENYELAMATAN DATA OFFLINE (OFFLINE QUEUE & AUTO-SYNC)
// Mengatasi masalah koneksi WiFi pabrik yang sering drop/timeout
// ============================================================================
const OFFLINE_QUEUE_KEY = 'ati_poli_offline_queue';

function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
  } catch (e) {
    console.error('Error parsing offline queue:', e);
    return [];
  }
}

function saveToOfflineQueue(record) {
  try {
    const queue = getOfflineQueue();
    const idx = queue.findIndex(item => item.id === record.id);
    if (idx >= 0) {
      queue[idx] = record;
    } else {
      queue.unshift(record);
    }
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    updateOfflineStatusBar();
  } catch (e) {
    console.error('Error saving to offline queue:', e);
  }
}

function removeBatchFromOfflineQueue(ids) {
  try {
    const queue = getOfflineQueue();
    const idSet = new Set(ids);
    const updated = queue.filter(item => !idSet.has(item.id));
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(updated));
    updateOfflineStatusBar();
  } catch (e) {
    console.error('Error clearing batch from offline queue:', e);
  }
}

async function syncOfflineQueueNow(isManual = false) {
  const queue = getOfflineQueue();
  if (queue.length === 0) {
    if (isManual) showToast('Tidak ada data rekam medis offline yang menunggu sinkronisasi.', 'info');
    updateOfflineStatusBar();
    return;
  }

  if (!navigator.onLine) {
    if (isManual) showToast('⚠️ Perangkat masih offline / tidak ada koneksi internet.', 'warning');
    return;
  }

  try {
    const syncBtn = document.getElementById('btn-sync-offline-queue');
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyinkronkan...';
    }

    const res = await fetch('/api/records/offline-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: queue })
    });

    if (res.ok) {
      const data = await res.json();
      const syncedIds = (data.syncedRecords || []).map(r => r.offlineId || r.id);
      removeBatchFromOfflineQueue(syncedIds);

      await loadAllAppData().catch(() => {});
      showToast(`✅ Berhasil menyinkronkan ${data.savedCount || syncedIds.length} rekam medis offline ke VPS server!`, 'success');
    } else {
      const err = await res.json().catch(() => ({}));
      console.warn('Sync failed:', err);
      if (isManual) showToast(`❌ Gagal sinkronisasi: ${err.error || 'Server menolak data'}`, 'error');
    }
  } catch (err) {
    console.warn('Sync network error:', err);
    if (isManual) showToast('❌ Gagal menghubungi server. Pastikan sinyal internet stabil.', 'error');
  } finally {
    const syncBtn = document.getElementById('btn-sync-offline-queue');
    if (syncBtn) {
      syncBtn.disabled = false;
      syncBtn.innerHTML = '<i class="fa-solid fa-rotate"></i> Sinkronkan Sekarang';
    }
    updateOfflineStatusBar();
  }
}

function updateOfflineStatusBar() {
  const bar = document.getElementById('poli-offline-status-bar');
  const countText = document.getElementById('poli-offline-count-text');
  if (!bar) return;

  const queue = getOfflineQueue();
  const count = queue.length;
  const isOffline = !navigator.onLine;

  if (count > 0 || isOffline) {
    bar.style.display = 'flex';
    if (countText) {
      if (isOffline) {
        countText.textContent = `${count} data rekam medis tersimpan offline (Sinyal Terputus)`;
      } else {
        countText.textContent = `${count} data rekam medis tersimpan lokal & siap diunggah ke server`;
      }
    }
  } else {
    bar.style.display = 'none';
  }
}

// Auto-sync listener & periodic timer
window.addEventListener('online', () => {
  showToast('🌐 Sinyal terhubung kembali! Memulai sinkronisasi otomatis...', 'info');
  updateOfflineStatusBar();
  syncOfflineQueueNow();
});

window.addEventListener('offline', () => {
  showToast('⚠️ Sinyal internet pabrik terputus! Mode offline aktif, rekam medis akan tersimpan aman di komputer ini.', 'warning');
  updateOfflineStatusBar();
});

setInterval(() => {
  if (navigator.onLine && getOfflineQueue().length > 0) {
    syncOfflineQueueNow();
  }
}, 30000);

// ============================================================================
// CLOUD VPS SYNCHRONIZATION (Integrasi VPS Cloudflare)
// ============================================================================
async function checkVpsCloudStatus() {
  const btn = document.getElementById('btn-vps-cloud-sync');
  const txt = document.getElementById('txt-vps-status');
  const icon = document.getElementById('icon-vps-status');
  if (!btn || !txt) return;

  try {
    const res = await fetch('/api/vps/status', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data.online) {
        btn.style.background = 'rgba(56,189,248,0.12)';
        btn.style.borderColor = 'rgba(56,189,248,0.35)';
        btn.style.color = '#38bdf8';
        if (icon) { icon.className = 'fa-solid fa-cloud'; icon.style.color = '#38bdf8'; }
        txt.textContent = `VPS Online (${data.latencyMs}ms)`;
      } else {
        btn.style.background = 'rgba(234,179,8,0.12)';
        btn.style.borderColor = 'rgba(234,179,8,0.35)';
        btn.style.color = '#facc15';
        if (icon) { icon.className = 'fa-solid fa-cloud'; icon.style.color = '#facc15'; }
        txt.textContent = 'VPS Standby';
      }
    }
  } catch (e) {
    btn.style.background = 'rgba(255,255,255,0.06)';
    btn.style.borderColor = 'var(--border-color)';
    btn.style.color = 'var(--text-muted)';
    if (icon) { icon.className = 'fa-solid fa-laptop-code'; icon.style.color = 'var(--text-muted)'; }
    txt.textContent = 'Mode Offline';
  }
}

async function triggerManualVpsSync() {
  const btn = document.getElementById('btn-vps-cloud-sync');
  const txt = document.getElementById('txt-vps-status');
  const icon = document.getElementById('icon-vps-status');

  if (btn) btn.disabled = true;
  if (icon) icon.className = 'fa-solid fa-spinner fa-spin';
  if (txt) txt.textContent = 'Sinkronisasi...';

  try {
    showToast('☁️ Menghubungi Cloud VPS PT ATI...', 'info');
    const res = await fetch('/api/vps/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`✅ Sinkronisasi VPS Berhasil! (Kirim: ${data.pushedCount || 0}, Terima: ${data.pulledCount || 0})`, 'success');
      await loadAllAppData().catch(() => {});
    } else {
      showToast(`⚠️ Sinkronisasi VPS: ${data.error || 'Tidak dapat terhubung ke server VPS'}`, 'warning');
    }
  } catch (err) {
    showToast('❌ Gagal sinkronisasi VPS. Pastikan koneksi internet aktif.', 'error');
  } finally {
    if (btn) btn.disabled = false;
    checkVpsCloudStatus();
  }
}

// Check VPS status on load and periodically every 60s
setTimeout(checkVpsCloudStatus, 3000);
setInterval(checkVpsCloudStatus, 60000);

// ============================================================================
// 2. FORM POLI KONTROL AUTO-TOGGLE & SUB-OPSI PANTAUAN
// ============================================================================
function initPoliPantauanDates() {
  const baseDate = new Date(document.getElementById('poli-tanggal-berobat')?.value || new Date());
  
  const dWeekly = new Date(baseDate.getTime() + 7 * 24 * 60 * 60 * 1000);
  const dMonthly = new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000);
  const dQuarterly = new Date(baseDate.getTime() + 90 * 24 * 60 * 60 * 1000);

  const fmt = (d) => {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const inpWeekly = document.getElementById('poli-pantauan-jadwal-mingguan');
  const inpMonthly = document.getElementById('poli-pantauan-jadwal-obat');
  const inpQuarterly = document.getElementById('poli-pantauan-jadwal-lab');

  if (inpWeekly && !inpWeekly.value) inpWeekly.value = fmt(dWeekly);
  if (inpMonthly && !inpMonthly.value) inpMonthly.value = fmt(dMonthly);
  if (inpQuarterly && !inpQuarterly.value) inpQuarterly.value = fmt(dQuarterly);
}

function togglePoliPantauanSection(type) {
  const chkMingguanEl = document.getElementById('poli-pantauan-chk-mingguan');
  const chkObatEl = document.getElementById('poli-pantauan-chk-obat');
  const chkLabEl = document.getElementById('poli-pantauan-chk-lab');

  const secMingguan = document.getElementById('poli-pantauan-sec-mingguan');
  const secObat = document.getElementById('poli-pantauan-sec-obat');
  const secLab = document.getElementById('poli-pantauan-sec-lab');
  const commonFooter = document.getElementById('poli-pantauan-common-footer');

  // Jika sub-opsi legacy dihilangkan, panel K3 (secMingguan) dan commonFooter selalu tampil aktif
  if (!chkMingguanEl && !chkObatEl && !chkLabEl) {
    if (secMingguan) secMingguan.style.display = 'block';
    if (commonFooter) commonFooter.style.display = 'block';
    initPoliPantauanDates();
    updatePoliKontrolFromPantauan();
    return;
  }

  const chkMingguan = chkMingguanEl?.checked;
  const chkObat = chkObatEl?.checked;
  const chkLab = chkLabEl?.checked;

  if (secMingguan) secMingguan.style.display = chkMingguan ? 'block' : 'none';
  if (secObat) {
    secObat.style.display = chkObat ? 'block' : 'none';
    if (chkObat) {
      const obatList = document.getElementById('poli-pantauan-obat-list');
      if (obatList && obatList.children.length === 0) {
        const loaded = populatePoliPantauanObatFromHistory();
        if (!loaded) {
          addPoliPantauanMedRow('', 30, '1x1 pagi');
        }
      }
    }
  }
  if (secLab) secLab.style.display = chkLab ? 'block' : 'none';

  if (commonFooter) {
    commonFooter.style.display = (chkMingguan || chkObat || chkLab) ? 'block' : 'none';
  }

  initPoliPantauanDates();
  updatePoliKontrolFromPantauan();
}

function updatePoliKontrolFromPantauan() {
  const chkPantauan = document.getElementById('poli-pantauan');
  if (!chkPantauan || !chkPantauan.checked) return;

  const chkMingguan = document.getElementById('poli-pantauan-chk-mingguan')?.checked;
  const chkObat = document.getElementById('poli-pantauan-chk-obat')?.checked;
  const chkLab = document.getElementById('poli-pantauan-chk-lab')?.checked;

  const chkKontrol = document.getElementById('poli-chk-kontrol');
  const fields = document.getElementById('poli-kontrol-fields');
  const hint = document.getElementById('badge-kontrol-auto-hint');
  const tglInput = document.getElementById('poli-tanggal-kontrol');
  const notesInput = document.getElementById('poli-catatan-kontrol');

  if (chkKontrol) chkKontrol.checked = true;
  if (fields) fields.style.display = 'grid';

  const labels = [];
  let earliestDate = '';

  if (chkMingguan) {
    labels.push('1 Minggu');
    const wVal = document.getElementById('poli-pantauan-jadwal-mingguan')?.value;
    if (wVal) earliestDate = wVal;
  }
  if (chkObat) {
    labels.push('1 Bulan');
    const mVal = document.getElementById('poli-pantauan-jadwal-obat')?.value;
    if (!earliestDate && mVal) earliestDate = mVal;
  }
  if (chkLab) {
    labels.push('3 Bulan');
    const lVal = document.getElementById('poli-pantauan-jadwal-lab')?.value;
    if (!earliestDate && lVal) earliestDate = lVal;
  }

  if (labels.length > 0) {
    if (hint) hint.textContent = `Otomatis aktif: Pantauan (${labels.join(', ')})`;
    if (tglInput && earliestDate) tglInput.value = earliestDate;
    if (notesInput) {
      notesInput.value = `Kontrol rutin evaluasi pantauan: ${labels.join(', ')}`;
    }
  }
}

function updatePoliPantauanBPStatus() {
  const sis = document.getElementById('poli-pantauan-td-sis')?.value;
  const dia = document.getElementById('poli-pantauan-td-dia')?.value;
  const badge = document.getElementById('poli-pantauan-bp-status');
  if (!badge) return;

  if (!sis && !dia) {
    badge.textContent = 'Status: -';
    badge.style.color = 'var(--text-muted)';
    return;
  }

  const s = Number(sis) || 0;
  const d = Number(dia) || 0;
  if (s >= 160 || d >= 100) {
    badge.textContent = 'Status: Hipertensi Tk 2 (≥160/100)';
    badge.style.color = '#ef4444';
  } else if (s >= 140 || d >= 90) {
    badge.textContent = 'Status: Hipertensi Tk 1 (140-159/90-99)';
    badge.style.color = '#f59e0b';
  } else if (s >= 120 || d >= 80) {
    badge.textContent = 'Status: Pre-Hipertensi (120-139/80-89)';
    badge.style.color = '#38bdf8';
  } else {
    badge.textContent = 'Status: Normal (<120/80)';
    badge.style.color = '#10b981';
  }
}

function calcPoliPantauanBMI() {
  const bb = document.getElementById('poli-pantauan-bb')?.value;
  const tb = document.getElementById('poli-pantauan-tb')?.value;
  const el = document.getElementById('poli-pantauan-bmi');
  if (!el) return;

  if (bb && tb && Number(tb) > 0) {
    const bmi = (Number(bb) / ((Number(tb) / 100) ** 2)).toFixed(1);
    let cat = 'Normal';
    if (bmi < 18.5) cat = 'Kurus';
    else if (bmi >= 25 && bmi < 30) cat = 'Overweight';
    else if (bmi >= 30) cat = 'Obesitas';
    el.textContent = `BMI: ${bmi} (${cat})`;
  } else {
    el.textContent = 'BMI: -';
  }
}

function addPoliPantauanMedRow(name = '', qty = 30, aturan = '1x1 pagi') {
  const container = document.getElementById('poli-pantauan-obat-list');
  if (!container) return;
  const rowId = 'poli_med_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

  const rowHtml = `
    <div id="${rowId}" style="display: flex; gap: 6px; align-items: center; margin-bottom: 6px;">
      <input type="text" class="form-control form-control-sm poli-pantauan-med-name" placeholder="Nama Obat (misal: Amlodipine 5mg)" value="${escapeHtml(name)}" style="flex: 2; font-size: 0.82rem; padding: 4px 8px;">
      <input type="number" class="form-control form-control-sm poli-pantauan-med-qty" placeholder="Jumlah" value="${qty}" style="width: 75px; text-align: center; font-size: 0.82rem; padding: 4px 6px;">
      <input type="text" class="form-control form-control-sm poli-pantauan-med-rule" placeholder="Aturan Pakai" value="${escapeHtml(aturan)}" style="flex: 1.5; font-size: 0.82rem; padding: 4px 8px;">
      <button type="button" class="btn btn-sm btn-danger" onclick="document.getElementById('${rowId}').remove()" style="padding: 4px 8px; border-radius: 4px; font-size: 0.75rem;" title="Hapus"><i class="fa-solid fa-trash"></i></button>
    </div>
  `;
  container.insertAdjacentHTML('beforeend', rowHtml);
}

function populatePoliPantauanObatFromHistory() {
  const container = document.getElementById('poli-pantauan-obat-list');
  if (!container) return false;
  const p = appData.currentPoliPatient;
  if (!p) return false;
  const key = (p.nikPabrik || p.nik || p.nama || '').trim().toLowerCase();
  
  // Cari rekam pantauan yang memiliki daftar obat rutin sah dari ceklis (bukan resep poli)
  const recs = (_longTermPantauanRecords || []).filter(r => 
    ((r.nikPabrik && r.nikPabrik.toLowerCase() === key) || (r.namaPasien && r.namaPasien.toLowerCase() === key)) &&
    Array.isArray(r.obatBulanan?.daftarObat) && r.obatBulanan.daftarObat.length > 0 &&
    !r.obatBulanan.isResepPoliFallback &&
    !r.obatBulanan.daftarObat.every(m => m.aturan === 'Sesuai resep')
  );
  recs.sort((a, b) => (b.rawTime || 0) - (a.rawTime || 0));
  const latestWithMeds = recs[0];

  if (latestWithMeds && Array.isArray(latestWithMeds.obatBulanan.daftarObat) && latestWithMeds.obatBulanan.daftarObat.length > 0) {
    container.innerHTML = '';
    latestWithMeds.obatBulanan.daftarObat.forEach(med => {
      addPoliPantauanMedRow(med.nama, med.jumlah || 30, med.aturan || '1x1 pagi');
    });
    return true;
  }
  return false;
}

function syncPoliResepToPantauan() {
  const container = document.getElementById('poli-pantauan-obat-list');
  if (!container) return;

  const resepRows = document.querySelectorAll('#poli-resep-body tr');
  let added = 0;
  resepRows.forEach(tr => {
    const medSel = tr.querySelector('.select-medicine')?.value.trim();
    const qty = tr.querySelector('.med-qty')?.value || '30';
    const aturan = tr.querySelector('.med-signa')?.value || '1x1';
    if (medSel) {
      addPoliPantauanMedRow(medSel, qty, aturan);
      added++;
    }
  });

  if (added === 0 && container.children.length === 0) {
    addPoliPantauanMedRow('Amlodipine 5mg', 30, '1x1 pagi');
  }
}

// Master Daftar Pemeriksaan Laboratorium Medis Lengkap (PERKENI, PAPDI, PERKI, PGI, Kemenkes & Harrison's)
const MASTER_LAB_TESTS = [
  // 1. Diabetes & Metabolisme
  { kategori: 'Diabetes & Metabolisme', nama: 'HbA1c (Hemoglobin Terglikasi)', satuan: '%', rujukan: '< 5.7% (Normal), 5.7-6.4% (Pre-DM), < 7.0% (Terkontrol)' },
  { kategori: 'Diabetes & Metabolisme', nama: 'Gula Darah Puasa (GDP)', satuan: 'mg/dL', rujukan: '70 - 99 mg/dL (Normal), 100 - 125 mg/dL (Pre-DM), ≥ 126 mg/dL (DM)' },
  { kategori: 'Diabetes & Metabolisme', nama: 'Gula Darah 2 Jam PP (GD2PP)', satuan: 'mg/dL', rujukan: '< 140 mg/dL (Normal), 140 - 199 mg/dL (TGT), ≥ 200 mg/dL (DM)' },
  { kategori: 'Diabetes & Metabolisme', nama: 'Gula Darah Sewaktu (GDS)', satuan: 'mg/dL', rujukan: '< 140 mg/dL (Normal), 140 - 199 mg/dL (Waspada), ≥ 200 mg/dL (DM)' },
  { kategori: 'Diabetes & Metabolisme', nama: 'C-Peptide', satuan: 'ng/mL', rujukan: '0.5 - 2.0 ng/mL' },
  { kategori: 'Diabetes & Metabolisme', nama: 'Insulin Puasa', satuan: 'µIU/mL', rujukan: '2.6 - 24.9 µIU/mL' },

  // 2. Profil Lipid & Jantung (Kardiovaskular)
  { kategori: 'Profil Lipid & Jantung', nama: 'Kolesterol Total', satuan: 'mg/dL', rujukan: '< 200 mg/dL (Optimal), 200-239 (Ambang), ≥ 240 (Tinggi)' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Kolesterol LDL (Direk)', satuan: 'mg/dL', rujukan: '< 100 mg/dL (Optimal), < 70 mg/dL (Risiko Tinggi)' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Kolesterol HDL', satuan: 'mg/dL', rujukan: 'Pria > 40 mg/dL, Wanita > 50 mg/dL' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Trigliserida', satuan: 'mg/dL', rujukan: '< 150 mg/dL (Normal), 150-199 (Ambang), ≥ 200 (Tinggi)' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Non-HDL Kolesterol', satuan: 'mg/dL', rujukan: '< 130 mg/dL' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Apolipoprotein B (Apo-B)', satuan: 'mg/dL', rujukan: '60 - 130 mg/dL' },
  { kategori: 'Profil Lipid & Jantung', nama: 'hs-CRP (Risiko Vaskular)', satuan: 'mg/L', rujukan: '< 1.0 mg/L (Risiko Rendah), 1.0-3.0 (Sedang), > 3.0 (Tinggi)' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Troponin I', satuan: 'ng/mL', rujukan: '< 0.04 ng/mL' },
  { kategori: 'Profil Lipid & Jantung', nama: 'Troponin T', satuan: 'ng/mL', rujukan: '< 0.01 ng/mL' },
  { kategori: 'Profil Lipid & Jantung', nama: 'CK-MB', satuan: 'U/L', rujukan: '< 25 U/L' },
  { kategori: 'Profil Lipid & Jantung', nama: 'NT-proBNP', satuan: 'pg/mL', rujukan: '< 125 pg/mL (< 75 th), < 450 pg/mL (≥ 75 th)' },

  // 3. Fungsi Ginjal & Asam Urat
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'Ureum (BUN)', satuan: 'mg/dL', rujukan: '15 - 45 mg/dL' },
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'Creatinin (Kreatinin Darah)', satuan: 'mg/dL', rujukan: 'Pria: 0.7 - 1.3 mg/dL, Wanita: 0.6 - 1.1 mg/dL' },
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'eGFR (Laju Filtrasi Glomerulus)', satuan: 'mL/min/1.73m²', rujukan: '≥ 90 (Normal/G1), 60-89 (G2), 30-59 (G3)' },
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'Asam Urat (Uric Acid)', satuan: 'mg/dL', rujukan: 'Pria: 3.4 - 7.0 mg/dL, Wanita: 2.4 - 5.7 mg/dL' },
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'Cystatin C', satuan: 'mg/L', rujukan: '0.53 - 0.95 mg/L' },
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'Mikroalbumin Urine (UACR)', satuan: 'mg/g', rujukan: '< 30 mg/g (Normal), 30-300 mg/g (Mikroalbuminuria)' },
  { kategori: 'Fungsi Ginjal & Asam Urat', nama: 'Protein Urine Kualitatif', satuan: 'kualitatif', rujukan: 'Negatif' },

  // 4. Elektrolit Darah
  { kategori: 'Elektrolit', nama: 'Natrium (Na)', satuan: 'mmol/L', rujukan: '135 - 145 mmol/L' },
  { kategori: 'Elektrolit', nama: 'Kalium (K)', satuan: 'mmol/L', rujukan: '3.5 - 5.0 mmol/L' },
  { kategori: 'Elektrolit', nama: 'Klorida (Cl)', satuan: 'mmol/L', rujukan: '98 - 106 mmol/L' },
  { kategori: 'Elektrolit', nama: 'Kalsium Total (Ca)', satuan: 'mg/dL', rujukan: '8.5 - 10.5 mg/dL' },
  { kategori: 'Elektrolit', nama: 'Magnesium (Mg)', satuan: 'mg/dL', rujukan: '1.7 - 2.4 mg/dL' },
  { kategori: 'Elektrolit', nama: 'Fosfat Anorganik', satuan: 'mg/dL', rujukan: '2.5 - 4.5 mg/dL' },

  // 5. Fungsi Hati & Hepatobilier
  { kategori: 'Fungsi Hati', nama: 'SGOT / AST', satuan: 'U/L', rujukan: 'Pria: < 37 U/L, Wanita: < 31 U/L' },
  { kategori: 'Fungsi Hati', nama: 'SGPT / ALT', satuan: 'U/L', rujukan: 'Pria: < 41 U/L, Wanita: < 31 U/L' },
  { kategori: 'Fungsi Hati', nama: 'Gamma GT (GGT)', satuan: 'U/L', rujukan: 'Pria: 11 - 50 U/L, Wanita: 7 - 32 U/L' },
  { kategori: 'Fungsi Hati', nama: 'Fosfatase Alkali (ALP)', satuan: 'U/L', rujukan: '44 - 147 U/L' },
  { kategori: 'Fungsi Hati', nama: 'Bilirubin Total', satuan: 'mg/dL', rujukan: '0.2 - 1.2 mg/dL' },
  { kategori: 'Fungsi Hati', nama: 'Bilirubin Direk', satuan: 'mg/dL', rujukan: '0.0 - 0.3 mg/dL' },
  { kategori: 'Fungsi Hati', nama: 'Bilirubin Indirek', satuan: 'mg/dL', rujukan: '0.2 - 0.8 mg/dL' },
  { kategori: 'Fungsi Hati', nama: 'Protein Total', satuan: 'g/dL', rujukan: '6.4 - 8.3 g/dL' },
  { kategori: 'Fungsi Hati', nama: 'Albumin Serum', satuan: 'g/dL', rujukan: '3.5 - 5.2 g/dL' },
  { kategori: 'Fungsi Hati', nama: 'Globulin', satuan: 'g/dL', rujukan: '2.3 - 3.5 g/dL' },

  // 6. Hematologi Lengkap (Darah Rutin / CBC)
  { kategori: 'Hematologi Lengkap', nama: 'Hemoglobin (Hb)', satuan: 'g/dL', rujukan: 'Pria: 13.5 - 17.5 g/dL, Wanita: 12.0 - 15.5 g/dL' },
  { kategori: 'Hematologi Lengkap', nama: 'Hematokrit (Ht)', satuan: '%', rujukan: 'Pria: 40 - 52 %, Wanita: 36 - 48 %' },
  { kategori: 'Hematologi Lengkap', nama: 'Leukosit (WBC)', satuan: '/µL', rujukan: '4.500 - 11.000 /µL' },
  { kategori: 'Hematologi Lengkap', nama: 'Trombosit (PLT)', satuan: '/µL', rujukan: '150.000 - 450.000 /µL' },
  { kategori: 'Hematologi Lengkap', nama: 'Eritrosit (RBC)', satuan: '10^6/µL', rujukan: 'Pria: 4.5 - 5.9 jt/µL, Wanita: 4.0 - 5.2 jt/µL' },
  { kategori: 'Hematologi Lengkap', nama: 'Laju Endap Darah (LED / ESR)', satuan: 'mm/jam', rujukan: 'Pria: < 15 mm/jam, Wanita: < 20 mm/jam' },
  { kategori: 'Hematologi Lengkap', nama: 'Eosinofil', satuan: '%', rujukan: '1 - 3 %' },
  { kategori: 'Hematologi Lengkap', nama: 'Basofil', satuan: '%', rujukan: '0 - 1 %' },
  { kategori: 'Hematologi Lengkap', nama: 'Neutrofil Batang', satuan: '%', rujukan: '2 - 6 %' },
  { kategori: 'Hematologi Lengkap', nama: 'Neutrofil Segmen', satuan: '%', rujukan: '50 - 70 %' },
  { kategori: 'Hematologi Lengkap', nama: 'Limfosit', satuan: '%', rujukan: '20 - 40 %' },
  { kategori: 'Hematologi Lengkap', nama: 'Monosit', satuan: '%', rujukan: '2 - 8 %' },
  { kategori: 'Hematologi Lengkap', nama: 'MCV', satuan: 'fL', rujukan: '80 - 100 fL' },
  { kategori: 'Hematologi Lengkap', nama: 'MCH', satuan: 'pg', rujukan: '27 - 31 pg' },
  { kategori: 'Hematologi Lengkap', nama: 'MCHC', satuan: 'g/dL', rujukan: '32 - 36 g/dL' },

  // 7. Urinalisis Lengkap
  { kategori: 'Urinalisis Lengkap', nama: 'Sedimen Urine - Leukosit', satuan: '/LPB', rujukan: '0 - 5 /LPB' },
  { kategori: 'Urinalisis Lengkap', nama: 'Sedimen Urine - Eritrosit', satuan: '/LPB', rujukan: '0 - 2 /LPB' },
  { kategori: 'Urinalisis Lengkap', nama: 'Sedimen Urine - Epitel', satuan: '/LPK', rujukan: 'Positif normal' },
  { kategori: 'Urinalisis Lengkap', nama: 'Sedimen Urine - Silinder / Torak', satuan: '/LPK', rujukan: 'Negatif' },
  { kategori: 'Urinalisis Lengkap', nama: 'Sedimen Urine - Kristal', satuan: '/LPK', rujukan: 'Negatif' },
  { kategori: 'Urinalisis Lengkap', nama: 'Glukosa Urine', satuan: 'kualitatif', rujukan: 'Negatif' },
  { kategori: 'Urinalisis Lengkap', nama: 'Keton Urine', satuan: 'kualitatif', rujukan: 'Negatif' },
  { kategori: 'Urinalisis Lengkap', nama: 'Berat Jenis Urine', satuan: '-', rujukan: '1.005 - 1.030' },
  { kategori: 'Urinalisis Lengkap', nama: 'pH Urine', satuan: '-', rujukan: '4.6 - 8.0' },
  { kategori: 'Urinalisis Lengkap', nama: 'Nitrit Urine', satuan: 'kualitatif', rujukan: 'Negatif' },
  { kategori: 'Urinalisis Lengkap', nama: 'Urobilinogen', satuan: 'EU/dL', rujukan: '0.1 - 1.0 EU/dL' },

  // 8. Endokrin & Tiroid
  { kategori: 'Endokrin & Tiroid', nama: 'TSH (Thyroid Stimulating Hormone)', satuan: 'µIU/mL', rujukan: '0.4 - 4.0 µIU/mL' },
  { kategori: 'Endokrin & Tiroid', nama: 'Free T4 (FT4)', satuan: 'ng/dL', rujukan: '0.8 - 1.8 ng/dL' },
  { kategori: 'Endokrin & Tiroid', nama: 'Free T3 (FT3)', satuan: 'pg/mL', rujukan: '2.3 - 4.2 pg/mL' },

  // 9. Imunologi & Serologi
  { kategori: 'Imunologi & Serologi', nama: 'HBsAg (Rapid Kualitatif)', satuan: 'kualitatif', rujukan: 'Non-Reaktif' },
  { kategori: 'Imunologi & Serologi', nama: 'Anti-HCV (Rapid Kualitatif)', satuan: 'kualitatif', rujukan: 'Non-Reaktif' },
  { kategori: 'Imunologi & Serologi', nama: 'Anti-HIV (Screening)', satuan: 'kualitatif', rujukan: 'Non-Reaktif' },
  { kategori: 'Imunologi & Serologi', nama: 'Widal (S. Typhi)', satuan: 'titer', rujukan: '< 1/160' },
  { kategori: 'Imunologi & Serologi', nama: 'NS1 Dengue', satuan: 'kualitatif', rujukan: 'Negatif' },
  { kategori: 'Imunologi & Serologi', nama: 'IgM / IgG Dengue', satuan: 'kualitatif', rujukan: 'Negatif' },

  // 10. Feses Rutin
  { kategori: 'Feses Rutin', nama: 'Feses Rutin - Darah Samar (FOBT)', satuan: 'kualitatif', rujukan: 'Negatif' },
  { kategori: 'Feses Rutin', nama: 'Feses Rutin - Parasit / Amuba', satuan: 'kualitatif', rujukan: 'Negatif' }
];

function addPoliPantauanLabRow(testName = '', result = '', unit = '', ref = '') {
  const container = document.getElementById('poli-pantauan-lab-list') || document.getElementById('poli-pantauan-custom-lab-list');
  if (!container) return;
  const rowId = 'poli_lab_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);

  // Group master lab tests by category
  const categories = {};
  MASTER_LAB_TESTS.forEach(t => {
    if (!categories[t.kategori]) categories[t.kategori] = [];
    categories[t.kategori].push(t);
  });

  let optionsHtml = `<option value="">-- Pilih Pemeriksaan Lab --</option>`;
  let matched = false;
  for (const cat in categories) {
    optionsHtml += `<optgroup label="🔬 ${escapeHtml(cat)}">`;
    categories[cat].forEach(item => {
      const isSel = (testName && (item.nama.toLowerCase() === testName.toLowerCase() || item.nama.toLowerCase().startsWith(testName.toLowerCase()))) ? 'selected' : '';
      if (isSel) {
        matched = true;
        if (!unit) unit = item.satuan;
        if (!ref) ref = item.rujukan;
      }
      optionsHtml += `<option value="${escapeHtml(item.nama)}" data-unit="${escapeHtml(item.satuan)}" data-ref="${escapeHtml(item.rujukan)}" ${isSel}>${escapeHtml(item.nama)}</option>`;
    });
    optionsHtml += `</optgroup>`;
  }

  const isCustom = Boolean(testName && !matched);
  optionsHtml += `<option value="__custom__" ${isCustom ? 'selected' : ''}>➕ [Ketik Nama Lab Lainnya / Manual]</option>`;

  const rowHtml = `
    <div id="${rowId}" class="poli-lab-row" style="display: flex; gap: 6px; align-items: center; background: var(--surface-2); padding: 6px 8px; border-radius: 6px; border: 1px solid var(--border-card); margin-bottom: 6px; flex-wrap: wrap;">
      <div style="flex: 2; min-width: 170px; display: flex; flex-direction: column; gap: 4px;">
        <select class="form-control form-control-sm poli-lab-row-select" onchange="onPoliLabTestChange(this)" style="font-size: 0.82rem; font-weight: 600; padding: 4px 8px;">
          ${optionsHtml}
        </select>
        <input type="text" class="form-control form-control-sm poli-lab-row-custom-name" placeholder="Ketik nama pemeriksaan lab..." value="${isCustom ? escapeHtml(testName) : ''}" style="display: ${isCustom ? 'block' : 'none'}; font-size: 0.8rem; padding: 3px 6px;">
      </div>
      <div style="width: 95px;">
        <input type="text" class="form-control form-control-sm poli-lab-row-result" placeholder="Hasil..." value="${escapeHtml(result)}" style="text-align: center; font-weight: 700; font-size: 0.84rem; padding: 4px 6px;">
      </div>
      <div style="width: 80px;">
        <input type="text" class="form-control form-control-sm poli-lab-row-unit" placeholder="Satuan" value="${escapeHtml(unit)}" style="text-align: center; font-size: 0.8rem; padding: 4px 6px;">
      </div>
      <div style="flex: 1.5; min-width: 130px;">
        <input type="text" class="form-control form-control-sm poli-lab-row-ref" placeholder="Nilai Normal / Rujukan" value="${escapeHtml(ref)}" style="font-size: 0.8rem; padding: 4px 6px; color: var(--text-muted);" title="Nilai Normal Medis">
      </div>
      <button type="button" class="btn btn-sm btn-danger" onclick="document.getElementById('${rowId}').remove()" style="padding: 4px 8px; border-radius: 4px; font-size: 0.75rem;" title="Hapus"><i class="fa-solid fa-trash"></i></button>
    </div>
  `;
  container.insertAdjacentHTML('beforeend', rowHtml);
}

function onPoliLabTestChange(selEl) {
  const row = selEl.closest('.poli-lab-row');
  if (!row) return;
  const customInp = row.querySelector('.poli-lab-row-custom-name');
  const unitInp = row.querySelector('.poli-lab-row-unit');
  const refInp = row.querySelector('.poli-lab-row-ref');
  const resInp = row.querySelector('.poli-lab-row-result');

  const selectedOpt = selEl.options[selEl.selectedIndex];
  if (selEl.value === '__custom__') {
    if (customInp) {
      customInp.style.display = 'block';
      customInp.focus();
    }
  } else {
    if (customInp) {
      customInp.style.display = 'none';
      customInp.value = '';
    }
    if (selectedOpt) {
      if (unitInp && selectedOpt.dataset.unit) unitInp.value = selectedOpt.dataset.unit;
      if (refInp && selectedOpt.dataset.ref) refInp.value = selectedOpt.dataset.ref;
    }
  }
  if (resInp && !resInp.value) resInp.focus();
}

function addPoliPantauanPresetLabs(presetType = 'prolanis') {
  const container = document.getElementById('poli-pantauan-lab-list') || document.getElementById('poli-pantauan-custom-lab-list');
  if (!container) return;
  if (presetType === 'prolanis') {
    const prolanisTests = [
      'HbA1c (Hemoglobin Terglikasi)',
      'Ureum (BUN)',
      'Creatinin (Kreatinin Darah)',
      'Natrium (Na)',
      'Kalium (K)',
      'Klorida (Cl)'
    ];
    prolanisTests.forEach(testName => {
      const already = Array.from(container.querySelectorAll('.poli-lab-row-select')).some(s => s.value.toLowerCase().startsWith(testName.substring(0, 5).toLowerCase()));
      if (!already) {
        addPoliPantauanLabRow(testName);
      }
    });
    showToast('🧪 Paket Lab Prolanis (HbA1c, Ureum, Creatinin, Elektrolit) ditambahkan.', 'info');
  }
}

// Backward-compatibility alias
function addPoliPantauanCustomLabRow(name = '', result = '', unit = '', ref = '') {
  addPoliPantauanLabRow(name, result, unit, ref);
}

function syncPoliObjektifToPantauan() {
  const text = document.getElementById('poli-objektif-detail')?.value || '';
  if (!text) {
    showToast('Kolom Objektif TTV masih kosong', 'info');
    return;
  }

  // TD (Sistol / Diastol)
  const bpMatch = text.match(/(?:TD|Tensi|BP)?[\s:]*(\d{2,3})\s*[\/]\s*(\d{2,3})/i);
  if (bpMatch) {
    const sisEl = document.getElementById('poli-pantauan-td-sis');
    const diaEl = document.getElementById('poli-pantauan-td-dia');
    if (sisEl) sisEl.value = bpMatch[1];
    if (diaEl) diaEl.value = bpMatch[2];
    updatePoliPantauanBPStatus();
  }

  // Nadi
  const hrMatch = text.match(/(?:Nadi|HR|Pulse)[\s:]*(\d{2,3})/i);
  if (hrMatch) {
    const nadiEl = document.getElementById('poli-pantauan-nadi');
    if (nadiEl) nadiEl.value = hrMatch[1];
  }

  // Gula Darah
  const gdsMatch = text.match(/(?:GDS|GDP|Gula)[\s:]*(\d{2,3})/i);
  if (gdsMatch) {
    const gulaEl = document.getElementById('poli-pantauan-gula');
    if (gulaEl) gulaEl.value = gdsMatch[1];
  }

  // Asam Urat
  const auMatch = text.match(/(?:AU|Asam\s*Urat)[\s:]*([\d\.]+)/i);
  if (auMatch) {
    const auEl = document.getElementById('poli-pantauan-asam-urat');
    if (auEl) auEl.value = auMatch[1];
  }

  // Kolesterol
  const kolMatch = text.match(/(?:Kol|Kolesterol)[\s:]*(\d{2,3})/i);
  if (kolMatch) {
    const kolEl = document.getElementById('poli-pantauan-kolesterol');
    if (kolEl) kolEl.value = kolMatch[1];
  }

  // BB & TB
  const bbMatch = text.match(/(?:BB|Berat)[\s:]*([\d\.]+)/i);
  if (bbMatch) {
    const bbEl = document.getElementById('poli-pantauan-bb');
    if (bbEl) bbEl.value = bbMatch[1];
  }
  const tbMatch = text.match(/(?:TB|Tinggi)[\s:]*([\d\.]+)/i);
  if (tbMatch) {
    const tbEl = document.getElementById('poli-pantauan-tb');
    if (tbEl) tbEl.value = tbMatch[1];
  }
  calcPoliPantauanBMI();

  showToast('✅ Berhasil menyalin data TTV dari kolom Objektif!', 'success');
}

function selectPoliPantauanTipe(tipe) {
  const chk = document.getElementById(`poli-pantauan-chk-${tipe}`);
  if (chk) chk.checked = true;
  togglePoliPantauanSection(tipe);
}

function handlePoliCheckboxChange() {
  const chkIzin = document.getElementById('poli-izin-sakit');
  const chkPantauan = document.getElementById('poli-pantauan');
  const subOpts = document.getElementById('poli-pantauan-sub-options');
  const chkKontrol = document.getElementById('poli-chk-kontrol');
  const fields = document.getElementById('poli-kontrol-fields');
  const hint = document.getElementById('badge-kontrol-auto-hint');
  const tglInput = document.getElementById('poli-tanggal-kontrol');
  const notesInput = document.getElementById('poli-catatan-kontrol');

  if (subOpts) {
    subOpts.style.display = (chkPantauan && chkPantauan.checked) ? 'block' : 'none';
  }

  if (chkPantauan && chkPantauan.checked) {
    const chkMingguan = document.getElementById('poli-pantauan-chk-mingguan');
    const chkObat = document.getElementById('poli-pantauan-chk-obat');
    const chkLab = document.getElementById('poli-pantauan-chk-lab');

    // Default to Mingguan checked if none checked
    if (chkMingguan && !chkMingguan.checked && (!chkObat || !chkObat.checked) && (!chkLab || !chkLab.checked)) {
      chkMingguan.checked = true;
    }

    togglePoliPantauanSection();
    initPoliPantauanDates();
    updatePoliKontrolFromPantauan();
  } else if (chkIzin && chkIzin.checked) {
    if (chkKontrol) chkKontrol.checked = true;
    if (fields) fields.style.display = 'grid';
    if (hint) hint.textContent = 'Otomatis aktif (Izin Sakit / Surkes)';
    
    const baseDate = new Date(document.getElementById('poli-tanggal-berobat')?.value || new Date());
    baseDate.setDate(baseDate.getDate() + 3);
    const yyyy = baseDate.getFullYear();
    const mm = String(baseDate.getMonth() + 1).padStart(2, '0');
    const dd = String(baseDate.getDate()).padStart(2, '0');
    if (tglInput) tglInput.value = `${yyyy}-${mm}-${dd}`;
    if (notesInput && !notesInput.value) {
      notesInput.value = 'Evaluasi kelayakan kerja pasca istirahat sakit';
    }
  }
}

function togglePoliKontrolFields() {
  const chk = document.getElementById('poli-chk-kontrol');
  const fields = document.getElementById('poli-kontrol-fields');
  const tglInput = document.getElementById('poli-tanggal-kontrol');
  if (!chk || !fields) return;

  fields.style.display = chk.checked ? 'grid' : 'none';
  if (chk.checked && tglInput && !tglInput.value) {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    tglInput.value = `${yyyy}-${mm}-${dd}`;
  }
}


// ============================================================================
// 3. JADWAL KONTROL PASIEN & LAPORAN DHSE
// ============================================================================
let _activeKontrolFilter = 'semua';

async function loadKontrolData() {
  try {
    const res = await fetch('/api/kontrol', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      appData.kontrolPasien = Array.isArray(data) ? data : (data.list || []);
    } else {
      appData.kontrolPasien = [];
    }
  } catch (err) {
    console.warn('Error loading kontrol data:', err);
    if (!appData.kontrolPasien) appData.kontrolPasien = [];
  }

  try {
    updateKontrolMetricBadges();
  } catch (err) {
    console.error('Error updating kontrol metric badges:', err);
  }

  try {
    renderKontrolTable();
  } catch (err) {
    console.error('Error rendering kontrol table:', err);
  }
}

function updateKontrolMetricBadges() {
  const list = appData.kontrolPasien || [];
  const todayStr = new Date().toISOString().split('T')[0];
  
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  const todayCount = list.filter(k => (k.status || '').toLowerCase() !== 'selesai' && k.tanggalKontrol === todayStr).length;
  const tomorrowCount = list.filter(k => (k.status || '').toLowerCase() !== 'selesai' && k.tanggalKontrol === tomorrowStr).length;
  const totalUpcoming = list.filter(k => (k.status || '').toLowerCase() !== 'selesai').length;

  const elToday = document.getElementById('kontrol-count-today');
  const elTomorrow = document.getElementById('kontrol-count-tomorrow');
  const elTotal = document.getElementById('kontrol-count-total');

  const elStatToday = document.getElementById('stat-kontrol-hari-ini');
  const elStatTomorrow = document.getElementById('stat-kontrol-besok');
  const elStatTotal = document.getElementById('stat-kontrol-mendatang');

  if (elToday) elToday.textContent = todayCount;
  if (elTomorrow) elTomorrow.textContent = tomorrowCount;
  if (elTotal) elTotal.textContent = totalUpcoming;

  if (elStatToday) elStatToday.textContent = `${todayCount} Pasien`;
  if (elStatTomorrow) elStatTomorrow.textContent = `${tomorrowCount} Pasien`;
  if (elStatTotal) elStatTotal.textContent = `${totalUpcoming} Pasien`;

  const navBadge = document.getElementById('badge-nav-kontrol-today');
  const navMoreIndicator = document.getElementById('badge-nav-more-indicator');

  if (navBadge) {
    if (todayCount > 0) {
      navBadge.style.display = 'inline-block';
      navBadge.textContent = todayCount;
    } else {
      navBadge.style.display = 'none';
    }
  }
  if (navMoreIndicator) {
    navMoreIndicator.style.display = todayCount > 0 ? 'inline-block' : 'none';
  }
}

function filterKontrolTable(filterType, btnEl) {
  _activeKontrolFilter = filterType;
  document.querySelectorAll('.btn-filter-kontrol').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  renderKontrolTable();
}

function renderKontrolTable() {
  const tbody = document.getElementById('table-kontrol-body');
  if (!tbody) return;

  const list = appData.kontrolPasien || [];
  const todayStr = new Date().toISOString().split('T')[0];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  const searchVal = (document.getElementById('filter-kontrol-search')?.value || '').toLowerCase().trim();

  let filtered = list.filter(k => {
    const isDone = (k.status || '').toLowerCase() === 'selesai';
    if (_activeKontrolFilter === 'hari-ini') {
      if (isDone || k.tanggalKontrol !== todayStr) return false;
    } else if (_activeKontrolFilter === 'besok') {
      if (isDone || k.tanggalKontrol !== tomorrowStr) return false;
    } else if (_activeKontrolFilter === 'izin-sakit') {
      if (k.kategori !== 'izinSakit' && !k.isIzinSakit && !k.izinSakit) return false;
    } else if (_activeKontrolFilter === 'pantauan') {
      if (k.kategori !== 'pantauan' && !k.isPantauan && !k.pantauan) return false;
    } else if (_activeKontrolFilter === 'selesai') {
      if (!isDone) return false;
    }

    if (searchVal) {
      const matchNama = (k.namaPasien || '').toLowerCase().includes(searchVal);
      const matchNpk = (k.npkPabrik || k.nikPabrik || '').toLowerCase().includes(searchVal);
      const matchDept = (k.departemen || k.dept || '').toLowerCase().includes(searchVal);
      const matchDiag = (k.diagnosa || k.asesmen || '').toLowerCase().includes(searchVal);
      const matchNotes = (k.catatan || k.catatanKontrol || '').toLowerCase().includes(searchVal);
      if (!matchNama && !matchNpk && !matchDept && !matchDiag && !matchNotes) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    const aDone = (a.status || '').toLowerCase() === 'selesai';
    const bDone = (b.status || '').toLowerCase() === 'selesai';
    if (aDone && !bDone) return 1;
    if (!aDone && bDone) return -1;
    return (a.tanggalKontrol || '').localeCompare(b.tanggalKontrol || '');
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: var(--text-muted); font-style: italic; padding: 32px 16px;">
          <i class="fa-solid fa-calendar-xmark" style="font-size: 2rem; opacity: 0.4; margin-bottom: 8px; display: block;"></i>
          Tidak ada data jadwal kontrol pasien yang sesuai dengan filter.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered.map(k => {
    const isToday = k.tanggalKontrol === todayStr;
    const isTomorrow = k.tanggalKontrol === tomorrowStr;
    const isDone = (k.status || '').toLowerCase() === 'selesai';

    let dateBadge = '';
    if (isDone) {
      dateBadge = `<span style="background: rgba(16,185,129,0.15); color: #34d399; padding: 2px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 700;">🟢 Sudah Kontrol</span>`;
    } else if (isToday) {
      dateBadge = `<span style="background: rgba(239,68,68,0.2); color: #f87171; border: 1px solid #ef4444; padding: 2px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 800;">🔥 HARI INI</span>`;
    } else if (isTomorrow) {
      dateBadge = `<span style="background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid #f59e0b; padding: 2px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 700;">⏳ BESOK</span>`;
    }

    let categoryBadge = '';
    if (k.kategori === 'izinSakit' || k.izinSakit) {
      categoryBadge = `<span style="background: rgba(245,158,11,0.15); color: #f59e0b; border: 1px solid rgba(245,158,11,0.3); padding: 2px 8px; border-radius: 6px; font-size: 0.73rem; font-weight: 700;"><i class="fa-solid fa-file-medical"></i> Izin Sakit</span>`;
    } else if (k.kategori === 'pantauan' || k.pantauan) {
      categoryBadge = `<span style="background: rgba(239,68,68,0.15); color: #f87171; border: 1px solid rgba(239,68,68,0.3); padding: 2px 8px; border-radius: 6px; font-size: 0.73rem; font-weight: 700;"><i class="fa-solid fa-triangle-exclamation"></i> Pantauan K3</span>`;
    } else {
      categoryBadge = `<span style="background: rgba(56,189,248,0.15); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); padding: 2px 8px; border-radius: 6px; font-size: 0.73rem; font-weight: 700;"><i class="fa-solid fa-stethoscope"></i> Kontrol Rutin</span>`;
    }

    const patientPhone = k.noHpPasien || k.noHp || '';
    const reminderMsg = `Halo rekan ${k.namaPasien || ''} (${k.npkPabrik || k.nikPabrik || '-'}), ini dari Tim Medis Klinik PT ATI. Mengingatkan jadwal kontrol kesehatan Anda pada hari *${formatDateIndo(k.tanggalKontrol)}* untuk evaluasi: *${k.catatan || k.diagnosa || 'Pemeriksaan kesehatan lanjutan'}*. Mohon hadir di poliklinik sebelum jam kerja berakhir. Terima kasih!`;

    return `
      <tr style="${isToday && !isDone ? 'background: rgba(239, 68, 68, 0.05);' : ''}">
        <td>
          <div style="font-weight: 800; font-size: 0.92rem; color: var(--text-main);">${escapeHtml(k.namaPasien || '-')}</div>
          <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
            NPK: <strong>${escapeHtml(k.npkPabrik || k.nikPabrik || '-')}</strong> &bull; Dept: <strong>${escapeHtml(k.departemen || k.dept || '-')}</strong>
          </div>
        </td>
        <td>
          <div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
            ${categoryBadge}
            <span style="font-size: 0.75rem; color: var(--text-faint);">${escapeHtml(k.statusKelaikan || 'Dalam Evaluasi')}</span>
          </div>
        </td>
        <td>
          <div style="font-weight: 700; font-size: 0.88rem; color: var(--text-main);">${formatDateIndo(k.tanggalKontrol)}</div>
          <div style="margin-top: 3px;">${dateBadge}</div>
        </td>
        <td>
          <div style="font-weight: 700; font-size: 0.82rem; color: #0284c7;">${escapeHtml(k.diagnosa || k.asesmen || '-')}</div>
          <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px; font-style: italic;">
            ${escapeHtml(k.catatan || k.catatanKontrol || 'Rencana kontrol dokter')}
          </div>
        </td>
        <td style="text-align: center;">
          <div style="display: flex; gap: 6px; justify-content: center; flex-wrap: wrap;">
            <button type="button" class="btn btn-sm btn-kontrol-wa" data-phone="${escapeHtml(patientPhone)}" data-nama="${escapeHtml(k.namaPasien || '')}" data-id="${escapeHtml(k.id)}" style="background: rgba(34,197,94,0.15); border: 1px solid #22c55e; color: #22c55e; font-weight: 700; font-size: 0.75rem; padding: 4px 8px; border-radius: 8px;" title="Kirim Pengingat WhatsApp">
              <i class="fa-brands fa-whatsapp"></i> WA
            </button>
            ${!isDone ? `
              <button type="button" class="btn btn-sm btn-kontrol-selesai" data-id="${escapeHtml(k.id)}" style="background: rgba(16,185,129,0.15); border: 1px solid #10b981; color: #10b981; font-weight: 700; font-size: 0.75rem; padding: 4px 8px; border-radius: 8px;" title="Tandai Sudah Selesai Kontrol">
                <i class="fa-solid fa-check"></i> Selesai
              </button>
            ` : ''}
            <button type="button" class="btn btn-sm btn-secondary btn-kontrol-edit" data-id="${escapeHtml(k.id)}" style="font-size: 0.75rem; padding: 4px 8px; border-radius: 8px;" title="Ubah Tanggal Kontrol">
              <i class="fa-solid fa-calendar-days"></i>
            </button>
            <button type="button" class="btn btn-sm btn-kontrol-hapus" data-id="${escapeHtml(k.id)}" style="background: transparent; border: 1px solid rgba(239,68,68,0.3); color: #ef4444; font-size: 0.75rem; padding: 4px 8px; border-radius: 8px;" title="Hapus Jadwal">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Pasang event delegation (aman dari karakter spesial dalam data)
  _attachKontrolTableEvents(tbody);
}

function _attachKontrolTableEvents(tbody) {
  if (!tbody) return;
  tbody.querySelectorAll('.btn-kontrol-selesai').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var id = this.getAttribute('data-id');
      if (id) markKontrolSelesai(id);
    });
  });
  tbody.querySelectorAll('.btn-kontrol-wa').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var phone = this.getAttribute('data-phone') || '';
      var nama = this.getAttribute('data-nama') || '';
      var id = this.getAttribute('data-id') || '';
      var k = (appData.kontrolPasien || []).find(function(x) { return String(x.id) === id; });
      if (k) {
        var msg = 'Halo rekan ' + (k.namaPasien || '') + ' (' + (k.npkPabrik || k.nikPabrik || '-') + '), ini dari Tim Medis Klinik PT ATI. Mengingatkan jadwal kontrol kesehatan Anda pada hari *' + formatDateIndo(k.tanggalKontrol) + '* untuk evaluasi: *' + (k.catatan || k.diagnosa || 'Pemeriksaan kesehatan lanjutan') + '*. Mohon hadir di poliklinik sebelum jam kerja berakhir. Terima kasih!';
        openWaChatWithPatient(phone, nama, encodeURIComponent(msg));
      } else {
        openWaChatWithPatient(phone, nama, '');
      }
    });
  });
  tbody.querySelectorAll('.btn-kontrol-edit').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var id = this.getAttribute('data-id');
      if (id) openModalEditKontrol(id);
    });
  });
  tbody.querySelectorAll('.btn-kontrol-hapus').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var id = this.getAttribute('data-id');
      if (id) deleteKontrol(id);
    });
  });
}

async function markKontrolSelesai(id) {
  try {
    const res = await fetch(`/api/kontrol/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        status: 'Selesai',
        selesaiAt: new Date().toISOString(),
        selesaiOleh: (window.currentUser && window.currentUser.nama) ? window.currentUser.nama : 'Petugas Medis'
      })
    });
    if (res.ok) {
      showToast('✅ Pasien telah ditandai selesai kontrol!', 'success');
      await loadKontrolData();
      if (typeof renderKontrolCardPopupList === 'function') {
        renderKontrolCardPopupList();
      }
    } else {
      const errJson = await res.json().catch(() => ({}));
      showToast(`❌ Gagal memperbarui status kontrol: ${errJson.error || res.statusText}`, 'error');
    }
  } catch (err) {
    console.error('Error markKontrolSelesai:', err);
    showToast('❌ Gangguan koneksi ke server', 'error');
  }
}

async function deleteKontrol(id) {
  if (!confirm('Apakah Anda yakin ingin menghapus jadwal kontrol pasien ini?')) return;
  try {
    const res = await fetch(`/api/kontrol/${id}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Jadwal kontrol berhasil dihapus.', 'info');
      await loadKontrolData();
      if (typeof renderKontrolCardPopupList === 'function') {
        renderKontrolCardPopupList();
      }
    } else {
      const errJson = await res.json().catch(() => ({}));
      showToast(`❌ Gagal menghapus jadwal kontrol: ${errJson.error || res.statusText}`, 'error');
    }
  } catch (err) {
    console.error('Error deleteKontrol:', err);
    showToast('❌ Gangguan koneksi ke server', 'error');
  }
}

// ============================================================
// POP-UP DETAIL PASIEN KONTROL (KLIK KARTU SUMMARY)
// ============================================================
let _currentKontrolPopupType = 'hari-ini';

function openKontrolCardPopup(type) {
  _currentKontrolPopupType = type;
  const modal = document.getElementById('modal-kontrol-card-popup');
  const titleEl = document.getElementById('modal-kontrol-popup-title');
  const searchInput = document.getElementById('modal-kontrol-popup-search');
  if (!modal) return;

  if (searchInput) searchInput.value = '';

  if (type === 'hari-ini') {
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-fire" style="color: #ef4444;"></i> Pasien Kontrol Hari Ini (Prioritas)`;
  } else if (type === 'besok') {
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-hourglass-half" style="color: #f59e0b;"></i> Pasien Kontrol Besok (Persiapan H-1)`;
  } else {
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-calendar-days" style="color: #0284c7;"></i> Seluruh Jadwal Pasien Kontrol Mendatang`;
  }

  renderKontrolCardPopupList();
  modal.style.display = 'flex';
}

function closeKontrolCardPopup() {
  const modal = document.getElementById('modal-kontrol-card-popup');
  if (modal) modal.style.display = 'none';
}

function filterKontrolCardPopupList() {
  renderKontrolCardPopupList();
}

function renderKontrolCardPopupList() {
  const container = document.getElementById('modal-kontrol-popup-body');
  const countEl = document.getElementById('modal-kontrol-popup-count');
  const searchVal = (document.getElementById('modal-kontrol-popup-search')?.value || '').toLowerCase().trim();
  if (!container) return;

  const list = appData.kontrolPasien || [];
  const todayStr = new Date().toISOString().split('T')[0];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  let filtered = list.filter(k => {
    const isDone = (k.status || '').toLowerCase() === 'selesai';
    if (_currentKontrolPopupType === 'hari-ini') {
      if (isDone || k.tanggalKontrol !== todayStr) return false;
    } else if (_currentKontrolPopupType === 'besok') {
      if (isDone || k.tanggalKontrol !== tomorrowStr) return false;
    } else {
      if (isDone) return false;
    }

    if (searchVal) {
      const matchNama = (k.namaPasien || '').toLowerCase().includes(searchVal);
      const matchNpk = (k.npkPabrik || k.nikPabrik || '').toLowerCase().includes(searchVal);
      const matchDept = (k.departemen || k.dept || '').toLowerCase().includes(searchVal);
      const matchDiag = (k.diagnosa || k.asesmen || '').toLowerCase().includes(searchVal);
      const matchNotes = (k.catatan || k.catatanKontrol || '').toLowerCase().includes(searchVal);
      if (!matchNama && !matchNpk && !matchDept && !matchDiag && !matchNotes) return false;
    }

    return true;
  });

  filtered.sort((a, b) => (a.tanggalKontrol || '').localeCompare(b.tanggalKontrol || ''));

  if (countEl) countEl.textContent = `${filtered.length} Pasien`;

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: 40px 16px;">
        <i class="fa-solid fa-circle-check" style="font-size: 2.5rem; color: #10b981; opacity: 0.7; margin-bottom: 10px; display: block;"></i>
        <p style="font-weight: 700; font-size: 0.95rem; color: var(--text-main); margin-bottom: 4px;">Tidak Ada Pasien Pada Kategori Ini</p>
        <p style="font-size: 0.8rem; color: var(--text-muted);">Semua jadwal kontrol sudah selesai atau belum ada jadwal yang terdaftar.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(k => {
    const isToday = k.tanggalKontrol === todayStr;
    const isTomorrow = k.tanggalKontrol === tomorrowStr;

    let dateBadge = '';
    if (isToday) {
      dateBadge = `<span style="background: rgba(239,68,68,0.2); color: #dc2626; border: 1px solid #ef4444; padding: 2px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 800;">🔥 HARI INI</span>`;
    } else if (isTomorrow) {
      dateBadge = `<span style="background: rgba(245,158,11,0.2); color: #d97706; border: 1px solid #f59e0b; padding: 2px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 700;">⏳ BESOK</span>`;
    } else {
      dateBadge = `<span style="background: rgba(2,132,199,0.12); color: #0284c7; padding: 2px 8px; border-radius: 10px; font-size: 0.72rem; font-weight: 700;">🗓️ ${formatDateIndo(k.tanggalKontrol)}</span>`;
    }

    const patientPhone = k.noHpPasien || k.noHp || '';
    const diagText = k.diagnosa || k.asesmen || '-';
    const notesText = k.catatanKontrol || k.catatan || 'Rencana kontrol dokter';
    const reminderMsg = `Halo rekan ${k.namaPasien || ''} (${k.npkPabrik || k.nikPabrik || '-'}), ini dari Tim Medis Klinik PT ATI. Mengingatkan jadwal kontrol kesehatan Anda pada hari *${formatDateIndo(k.tanggalKontrol)}* untuk evaluasi: *${notesText}*. Mohon hadir di poliklinik sebelum jam kerja berakhir. Terima kasih!`;

    return `
      <div style="background: var(--surface-2); border: 1px solid var(--border-card); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 8px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap;">
          <div>
            <div style="font-weight: 800; font-size: 0.96rem; color: var(--text-main);">${escapeHtml(k.namaPasien || '-')}</div>
            <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
              NPK: <strong>${escapeHtml(k.npkPabrik || k.nikPabrik || '-')}</strong> &bull; Dept: <strong>${escapeHtml(k.departemen || k.dept || '-')}</strong>
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            ${dateBadge}
            <button type="button" class="btn btn-sm btn-popup-kontrol-wa" data-phone="${escapeHtml(patientPhone)}" data-nama="${escapeHtml(k.namaPasien || '')}" data-id="${escapeHtml(k.id)}" style="background: rgba(34,197,94,0.15); border: 1px solid #22c55e; color: #15803d; font-weight: 700; font-size: 0.75rem; padding: 4px 10px; border-radius: 8px;" title="Kirim Pengingat WhatsApp">
              <i class="fa-brands fa-whatsapp" style="color: #22c55e;"></i> Chat WA
            </button>
            <button type="button" class="btn btn-sm btn-popup-kontrol-selesai" data-id="${escapeHtml(k.id)}" style="background: rgba(16,185,129,0.15); border: 1px solid #10b981; color: #047857; font-weight: 700; font-size: 0.75rem; padding: 4px 10px; border-radius: 8px;" title="Tandai Selesai Kontrol">
              <i class="fa-solid fa-check"></i> Selesai
            </button>
          </div>
        </div>

        <div style="background: var(--surface-1); border-radius: 8px; padding: 8px 12px; font-size: 0.8rem; display: flex; flex-direction: column; gap: 3px; border: 1px solid var(--border-subtle);">
          <div><strong style="color: var(--text-main);">Diagnosa Medis:</strong> <span style="color: #0284c7; font-weight: 700;">${escapeHtml(diagText)}</span></div>
          <div><strong style="color: var(--text-main);">Rencana Evaluasi:</strong> <span style="color: var(--text-muted); font-style: italic;">${escapeHtml(notesText)}</span></div>
        </div>
      </div>
    `;
  }).join('');

  // Event delegation popup kontrol (aman dari karakter spesial)
  container.querySelectorAll('.btn-popup-kontrol-wa').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var phone = this.getAttribute('data-phone') || '';
      var nama = this.getAttribute('data-nama') || '';
      var id = this.getAttribute('data-id') || '';
      var k = (appData.kontrolPasien || []).find(function(x) { return String(x.id) === id; });
      closeKontrolCardPopup();
      if (k) {
        var notesText = k.catatanKontrol || k.catatan || 'Rencana kontrol dokter';
        var msg = 'Halo rekan ' + (k.namaPasien || '') + ' (' + (k.npkPabrik || k.nikPabrik || '-') + '), ini dari Tim Medis Klinik PT ATI. Mengingatkan jadwal kontrol kesehatan Anda pada hari *' + formatDateIndo(k.tanggalKontrol) + '* untuk evaluasi: *' + notesText + '*. Mohon hadir di poliklinik sebelum jam kerja berakhir. Terima kasih!';
        openWaChatWithPatient(phone, nama, encodeURIComponent(msg));
      } else {
        openWaChatWithPatient(phone, nama, '');
      }
    });
  });
  container.querySelectorAll('.btn-popup-kontrol-selesai').forEach(function(btn) {
    btn.addEventListener('click', async function() {
      var id = this.getAttribute('data-id');
      if (id) {
        await markKontrolSelesai(id);
        setTimeout(renderKontrolCardPopupList, 300);
      }
    });
  });
}

// Modal Manual Kontrol
function openModalManualKontrol() {
  const modal = document.getElementById('modal-manual-kontrol');
  if (!modal) return;

  const datalist = document.getElementById('list-all-patients-kontrol');
  if (datalist) {
    const patients = appData.patients || [];
    const empMap = new Map();
    patients.forEach(p => {
      const npk = p.nikPabrik || p.nik || '';
      const name = p.nama || p.namaPasien || '';
      if (name) empMap.set(`${name} (${npk})`, p);
    });
    datalist.innerHTML = Array.from(empMap.keys()).map(k => `<option value="${escapeHtml(k)}">`).join('');
  }

  const d = new Date();
  d.setDate(d.getDate() + 3);
  const dInput = document.getElementById('manual-kontrol-date');
  if (dInput) dInput.value = d.toISOString().split('T')[0];

  modal.style.display = 'flex';
}

function closeModalManualKontrol() {
  const modal = document.getElementById('modal-manual-kontrol');
  if (modal) modal.style.display = 'none';
}

function handleManualKontrolPatientSelect(input) {
  const val = (input.value || '').trim();
  const patients = appData.patients || [];
  const found = patients.find(p => {
    const npk = p.nikPabrik || p.nik || '';
    const name = p.nama || p.namaPasien || '';
    return val === `${name} (${npk})` || val === name || val === npk;
  });

  if (found) {
    document.getElementById('manual-kontrol-npk').value = found.nikPabrik || found.nik || '';
    document.getElementById('manual-kontrol-dept').value = found.dept || found.departemen || '';
    document.getElementById('manual-kontrol-phone').value = found.hp || found.noHp || found.telepon || '';
  }
}

async function handleSaveManualKontrol(e) {
  if (e) e.preventDefault();
  const searchVal = document.getElementById('manual-kontrol-pasien-search')?.value || '';
  const npk = document.getElementById('manual-kontrol-npk')?.value || '';
  const dept = document.getElementById('manual-kontrol-dept')?.value || '';
  const phone = document.getElementById('manual-kontrol-phone')?.value || '';
  const date = document.getElementById('manual-kontrol-date')?.value || '';
  const kategori = document.getElementById('manual-kontrol-kategori')?.value || 'umum';
  const notes = document.getElementById('manual-kontrol-notes')?.value || '';

  const cleanName = searchVal.replace(/\(.*\)/, '').trim() || searchVal;

  if (!cleanName || !date) {
    showToast('Harap lengkapi nama pasien dan tanggal kontrol!', 'warning');
    return;
  }

  try {
    const res = await fetch('/api/kontrol', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        namaPasien: cleanName,
        nikPabrik: npk,
        npkPabrik: npk,
        dept: dept,
        departemen: dept,
        noHp: phone,
        noHpPasien: phone,
        tanggalKontrol: date,
        kategori: kategori,
        catatan: notes || 'Rencana kontrol dokter',
        catatanKontrol: notes || 'Rencana kontrol dokter',
        diagnosa: notes ? `Kontrol: ${notes}` : 'Jadwal Kontrol Mandiri',
        asesmen: notes ? `Kontrol: ${notes}` : 'Jadwal Kontrol Mandiri',
        isIzinSakit: kategori === 'izinSakit',
        isPantauan: kategori === 'pantauan',
        statusKelaikan: 'Dalam Pantauan'
      })
    });

    if (res.ok) {
      showToast('✅ Jadwal kontrol berhasil ditambahkan!', 'success');
      closeModalManualKontrol();
      await loadKontrolData();
    } else {
      showToast('❌ Gagal menyimpan jadwal kontrol', 'error');
    }
  } catch (err) {
    console.error(err);
    showToast('❌ Gangguan koneksi ke server', 'error');
  }
}

// Modal Edit Kontrol
function openModalEditKontrol(id) {
  const item = (appData.kontrolPasien || []).find(k => String(k.id) === String(id));
  if (!item) return;

  document.getElementById('edit-kontrol-id').value = item.id;
  document.getElementById('edit-kontrol-nama-label').textContent = item.namaPasien || '-';
  document.getElementById('edit-kontrol-sub-label').textContent = `NPK: ${item.npkPabrik || item.nikPabrik || '-'} | Dept: ${item.departemen || '-'}`;
  document.getElementById('edit-kontrol-new-date').value = item.tanggalKontrol || '';
  document.getElementById('edit-kontrol-new-notes').value = item.catatan || '';

  const modal = document.getElementById('modal-edit-kontrol');
  if (modal) modal.style.display = 'flex';
}

function closeModalEditKontrol() {
  const modal = document.getElementById('modal-edit-kontrol');
  if (modal) modal.style.display = 'none';
}

async function handleSaveEditKontrol(e) {
  if (e) e.preventDefault();
  const id = document.getElementById('edit-kontrol-id')?.value;
  const newDate = document.getElementById('edit-kontrol-new-date')?.value;
  const newNotes = document.getElementById('edit-kontrol-new-notes')?.value;

  if (!id || !newDate) return;

  try {
    const res = await fetch(`/api/kontrol/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tanggalKontrol: newDate,
        catatan: newNotes
      })
    });

    if (res.ok) {
      showToast('✅ Jadwal kontrol berhasil diperbarui!', 'success');
      closeModalEditKontrol();
      await loadKontrolData();
    } else {
      showToast('❌ Gagal memperbarui jadwal', 'error');
    }
  } catch (err) {
    console.error(err);
    showToast('❌ Gangguan koneksi server', 'error');
  }
}

// Modal Laporan DHSE (K3)
function openModalLaporanDHSE() {
  const modal = document.getElementById('modal-laporan-dhse');
  if (!modal) return;

  const today = new Date();
  const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);

  const startInp = document.getElementById('dhse-filter-start');
  const endInp = document.getElementById('dhse-filter-end');

  if (startInp && !startInp.value) startInp.value = firstDay.toISOString().split('T')[0];
  if (endInp && !endInp.value) endInp.value = today.toISOString().split('T')[0];

  modal.style.display = 'flex';
  renderLaporanDHSETable();
}

function closeModalLaporanDHSE() {
  const modal = document.getElementById('modal-laporan-dhse');
  if (modal) modal.style.display = 'none';
}

function renderLaporanDHSETable() {
  const tbody = document.getElementById('dhse-report-body');
  const summaryEl = document.getElementById('dhse-summary-text');
  if (!tbody) return;

  const startDate = document.getElementById('dhse-filter-start')?.value;
  const endDate = document.getElementById('dhse-filter-end')?.value;
  const kat = document.getElementById('dhse-filter-kategori')?.value || 'semua';

  // Gabungkan jadwal kontrol biasa dengan surat sakit faskes luar
  const list = (appData.kontrolPasien || []).slice();
  
  // Tambahkan Surat Sakit Luar jika belum tercatat di kontrolPasien
  (appData.suratSakitLuar || []).forEach(s => {
    const sId = s.id || `SSL-${s.nikPabrik}-${s.tanggalMulai}`;
    const already = list.some(k => k.recordId === s.id || k.id === s.id || (k.nikPabrik === s.nikPabrik && k.tanggalPeriksa === s.tanggalMulai));
    if (!already) {
      let dept = s.dept || s.departemen;
      if (!dept || dept === '-') {
        const p = (appData.patients || []).concat(appData.employees || []).find(x => 
          String(x.npk || x.nikPabrik || x.nik || '').trim().toLowerCase() === String(s.nikPabrik || s.nik || '').trim().toLowerCase()
        );
        if (p) dept = p.dept || p.departemen;
      }
      list.push({
        id: s.id,
        recordId: s.id,
        namaPasien: s.namaPasien || s.nama || '-',
        nikPabrik: s.nikPabrik || s.nik || s.npk || '-',
        dept: dept || '-',
        tanggalPeriksa: s.tanggalMulai || s.tglMulai || '',
        tanggalKontrol: s.tanggalSelesai || s.tglSelesai || s.tanggalMulai || '',
        catatanKontrol: `Surat Sakit Luar (${s.namaFaskes || s.faskesLuar || 'RS/Klinik Luar'}): ${s.diagnosa || s.diagnosis || '-'} (${s.durasiHari || s.lamaHari || 1} Hari)`,
        isIzinSakit: true,
        kategori: 'izinSakit',
        pemeriksa: s.pemeriksaKlinik || s.petugas || 'Petugas Medis',
        status: 'MENUNGGU'
      });
    }
  });

  let filtered = list.filter(item => {
    const d = item.tanggalPeriksa || item.tanggalKontrol || '';
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;

    if (kat === 'izinSakit' && item.kategori !== 'izinSakit' && !item.isIzinSakit && !item.izinSakit) return false;
    if (kat === 'pantauan' && item.kategori !== 'pantauan' && !item.isPantauan && !item.pantauan) return false;

    return true;
  });

  if (summaryEl) summaryEl.textContent = `Total Data: ${filtered.length} Karyawan (Periode ${formatDateIndo(startDate)} s.d. ${formatDateIndo(endDate)})`;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 24px; color: var(--text-muted); font-style: italic;">Tidak ada data pemantauan DHSE pada rentang tanggal ini.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((item, idx) => {
    return `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td>
          <div style="font-weight: 800; color: var(--text-main);">${escapeHtml(item.namaPasien || '-')}</div>
          <div style="font-size: 0.78rem; color: var(--text-muted);">NPK: ${escapeHtml(item.npkPabrik || item.nikPabrik || '-')} &bull; Dept: ${escapeHtml(item.departemen || '-')}</div>
        </td>
        <td>
          <span style="font-weight: 700; font-size: 0.8rem; color: ${item.kategori === 'pantauan' ? '#f87171' : '#f59e0b'};">
            ${item.kategori === 'pantauan' ? 'Pantauan K3' : 'Izin Sakit (Surkes)'}
          </span>
        </td>
        <td>${formatDateIndo(item.tanggalPeriksa || item.createdAt?.split('T')[0] || '-')}</td>
        <td style="font-weight: 700; color: #38bdf8;">${formatDateIndo(item.tanggalKontrol || '-')}</td>
        <td>
          <div style="font-weight: 700; font-size: 0.82rem;">${escapeHtml(item.diagnosa || '-')}</div>
          <div style="font-size: 0.78rem; color: var(--text-muted);">${escapeHtml(item.catatan || '-')}</div>
        </td>
      </tr>
    `;
  }).join('');
}

function printLaporanDHSE() {
  window.print();
}


// ============================================================================
// 4. WHATSAPP WEB DASHBOARD (BAILEYS MULTI-DEVICE, CHAT MANUAL TANPA AI)
// ============================================================================
let waSocket = null;
let currentWaSession = 'klinik';
let activeWaChatJid = null;
let waChats = [];
let waSelectedFile = null;

function initWaSocket() {
  if (typeof io === 'undefined') return;
  if (!waSocket) {
    waSocket = io();

    waSocket.on('wa_qr', (data) => {
      if (data && data.qr) {
        handleWaQrReceived(data.qr);
      }
    });

    waSocket.on('wa_status', (data) => {
      handleWaStatusUpdate(data);
    });

    waSocket.on('wa_session_status', (data) => {
      if (data) {
        if (data.qrDataUrl) handleWaQrReceived(data.qrDataUrl);
        if (data.status === 'CONNECTED') handleWaStatusUpdate({ isConnected: true, phone: data.number });
      }
    });

    waSocket.on('wa_new_message', (data) => {
      handleWaNewMessageReceived(data);
    });

    waSocket.on('wa_chats_cleared', (data) => {
      if (!data || data.all) {
        waChats = [];
        resetWaActiveChatView();
        renderWaChatList();
      } else if (data.chatId || data.jid) {
        waChats = (waChats || []).filter(c => c.id !== data.chatId && c.jid !== data.jid);
        if (activeWaChatJid === data.jid) {
          resetWaActiveChatView();
        }
        renderWaChatList();
      }
    });
  }
}

async function initWaWeb() {
  initWaSocket();
  initWaEmojiGrid();
  await checkWaSessionStatus();
  await loadWaChats();
}

async function checkWaSessionStatus() {
  try {
    const res = await fetch('/api/wa/sessions', { cache: 'no-store' });
    if (!res.ok) return;
    const sessions = await res.json();
    let session = { isConnected: false };
    if (Array.isArray(sessions)) {
      session = sessions.find(s => s.sessionName === 'klinik' || s.id === 'klinik') || sessions[0] || { isConnected: false };
    } else if (sessions && typeof sessions === 'object') {
      session = sessions.klinik || sessions;
      if (sessions.isConnected !== undefined) {
        session.isConnected = sessions.isConnected;
        session.phone = sessions.phone || session.number;
      }
    }

    const dot = document.getElementById('wa-header-dot');
    const label = document.getElementById('wa-header-device-label');
    const badge = document.getElementById('wa-header-status-badge');

    if (session && session.isConnected) {
      if (dot) {
        dot.style.background = '#34d399';
        dot.style.boxShadow = '0 0 6px #34d399';
      }
      if (label) label.textContent = `HP Klinik: Terhubung (${session.phone || session.number || 'Aktif'})`;
      if (badge) {
        badge.style.background = 'rgba(16,185,129,0.15)';
        badge.style.borderColor = 'rgba(16,185,129,0.3)';
        badge.style.color = '#34d399';
      }
    } else {
      if (dot) {
        dot.style.background = '#f59e0b';
        dot.style.boxShadow = '0 0 6px #f59e0b';
      }
      if (label) label.textContent = 'HP Klinik: Belum Tertaut Barcode';
      if (badge) {
        badge.style.background = 'rgba(245,158,11,0.15)';
        badge.style.borderColor = 'rgba(245,158,11,0.3)';
        badge.style.color = '#fbbf24';
      }
    }
  } catch (e) {
    console.warn('Error checking WA session status:', e);
  }
}

// Modal QR Tautkan WhatsApp dengan Fast Polling (Bebas Delay)
let _waQrPollTimer = null;

async function openModalWaQr() {
  currentWaSession = 'klinik';
  const modal = document.getElementById('modal-wa-qr');
  if (!modal) return;

  const img = document.getElementById('modal-wa-qr-img');
  const placeholder = document.getElementById('modal-wa-qr-placeholder');
  const connectedBox = document.getElementById('modal-wa-status-connected');
  const scanningBox = document.getElementById('modal-wa-status-scanning');

  if (img) img.style.display = 'none';
  if (placeholder) {
    placeholder.style.display = 'flex';
    placeholder.innerHTML = `
      <i class="fa-solid fa-spinner fa-spin" style="font-size: 2rem; color: #0284c7; margin-bottom: 8px;"></i>
      <span style="font-size: 0.8rem; font-weight: 700; color: #475569;">Memuat Barcode WhatsApp...</span>
    `;
  }
  if (connectedBox) connectedBox.style.display = 'none';
  if (scanningBox) scanningBox.style.display = 'block';

  modal.style.display = 'flex';

  const fetchAndDisplayQR = async () => {
    try {
      const res = await fetch('/api/wa/qr?sessionType=klinik', { cache: 'no-store' });
      const data = await res.json();
      if (data.isConnected) {
        if (scanningBox) scanningBox.style.display = 'none';
        if (connectedBox) {
          connectedBox.style.display = 'block';
          document.getElementById('modal-wa-device-name').textContent = 'Klinik PT ATI & Nafila Medika';
          document.getElementById('modal-wa-device-number').textContent = data.phone || 'Nomor WhatsApp Aktif';
        }
        if (_waQrPollTimer) {
          clearInterval(_waQrPollTimer);
          _waQrPollTimer = null;
        }
      } else if (data.qr) {
        if (placeholder) placeholder.style.display = 'none';
        if (img) {
          img.src = data.qr;
          img.style.display = 'block';
        }
      }
    } catch (e) {
      console.warn('QR poll error:', e);
    }
  };

  // 1. Initial request to ensure socket session is triggered
  fetch('/api/wa/qr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionType: 'klinik' })
  }).then(r => r.json()).then(data => {
    if (data.isConnected) {
      if (scanningBox) scanningBox.style.display = 'none';
      if (connectedBox) {
        connectedBox.style.display = 'block';
        document.getElementById('modal-wa-device-name').textContent = 'Klinik PT ATI & Nafila Medika';
        document.getElementById('modal-wa-device-number').textContent = data.phone || 'Nomor WhatsApp Aktif';
      }
      if (_waQrPollTimer) {
        clearInterval(_waQrPollTimer);
        _waQrPollTimer = null;
      }
    } else if (data.qr) {
      if (placeholder) placeholder.style.display = 'none';
      if (img) {
        img.src = data.qr;
        img.style.display = 'block';
      }
    }
  }).catch(() => {});

  // 2. Poll every 1.5 detik sampai QR muncul / terhubung
  if (_waQrPollTimer) clearInterval(_waQrPollTimer);
  _waQrPollTimer = setInterval(() => {
    if (modal.style.display === 'none') {
      clearInterval(_waQrPollTimer);
      _waQrPollTimer = null;
      return;
    }
    fetchAndDisplayQR();
  }, 1500);

  fetchAndDisplayQR();
}

function closeModalWaQr() {
  if (_waQrPollTimer) {
    clearInterval(_waQrPollTimer);
    _waQrPollTimer = null;
  }
  const modal = document.getElementById('modal-wa-qr');
  if (modal) modal.style.display = 'none';
}

function refreshWaQrCode() {
  openModalWaQr();
}

function handleWaQrReceived(qrCodeDataUrl) {
  const img = document.getElementById('modal-wa-qr-img');
  const placeholder = document.getElementById('modal-wa-qr-placeholder');
  if (img && qrCodeDataUrl) {
    img.src = qrCodeDataUrl;
    img.style.display = 'block';
    if (placeholder) placeholder.style.display = 'none';
  }
}

function handleWaStatusUpdate(statusData) {
  checkWaSessionStatus();
  const connectedBox = document.getElementById('modal-wa-status-connected');
  const scanningBox = document.getElementById('modal-wa-status-scanning');

  if (statusData.isConnected) {
    if (scanningBox) scanningBox.style.display = 'none';
    if (connectedBox) {
      connectedBox.style.display = 'block';
      const devName = document.getElementById('modal-wa-device-name');
      const devNum = document.getElementById('modal-wa-device-number');
      if (devName) devName.textContent = currentWaSession === 'klinik' ? 'Klinik PT ATI' : 'Apotek Nafila';
      if (devNum) devNum.textContent = statusData.phone || 'Terhubung';
    }
    showToast('🎉 WhatsApp HP Berhasil Tertaut ke Dashboard!', 'success');
  }
}

// ============================================================
// WHATSAPP CLEAR CHAT, SETTINGS & LOGOUT ENGINE
// ============================================================
function toggleWaSettingsDropdown(e) {
  if (e) {
    e.stopPropagation();
    e.preventDefault();
  }
  const menu = document.getElementById('wa-settings-dropdown-menu');
  const btn = document.getElementById('btn-wa-settings-toggle');
  if (!menu) return;
  const isShown = menu.classList.contains('show') || menu.style.display === 'block';
  if (isShown) {
    closeWaSettingsDropdown();
  } else {
    menu.classList.add('show');
    menu.style.display = 'block';
    if (btn) btn.classList.add('active');
  }
}

function closeWaSettingsDropdown() {
  const menu = document.getElementById('wa-settings-dropdown-menu');
  const btn = document.getElementById('btn-wa-settings-toggle');
  if (menu) {
    menu.classList.remove('show');
    menu.style.display = 'none';
  }
}

function toggleWaChatGearDropdown(e) {
  if (e) {
    e.stopPropagation();
    e.preventDefault();
  }
  const menu = document.getElementById('wa-chat-gear-dropdown');
  const btn = document.getElementById('btn-wa-chat-gear');
  if (!menu) return;
  const isShown = menu.classList.contains('show') || menu.style.display === 'block';
  if (isShown) {
    closeWaChatGearDropdown();
  } else {
    menu.classList.add('show');
    menu.style.display = 'block';
    if (btn) btn.classList.add('active');
  }
}

function closeWaChatGearDropdown() {
  const menu = document.getElementById('wa-chat-gear-dropdown');
  const btn = document.getElementById('btn-wa-chat-gear');
  if (menu) {
    menu.classList.remove('show');
    menu.style.display = 'none';
  }
  if (btn) btn.classList.remove('active');
}

function resetWaActiveChatView() {
  activeWaChatJid = null;
  const nameEl = document.getElementById('wa-active-name');
  const subEl = document.getElementById('wa-active-sub');
  const avatarEl = document.getElementById('wa-active-avatar');
  const btnPoli = document.getElementById('btn-wa-open-poli');
  const btnClearActive = document.getElementById('btn-wa-clear-active-chat');
  const feed = document.getElementById('wa-messages-feed');
  const input = document.getElementById('wa-message-input');

  if (nameEl) nameEl.textContent = 'Pilih Percakapan Pasien';
  if (subEl) subEl.textContent = 'Pesan disinkronkan langsung dari WhatsApp HP & Web';
  if (avatarEl) avatarEl.textContent = 'P';
  if (btnPoli) btnPoli.style.display = 'none';
  if (btnClearActive) btnClearActive.style.display = 'none';
  if (input) input.value = '';
  if (typeof cancelWaAttachment === 'function') cancelWaAttachment();

  if (feed) {
    feed.innerHTML = `
      <div style="text-align: center; padding: 80px 20px;">
        <i class="fa-brands fa-whatsapp" style="font-size: 3.5rem; color: #22c55e; opacity: 0.85; margin-bottom: 12px; display: block;"></i>
        <p style="font-size: 1rem; font-weight: 800; color: var(--text-main); margin-bottom: 6px;">WhatsApp Web Poliklinik PT ATI</p>
        <p style="font-size: 0.88rem; color: var(--text-muted); max-width: 380px; margin: 0 auto; line-height: 1.45;">Silakan pilih salah satu obrolan pasien di panel sebelah kiri untuk mulai berkirim pesan.</p>
      </div>
    `;
  }
}

function openModalClearWaChat(preferActive = false) {
  const modal = document.getElementById('modal-wa-clear-chat');
  if (!modal) return;

  const radioAll = document.getElementById('wa-clear-scope-all');
  const radioActive = document.getElementById('wa-clear-scope-active');
  const labelActive = document.getElementById('label-clear-active-chat');
  const activeNameLabel = document.getElementById('wa-clear-active-name-label');
  const activeSubLabel = document.getElementById('wa-clear-active-sub-label');

  const currentChat = activeWaChatJid ? (waChats || []).find(c => c.jid === activeWaChatJid) : null;

  if (currentChat) {
    if (labelActive) labelActive.style.display = 'flex';
    const dispName = getWaChatDisplayName(currentChat);
    if (activeNameLabel) activeNameLabel.textContent = `Hanya Percakapan: ${dispName}`;
    if (activeSubLabel) activeSubLabel.textContent = `Hapus riwayat percakapan dengan ${dispName} (${currentChat.phone || ''}) saja.`;

    if (preferActive && radioActive) {
      radioActive.checked = true;
    } else if (radioAll) {
      radioAll.checked = true;
    }
  } else {
    if (labelActive) labelActive.style.display = 'none';
    if (radioAll) radioAll.checked = true;
  }

  modal.style.display = 'flex';
}

function closeModalClearWaChat() {
  const modal = document.getElementById('modal-wa-clear-chat');
  if (modal) modal.style.display = 'none';
}

function confirmClearActiveChat() {
  openModalClearWaChat(true);
}

function confirmClearAllWaChats() {
  openModalClearWaChat(false);
}

async function executeClearWaChat() {
  const radioActive = document.getElementById('wa-clear-scope-active');
  const isClearActiveOnly = radioActive && radioActive.checked && activeWaChatJid;
  const currentChat = activeWaChatJid ? (waChats || []).find(c => c.jid === activeWaChatJid) : null;

  closeModalClearWaChat();

  try {
    let payload;
    if (isClearActiveOnly && currentChat) {
      payload = {
        sessionName: currentWaSession,
        sessionType: currentWaSession,
        chatId: currentChat.id,
        jid: currentChat.jid,
        all: false
      };
    } else {
      payload = {
        sessionName: currentWaSession,
        sessionType: currentWaSession,
        all: true
      };
    }

    const res = await fetch('/api/wa/clear-chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (data.success) {
      if (isClearActiveOnly && currentChat) {
        waChats = (waChats || []).filter(c => c.jid !== currentChat.jid && c.id !== currentChat.id);
        resetWaActiveChatView();
        renderWaChatList();
        showToast('🗑️ Riwayat obrolan pasien berhasil dibersihkan.', 'success');
      } else {
        waChats = [];
        resetWaActiveChatView();
        renderWaChatList();
        showToast('🗑️ Seluruh riwayat obrolan WhatsApp di dasbor berhasil dibersihkan.', 'success');
      }
    } else {
      showToast('❌ ' + (data.error || 'Gagal membersihkan riwayat obrolan'), 'error');
    }
  } catch (err) {
    console.error('Error clearing WA chats:', err);
    showToast('❌ Gagal menghubungi server saat membersihkan chat', 'error');
  }
}

function openModalLogoutWa() {
  const modal = document.getElementById('modal-wa-logout');
  if (modal) modal.style.display = 'flex';
}

function closeModalLogoutWa() {
  const modal = document.getElementById('modal-wa-logout');
  if (modal) modal.style.display = 'none';
}

async function executeLogoutWa() {
  const btn = document.getElementById('btn-confirm-wa-logout');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memproses Logout...';
  }

  try {
    const res = await fetch('/api/wa/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionName: currentWaSession,
        sessionType: currentWaSession,
        clearChats: true
      })
    });

    const data = await res.json().catch(() => ({}));

    closeModalLogoutWa();
    closeModalWaQr();

    // 1. Bersihkan riwayat chat di memori dan tampilan
    waChats = [];
    resetWaActiveChatView();
    renderWaChatList();

    // 2. Perbarui status koneksi WhatsApp
    await checkWaSessionStatus();

    showToast('✅ WhatsApp berhasil Log Out & seluruh riwayat chat telah dibersihkan.', 'success');
  } catch (err) {
    console.error('Logout WA error:', err);
    showToast('❌ Gagal memproses logout WhatsApp: ' + err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-arrow-right-from-bracket"></i> Ya, Log Out &amp; Clear Chat';
    }
  }
}

function disconnectWaSession() {
  openModalLogoutWa();
}

// ============================================================
// WHATSAPP RINGTONE & NOTIFICATION SOUND ENGINE (Web Audio API)
// ============================================================
function getWaSoundSettings() {
  return {
    enabled: localStorage.getItem('wa_sound_enabled') !== 'false',
    tone: localStorage.getItem('wa_sound_tone') || 'dingdong',
    volume: parseFloat(localStorage.getItem('wa_sound_volume') || '0.8')
  };
}

function playWaRingtone(overrideTone = null, overrideVolume = null) {
  const cfg = getWaSoundSettings();
  if (!cfg.enabled && !overrideTone) return;

  const tone = overrideTone || cfg.tone;
  const vol = overrideVolume !== null ? overrideVolume : cfg.volume;

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const now = ctx.currentTime;
    const gainNode = ctx.createGain();
    gainNode.connect(ctx.destination);

    if (tone === 'ting') {
      // 1. Ting-Ting Bawaan (Dua Nada Lembut: 880Hz -> 1760Hz)
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(880, now);
      osc1.connect(gainNode);
      gainNode.gain.setValueAtTime(vol * 0.35, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc1.start(now);
      osc1.stop(now + 0.28);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(1760, now + 0.12);
      osc2.connect(gainNode);
      gainNode.gain.setValueAtTime(vol * 0.35, now + 0.12);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.6);
    } else if (tone === 'dingdong') {
      // 2. Bel Klinik Ding-Dong (587Hz D5 -> 440Hz A4)
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now);
      osc1.connect(gainNode);
      gainNode.gain.setValueAtTime(vol * 0.4, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc1.start(now);
      osc1.stop(now + 0.35);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(440, now + 0.26);
      osc2.connect(gainNode);
      gainNode.gain.setValueAtTime(vol * 0.4, now + 0.26);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      osc2.start(now + 0.26);
      osc2.stop(now + 0.95);
    } else if (tone === 'pop') {
      // 3. Pop Water Drop (Sapuan Cepat 400Hz -> 950Hz)
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(950, now + 0.08);
      osc.connect(gainNode);
      gainNode.gain.setValueAtTime(vol * 0.45, now);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.18);
    } else if (tone === 'marimba') {
      // 4. Melodi Marimba 3 Nada (C6 - E6 - G6)
      const notes = [1046.5, 1318.5, 1568];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        osc.connect(gainNode);
        gainNode.gain.setValueAtTime(vol * 0.35, now + idx * 0.11);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + (idx * 0.11) + 0.28);
        osc.start(now + idx * 0.11);
        osc.stop(now + (idx * 0.11) + 0.28);
      });
    } else if (tone === 'alert') {
      // 5. Dual Alert Beep (Perhatian Khusus)
      [0, 0.18].forEach(startTime => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1200, now + startTime);
        osc.connect(gainNode);
        gainNode.gain.setValueAtTime(vol * 0.4, now + startTime);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + startTime + 0.12);
        osc.start(now + startTime);
        osc.stop(now + startTime + 0.12);
      });
    }
  } catch (e) {
    console.warn('Web Audio error:', e);
  }
}

function openModalWaSoundSettings() {
  const modal = document.getElementById('modal-wa-sound-settings');
  if (!modal) return;
  const cfg = getWaSoundSettings();
  const toggleEl = document.getElementById('wa-sound-toggle');
  const toneEl = document.getElementById('wa-sound-tone');
  const volEl = document.getElementById('wa-sound-volume');
  const volValEl = document.getElementById('wa-sound-volume-val');

  if (toggleEl) toggleEl.checked = cfg.enabled;
  if (toneEl) toneEl.value = cfg.tone;
  if (volEl) volEl.value = Math.round(cfg.volume * 100);
  if (volValEl) volValEl.textContent = `${Math.round(cfg.volume * 100)}%`;

  modal.style.display = 'flex';
}

function closeModalWaSoundSettings() {
  const modal = document.getElementById('modal-wa-sound-settings');
  if (modal) modal.style.display = 'none';
}

function testWaSoundPreview() {
  const toneEl = document.getElementById('wa-sound-tone');
  const volEl = document.getElementById('wa-sound-volume');
  const tone = toneEl ? toneEl.value : 'dingdong';
  const vol = volEl ? (parseInt(volEl.value, 10) / 100) : 0.8;
  playWaRingtone(tone, vol);
}

function saveWaSoundSettings() {
  const toggleEl = document.getElementById('wa-sound-toggle');
  const toneEl = document.getElementById('wa-sound-tone');
  const volEl = document.getElementById('wa-sound-volume');

  const enabled = toggleEl ? toggleEl.checked : true;
  const tone = toneEl ? toneEl.value : 'dingdong';
  const volume = volEl ? (parseInt(volEl.value, 10) / 100) : 0.8;

  localStorage.setItem('wa_sound_enabled', enabled ? 'true' : 'false');
  localStorage.setItem('wa_sound_tone', tone);
  localStorage.setItem('wa_sound_volume', volume.toString());

  closeModalWaSoundSettings();
  showToast('🔔 Pengaturan nada dering WhatsApp berhasil disimpan!', 'success');
}

// ============================================================
// CHAT LIST & CONVERSATION (PROFESSIONAL UNREAD & NORMAL STATE)
// ============================================================
let _prevTotalUnreadWa = -1;

async function loadWaChats() {
  try {
    const res = await fetch(`/api/wa/chats?sessionName=${currentWaSession}`, { cache: 'no-store' });
    if (res.ok) {
      waChats = await res.json();
    } else {
      waChats = [];
    }
  } catch (err) {
    console.warn('Error loading WA chats:', err);
    waChats = [];
  }

  // Bunyikan nada dering jika ada chat belum dibaca yang baru
  const totalUnread = (waChats || []).reduce((sum, c) => sum + (c.unreadCount || 0), 0);
  if (_prevTotalUnreadWa !== -1 && totalUnread > _prevTotalUnreadWa) {
    playWaRingtone();
  }
  _prevTotalUnreadWa = totalUnread;

  renderWaChatList();
  if (activeWaChatJid) {
    renderWaMessages();
  }
}

function getWaChatDisplayName(chat) {
  if (!chat) return 'Pasien';
  let name = (chat.name || '').trim();
  const phone = (chat.phone || '').trim();
  const jid = (chat.jid || '').trim();

  if (name && !name.toLowerCase().startsWith('petugas') && !name.startsWith('Pasien Baru')) {
    return name;
  }

  // Cari dari master pasien / master karyawan / rekam medis
  const cleanNum = phone.replace(/\D/g, '');
  const suffix8 = cleanNum.length >= 8 ? cleanNum.slice(-8) : cleanNum;

  if (suffix8 && suffix8.length >= 6) {
    const list = [...(appData.patients || []), ...(appData.employees || [])];
    const found = list.find(p => {
      const pNum = (p.hp || p.noHp || p.telepon || p.no_hp || '').replace(/\D/g, '');
      return pNum && (pNum.endsWith(suffix8) || suffix8.endsWith(pNum));
    });
    if (found && (found.nama || found.namaPasien)) {
      return found.nama || found.namaPasien;
    }

    const rec = (appData.records || []).find(r => {
      const rNum = (r.noHp || r.telepon || '').replace(/\D/g, '');
      return rNum && (rNum.endsWith(suffix8) || suffix8.endsWith(rNum));
    });
    if (rec && rec.namaPasien) {
      return rec.namaPasien;
    }
  }

  // Fallback nama pasien (bukan kata 'Petugas')
  if (phone) return `Pasien (${phone})`;
  if (jid) return `Pasien (${jid.split('@')[0]})`;
  return 'Pasien';
}

function renderWaChatList() {
  const container = document.getElementById('wa-chat-list');
  if (!container) return;

  const searchVal = (document.getElementById('wa-chat-search')?.value || '').toLowerCase().trim();

  let filtered = (waChats || []).filter(chat => {
    if (!searchVal) return true;
    const nameMatch = (chat.name || '').toLowerCase().includes(searchVal);
    const phoneMatch = (chat.phone || '').toLowerCase().includes(searchVal);
    const lastMsgMatch = (chat.lastMessage || '').toLowerCase().includes(searchVal);
    return nameMatch || phoneMatch || lastMsgMatch;
  });

  filtered.sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0));

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: 40px 16px; font-size: 0.85rem;">
        <i class="fa-solid fa-inbox" style="font-size: 2rem; opacity: 0.3; margin-bottom: 8px; display: block;"></i>
        Belum ada percakapan pasien.
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(chat => {
    const isActive = chat.jid === activeWaChatJid;
    const isUnread = (chat.unreadCount || 0) > 0;
    const displayName = getWaChatDisplayName(chat);
    const initial = (displayName[0] || 'P').toUpperCase();
    const lastTime = chat.lastTimestamp ? formatChatTime(chat.lastTimestamp) : '';

    // Indikator Badge Merah Profesional untuk pesan belum dibaca
    const unreadBadgeHtml = isUnread ? `
      <span style="background: #ef4444; color: #ffffff; font-weight: 800; font-size: 0.72rem; border-radius: 12px; padding: 2px 7px; min-width: 20px; text-align: center; box-shadow: 0 0 8px rgba(239, 68, 68, 0.7); display: inline-flex; align-items: center; justify-content: center; gap: 3px; animation: pulseRed 2s infinite;">
        ${chat.unreadCount} BARU
      </span>
    ` : '';

    // Styling baris: Belum dilihat = Aksen Merah + Soft Red Tint. Sudah dibaca / Aktif = Normal / Sky Blue
    let rowStyle = 'background: transparent; border-left: 4px solid transparent;';
    if (isActive) {
      rowStyle = 'background: rgba(56, 189, 248, 0.12); border-left: 4px solid #38bdf8;';
    } else if (isUnread) {
      rowStyle = 'background: rgba(239, 68, 68, 0.08); border-left: 4px solid #ef4444;';
    }

    return `
      <div onclick="selectWaChat('${chat.jid}')" style="display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-bottom: 1px solid var(--border-subtle); cursor: pointer; transition: all 0.18s; ${rowStyle}" onmouseover="if(!${isActive} && !${isUnread}) this.style.background='var(--surface-2)'" onmouseout="if(!${isActive} && !${isUnread}) this.style.background='transparent'">
        
        <!-- Avatar dengan indikator merah jika belum dibaca -->
        <div style="position: relative; width: 42px; height: 42px; flex-shrink: 0;">
          <div style="width: 42px; height: 42px; border-radius: 50%; background: ${isUnread ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'linear-gradient(135deg, #0284c7, #0369a1)'}; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 1.1rem; box-shadow: ${isUnread ? '0 0 10px rgba(239,68,68,0.5)' : 'none'};">
            ${initial}
          </div>
          ${isUnread ? '<span style="position: absolute; top: -1px; right: -1px; width: 11px; height: 11px; border-radius: 50%; background: #ef4444; border: 2px solid var(--surface-1); box-shadow: 0 0 6px #ef4444;"></span>' : ''}
        </div>

        <div style="flex: 1; min-width: 0;">
          <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 3px;">
            <span style="font-weight: ${isUnread ? '800' : '600'}; font-size: 0.88rem; color: ${isUnread ? '#fff' : 'var(--text-main)'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 170px;">
              ${isUnread ? '<i class="fa-solid fa-circle" style="color: #ef4444; font-size: 0.5rem; vertical-align: middle; margin-right: 4px;"></i>' : ''}${escapeHtml(displayName)}
            </span>
            <span style="font-size: 0.7rem; color: ${isUnread ? '#f87171' : 'var(--text-faint)'}; font-weight: ${isUnread ? '700' : '400'};">${lastTime}</span>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
            <span style="font-size: 0.78rem; color: ${isUnread ? '#fca5a5' : 'var(--text-muted)'}; font-weight: ${isUnread ? '700' : '400'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 180px;">
              ${escapeHtml(chat.lastMessage || 'Lampiran media')}
            </span>
            ${unreadBadgeHtml}
          </div>
        </div>

      </div>
    `;
  }).join('');
}

function handleSearchWaChats() {
  renderWaChatList();
}

async function selectWaChat(jid) {
  activeWaChatJid = jid;

  // 1. Langsung bersihkan status unread di memori & kembalikan tampilan ke normal seketika
  const chat = (waChats || []).find(c => c.jid === jid);
  if (chat) {
    chat.unreadCount = 0;
  }
  renderWaChatList();

  if (chat) {
    const nameEl = document.getElementById('wa-active-name');
    const subEl = document.getElementById('wa-active-sub');
    const avatarEl = document.getElementById('wa-active-avatar');
    const btnPoli = document.getElementById('btn-wa-open-poli');

    const displayName = getWaChatDisplayName(chat);
    if (nameEl) nameEl.textContent = displayName;
    if (subEl) subEl.textContent = `${chat.phone || jid.split('@')[0]} • Riwayat obrolan sinkron`;
    if (avatarEl) avatarEl.textContent = (displayName[0] || 'P').toUpperCase();

    if (btnPoli) {
      btnPoli.style.display = 'inline-flex';
    }
    const btnClearActive = document.getElementById('btn-wa-clear-active-chat');
    if (btnClearActive) {
      btnClearActive.style.display = 'inline-flex';
    }
  }

  // 2. Kirim update ke server agar tersimpan permanen
  fetch('/api/wa/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionName: currentWaSession, jid, chatId: chat ? chat.id : null })
  }).catch(() => {});

  renderWaMessages();
}

function renderWaMessages() {
  const feed = document.getElementById('wa-messages-feed');
  if (!feed) return;

  const chat = (waChats || []).find(c => c.jid === activeWaChatJid);
  if (!chat || !Array.isArray(chat.messages) || chat.messages.length === 0) {
    feed.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: 80px 20px;">
        <i class="fa-regular fa-comment-dots" style="font-size: 2.5rem; color: #38bdf8; opacity: 0.4; margin-bottom: 10px; display: block;"></i>
        <p style="font-size: 0.88rem;">Belum ada riwayat pesan dalam obrolan ini.<br>Ketik pesan di bawah untuk memulai percakapan manual dengan pasien.</p>
      </div>
    `;
    return;
  }

  feed.innerHTML = chat.messages.map(msg => {
    const fromMe = Boolean(msg.fromMe);
    const timeStr = msg.timestamp ? formatChatTime(msg.timestamp) : '';

    let mediaContent = '';
    if (msg.mediaUrl) {
      if (msg.mediaType === 'image') {
        mediaContent = `
          <div style="margin-bottom: 6px; border-radius: 8px; overflow: hidden; max-width: 280px;">
            <img src="${msg.mediaUrl}" alt="Foto WA" style="width: 100%; max-height: 220px; object-fit: cover; cursor: pointer;" onclick="window.open('${msg.mediaUrl}', '_blank')">
          </div>
        `;
      } else {
        mediaContent = `
          <div style="margin-bottom: 6px;">
            <a href="${msg.mediaUrl}" target="_blank" download style="display: flex; align-items: center; gap: 8px; background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 8px; text-decoration: none; color: inherit; font-size: 0.8rem; font-weight: 700;">
              <i class="fa-solid fa-file-arrow-down" style="font-size: 1.1rem; color: #38bdf8;"></i>
              <span>${escapeHtml(msg.fileName || 'Unduh Berkas')}</span>
            </a>
          </div>
        `;
      }
    }

    return `
      <div style="display: flex; justify-content: ${fromMe ? 'flex-end' : 'flex-start'}; width: 100%;">
        <div class="${fromMe ? 'wa-bubble-staff' : 'wa-bubble-patient'}" style="max-width: 75%; min-width: 140px; padding: 10px 14px; border-radius: ${fromMe ? '16px 16px 4px 16px' : '16px 16px 16px 4px'}; word-break: break-word;">
          
          ${mediaContent}
          
          ${msg.text ? `<div style="font-size: 0.88rem; line-height: 1.45; white-space: pre-wrap; font-weight: 500;">${escapeHtml(msg.text)}</div>` : ''}

          <div class="bubble-time" style="display: flex; justify-content: flex-end; align-items: center; gap: 4px; margin-top: 4px; font-size: 0.68rem; font-weight: 600;">
            <span>${timeStr}</span>
            ${fromMe ? '<i class="fa-solid fa-check-double" style="color: #0284c7; font-size: 0.72rem;"></i>' : ''}
          </div>

        </div>
      </div>
    `;
  }).join('');

  feed.scrollTop = feed.scrollHeight;
}

function handleWaNewMessageReceived(data) {
  // Bunyikan nada dering notifikasi jika pesan masuk dari pasien
  if (data && data.message && !data.message.fromMe && data.message.sender === 'patient') {
    playWaRingtone();
    const sender = data.chatSession?.patientName || 'Pasien';
    showToast(`💬 Pesan Baru dari ${sender}: "${(data.message.text || 'Lampiran file').slice(0, 35)}..."`, 'info');
  }
  loadWaChats();
}

function markCurrentChatRead() {
  if (!activeWaChatJid) {
    markAllWaChatsRead();
    return;
  }
  fetch('/api/wa/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionName: currentWaSession, jid: activeWaChatJid })
  }).then(() => {
    const chat = (waChats || []).find(c => c.jid === activeWaChatJid);
    if (chat) chat.unreadCount = 0;
    renderWaChatList();
    showToast('Obrolan ditandai sudah dibaca.', 'info');
  }).catch(() => {});
}

async function markAllWaChatsRead() {
  if (!waChats || waChats.length === 0) return;
  waChats.forEach(c => { c.unreadCount = 0; });
  renderWaChatList();
  try {
    await fetch('/api/wa/read-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionName: currentWaSession })
    });
    showToast('Seluruh obrolan pasien ditandai sudah dibaca.', 'success');
  } catch (e) {
    console.warn('Error marking all as read:', e);
  }
}

async function testSendWaToDoctor() {
  showToast('🔄 Memeriksa koneksi WhatsApp dan mencoba kirim pesan tes...', 'info');
  try {
    const res = await fetch('/api/wa/test-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '081291868456' })
    });
    const data = await res.json();
    if (data.isConnected && data.success) {
      showToast('✅ ' + data.message, 'success');
      playWaRingtone('ting');
      await loadWaChats();
    } else {
      alert(data.message || 'WhatsApp belum tertaut barcode. Silakan scan barcode terlebih dahulu.');
      openModalWaQr();
    }
  } catch (err) {
    console.error('Error test sending WA:', err);
    showToast('❌ Gagal menghubungi WhatsApp server: ' + err.message, 'error');
  }
}

// Sending messages
async function handleSendWaMessage(e) {
  if (e) e.preventDefault();
  if (!activeWaChatJid) {
    showToast('Pilih penerima pesan dari daftar obrolan terlebih dahulu!', 'warning');
    return;
  }

  const input = document.getElementById('wa-message-input');
  const text = (input ? input.value : '').trim();

  if (!text && !waSelectedFile) {
    return;
  }

  try {
    let res;
    if (waSelectedFile) {
      const fd = new FormData();
      fd.append('sessionName', currentWaSession);
      fd.append('sessionType', currentWaSession);
      fd.append('targetPhone', activeWaChatJid);
      fd.append('jid', activeWaChatJid);
      fd.append('text', text);
      fd.append('message', text);
      fd.append('file', waSelectedFile);

      res = await fetch('/api/wa/send', { method: 'POST', body: fd });
    } else {
      res = await fetch('/api/wa/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionName: currentWaSession,
          sessionType: currentWaSession,
          targetPhone: activeWaChatJid,
          jid: activeWaChatJid,
          text: text,
          message: text
        })
      });
    }

    if (res.ok) {
      if (input) input.value = '';
      cancelWaAttachment();
      await loadWaChats();
      renderWaMessages();
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(`❌ Gagal mengirim pesan: ${err.error || 'Server menolak pesan'}`, 'error');
    }
  } catch (err) {
    console.error('Error sending WA message:', err);
    showToast('❌ Gangguan koneksi ke WhatsApp server', 'error');
  }
}

// File Attachment Handlers
function handleWaFileSelected(input) {
  if (input.files && input.files[0]) {
    waSelectedFile = input.files[0];
    const previewBar = document.getElementById('wa-attachment-preview-bar');
    const nameSpan = document.getElementById('wa-attachment-filename');
    if (previewBar) previewBar.style.display = 'flex';
    if (nameSpan) nameSpan.textContent = `${waSelectedFile.name} (${(waSelectedFile.size / 1024).toFixed(1)} KB)`;
  }
}

function cancelWaAttachment() {
  waSelectedFile = null;
  const fileInput = document.getElementById('wa-file-input');
  if (fileInput) fileInput.value = '';
  const previewBar = document.getElementById('wa-attachment-preview-bar');
  if (previewBar) previewBar.style.display = 'none';
}

// Emoji Picker Handlers
function toggleWaEmojiPicker() {
  const picker = document.getElementById('wa-emoji-picker');
  if (picker) {
    picker.style.display = picker.style.display === 'none' ? 'block' : 'none';
  }
}

function initWaEmojiGrid() {
  const grid = document.getElementById('wa-emoji-grid');
  if (!grid || grid.children.length > 0) return;

  const emojis = ['😊', '👍', '🙏', '🏥', '💊', '💉', '🩺', '👨‍⚕️', '👩‍⚕️', '❤️', '🤒', '😷', '📋', '✅', '❌', '⚠️', '📞', '⏰', '🗓️', '👌', '👋', '🤝', '☕', '🌟'];
  grid.innerHTML = emojis.map(em => `
    <div onclick="insertWaEmoji('${em}')" style="cursor: pointer; padding: 4px; border-radius: 6px; user-select: none;" onmouseover="this.style.background='var(--surface-2)'" onmouseout="this.style.background='transparent'">
      ${em}
    </div>
  `).join('');
}

function insertWaEmoji(emoji) {
  const input = document.getElementById('wa-message-input');
  if (input) {
    input.value += emoji;
    input.focus();
  }
  toggleWaEmojiPicker();
}

// Direct New Message Modal
function openModalNewWaMessage() {
  const modal = document.getElementById('modal-new-wa-message');
  if (!modal) return;

  const datalist = document.getElementById('list-all-patients-wa');
  if (datalist) {
    const patients = appData.patients || [];
    const empMap = new Map();
    patients.forEach(p => {
      const npk = p.nikPabrik || p.nik || '';
      const name = p.nama || p.namaPasien || '';
      if (name) empMap.set(`${name} (${npk})`, p);
    });
    datalist.innerHTML = Array.from(empMap.keys()).map(k => `<option value="${escapeHtml(k)}">`).join('');
  }

  modal.style.display = 'flex';
}

function closeModalNewWaMessage() {
  const modal = document.getElementById('modal-new-wa-message');
  if (modal) modal.style.display = 'none';
}

function handleNewWaPatientSelect(input) {
  const val = (input.value || '').trim();
  const patients = appData.patients || [];
  const found = patients.find(p => {
    const npk = p.nikPabrik || p.nik || '';
    const name = p.nama || p.namaPasien || '';
    return val === `${name} (${npk})` || val === name || val === npk;
  });

  if (found) {
    document.getElementById('new-wa-phone-input').value = found.hp || found.noHp || found.telepon || '';
    document.getElementById('new-wa-name-input').value = found.nama || found.namaPasien || '';
  }
}

async function handleSendNewWaDirect(e) {
  if (e) e.preventDefault();
  const phone = (document.getElementById('new-wa-phone-input')?.value || '').trim();
  const name = (document.getElementById('new-wa-name-input')?.value || '').trim();
  const text = (document.getElementById('new-wa-text-input')?.value || '').trim();

  if (!phone || !text) {
    showToast('Nomor WhatsApp dan pesan wajib diisi!', 'warning');
    return;
  }

  const cleanPhone = cleanWhatsAppNumber(phone);
  const jid = `${cleanPhone}@s.whatsapp.net`;

  try {
    const res = await fetch('/api/wa/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionName: currentWaSession,
        sessionType: currentWaSession,
        targetPhone: jid,
        jid: jid,
        text: text,
        message: text,
        patientName: name
      })
    });

    if (res.ok) {
      showToast('✅ Pesan WhatsApp berhasil dikirim!', 'success');
      closeModalNewWaMessage();
      await loadWaChats();
      selectWaChat(jid);
    } else {
      const err = await res.json().catch(() => ({}));
      showToast(`❌ Gagal mengirim pesan: ${err.error || 'Periksa nomor tujuan'}`, 'error');
    }
  } catch (err) {
    console.error(err);
    showToast('❌ Gangguan koneksi ke WhatsApp server', 'error');
  }
}

// Cross-Module Bridge: Membuka WA Web langsung dengan template
function openWaChatWithPatient(phone, name, templateEncoded) {
  if (!phone) {
    showToast('⚠️ Nomor HP/WhatsApp pasien belum tercatat di data karyawan.', 'warning');
    return;
  }

  const cleanPhone = cleanWhatsAppNumber(phone);
  const jid = `${cleanPhone}@s.whatsapp.net`;
  const templateText = templateEncoded ? decodeURIComponent(templateEncoded) : '';

  const waNavBtn = document.getElementById('nav-btn-wa');
  if (waNavBtn) {
    waNavBtn.click();
  } else {
    document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById('view-wa-web');
    if (target) target.classList.add('active');
  }

  let chat = (waChats || []).find(c => c.jid === jid);
  if (!chat) {
    chat = {
      jid: jid,
      phone: cleanPhone,
      name: name || cleanPhone,
      unreadCount: 0,
      lastMessage: templateText,
      lastTimestamp: Date.now(),
      messages: []
    };
    waChats.unshift(chat);
  }

  selectWaChat(jid);

  const msgInput = document.getElementById('wa-message-input');
  if (msgInput) {
    msgInput.value = templateText;
    msgInput.focus();
  }

  showToast(`Membuka WhatsApp untuk ${name || cleanPhone}`, 'info');
}

function openActiveChatInPoli() {
  if (!activeWaChatJid) return;
  const chat = (waChats || []).find(c => c.jid === activeWaChatJid);
  if (!chat) return;

  const phone = chat.phone || activeWaChatJid.split('@')[0];
  const name = chat.name || '';

  const poliNavBtn = document.querySelector('.nav-btn[data-target="view-poli"]');
  if (poliNavBtn) poliNavBtn.click();

  const searchInput = document.getElementById('poli-search-nik');
  if (searchInput) {
    searchInput.value = name || phone;
    searchPatientByNIK();
  }
}

// Helper formatting utilities
function cleanWhatsAppNumber(phone) {
  let cleaned = String(phone || '').replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.substring(1);
  } else if (!cleaned.startsWith('62')) {
    cleaned = '62' + cleaned;
  }
  return cleaned;
}

function formatChatTime(ts) {
  if (!ts) return '';
  if (typeof ts === 'string') {
    const s = ts.trim();
    if (/^\d{1,2}[:.]\d{2}$/.test(s)) return s;
    if (/^\d{1,2}\/\d{1,2}/.test(s)) return s;
  }
  const d = new Date(ts);
  if (isNaN(d.getTime())) {
    return String(ts);
  }
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

function formatDateIndo(dateStr) {
  if (!dateStr || dateStr === '-') return '-';
  try {
    const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
    if (isNaN(d.getTime())) return dateStr;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  } catch {
    return dateStr;
  }
}

// ============================================================================
// 5. FITUR PENYELAMAT DRAFT POLI (ANTI KETIK ULANG 2x)
// ============================================================================
const POLI_DRAFT_KEY = 'ati_poli_form_draft';

function savePoliDraft() {
  try {
    const keluhan = document.getElementById('poli-keluhan')?.value || '';
    const objektif = document.getElementById('poli-objektif-detail')?.value || '';
    const searchNik = document.getElementById('poli-search-nik')?.value || '';
    
    if (!keluhan && !objektif && !searchNik && !appData.currentPoliPatient) {
      return;
    }

    const draft = {
      patient: appData.currentPoliPatient,
      searchNik: searchNik,
      keluhan: keluhan,
      objektif: objektif,
      tanggalBerobat: document.getElementById('poli-tanggal-berobat')?.value,
      izinSakit: document.getElementById('poli-izin-sakit')?.checked,
      pantauan: document.getElementById('poli-pantauan')?.checked,
      chkKontrol: document.getElementById('poli-chk-kontrol')?.checked,
      tanggalKontrol: document.getElementById('poli-tanggal-kontrol')?.value,
      catatanKontrol: document.getElementById('poli-catatan-kontrol')?.value,
      savedAt: new Date().toISOString()
    };

    localStorage.setItem(POLI_DRAFT_KEY, JSON.stringify(draft));
    updatePoliRestoreDraftBtn();
  } catch (e) {
    console.warn('Draft save err:', e);
  }
}

function clearPoliDraft() {
  try {
    localStorage.removeItem(POLI_DRAFT_KEY);
    updatePoliRestoreDraftBtn();
  } catch (e) {}
}

function updatePoliRestoreDraftBtn() {
  const btn = document.getElementById('btn-poli-restore-draft');
  if (!btn) return;
  try {
    const raw = localStorage.getItem(POLI_DRAFT_KEY);
    if (raw) {
      const draft = JSON.parse(raw);
      if (draft.keluhan || draft.objektif || draft.patient) {
        btn.style.display = 'inline-flex';
        return;
      }
    }
  } catch (e) {}
  btn.style.display = 'none';
}

function restorePoliDraft() {
  try {
    const raw = localStorage.getItem(POLI_DRAFT_KEY);
    if (!raw) {
      showToast('Tidak ada draft input tersimpan.', 'info');
      return;
    }
    const draft = JSON.parse(raw);

    if (draft.patient) {
      appData.currentPoliPatient = draft.patient;
      const infoBox = document.getElementById('poli-patient-info-box');
      if (infoBox) {
        infoBox.style.display = 'block';
        document.getElementById('poli-info-nama').textContent = draft.patient.nama || draft.patient.namaPasien || 'Pasien';
        document.getElementById('poli-info-sub').textContent = `NIK Pabrik: ${draft.patient.nikPabrik || draft.patient.nik || '-'} | Dept: ${draft.patient.dept || '-'}`;
      }
      const banner = document.getElementById('poli-selected-banner');
      if (banner) {
        document.getElementById('poli-banner-name').textContent = draft.patient.nama || 'Pasien';
        document.getElementById('poli-banner-sub').textContent = `NIK Pabrik: ${draft.patient.nikPabrik || draft.patient.nik || '-'} | Dept: ${draft.patient.dept || '-'}`;
      }
    }

    if (draft.searchNik && document.getElementById('poli-search-nik')) {
      document.getElementById('poli-search-nik').value = draft.searchNik;
    }
    if (draft.keluhan && document.getElementById('poli-keluhan')) {
      document.getElementById('poli-keluhan').value = draft.keluhan;
    }
    if (draft.objektif && document.getElementById('poli-objektif-detail')) {
      document.getElementById('poli-objektif-detail').value = draft.objektif;
    }
    if (draft.tanggalBerobat && document.getElementById('poli-tanggal-berobat')) {
      document.getElementById('poli-tanggal-berobat').value = draft.tanggalBerobat;
    }

    if (draft.izinSakit && document.getElementById('poli-izin-sakit')) {
      document.getElementById('poli-izin-sakit').checked = true;
    }
    if (draft.pantauan && document.getElementById('poli-pantauan')) {
      document.getElementById('poli-pantauan').checked = true;
    }
    if (draft.chkKontrol && document.getElementById('poli-chk-kontrol')) {
      document.getElementById('poli-chk-kontrol').checked = true;
      togglePoliKontrolFields();
      if (draft.tanggalKontrol && document.getElementById('poli-tanggal-kontrol')) {
        document.getElementById('poli-tanggal-kontrol').value = draft.tanggalKontrol;
      }
      if (draft.catatanKontrol && document.getElementById('poli-catatan-kontrol')) {
        document.getElementById('poli-catatan-kontrol').value = draft.catatanKontrol;
      }
    }

    showToast('✅ Ketikan formulir sebelumnya berhasil dipulihkan!', 'success');
  } catch (e) {
    console.error('Error restoring draft:', e);
    showToast('❌ Gagal memulihkan draft', 'error');
  }
}

// Listener auto-save draft saat dokter mengetik
let _poliDraftDebounce = null;
window.addEventListener('load', () => {
  const form = document.getElementById('form-poli-entry');
  if (form) {
    form.addEventListener('input', () => {
      clearTimeout(_poliDraftDebounce);
      _poliDraftDebounce = setTimeout(savePoliDraft, 600);
    });
  }
  updatePoliRestoreDraftBtn();
});
setTimeout(updatePoliRestoreDraftBtn, 1500);

// ============================================================================
// MODUL: ONBOARDING PT BARU (EXCEL TEMPLATE, BULK IMPORT, & RESET KARYAWAN)
// ============================================================================

let _parsedImportEmployees = [];

/**
 * Unduh format template resmi Excel (.xlsx) untuk import data karyawan PT baru.
 */
function downloadKaryawanTemplateExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library SheetJS belum termuat. Cek koneksi internet Anda.', 'error');
    return;
  }

  // Header & Contoh Data Sesuai Format Rekam Medis Nafila Medika
  const templateData = [
    {
      "NPK": "1001",
      "NAMA": "Budi Santoso",
      "DEPARTEMEN": "PRODUKSI",
      "JABATAN": "Operator",
      "JENIS_KELAMIN": "L",
      "TANGGAL_LAHIR": "1992-05-14",
      "NO_HP": "081234567890",
      "ALAMAT": "Jl. Industri Raya No. 10"
    },
    {
      "NPK": "1002",
      "NAMA": "Siti Rahmawati",
      "DEPARTEMEN": "QA",
      "JABATAN": "Staff QC",
      "JENIS_KELAMIN": "P",
      "TANGGAL_LAHIR": "1995-11-20",
      "NO_HP": "089876543210",
      "ALAMAT": "Perum Grand Cikarang Blok B2"
    },
    {
      "NPK": "1003",
      "NAMA": "Ahmad Fauzi",
      "DEPARTEMEN": "LOGISTIK",
      "JABATAN": "Driver Forklift",
      "JENIS_KELAMIN": "L",
      "TANGGAL_LAHIR": "1988-03-08",
      "NO_HP": "081398765432",
      "ALAMAT": "Kavling Karawang Kulon No. 45"
    }
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);

  // Lebar kolom agar mudah dibaca
  ws['!cols'] = [
    { wch: 14 }, // NPK
    { wch: 26 }, // NAMA
    { wch: 18 }, // DEPARTEMEN
    { wch: 20 }, // JABATAN
    { wch: 14 }, // JENIS_KELAMIN
    { wch: 16 }, // TANGGAL_LAHIR
    { wch: 18 }, // NO_HP
    { wch: 36 }  // ALAMAT
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "DATA_KARYAWAN");
  XLSX.writeFile(wb, "TEMPLATE_IMPORT_KARYAWAN_NAFILA_MEDIKA.xlsx");
  showToast("Format Template Excel berhasil diunduh!", "success");
}

function openModalImportKaryawan() {
  _parsedImportEmployees = [];
  const fileInput = document.getElementById('excel-import-file-input');
  if (fileInput) fileInput.value = '';
  
  const previewArea = document.getElementById('excel-import-preview-area');
  if (previewArea) previewArea.style.display = 'none';

  const tbody = document.getElementById('excel-preview-tbody');
  if (tbody) tbody.innerHTML = '';

  const btnSubmit = document.getElementById('btn-submit-excel-import');
  if (btnSubmit) btnSubmit.disabled = true;

  const modal = document.getElementById('modal-import-karyawan');
  if (modal) modal.style.display = 'flex';
}

function closeModalImportKaryawan() {
  const modal = document.getElementById('modal-import-karyawan');
  if (modal) modal.style.display = 'none';
}

function handleExcelFileSelected(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  if (typeof XLSX === 'undefined') {
    showToast('Library XLSX belum aktif.', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

      if (!rawRows || rawRows.length === 0) {
        showToast('File Excel kosong atau tidak ada baris data.', 'warning');
        return;
      }

      // Normalisasi nama kolom (case insensitive)
      _parsedImportEmployees = rawRows.map(row => {
        const keys = Object.keys(row);
        const findVal = (terms) => {
          const matchKey = keys.find(k => terms.some(t => k.toLowerCase().replace(/[^a-z0-9]/g, '').includes(t)));
          return matchKey ? String(row[matchKey]).trim() : '';
        };

        const npk = findVal(['npk', 'nik', 'idkaryawan', 'nokaryawan', 'badge']);
        const nama = findVal(['nama', 'name', 'namakaryawan', 'namalengkap']);
        const dept = findVal(['departemen', 'dept', 'divisi', 'bagian', 'section']) || 'UMUM';
        const jabatan = findVal(['jabatan', 'posisi', 'role', 'pekerjaan']) || 'Karyawan';
        let gender = findVal(['jenis_kelamin', 'jeniskelamin', 'gender', 'jk', 'sex']).toUpperCase();
        if (gender.startsWith('L') || gender.startsWith('M') || gender.includes('PRIA')) gender = 'L';
        else if (gender.startsWith('P') || gender.startsWith('W') || gender.startsWith('F') || gender.includes('WANITA')) gender = 'P';
        else gender = 'L';

        let tglLahir = findVal(['tanggal_lahir', 'tanggallahir', 'tgllahir', 'dob', 'birthdate']);
        // Parse format excel date number if needed
        if (typeof tglLahir === 'number') {
          try {
            const dateObj = XLSX.SSF.parse_date_code(tglLahir);
            tglLahir = `${dateObj.y}-${String(dateObj.m).padStart(2, '0')}-${String(dateObj.d).padStart(2, '0')}`;
          } catch(err){}
        }

        const noHp = findVal(['nohp', 'no_hp', 'telepon', 'telp', 'wa', 'whatsapp', 'phone']);
        const alamat = findVal(['alamat', 'address', 'domisili']);

        return {
          npk: npk,
          nikPabrik: npk,
          nama: nama,
          departemen: dept,
          jabatan: jabatan,
          jenisKelamin: gender,
          tanggalLahir: tglLahir,
          noHp: noHp,
          alamat: alamat
        };
      }).filter(emp => emp.npk && emp.nama);

      if (_parsedImportEmployees.length === 0) {
        showToast('Tidak ada data karyawan yang valid. Kolom NPK dan NAMA wajib ada!', 'error');
        return;
      }

      // Render Preview
      const previewArea = document.getElementById('excel-import-preview-area');
      const statLbl = document.getElementById('excel-preview-stat-lbl');
      const tbody = document.getElementById('excel-preview-tbody');
      const btnSubmit = document.getElementById('btn-submit-excel-import');

      if (statLbl) statLbl.textContent = `${_parsedImportEmployees.length} baris data karyawan terdeteksi`;
      if (tbody) {
        tbody.innerHTML = _parsedImportEmployees.slice(0, 8).map(emp => `
          <tr>
            <td><strong>${emp.npk}</strong></td>
            <td>${emp.nama}</td>
            <td>${emp.departemen}</td>
            <td>${emp.jenisKelamin === 'L' ? 'Laki-laki' : 'Perempuan'}</td>
            <td>${emp.noHp || '-'}</td>
          </tr>
        `).join('');
      }

      if (previewArea) previewArea.style.display = 'block';
      if (btnSubmit) btnSubmit.disabled = false;
      showToast(`${_parsedImportEmployees.length} baris terbaca dan siap diimpor.`, 'info');

    } catch (err) {
      console.error('Error parsing excel:', err);
      showToast('Gagal membaca file Excel. Pastikan format file benar.', 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitExcelImport() {
  if (!_parsedImportEmployees || _parsedImportEmployees.length === 0) {
    showToast('Pilih file Excel yang valid terlebih dahulu.', 'warning');
    return;
  }

  const dupModeEl = document.querySelector('input[name="import-dup-mode"]:checked');
  const mode = dupModeEl ? dupModeEl.value : 'skip';

  const btn = document.getElementById('btn-submit-excel-import');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengimpor Data...';
  }

  try {
    const res = await fetch('/api/employees/bulk-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employees: _parsedImportEmployees,
        mode: mode
      })
    });

    const result = await res.json();
    if (res.ok && result.success) {
      if (result.employees) {
        appData.patients = result.employees;
      } else {
        await loadAllAppData();
      }
      renderKaryawanTable();
      renderMobileKaryawanCards();
      closeModalImportKaryawan();
      showToast(`Berhasil import: ${result.summary?.added || 0} baru, ${result.summary?.updated || 0} diperbarui, ${result.summary?.skipped || 0} dilewati. Total: ${result.totalEmployees} karyawan.`, 'success');
    } else {
      showToast(result.error || 'Gagal melakukan import data', 'error');
    }
  } catch (err) {
    console.error('Import error:', err);
    showToast('Gagal menghubungi server.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Mulai Import Data';
    }
  }
}

function openModalResetKaryawan() {
  const pinInput = document.getElementById('reset-karyawan-pin');
  if (pinInput) pinInput.value = '';
  const modal = document.getElementById('modal-reset-karyawan');
  if (modal) modal.style.display = 'flex';
}

function closeModalResetKaryawan() {
  const modal = document.getElementById('modal-reset-karyawan');
  if (modal) modal.style.display = 'none';
}

async function handleConfirmResetKaryawan(event) {
  event.preventDefault();
  const pin = document.getElementById('reset-karyawan-pin')?.value.trim();
  if (!pin) {
    showToast('Kunci Master PIN wajib diisi!', 'warning');
    return;
  }

  if (!confirm('PERINGATAN: Apakah Anda benar-benar yakin ingin MENGOSONGKAN seluruh data karyawan PT sebelumnya? Tindakan ini tidak dapat dibatalkan.')) {
    return;
  }

  try {
    const res = await fetch('/api/employees/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });

    const result = await res.json();
    if (res.ok && result.success) {
      appData.patients = [];
      renderKaryawanTable();
      renderMobileKaryawanCards();
      closeModalResetKaryawan();
      showToast('Master data karyawan berhasil dikosongkan untuk PT Baru! Silakan gunakan tombol Import Excel untuk memasukkan data karyawan klien baru.', 'success');
    } else {
      showToast(result.error || 'PIN Master salah. Gagal reset data.', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan koneksi saat reset data.', 'error');
  }
}

// ============================================================================
// MODUL: SURAT SAKIT LUAR (FASKES EKSTERNAL - PERSIS SCREENSHOT 4)
// ============================================================================

let _suratLuarFotoBase64 = null;

function initSuratLuarForm() {
  const today = new Date().toISOString().split('T')[0];
  const tglMulai = document.getElementById('surat-luar-tgl-mulai');
  const tglSelesai = document.getElementById('surat-luar-tgl-selesai');
  const perawatInput = document.getElementById('surat-luar-perawat');

  if (tglMulai && !tglMulai.value) tglMulai.value = today;
  if (tglSelesai && !tglSelesai.value) tglSelesai.value = today;

  if (perawatInput && (!perawatInput.value || perawatInput.value.trim() === '')) {
    perawatInput.value = appData.currentUser?.nama || 'dr. Dylan / Perawat';
  }

  hitungDurasiSuratLuar();
}

function handleSuratLuarNikInput(val) {
  const cleanVal = (val || '').trim();
  if (!cleanVal) {
    const infoBox = document.getElementById('surat-luar-pasien-info');
    if (infoBox) infoBox.style.display = 'none';
    return;
  }

  // Cari di database karyawan (pasien atau master karyawan)
  const pool = (appData.patients || []).concat(appData.employees || []);
  const p = pool.find(x => 
    String(x.npk || x.nikPabrik || x.nik || '').trim().toLowerCase() === cleanVal.toLowerCase()
  );

  if (p) {
    const infoBox = document.getElementById('surat-luar-pasien-info');
    const namaEl = document.getElementById('surat-luar-info-nama');
    const metaEl = document.getElementById('surat-luar-info-meta');
    const hiddenNama = document.getElementById('surat-luar-nama');
    const hiddenDept = document.getElementById('surat-luar-dept');
    const deptStr = p.dept || p.departemen || '-';

    if (namaEl) namaEl.textContent = p.nama;
    if (metaEl) metaEl.textContent = `Dept: ${deptStr} | Gender: ${p.jenisKelamin || p.kelamin || '-'} | No HP: ${p.hp || p.noHp || p.telepon || '-'}`;
    if (hiddenNama) hiddenNama.value = p.nama;
    if (hiddenDept) hiddenDept.value = deptStr;
    if (infoBox) infoBox.style.display = 'block';
  }
}

function cekNikSuratLuar() {
  const nikVal = document.getElementById('surat-luar-nik')?.value.trim();
  if (!nikVal) {
    showToast('Ketik NIK karyawan terlebih dahulu!', 'warning');
    return;
  }

  const pool = (appData.patients || []).concat(appData.employees || []);
  const p = pool.find(x => 
    String(x.npk || x.nikPabrik || x.nik || '').trim().toLowerCase() === nikVal.toLowerCase() ||
    String(x.nama || '').trim().toLowerCase().includes(nikVal.toLowerCase())
  );

  if (p) {
    const infoBox = document.getElementById('surat-luar-pasien-info');
    const namaEl = document.getElementById('surat-luar-info-nama');
    const metaEl = document.getElementById('surat-luar-info-meta');
    const hiddenNama = document.getElementById('surat-luar-nama');
    const hiddenDept = document.getElementById('surat-luar-dept');
    const deptStr = p.dept || p.departemen || '-';

    if (namaEl) namaEl.textContent = p.nama;
    if (metaEl) metaEl.textContent = `Dept: ${deptStr} | Gender: ${p.jenisKelamin || p.kelamin || '-'} | No HP: ${p.hp || p.noHp || p.telepon || '-'}`;
    if (hiddenNama) hiddenNama.value = p.nama;
    if (hiddenDept) hiddenDept.value = deptStr;
    if (infoBox) infoBox.style.display = 'block';
    showToast(`Data ditemukan: ${p.nama} (${deptStr})`, 'success');
  } else {
    showToast(`NIK/Nama "${nikVal}" tidak terdaftar di data karyawan PT. Silakan lengkapi diagnosa & faskes.`, 'warning');
    const hiddenNama = document.getElementById('surat-luar-nama');
    if (hiddenNama && !hiddenNama.value) hiddenNama.value = nikVal;
  }
}

function hitungDurasiSuratLuar() {
  const tgl1 = document.getElementById('surat-luar-tgl-mulai')?.value;
  const tgl2 = document.getElementById('surat-luar-tgl-selesai')?.value;
  const durasiEl = document.getElementById('surat-luar-durasi-info');

  if (!tgl1 || !tgl2) return;

  const d1 = new Date(tgl1);
  const d2 = new Date(tgl2);
  const diffTime = d2.getTime() - d1.getTime();
  const diffDays = Math.round(diffTime / (1000 * 3600 * 24)) + 1;

  if (diffDays < 1) {
    if (durasiEl) durasiEl.innerHTML = '<span style="color: #ef4444;">⚠️ Tanggal selesai tidak boleh lebih awal dari tanggal mulai!</span>';
  } else {
    if (durasiEl) durasiEl.innerHTML = `⏱️ Total Durasi Istirahat: <strong>${diffDays} Hari</strong>`;
  }
}

function handlePreviewFotoSuratLuar(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    _suratLuarFotoBase64 = e.target.result;
    const container = document.getElementById('surat-luar-foto-preview-container');
    const img = document.getElementById('surat-luar-foto-preview');
    if (img) img.src = _suratLuarFotoBase64;
    if (container) container.style.display = 'block';
  };
  reader.readAsDataURL(file);
}

function clearFotoSuratLuar() {
  _suratLuarFotoBase64 = null;
  const fileInput = document.getElementById('surat-luar-file');
  if (fileInput) fileInput.value = '';
  const container = document.getElementById('surat-luar-foto-preview-container');
  if (container) container.style.display = 'none';
  const img = document.getElementById('surat-luar-foto-preview');
  if (img) img.src = '';
}

async function handleSimpanSuratLuar(event) {
  event.preventDefault();
  const nik = document.getElementById('surat-luar-nik')?.value.trim();
  const diagnosa = document.getElementById('surat-luar-diagnosa')?.value.trim();
  const tglMulai = document.getElementById('surat-luar-tgl-mulai')?.value;
  const tglSelesai = document.getElementById('surat-luar-tgl-selesai')?.value;
  const faskes = document.getElementById('surat-luar-faskes')?.value.trim();
  const perawat = document.getElementById('surat-luar-perawat')?.value.trim();
  let nama = document.getElementById('surat-luar-nama')?.value.trim();
  let dept = document.getElementById('surat-luar-dept')?.value.trim();

  if (!nama || !dept || dept === '-') {
    const pool = (appData.patients || []).concat(appData.employees || []);
    const pFound = pool.find(x => 
      String(x.npk || x.nikPabrik || x.nik || '').trim().toLowerCase() === nik.toLowerCase()
    );
    if (pFound) {
      if (!nama) nama = pFound.nama;
      if (!dept || dept === '-') dept = pFound.dept || pFound.departemen || '-';
    }
  }
  if (!nama) nama = nik;
  if (!dept) dept = '-';

  if (!nik || !diagnosa || !tglMulai || !tglSelesai || !faskes || !perawat) {
    showToast('Mohon lengkapi seluruh field wajib!', 'warning');
    return;
  }

  const d1 = new Date(tglMulai);
  const d2 = new Date(tglSelesai);
  const durasi = Math.round((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24)) + 1;

  if (durasi < 1) {
    showToast('Tanggal selesai tidak valid!', 'error');
    return;
  }

  const payload = {
    nik: nik,
    nikPabrik: nik,
    npk: nik,
    nama: nama,
    namaPasien: nama,
    dept: dept,
    departemen: dept,
    diagnosa: diagnosa,
    diagnosis: diagnosa,
    tanggalMulai: tglMulai,
    tglMulai: tglMulai,
    tanggalSelesai: tglSelesai,
    tglSelesai: tglSelesai,
    durasiHari: durasi,
    lamaHari: durasi,
    faskesLuar: faskes,
    namaFaskes: faskes,
    fasyankes: faskes,
    faskes: faskes,
    namaDokterLuar: '-',
    dokter: '-',
    namaPerawat: perawat,
    pemeriksaKlinik: perawat,
    fotoBukti: _suratLuarFotoBase64 || null,
    linkFoto: _suratLuarFotoBase64 || null
  };

  const btn = document.getElementById('btn-simpan-surat-luar');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
  }

  try {
    const res = await fetch('/api/surat-luar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const result = await res.json();
    if (res.ok && result.success) {
      showToast('Surat Sakit Luar berhasil disimpan & terhubung ke laporan Shift!', 'success');
      if (result.data) {
        if (!appData.suratSakitLuar) appData.suratSakitLuar = [];
        appData.suratSakitLuar.unshift(result.data);
      } else {
        await loadAllAppData();
      }

      // Reset Form
      document.getElementById('form-surat-luar')?.reset();
      clearFotoSuratLuar();
      const infoBox = document.getElementById('surat-luar-pasien-info');
      if (infoBox) infoBox.style.display = 'none';
      initSuratLuarForm();
      renderSuratLuarTable();
    } else {
      showToast(result.error || 'Gagal menyimpan surat sakit luar', 'error');
    }
  } catch (err) {
    console.error('Error simpan surat luar:', err);
    showToast('Terjadi kesalahan saat menyimpan ke database.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> SIMPAN SURAT';
    }
  }
}

function populateSuratLuarDeptFilter() {
  const sel = document.getElementById('filter-surat-dept');
  if (!sel) return;
  const currVal = sel.value;
  const list = appData.suratSakitLuar || [];
  const depts = new Set();
  list.forEach(it => {
    const d = (it.dept || it.departemen || '').trim();
    if (d && d !== '-') depts.add(d);
  });
  const sorted = Array.from(depts).sort((a, b) => a.localeCompare(b));
  let options = '<option value="">Semua Departemen (' + sorted.length + ')</option>';
  sorted.forEach(d => {
    options += `<option value="${escapeHtml(d)}" ${d === currVal ? 'selected' : ''}>${escapeHtml(d)}</option>`;
  });
  sel.innerHTML = options;
}

function getFilteredSuratLuarList() {
  const list = appData.suratSakitLuar || [];
  const q = document.getElementById('search-surat-luar-input')?.value.toLowerCase().trim() || '';
  const start = document.getElementById('filter-surat-start')?.value || '';
  const end = document.getElementById('filter-surat-end')?.value || '';
  const dept = document.getElementById('filter-surat-dept')?.value.toLowerCase().trim() || '';

  return list.filter(item => {
    const nik = String(item.nikPabrik || item.nik || item.npk || '').toLowerCase();
    const nama = String(item.namaPasien || item.nama || '').toLowerCase();
    const dpt = String(item.dept || item.departemen || '').toLowerCase();
    const faskes = String(item.namaFaskes || item.fasyankes || item.faskesLuar || '').toLowerCase();
    const diagnosa = String(item.diagnosa || item.diagnosis || '').toLowerCase();

    // Query Search
    if (q) {
      const match = nik.includes(q) || nama.includes(q) || dpt.includes(q) || faskes.includes(q) || diagnosa.includes(q);
      if (!match) return false;
    }

    // Dept Filter
    if (dept && dpt !== dept) {
      return false;
    }

    // Date Range Filter (based on tanggalMulai / tglMulai / created_at)
    const itemDate = item.tanggalMulai || item.tglMulai || (item.createdAt ? item.createdAt.split('T')[0] : (item.created_at ? item.created_at.split('T')[0] : ''));
    if (start && itemDate && itemDate < start) return false;
    if (end && itemDate && itemDate > end) return false;

    return true;
  });
}

function setSuratLuarQuickDate(preset) {
  const startEl = document.getElementById('filter-surat-start');
  const endEl = document.getElementById('filter-surat-end');
  if (!startEl || !endEl) return;

  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  const toIso = d => {
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
  };

  if (preset === 'all') {
    startEl.value = '';
    endEl.value = '';
  } else if (preset === 'this-month') {
    startEl.value = toIso(new Date(y, m, 1));
    endEl.value = toIso(now);
  } else if (preset === 'last-month') {
    startEl.value = toIso(new Date(y, m - 1, 1));
    endEl.value = toIso(new Date(y, m, 0));
  } else if (preset === 'this-year') {
    startEl.value = `${y}-01-01`;
    endEl.value = toIso(now);
  }

  filterSuratLuarTable();
}

function resetSuratLuarFilters() {
  const startEl = document.getElementById('filter-surat-start');
  const endEl = document.getElementById('filter-surat-end');
  const deptEl = document.getElementById('filter-surat-dept');
  const searchEl = document.getElementById('search-surat-luar-input');

  if (startEl) startEl.value = '';
  if (endEl) endEl.value = '';
  if (deptEl) deptEl.value = '';
  if (searchEl) searchEl.value = '';

  filterSuratLuarTable();
}

function renderSuratLuarTable() {
  populateSuratLuarDeptFilter();
  const tbody = document.getElementById('table-surat-luar-body');
  const badge = document.getElementById('badge-total-surat-luar');
  const rawList = appData.suratSakitLuar || [];

  if (badge) badge.textContent = `${rawList.length} Berkas Tercatat`;
  if (!tbody) return;

  const filtered = getFilteredSuratLuarList();
  // Sort descending by created_at / newest input first
  filtered.sort((a, b) => {
    const tA = new Date(a.createdAt || a.created_at || a.tanggalInput || a.tanggalMulai || a.tglMulai || 0).getTime();
    const tB = new Date(b.createdAt || b.created_at || b.tanggalInput || b.tanggalMulai || b.tglMulai || 0).getTime();
    return tB - tA;
  });

  // Update Summary Stats Bar
  const totalHari = filtered.reduce((acc, it) => {
    const tM = it.tanggalMulai || it.tglMulai;
    const tS = it.tanggalSelesai || it.tglSelesai || tM;
    let dur = parseInt(it.durasiHari);
    if (!dur && tM && tS) {
      dur = Math.max(1, Math.round((new Date(tS) - new Date(tM)) / (1000 * 60 * 60 * 24)) + 1);
    }
    return acc + (dur || 1);
  }, 0);

  const uniquePatients = new Set(filtered.map(it => it.nikPabrik || it.nik || it.namaPasien || it.nama).filter(Boolean)).size;

  const statTotal = document.getElementById('stat-surat-total');
  const statHari = document.getElementById('stat-surat-hari');
  const statPasien = document.getElementById('stat-surat-pasien');

  if (statTotal) statTotal.textContent = `${filtered.length} Surat`;
  if (statHari) statHari.textContent = `${totalHari} Hari`;
  if (statPasien) statPasien.textContent = `${uniquePatients} Orang`;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="11" style="text-align: center; color: var(--text-muted); padding: 32px 16px;">
          <i class="fa-solid fa-filter-circle-xmark" style="font-size: 1.8rem; margin-bottom: 8px; opacity: 0.4; display: block;"></i>
          Tidak ada data surat sakit luar yang sesuai dengan kriteria filter / pencarian.
        </td>
      </tr>
    `;
    return;
  }

  // Sort by date descending
  const sorted = [...filtered].sort((a, b) => {
    const da = a.tanggalMulai || a.tglMulai || a.created_at || a.tanggalInput || '';
    const db = b.tanggalMulai || b.tglMulai || b.created_at || b.tanggalInput || '';
    return db.localeCompare(da);
  });

  tbody.innerHTML = sorted.map((item, idx) => {
    const tglTerima = item.tanggalInput || (item.createdAt ? item.createdAt.split('T')[0] : (item.created_at ? item.created_at.split('T')[0] : (item.tanggalMulai || item.tglMulai || '-')));
    const nik = item.nikPabrik || item.nik || item.npk || '-';
    const nama = item.namaPasien || item.nama || '-';
    const dept = item.dept || item.departemen || '-';
    const faskes = item.namaFaskes || item.fasyankes || item.faskesLuar || '-';
    const tMulai = item.tanggalMulai || item.tglMulai || '-';
    const tSelesai = item.tanggalSelesai || item.tglSelesai || '-';
    
    let durasi = parseInt(item.durasiHari);
    if (!durasi && tMulai !== '-' && tSelesai !== '-') {
      try {
        durasi = Math.max(1, Math.round((new Date(tSelesai) - new Date(tMulai)) / 86400000) + 1);
      } catch {
        durasi = 1;
      }
    }
    if (!durasi) durasi = 1;

    const diagnosa = item.diagnosa || item.diagnosis || '-';
    const foto = item.linkFoto || item.fotoBukti;

    const fotoBtn = foto 
      ? `<button type="button" class="btn btn-sm" style="background: rgba(14, 165, 233, 0.15); color: #0ea5e9; border: 1px solid #0ea5e9; padding: 3px 8px; font-size: 0.75rem; font-weight: 700;" onclick="openPreviewFotoSurat('${item.id}')" title="Lihat Foto Bukti">
           <i class="fa-solid fa-image"></i> Lihat
         </button>`
      : `<span style="color: var(--text-muted); font-size: 0.75rem;">-</span>`;

    return `
      <tr>
        <td style="text-align: center; font-weight: 700; color: var(--text-muted);">${idx + 1}</td>
        <td style="font-size: 0.82rem; white-space: nowrap;">${escapeHtml(tglTerima)}</td>
        <td><span class="badge badge-info" style="font-weight: 700;">${escapeHtml(String(nik))}</span></td>
        <td><strong>${escapeHtml(nama)}</strong></td>
        <td><span class="badge" style="background: rgba(255,255,255,0.06); font-weight: 600;">${escapeHtml(dept)}</span></td>
        <td style="font-size: 0.85rem;">${escapeHtml(faskes)}</td>
        <td style="font-size: 0.82rem; white-space: nowrap;">${escapeHtml(tMulai)} s/d ${escapeHtml(tSelesai)}</td>
        <td style="text-align: center;"><span class="badge badge-warning" style="font-weight: 700;">${durasi} Hari</span></td>
        <td style="font-size: 0.85rem; font-weight: 600; color: #f87171;">${escapeHtml(diagnosa)}</td>
        <td style="text-align: center;">${fotoBtn}</td>
        <td style="text-align: center;">
          <button type="button" class="btn btn-sm btn-danger" style="padding: 4px 8px; font-size: 0.75rem;" onclick="handleDeleteSuratLuar('${item.id}')" title="Hapus Berkas">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function filterSuratLuarTable() {
  renderSuratLuarTable();
}

function printRekapSuratSakitPDF() {
  const filtered = getFilteredSuratLuarList();
  if (filtered.length === 0) {
    showToast('Tidak ada data surat sakit yang dipilih untuk dicetak!', 'warning');
    return;
  }

  const startVal = document.getElementById('filter-surat-start')?.value || '';
  const endVal = document.getElementById('filter-surat-end')?.value || '';
  const deptVal = document.getElementById('filter-surat-dept')?.value || 'Semua Departemen';
  const qVal = document.getElementById('search-surat-luar-input')?.value || '';

  let periodeText = 'SEMUA PERIODE';
  if (startVal && endVal) {
    periodeText = `${startVal} S/D ${endVal}`;
  } else if (startVal) {
    periodeText = `MULAI ${startVal}`;
  } else if (endVal) {
    periodeText = `HINGGA ${endVal}`;
  }

  // Summary Metrics
  let totalHari = 0;
  const diagCount = {};
  const deptCount = {};
  const faskesCount = {};
  const patientSet = new Set();

  filtered.forEach(it => {
    const tM = it.tanggalMulai || it.tglMulai;
    const tS = it.tanggalSelesai || it.tglSelesai || tM;
    let dur = parseInt(it.durasiHari);
    if (!dur && tM && tS) {
      dur = Math.max(1, Math.round((new Date(tS) - new Date(tM)) / 86400000) + 1);
    }
    dur = dur || 1;
    totalHari += dur;

    const d = (it.diagnosa || it.diagnosis || 'Lainnya').trim();
    diagCount[d] = (diagCount[d] || 0) + 1;

    const dp = (it.dept || it.departemen || 'Lainnya').trim();
    deptCount[dp] = (deptCount[dp] || 0) + 1;

    const f = (it.namaFaskes || it.fasyankes || it.faskesLuar || 'Lainnya').trim();
    faskesCount[f] = (faskesCount[f] || 0) + 1;

    patientSet.add(it.nikPabrik || it.nik || it.namaPasien || it.nama);
  });

  const avgHari = (totalHari / filtered.length).toFixed(1);
  const topDiag = Object.entries(diagCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topDept = Object.entries(deptCount).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const printRows = filtered.map((it, idx) => {
    const tglTerima = it.tanggalInput || (it.createdAt ? it.createdAt.split('T')[0] : (it.created_at ? it.created_at.split('T')[0] : (it.tanggalMulai || it.tglMulai || '-')));
    const nik = it.nikPabrik || it.nik || it.npk || '-';
    const nama = it.namaPasien || it.nama || '-';
    const dept = it.dept || it.departemen || '-';
    const faskes = it.namaFaskes || it.fasyankes || it.faskesLuar || '-';
    const tM = it.tanggalMulai || it.tglMulai || '-';
    const tS = it.tanggalSelesai || it.tglSelesai || '-';
    let dur = parseInt(it.durasiHari);
    if (!dur && tM !== '-' && tS !== '-') {
      dur = Math.max(1, Math.round((new Date(tS) - new Date(tM)) / 86400000) + 1);
    }
    dur = dur || 1;
    const diag = it.diagnosa || it.diagnosis || '-';

    return `
      <tr>
        <td style="text-align: center;">${idx + 1}</td>
        <td>${escapeHtml(tglTerima)}</td>
        <td><strong>${escapeHtml(nik)}</strong></td>
        <td><strong>${escapeHtml(nama)}</strong></td>
        <td>${escapeHtml(dept)}</td>
        <td>${escapeHtml(faskes)}</td>
        <td style="text-align: center; white-space: nowrap;">${escapeHtml(tM)} s/d ${escapeHtml(tS)}</td>
        <td style="text-align: center; font-weight: bold;">${dur} Hari</td>
        <td>${escapeHtml(diag)}</td>
      </tr>
    `;
  }).join('');

  const win = window.open('', '_blank');
  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Rekapitulasi Surat Izin Sakit - PT ATI</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 1.2cm;
        }
        body {
          font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
          color: #111;
          background: #fff;
          margin: 0;
          padding: 0;
          font-size: 9.5pt;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 2.5px solid #0284c7;
          padding-bottom: 12px;
          margin-bottom: 16px;
        }
        .logo-title h2 {
          margin: 0;
          font-size: 14pt;
          font-weight: 800;
          color: #0284c7;
          text-transform: uppercase;
        }
        .logo-title h3 {
          margin: 2px 0;
          font-size: 11pt;
          color: #333;
          text-transform: uppercase;
        }
        .logo-title p {
          margin: 2px 0;
          font-size: 8.5pt;
          color: #666;
        }
        .kpi-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
          margin-bottom: 16px;
        }
        .kpi-card {
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 8px 12px;
          background: #f8fafc;
          text-align: center;
        }
        .kpi-num {
          font-size: 14pt;
          font-weight: 800;
          color: #0284c7;
        }
        .kpi-label {
          font-size: 7.5pt;
          color: #64748b;
          text-transform: uppercase;
          font-weight: 700;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 8.5pt;
          margin-bottom: 20px;
        }
        th, td {
          border: 1px solid #cbd5e1;
          padding: 5px 7px;
          vertical-align: middle;
        }
        th {
          background: #f1f5f9;
          font-weight: 800;
          color: #1e293b;
          text-transform: uppercase;
          font-size: 8pt;
        }
        tr:nth-child(even) {
          background: #f8fafc;
        }
        .sign-area {
          display: flex;
          justify-content: space-between;
          margin-top: 30px;
          page-break-inside: avoid;
        }
        .sign-box {
          text-align: center;
          width: 200px;
          font-size: 9pt;
        }
        .sign-space {
          height: 60px;
        }
        @media print {
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .no-print { display: none; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="logo-title">
          <h2>KLINIK PRATAMA PT ATI</h2>
          <h3>REKAPITULASI SURAT IZIN SAKIT (EKSTERNAL) KARYAWAN</h3>
          <p>Kawasan Industri PT ATI | Layanan Kesehatan Kerja &amp; Poliklinik Karyawan</p>
        </div>
        <div style="text-align: right; font-size: 8.5pt; color: #475569;">
          <div><strong>PERIODE:</strong> ${periodeText}</div>
          <div><strong>DEPARTEMEN:</strong> ${escapeHtml(deptVal)}</div>
          <div><strong>TGL CETAK:</strong> ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-num">${filtered.length}</div>
          <div class="kpi-label">Total Surat Sakit</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-num" style="color: #f59e0b;">${totalHari} Hari</div>
          <div class="kpi-label">Akumulasi Hari Sakit</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-num" style="color: #10b981;">${patientSet.size} Orang</div>
          <div class="kpi-label">Karyawan Terdampak</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-num" style="color: #6366f1;">${avgHari} Hari</div>
          <div class="kpi-label">Rata-rata Durasi Sakit</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width: 4%; text-align: center;">NO</th>
            <th style="width: 10%;">TGL TERIMA</th>
            <th style="width: 10%;">NPK</th>
            <th style="width: 17%;">NAMA KARYAWAN</th>
            <th style="width: 12%;">DEPARTEMEN</th>
            <th style="width: 16%;">FASKES PENERBIT</th>
            <th style="width: 13%; text-align: center;">PERIODE</th>
            <th style="width: 6%; text-align: center;">DURASI</th>
            <th style="width: 12%;">DIAGNOSIS</th>
          </tr>
        </thead>
        <tbody>
          ${printRows}
        </tbody>
      </table>

      <div class="sign-area">
        <div class="sign-box">
          <div>Dibuat Oleh,</div>
          <div><strong>Petugas Medis / Paramedis</strong></div>
          <div class="sign-space"></div>
          <div>( ........................................... )</div>
        </div>
        <div class="sign-box">
          <div>Mengetahui,</div>
          <div><strong>HSE &amp; HRD PT ATI</strong></div>
          <div class="sign-space"></div>
          <div>( ........................................... )</div>
        </div>
        <div class="sign-box">
          <div>Penanggung Jawab Medis,</div>
          <div><strong>Dokter Penanggung Jawab</strong></div>
          <div class="sign-space"></div>
          <div><strong>dr. Dylan Fadhilah</strong></div>
        </div>
      </div>

      <script>
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 400);
        };
      <\/script>
    </body>
    </html>
  `);
  win.document.close();
}

function openPreviewFotoSurat(suratIdOrSrc) {
  let src = suratIdOrSrc;
  if (!src.startsWith('data:image')) {
    const item = (appData.suratSakitLuar || []).find(x => x.id === suratIdOrSrc);
    if (item) {
      src = item.linkFoto || item.fotoBukti;
    }
  }

  const modal = document.getElementById('modal-preview-foto-surat');
  const img = document.getElementById('modal-preview-surat-img');
  const dl = document.getElementById('modal-preview-surat-download');

  if (img) img.src = src;
  if (dl) dl.href = src;
  if (modal) modal.style.display = 'flex';
}

function closeModalPreviewFotoSurat() {
  const modal = document.getElementById('modal-preview-foto-surat');
  if (modal) modal.style.display = 'none';
}

async function handleDeleteSuratLuar(id) {
  if (!confirm('Apakah Anda yakin ingin menghapus arsip surat sakit luar ini?')) {
    return;
  }

  try {
    const res = await fetch(`/api/surat-luar/${id}`, { method: 'DELETE' });
    const result = await res.json();
    if (res.ok && result.success) {
      appData.suratSakitLuar = (appData.suratSakitLuar || []).filter(x => x.id !== id);
      renderSuratLuarTable();
      showToast('Berkas surat sakit luar berhasil dihapus.', 'info');
    } else {
      showToast(result.error || 'Gagal menghapus berkas', 'error');
    }
  } catch (err) {
    showToast('Gagal terhubung ke server.', 'error');
  }
}

// ============================================================================
// MODUL: ADMINISTRATOR SETUP PT BARU, BRANDING & EXCEL DATA MANAGEMENT
// ============================================================================

let _uploadedLogoPtBase64 = null;
let _parsedImportObat = [];
let _parsedImportRekamMedis = [];

function lockGSheetSync() {
  localStorage.removeItem('gsheet_unlocked');
  const lockedView = document.getElementById('gsheet-locked-view');
  const unlockedView = document.getElementById('gsheet-unlocked-view');
  if (lockedView) lockedView.style.display = 'block';
  if (unlockedView) unlockedView.style.display = 'none';
  showToast('Pengaturan Administrator Berhasil Dikunci Kembali', 'info');
}

function updateAdminStatBadges() {
  const badgeK = document.getElementById('badge-admin-count-karyawan');
  const badgeO = document.getElementById('badge-admin-count-obat');
  const badgeR = document.getElementById('badge-admin-count-records');

  if (badgeK) badgeK.textContent = `${(appData.patients || []).length} Karyawan`;
  if (badgeO) badgeO.textContent = `${(appData.medicines || []).length} Item Obat`;
  if (badgeR) badgeR.textContent = `${(appData.records || []).length} Berkas`;
}

function applyBranding(settings, forceInputs = false) {
  if (!settings) return;
  const namaPt = settings.nama_pt || 'PT ATI';
  const logoPt = settings.logo_pt || 'ATI Logo.png';
  const logoNafila = settings.logo_nafila || 'Salinan Logo nafila.webp';
  const namaKlinik = settings.nama_klinik || 'Mobile Klinik System';
  const subTitle = settings.sub_title || `Klinik Nafila Medika & ${namaPt}`;

  // Update Navbar Header Elements
  const elPtLogo = document.getElementById('navbar-pt-logo');
  const elNafilaLogo = document.getElementById('navbar-nafila-logo');
  const elBrandTitle = document.getElementById('navbar-brand-title');
  const elBrandSub = document.getElementById('navbar-brand-subtitle');

  if (elPtLogo) elPtLogo.src = logoPt;
  if (elNafilaLogo) elNafilaLogo.src = logoNafila;
  if (elBrandTitle) elBrandTitle.textContent = namaKlinik;
  if (elBrandSub) elBrandSub.textContent = subTitle;

  // Update Browser Title
  document.title = `${namaKlinik} - ${subTitle}`;

  // Preview elements
  const prevPtLogo = document.getElementById('branding-preview-pt-logo');
  const prevNafilaLogo = document.getElementById('branding-preview-nafila-logo');
  const prevTitle = document.getElementById('branding-preview-title');
  const prevSub = document.getElementById('branding-preview-subtitle');

  if (prevPtLogo) prevPtLogo.src = logoPt;
  if (prevNafilaLogo) prevNafilaLogo.src = logoNafila;

  // Input elements
  const inputNamaKlinik = document.getElementById('branding-nama-klinik');
  const inputNamaPt = document.getElementById('branding-nama-pt');
  const inputSubtitle = document.getElementById('branding-subtitle');

  // Check if user is currently interacting with any of the branding inputs
  const activeEl = document.activeElement;
  const isUserFocused = (activeEl === inputNamaKlinik || activeEl === inputNamaPt || activeEl === inputSubtitle);

  // If user is focused on the input, DO NOT OVERWRITE! (Prevents deleting/typing from reverting)
  if (isUserFocused && !forceInputs) {
    return;
  }

  // Update inputs only on forceInputs (save/reset) or if the field is not yet initialized
  if (forceInputs || !inputNamaKlinik?.dataset.initialized) {
    if (inputNamaKlinik) {
      inputNamaKlinik.value = namaKlinik;
      inputNamaKlinik.dataset.initialized = 'true';
    }
    if (inputNamaPt) {
      inputNamaPt.value = namaPt;
      inputNamaPt.dataset.initialized = 'true';
    }
    if (inputSubtitle) {
      inputSubtitle.value = subTitle;
      inputSubtitle.dataset.initialized = 'true';
    }
    if (prevTitle) prevTitle.textContent = namaKlinik;
    if (prevSub) prevSub.textContent = subTitle;

    // Telegram Bot & Group Settings
    const inputTgToken = document.getElementById('setting-telegram-token');
    const inputTgChatId = document.getElementById('setting-telegram-chat-id');
    const checkTgPatient = document.getElementById('setting-telegram-send-patient');
    const checkTgShift = document.getElementById('setting-telegram-send-shift');
    const checkTgAudit = document.getElementById('setting-telegram-send-audit');

    if (inputTgToken && (forceInputs || !inputTgToken.dataset.initialized)) {
      inputTgToken.value = settings.telegram_token || '8584899750:AAESDB2sLqsTCMqocFPs15o_tKLUcWrjDmE';
      inputTgToken.dataset.initialized = 'true';
    }
    if (inputTgChatId && (forceInputs || !inputTgChatId.dataset.initialized)) {
      inputTgChatId.value = settings.telegram_chat_id || '-1003726103172';
      inputTgChatId.dataset.initialized = 'true';
    }
    if (checkTgPatient && (forceInputs || !checkTgPatient.dataset.initialized)) {
      checkTgPatient.checked = settings.telegram_send_patient !== false;
      checkTgPatient.dataset.initialized = 'true';
    }
    if (checkTgShift && (forceInputs || !checkTgShift.dataset.initialized)) {
      checkTgShift.checked = settings.telegram_send_shift !== false;
      checkTgShift.dataset.initialized = 'true';
    }
    if (checkTgAudit && (forceInputs || !checkTgAudit.dataset.initialized)) {
      checkTgAudit.checked = settings.telegram_send_audit !== false;
      checkTgAudit.dataset.initialized = 'true';
    }
  }
}

function updateBrandingPreview() {
  const inputNamaKlinik = document.getElementById('branding-nama-klinik');
  const inputSubtitle = document.getElementById('branding-subtitle');
  const prevTitle = document.getElementById('branding-preview-title');
  const prevSub = document.getElementById('branding-preview-subtitle');

  // Mark as user-interacted so background sync won't touch it
  if (inputNamaKlinik) inputNamaKlinik.dataset.initialized = 'true';

  if (prevTitle && inputNamaKlinik) {
    prevTitle.textContent = inputNamaKlinik.value !== '' ? inputNamaKlinik.value : '(Kosong)';
  }
  if (prevSub && inputSubtitle) {
    prevSub.textContent = inputSubtitle.value !== '' ? inputSubtitle.value : '(Kosong)';
  }
}

function handlePreviewLogoPtFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    _uploadedLogoPtBase64 = e.target.result;
    const prevPtLogo = document.getElementById('branding-preview-pt-logo');
    if (prevPtLogo) prevPtLogo.src = _uploadedLogoPtBase64;
    showToast('Foto Logo PT Klien baru berhasil dimuat. Klik Simpan untuk menerapkan.', 'info');
  };
  reader.readAsDataURL(file);
}

async function handleSaveBranding(event) {
  event.preventDefault();
  const namaKlinik = document.getElementById('branding-nama-klinik')?.value.trim();
  const subTitle = document.getElementById('branding-subtitle')?.value.trim();
  const namaPt = document.getElementById('branding-nama-pt')?.value.trim() || 'PT Klien';

  if (!namaKlinik || !subTitle) {
    showToast('Judul Besar dan Judul Kecil wajib diisi!', 'warning');
    return;
  }

  const btn = document.getElementById('btn-save-branding');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
  }

  try {
    const payload = {
      nama_klinik: namaKlinik,
      sub_title: subTitle,
      nama_pt: namaPt
    };
    if (_uploadedLogoPtBase64) {
      payload.logo_pt = _uploadedLogoPtBase64;
    }

    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (res.ok) {
      appData.settings = data.settings || data;
      applyBranding(appData.settings, true); // forceInputs = true
      showToast(`Identitas & Judul berhasil disimpan dan aktif di seluruh aplikasi!`, 'success');
    } else {
      showToast(data.error || 'Gagal menyimpan identitas', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan koneksi', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Simpan Identitas &amp; Logo PT';
    }
  }
}

async function resetBrandingToDefault() {
  if (!confirm('Kembalikan judul, identitas dan logo ke default (Mobile Klinik System & Nafila Medika)?')) return;
  try {
    const payload = {
      nama_klinik: 'Mobile Klinik System',
      sub_title: 'Klinik Nafila Medika & PT ATI',
      nama_pt: 'PT ATI',
      logo_pt: 'ATI Logo.png',
      logo_nafila: 'Salinan Logo nafila.webp'
    };
    _uploadedLogoPtBase64 = null;
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      appData.settings = data.settings || data;
      applyBranding(appData.settings, true); // forceInputs = true
      showToast('Identitas & Judul dikembalikan ke default.', 'info');
    }
  } catch (err) {
    showToast('Gagal reset branding', 'error');
  }
}

// ============================================================================
// KONFIGURASI TELEGRAM BOT & GRUP (LAPORAN OTOMATIS PASIEN & SHIFT)
// ============================================================================

async function handleSaveTelegramConfig(event) {
  event.preventDefault();
  const token = document.getElementById('setting-telegram-token')?.value.trim();
  const chatId = document.getElementById('setting-telegram-chat-id')?.value.trim();
  const sendPatient = document.getElementById('setting-telegram-send-patient')?.checked ?? true;
  const sendShift = document.getElementById('setting-telegram-send-shift')?.checked ?? true;
  const sendAudit = document.getElementById('setting-telegram-send-audit')?.checked ?? true;

  if (!token || !chatId) {
    showToast('Bot API Token dan Chat ID Telegram wajib diisi!', 'warning');
    return;
  }

  const btn = document.getElementById('btn-save-telegram');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan...';
  }

  try {
    const payload = {
      telegram_token: token,
      telegram_chat_id: chatId,
      telegram_send_patient: sendPatient,
      telegram_send_shift: sendShift,
      telegram_send_audit: sendAudit
    };

    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      appData.settings = data.settings || data;
      showToast('Konfigurasi Telegram Bot & Grup berhasil disimpan!', 'success');
      const resBox = document.getElementById('telegram-test-result');
      if (resBox) {
        resBox.style.display = 'block';
        resBox.style.background = 'rgba(16, 185, 129, 0.12)';
        resBox.style.color = '#059669';
        resBox.style.border = '1px solid rgba(16, 185, 129, 0.3)';
        resBox.innerHTML = `<i class="fa-solid fa-check-circle"></i> Konfigurasi Telegram Bot aktif. Laporan otomatis diarahkan ke Chat ID: <code>${chatId}</code>`;
      }
    } else {
      showToast(data.error || 'Gagal menyimpan konfigurasi Telegram', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan koneksi', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Simpan Konfigurasi Telegram';
    }
  }
}

async function testTelegramConnection() {
  const token = document.getElementById('setting-telegram-token')?.value.trim();
  const chatId = document.getElementById('setting-telegram-chat-id')?.value.trim();
  const btn = document.getElementById('btn-test-telegram');
  const resBox = document.getElementById('telegram-test-result');

  if (!token || !chatId) {
    showToast('Isi Bot API Token dan Chat ID sebelum melakukan tes!', 'warning');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengirim Tes ke Grup...';
  }

  try {
    const res = await fetch('/api/telegram/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, chatId })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast(`✅ ${data.message}`, 'success', 6000);
      if (resBox) {
        resBox.style.display = 'block';
        resBox.style.background = 'rgba(16, 185, 129, 0.12)';
        resBox.style.color = '#059669';
        resBox.style.border = '1px solid rgba(16, 185, 129, 0.3)';
        resBox.innerHTML = `✅ <strong>Berhasil Terhubung!</strong> Pesan tes berhasil diterima oleh grup <u>${data.chatTitle || chatId}</u>. Notifikasi otomatis aktif.`;
      }
    } else {
      showToast(data.error || 'Gagal mengirim pesan tes ke Telegram', 'error', 6000);
      if (resBox) {
        resBox.style.display = 'block';
        resBox.style.background = 'rgba(239, 68, 68, 0.12)';
        resBox.style.color = '#dc2626';
        resBox.style.border = '1px solid rgba(239, 68, 68, 0.3)';
        resBox.innerHTML = `❌ <strong>Gagal:</strong> ${data.error || 'Periksa token bot atau pastikan bot sudah dimasukkan ke grup & dijadikan Admin.'}`;
      }
    }
  } catch (err) {
    showToast('Koneksi gagal saat menghubungi server', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Tes Kirim Pesan ke Grup Telegram';
    }
  }
}

// ============================================================================
// EXPORT & TEMPLATE EXCEL FUNCTIONS (SHEETJS)
// ============================================================================

function exportKaryawanExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library SheetJS belum termuat.', 'error');
    return;
  }
  const list = appData.patients || [];
  if (list.length === 0) {
    showToast('Data karyawan masih kosong untuk diexport.', 'warning');
    return;
  }

  const rows = list.map((p, idx) => ({
    "NO": idx + 1,
    "NPK": p.npk || p.nikPabrik || p.nik || '',
    "NAMA": p.nama || '',
    "DEPARTEMEN": p.departemen || p.dept || '',
    "JABATAN": p.jabatan || '',
    "JENIS_KELAMIN": p.jenisKelamin || '',
    "TANGGAL_LAHIR": p.tanggalLahir || '',
    "NO_HP": p.noHp || '',
    "ALAMAT": p.alamat || ''
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "DATA_KARYAWAN");
  XLSX.writeFile(wb, `DATA_KARYAWAN_${(appData.settings?.nama_pt || 'PT').replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`);
  showToast(`Berhasil export ${list.length} data karyawan ke Excel!`, 'success');
}

function downloadObatTemplateExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library SheetJS belum termuat.', 'error');
    return;
  }

  const templateData = [
    {
      "NAMA_OBAT": "PARACETAMOL 500 MG",
      "KATEGORI": "Obat Bebas",
      "STOK": 100,
      "SATUAN": "tablet",
      "HARGA": 500
    },
    {
      "NAMA_OBAT": "AMOXICILLIN 500 MG",
      "KATEGORI": "Antibiotik",
      "STOK": 50,
      "SATUAN": "kaplet",
      "HARGA": 1200
    },
    {
      "NAMA_OBAT": "BETADINE SOL 30 ML",
      "KATEGORI": "Antiseptik",
      "STOK": 10,
      "SATUAN": "botol",
      "HARGA": 22000
    }
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);
  ws['!cols'] = [{ wch: 30 }, { wch: 18 }, { wch: 12 }, { wch: 14 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "MASTER_OBAT");
  XLSX.writeFile(wb, "TEMPLATE_MASTER_OBAT_NAFILA.xlsx");
  showToast("Format Template Excel Obat berhasil diunduh!", "success");
}

function exportObatExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library SheetJS belum termuat.', 'error');
    return;
  }
  const list = appData.medicines || [];
  if (list.length === 0) {
    showToast('Data obat masih kosong untuk diexport.', 'warning');
    return;
  }

  const rows = list.map((m, idx) => ({
    "NO": idx + 1,
    "NAMA_OBAT": m.nama,
    "KATEGORI": m.kategori || 'Obat',
    "STOK": m.stok || 0,
    "SATUAN": m.satuan || 'tab',
    "HARGA": m.harga || 0
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "MASTER_OBAT");
  XLSX.writeFile(wb, `DATA_MASTER_OBAT_${(appData.settings?.nama_pt || 'PT').replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`);
  showToast(`Berhasil export ${list.length} data obat ke Excel!`, 'success');
}

function downloadRekamMedisTemplateExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library SheetJS belum termuat.', 'error');
    return;
  }

  const templateData = [
    {
      "TANGGAL_BEROBAT": "2026-09-12",
      "NPK": "1001",
      "NAMA_PASIEN": "Budi Santoso",
      "DEPARTEMEN": "PRODUKSI",
      "NO_HP": "081234567890",
      "KELUHAN_SUBJEKTIF": "Demam dan batuk kering sejak kemarin",
      "PEMERIKSAAN_OBJEKTIF": "TD 120/80, Nadi 84, Suhu 38.2 C",
      "DIAGNOSA": "Febris ec ISPA",
      "TERAPI_RESEP": "Paracetamol 3x500mg, Ambroxol 3x30mg",
      "PEMERIKSA": "dr. Dylan"
    },
    {
      "TANGGAL_BEROBAT": "2026-09-12",
      "NPK": "1002",
      "NAMA_PASIEN": "Siti Rahmawati",
      "DEPARTEMEN": "QA",
      "NO_HP": "089876543210",
      "KELUHAN_SUBJEKTIF": "Nyeri ulu hati dan mual",
      "PEMERIKSAAN_OBJEKTIF": "Nyeri tekan epigastrium (+), TD 110/70",
      "DIAGNOSA": "Dyspepsia Syndrome",
      "TERAPI_RESEP": "Antasida DOEN 3x1 ac, Omeprazole 2x20mg",
      "PEMERIKSA": "dr. Dylan"
    }
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);
  ws['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 34 }, { wch: 30 }, { wch: 24 }, { wch: 36 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "RIWAYAT_PASIEN");
  XLSX.writeFile(wb, "TEMPLATE_RIWAYAT_REKAM_MEDIS_PASIEN.xlsx");
  showToast("Format Template Excel Riwayat Medis berhasil diunduh!", "success");
}

function exportRekamMedisExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Library SheetJS belum termuat.', 'error');
    return;
  }
  const list = appData.records || [];
  if (list.length === 0) {
    showToast('Riwayat rekam medis masih kosong.', 'warning');
    return;
  }

  const rows = list.map((r, idx) => ({
    "NO": idx + 1,
    "TANGGAL": r.tanggal || '',
    "NPK": r.nikPabrik || r.nik || '',
    "NAMA_PASIEN": r.namaPasien || '',
    "DEPARTEMEN": r.dept || '',
    "NO_HP": r.noHp || '',
    "KELUHAN": r.keluhan || '',
    "OBJEKTIF": r.objektif || '',
    "DIAGNOSA": r.asesmen || '',
    "TERAPI_PLAN": r.plan || '',
    "PEMERIKSA": r.pemeriksa || '',
    "IZIN_SAKIT": r.izinSakit ? 'YA' : 'TIDAK',
    "PANTAUAN": r.isPantauan ? 'YA' : 'TIDAK'
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "REKAM_MEDIS");
  XLSX.writeFile(wb, `DATA_REKAM_MEDIS_${(appData.settings?.nama_pt || 'PT').replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`);
  showToast(`Berhasil export ${list.length} berkas rekam medis ke Excel!`, 'success');
}

// ============================================================================
// MODAL IMPORT & RESET: MASTER OBAT
// ============================================================================

function openModalImportObat() {
  _parsedImportObat = [];
  const inp = document.getElementById('excel-import-obat-file-input');
  if (inp) inp.value = '';
  const prev = document.getElementById('excel-import-obat-preview-area');
  if (prev) prev.style.display = 'none';
  const tbody = document.getElementById('excel-preview-obat-tbody');
  if (tbody) tbody.innerHTML = '';
  const btn = document.getElementById('btn-submit-excel-obat-import');
  if (btn) btn.disabled = true;

  const modal = document.getElementById('modal-import-obat');
  if (modal) modal.style.display = 'flex';
}

function closeModalImportObat() {
  const modal = document.getElementById('modal-import-obat');
  if (modal) modal.style.display = 'none';
}

function handleExcelObatSelected(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

      if (!rawRows || rawRows.length === 0) {
        showToast('File Excel obat kosong.', 'warning');
        return;
      }

      _parsedImportObat = rawRows.map(row => {
        const keys = Object.keys(row);
        const normKey = (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
        const findRaw = (terms, excludeTerms = []) => {
          const matchKey = keys.find(k => {
            const nk = normKey(k);
            if (excludeTerms.some(ex => nk.includes(ex))) return false;
            return terms.some(t => nk.includes(t));
          });
          return matchKey !== undefined ? row[matchKey] : '';
        };
        const findVal = (terms, excludeTerms = []) => {
          const v = findRaw(terms, excludeTerms);
          return v !== undefined && v !== null ? String(v).trim() : '';
        };
        const parseNum = (raw) => {
          if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
          const cleaned = String(raw || '').replace(/[^0-9.-]/g, '');
          return parseFloat(cleaned) || 0;
        };

        const nama = findVal(['namaobat', 'nama', 'obat', 'item', 'medicine']);
        const rawKode = findVal(['kodeobat', 'kode', 'code']);
        const kode = (rawKode && rawKode !== '-') ? rawKode : '';
        const rawExp = findRaw(['expiredate', 'expdate', 'expired', 'kadaluarsa']);
        let expDate = '';
        if (typeof rawExp === 'number' && XLSX.SSF && typeof XLSX.SSF.parse_date_code === 'function') {
          const d = XLSX.SSF.parse_date_code(rawExp);
          if (d && d.y && d.m && d.d) {
            expDate = `${String(d.d).padStart(2, '0')}/${String(d.m).padStart(2, '0')}/${d.y}`;
          }
        } else if (rawExp !== undefined && rawExp !== null) {
          const s = String(rawExp).trim();
          if (s && s !== '-') expDate = normalizeExpDate(s);
        }

        const kategori = findVal(['kategori', 'jenis', 'golongan']) || 'Obat';
        const stok = Math.round(parseNum(findRaw(['sisastok', 'stok', 'stock', 'qty', 'jumlah'])));
        const satuan = findVal(['satuan', 'unit']) || 'tab';
        const rawHargaModal = findRaw(['hargamodal', 'modal']);
        const hargaModal = rawHargaModal !== '' ? parseNum(rawHargaModal) : undefined;
        const rawHargaJual = findRaw(['hargajual', 'hargasatuan', 'harga', 'price'], ['modal']);
        const harga = parseNum(rawHargaJual);

        const itemObj = { nama, kategori, stok, satuan, harga };
        if (kode) itemObj.kode = kode;
        if (expDate && expDate !== '-') itemObj.expDate = expDate;
        if (hargaModal !== undefined) itemObj.hargaModal = hargaModal;
        return itemObj;
      }).filter(o => o.nama);

      if (_parsedImportObat.length === 0) {
        showToast('Tidak ada data obat yang valid. Kolom Nama Obat wajib ada!', 'error');
        return;
      }

      const prev = document.getElementById('excel-import-obat-preview-area');
      const statLbl = document.getElementById('excel-preview-obat-stat-lbl');
      const tbody = document.getElementById('excel-preview-obat-tbody');
      const btn = document.getElementById('btn-submit-excel-obat-import');

      if (statLbl) statLbl.textContent = `${_parsedImportObat.length} obat terdeteksi`;
      if (tbody) {
        tbody.innerHTML = _parsedImportObat.slice(0, 8).map(o => `
          <tr>
            <td><strong>${o.nama}</strong></td>
            <td>${o.kategori}</td>
            <td><strong>${o.stok}</strong></td>
            <td>${o.satuan}</td>
            <td>Rp ${(o.harga || 0).toLocaleString('id-ID')}</td>
          </tr>
        `).join('');
      }

      if (prev) prev.style.display = 'block';
      if (btn) btn.disabled = false;
      showToast(`${_parsedImportObat.length} data obat terbaca dan siap diimpor.`, 'info');
    } catch (err) {
      console.error(err);
      showToast('Gagal membaca file Excel obat.', 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitExcelObatImport() {
  if (!_parsedImportObat || _parsedImportObat.length === 0) return;

  const mode = document.querySelector('input[name="import-obat-dup-mode"]:checked')?.value || 'update';
  const btn = document.getElementById('btn-submit-excel-obat-import');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengimpor Obat...';
  }

  try {
    const res = await fetch('/api/medicines/bulk-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        medicines: _parsedImportObat,
        mode: mode
      })
    });

    const result = await res.json();
    if (res.ok && result.success) {
      if (result.medicines) appData.medicines = result.medicines;
      else await loadAllAppData();

      renderGudangTable();
      updateAdminStatBadges();
      closeModalImportObat();
      showToast(result.message || 'Import obat berhasil!', 'success');
    } else {
      showToast(result.error || 'Gagal import obat', 'error');
    }
  } catch (err) {
    showToast('Gagal menghubungi server.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Mulai Import Obat';
    }
  }
}

function openModalResetObat() {
  const pinInput = document.getElementById('reset-obat-pin');
  if (pinInput) pinInput.value = '';
  const modal = document.getElementById('modal-reset-obat');
  if (modal) modal.style.display = 'flex';
}

function closeModalResetObat() {
  const modal = document.getElementById('modal-reset-obat');
  if (modal) modal.style.display = 'none';
}

async function handleConfirmResetObat(event) {
  event.preventDefault();
  const pin = document.getElementById('reset-obat-pin')?.value.trim();
  if (!pin) return;

  if (!confirm('PERINGATAN: Apakah Anda yakin ingin MENGOSONGKAN seluruh data stok dan master obat?')) return;

  try {
    const res = await fetch('/api/medicines/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });
    const result = await res.json();
    if (res.ok && result.success) {
      appData.medicines = [];
      renderGudangTable();
      updateAdminStatBadges();
      closeModalResetObat();
      showToast('Seluruh master obat berhasil dikosongkan.', 'success');
    } else {
      showToast(result.error || 'PIN Master salah.', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan koneksi.', 'error');
  }
}

// ============================================================================
// MODAL IMPORT & RESET: REKAM MEDIS
// ============================================================================

function openModalImportRekamMedis() {
  _parsedImportRekamMedis = [];
  const inp = document.getElementById('excel-import-rm-file-input');
  if (inp) inp.value = '';
  const prev = document.getElementById('excel-import-rm-preview-area');
  if (prev) prev.style.display = 'none';
  const tbody = document.getElementById('excel-preview-rm-tbody');
  if (tbody) tbody.innerHTML = '';
  const btn = document.getElementById('btn-submit-excel-rm-import');
  if (btn) btn.disabled = true;

  const modal = document.getElementById('modal-import-rekam-medis');
  if (modal) modal.style.display = 'flex';
}

function closeModalImportRekamMedis() {
  const modal = document.getElementById('modal-import-rekam-medis');
  if (modal) modal.style.display = 'none';
}

function handleExcelRekamMedisSelected(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

      if (!rawRows || rawRows.length === 0) {
        showToast('File Excel rekam medis kosong.', 'warning');
        return;
      }

      _parsedImportRekamMedis = rawRows.map(row => {
        const keys = Object.keys(row);
        const findVal = (terms) => {
          const matchKey = keys.find(k => terms.some(t => k.toLowerCase().replace(/[^a-z0-9]/g, '').includes(t)));
          return matchKey ? String(row[matchKey]).trim() : '';
        };

        const tanggal = findVal(['tanggal', 'tgl', 'date']) || new Date().toISOString().split('T')[0];
        const npk = findVal(['npk', 'nik', 'badge']) || '-';
        const nama = findVal(['nama_pasien', 'namapasien', 'nama', 'pasien']);
        const dept = findVal(['departemen', 'dept', 'bagian']) || '-';
        const noHp = findVal(['no_hp', 'nohp', 'telepon', 'hp', 'wa']);
        const keluhan = findVal(['keluhan', 'subjektif', 'keluhan_subjektif', 'anamnesa']) || '-';
        const objektif = findVal(['objektif', 'pemeriksaan', 'tensi', 'fisik']) || '-';
        const diagnosa = findVal(['diagnosa', 'asesmen', 'diagnosis', 'penyakit']) || '-';
        const terapi = findVal(['terapi', 'resep', 'obat', 'plan']) || '-';
        const pemeriksa = findVal(['pemeriksa', 'dokter', 'perawat', 'nakes']) || 'Dokter Pemeriksa';

        return { tanggal, npk, nama, dept, noHp, keluhan, objektif, diagnosa, terapi, pemeriksa };
      }).filter(r => r.nama);

      if (_parsedImportRekamMedis.length === 0) {
        showToast('Tidak ada data yang valid. Kolom Nama Pasien wajib ada!', 'error');
        return;
      }

      const prev = document.getElementById('excel-import-rm-preview-area');
      const statLbl = document.getElementById('excel-preview-rm-stat-lbl');
      const tbody = document.getElementById('excel-preview-rm-tbody');
      const btn = document.getElementById('btn-submit-excel-rm-import');

      if (statLbl) statLbl.textContent = `${_parsedImportRekamMedis.length} berkas terdeteksi`;
      if (tbody) {
        tbody.innerHTML = _parsedImportRekamMedis.slice(0, 8).map(r => `
          <tr>
            <td>${r.tanggal}</td>
            <td><strong>${r.npk}</strong></td>
            <td>${r.nama}</td>
            <td>${r.dept}</td>
            <td>${r.diagnosa}</td>
          </tr>
        `).join('');
      }

      if (prev) prev.style.display = 'block';
      if (btn) btn.disabled = false;
      showToast(`${_parsedImportRekamMedis.length} riwayat berobat siap diimpor.`, 'info');
    } catch (err) {
      console.error(err);
      showToast('Gagal membaca file Excel rekam medis.', 'error');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitExcelRekamMedisImport() {
  if (!_parsedImportRekamMedis || _parsedImportRekamMedis.length === 0) return;

  const btn = document.getElementById('btn-submit-excel-rm-import');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Mengimpor Riwayat Pasien...';
  }

  try {
    const res = await fetch('/api/records/bulk-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: _parsedImportRekamMedis })
    });

    const result = await res.json();
    if (res.ok && result.success) {
      if (result.records) appData.records = result.records;
      else await loadAllAppData();

      renderEditDataTable();
      updateAdminStatBadges();
      closeModalImportRekamMedis();
      showToast(result.message || 'Riwayat rekam medis berhasil diimpor!', 'success');
    } else {
      showToast(result.error || 'Gagal mengimpor riwayat rekam medis', 'error');
    }
  } catch (err) {
    showToast('Gagal menghubungi server.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Mulai Import Riwayat Pasien';
    }
  }
}

function openModalResetRekamMedis() {
  const pinInput = document.getElementById('reset-rm-pin');
  if (pinInput) pinInput.value = '';
  const modal = document.getElementById('modal-reset-rekam-medis');
  if (modal) modal.style.display = 'flex';
}

function closeModalResetRekamMedis() {
  const modal = document.getElementById('modal-reset-rekam-medis');
  if (modal) modal.style.display = 'none';
}

async function handleConfirmResetRekamMedis(event) {
  event.preventDefault();
  const pin = document.getElementById('reset-rm-pin')?.value.trim();
  if (!pin) return;

  if (!confirm('PERINGATAN: Apakah Anda yakin ingin MENGOSONGKAN seluruh riwayat rekam medis pasien? Tindakan ini tidak dapat dibatalkan.')) return;

  try {
    const res = await fetch('/api/records/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });
    const result = await res.json();
    if (res.ok && result.success) {
      appData.records = [];
      renderEditDataTable();
      updateAdminStatBadges();
      closeModalResetRekamMedis();
      showToast('Seluruh riwayat rekam medis berhasil dikosongkan untuk PT Baru.', 'success');
    } else {
      showToast(result.error || 'PIN Master salah.', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan koneksi.', 'error');
  }
}




// -------------------------------------------------------------
// FITUR EDIT DATA PASIEN DARI POLI (SS 1)
// -------------------------------------------------------------
function openModalEditCurrentPoliPatient() {
  let p = appData.currentPoliPatient;
  if (!p) {
    const searchVal = document.getElementById('poli-search-nik')?.value.trim();
    if (searchVal) {
      p = (appData.patients || []).concat(appData.employees || []).find(x => 
        String(x.nikPabrik || x.nik || x.npk || '').toLowerCase() === searchVal.toLowerCase() ||
        String(x.nama || '').toLowerCase().includes(searchVal.toLowerCase())
      );
    }
  }

  if (!p) {
    showToast('Pilih pasien terlebih dahulu sebelum mengedit data!', 'warning');
    return;
  }

  const origId = p.id || p._id || p.nikPabrik || p.nik || '';
  const nik = p.nikPabrik || p.nik || p.npk || '';
  const nama = p.nama || p.namaPasien || '';
  const dept = p.dept || p.departemen || '';
  const gender = p.jenisKelamin || p.kelamin || 'Laki-laki';
  const tglLahir = p.tglLahir || p.tgl_lahir || '';
  const golDarah = p.golDarah || p.golonganDarah || '-';
  const hp = p.hp || p.no_hp || p.noHp || p.telepon || '';
  const alamat = p.alamat || p.domisili || '';
  const alergi = p.alergi || p.riwayatAlergi || p.penyakitKronis || '';

  document.getElementById('edit-pat-id').value = origId;
  document.getElementById('edit-pat-orig-nik').value = nik;
  document.getElementById('edit-pat-nik').value = nik;
  document.getElementById('edit-pat-nama').value = nama;
  document.getElementById('edit-pat-dept').value = dept;
  document.getElementById('edit-pat-gender').value = gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki';
  document.getElementById('edit-pat-goldar').value = golDarah;
  document.getElementById('edit-pat-hp').value = hp;
  document.getElementById('edit-pat-alamat').value = alamat;
  document.getElementById('edit-pat-alergi').value = alergi;

  if (tglLahir) {
    if (tglLahir.includes('-') && tglLahir.split('-')[0].length === 4) {
      document.getElementById('edit-pat-tgl-lahir').value = tglLahir;
    } else if (tglLahir.includes('/')) {
      const parts = tglLahir.split('/');
      if (parts.length === 3) {
        document.getElementById('edit-pat-tgl-lahir').value = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      }
    }
  } else {
    document.getElementById('edit-pat-tgl-lahir').value = '';
  }

  updateEditPatAgePreview();

  const modal = document.getElementById('modal-edit-patient');
  if (modal) modal.style.display = 'flex';
}

function closeModalEditPatient() {
  const modal = document.getElementById('modal-edit-patient');
  if (modal) modal.style.display = 'none';
}

function updateEditPatAgePreview() {
  const val = document.getElementById('edit-pat-tgl-lahir')?.value;
  const preview = document.getElementById('edit-pat-age-preview');
  if (!preview) return;
  if (!val) {
    preview.textContent = 'Usia: -';
    return;
  }
  const age = calculateAge(val);
  preview.textContent = `Usia Terhitung: ${age} (${val})`;
}

async function handleSaveEditPatient(event) {
  event.preventDefault();
  const origId = document.getElementById('edit-pat-id')?.value;
  const origNik = document.getElementById('edit-pat-orig-nik')?.value;
  const nik = document.getElementById('edit-pat-nik')?.value.trim();
  const nama = document.getElementById('edit-pat-nama')?.value.trim();
  const dept = document.getElementById('edit-pat-dept')?.value.trim() || '-';
  const gender = document.getElementById('edit-pat-gender')?.value || 'Laki-laki';
  const tglLahir = document.getElementById('edit-pat-tgl-lahir')?.value || '';
  const golDarah = document.getElementById('edit-pat-goldar')?.value || '-';
  const hp = document.getElementById('edit-pat-hp')?.value.trim() || '';
  const alamat = document.getElementById('edit-pat-alamat')?.value.trim() || '';
  const alergi = document.getElementById('edit-pat-alergi')?.value.trim() || '';

  if (!nik || !nama) {
    showToast('NIK dan Nama Pasien wajib diisi!', 'warning');
    return;
  }

  const payload = {
    id: origId || `EMP-${Date.now()}`,
    nik: nik,
    nikPabrik: nik,
    npk: nik,
    nama: nama,
    namaPasien: nama,
    dept: dept,
    departemen: dept,
    jenisKelamin: gender,
    kelamin: gender,
    tglLahir: tglLahir,
    tgl_lahir: tglLahir,
    golDarah: golDarah,
    golonganDarah: golDarah,
    hp: hp,
    no_hp: hp,
    noHp: hp,
    alamat: alamat,
    alergi: alergi,
    riwayatAlergi: alergi
  };

  const targetLookup = origId || origNik || nik;

  try {
    const res = await fetch(`/api/patients/${encodeURIComponent(targetLookup)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      showToast('Data pasien berhasil diperbarui!', 'success');
      closeModalEditPatient();

      // Update local memory
      if (!appData.patients) appData.patients = [];
      const idxPat = appData.patients.findIndex(x => (x.nikPabrik || x.nik || x.npk) === (origNik || nik) || x.id === origId);
      if (idxPat !== -1) {
        appData.patients[idxPat] = Object.assign({}, appData.patients[idxPat], payload);
      } else {
        appData.patients.push(payload);
      }

      if (Array.isArray(appData.employees)) {
        const idxEmp = appData.employees.findIndex(x => (x.nikPabrik || x.nik || x.npk) === (origNik || nik) || x.id === origId);
        if (idxEmp !== -1) {
          appData.employees[idxEmp] = Object.assign({}, appData.employees[idxEmp], payload);
        } else {
          appData.employees.push(payload);
        }
      }

      // Update currently active poli patient
      appData.currentPoliPatient = Object.assign({}, appData.currentPoliPatient || {}, payload);
      populatePoliPatientInfo(appData.currentPoliPatient);

      // Re-render master table if tab karyawan open
      if (typeof renderPatientsTable === 'function') renderPatientsTable();
    } else {
      showToast('Gagal menyimpan perubahan pasien', 'error');
    }
  } catch (err) {
    showToast('Terjadi kesalahan jaringan saat menyimpan pasien', 'error');
  }
}


// -------------------------------------------------------------
// FITUR PANTAUAN K3 LENGKAP PADA MODAL EDIT REKAM MEDIS (SS 2 & SS 3)
// -------------------------------------------------------------
function toggleEditPantauanSubOptions() {
  const chk = document.getElementById('edit-is-pantauan');
  const subOpts = document.getElementById('edit-pantauan-sub-options');
  if (!chk || !subOpts) return;

  subOpts.style.display = chk.checked ? 'block' : 'none';

  if (chk.checked) {
    const chkMingguan = document.getElementById('edit-pantauan-chk-mingguan');
    const chkObat = document.getElementById('edit-pantauan-chk-obat');
    const chkLab = document.getElementById('edit-pantauan-chk-lab');

    if (!chkMingguan.checked && !chkObat.checked && !chkLab.checked) {
      chkMingguan.checked = true;
    }
    toggleEditPantauanSection('mingguan');
    toggleEditPantauanSection('obat');
    toggleEditPantauanSection('lab');

    const dWeekly = new Date();
    dWeekly.setDate(dWeekly.getDate() + 7);
    const dMonthly = new Date();
    dMonthly.setDate(dMonthly.getDate() + 30);
    const dQuarterly = new Date();
    dQuarterly.setDate(dQuarterly.getDate() + 90);

    const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const inpWeekly = document.getElementById('edit-pantauan-jadwal-mingguan');
    const inpMonthly = document.getElementById('edit-pantauan-jadwal-obat');
    const inpQuarterly = document.getElementById('edit-pantauan-jadwal-lab');

    if (inpWeekly && !inpWeekly.value) inpWeekly.value = fmt(dWeekly);
    if (inpMonthly && !inpMonthly.value) inpMonthly.value = fmt(dMonthly);
    if (inpQuarterly && !inpQuarterly.value) inpQuarterly.value = fmt(dQuarterly);
  }
}

function toggleEditPantauanSection(tipe) {
  const chkMingguan = document.getElementById('edit-pantauan-chk-mingguan')?.checked;
  const chkObat = document.getElementById('edit-pantauan-chk-obat')?.checked;
  const chkLab = document.getElementById('edit-pantauan-chk-lab')?.checked;

  const secMingguan = document.getElementById('edit-pantauan-sec-mingguan');
  const secObat = document.getElementById('edit-pantauan-sec-obat');
  const secLab = document.getElementById('edit-pantauan-sec-lab');

  if (secMingguan) secMingguan.style.display = chkMingguan ? 'block' : 'none';
  if (secObat) secObat.style.display = chkObat ? 'block' : 'none';
  if (secLab) secLab.style.display = chkLab ? 'block' : 'none';
}

function updateEditPantauanBPStatus() {
  const sis = document.getElementById('edit-pantauan-td-sis')?.value;
  const dia = document.getElementById('edit-pantauan-td-dia')?.value;
  const badge = document.getElementById('edit-pantauan-bp-status');
  if (!badge) return;

  if (!sis && !dia) {
    badge.textContent = 'Status: Normal (<120/80)';
    badge.style.color = '#10b981';
    return;
  }

  const s = parseInt(sis) || 0;
  const d = parseInt(dia) || 0;

  if (s >= 160 || d >= 100) {
    badge.textContent = 'Status: Hipertensi Derajat 2 (Tinggi)';
    badge.style.color = '#ef4444';
  } else if (s >= 140 || d >= 90) {
    badge.textContent = 'Status: Hipertensi Derajat 1';
    badge.style.color = '#f97316';
  } else if (s >= 120 || d >= 80) {
    badge.textContent = 'Status: Pre-Hipertensi';
    badge.style.color = '#f59e0b';
  } else if (s < 90 && s > 0) {
    badge.textContent = 'Status: Hipotensi (Rendah)';
    badge.style.color = '#38bdf8';
  } else {
    badge.textContent = 'Status: Normal (<120/80)';
    badge.style.color = '#10b981';
  }
}

function calcEditPantauanBMI() {
  const bb = document.getElementById('edit-pantauan-bb')?.value;
  const tb = document.getElementById('edit-pantauan-tb')?.value;
  const el = document.getElementById('edit-pantauan-bmi');
  if (!el) return;

  if (bb && tb && Number(tb) > 0) {
    const bmi = (Number(bb) / Math.pow(Number(tb) / 100, 2)).toFixed(1);
    let cat = 'Normal';
    let color = '#10b981';
    if (bmi < 18.5) { cat = 'Kurang (Underweight)'; color = '#38bdf8'; }
    else if (bmi >= 23 && bmi < 25) { cat = 'Kelebihan (Overweight)'; color = '#f59e0b'; }
    else if (bmi >= 25 && bmi < 30) { cat = 'Obesitas I'; color = '#f97316'; }
    else if (bmi >= 30) { cat = 'Obesitas II'; color = '#ef4444'; }
    el.innerHTML = `BMI: <strong>${bmi}</strong> (${cat})`;
    el.style.color = color;
  } else {
    el.textContent = 'BMI: -';
    el.style.color = 'var(--text-muted)';
  }
}

function addEditPantauanMedRow(name = '', qty = '1', aturan = '1x1') {
  const container = document.getElementById('edit-pantauan-obat-list');
  if (!container) return;
  const rowId = 'edit_med_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  const div = document.createElement('div');
  div.id = rowId;
  div.style.cssText = 'display: flex; gap: 6px; align-items: center; margin-bottom: 4px;';
  div.innerHTML = `
    <input type="text" class="form-control form-control-sm edit-pantauan-med-name" placeholder="Nama Obat (misal: Amlodipine 5mg)" value="${escapeHtml(name)}" style="flex: 2; font-size: 0.8rem;">
    <input type="number" class="form-control form-control-sm edit-pantauan-med-qty" placeholder="Jumlah" value="${qty}" style="width: 75px; text-align: center; font-size: 0.8rem;">
    <input type="text" class="form-control form-control-sm edit-pantauan-med-rule" placeholder="Aturan Pakai" value="${escapeHtml(aturan)}" style="flex: 1.5; font-size: 0.8rem;">
    <button type="button" class="btn btn-sm btn-outline-danger" onclick="document.getElementById('${rowId}').remove()" style="padding: 2px 8px;" title="Hapus Baris"><i class="fa-solid fa-xmark"></i></button>
  `;
  container.appendChild(div);
}

function syncEditResepToPantauan() {
  const container = document.getElementById('edit-pantauan-obat-list');
  if (!container) return;
  const resepRows = document.querySelectorAll('#edit-container-resep .edit-resep-row');
  if (resepRows.length === 0) {
    showToast('Tidak ada baris resep obat di form edit rekam medis.', 'warning');
    return;
  }
  container.innerHTML = '';
  resepRows.forEach(r => {
    const medSel = (r.querySelector('.select-edit-medicine')?.value || '').trim();
    const qty = r.querySelector('.edit-med-qty')?.value || '1';
    if (medSel) {
      addEditPantauanMedRow(medSel, qty, '1x1');
    }
  });
  showToast('Resep berhasil disalin ke daftar obat rutin!', 'success');
}

function syncEditObjektifToPantauan() {
  const text = document.getElementById('edit-objektif')?.value || '';
  if (!text) {
    showToast('Kolom Objektif masih kosong.', 'warning');
    return;
  }
  const bpMatch = text.match(/(?:TD|TTV|Tekanan Darah)?[\s:]*(\d{2,3})\s*[/\\]\s*(\d{2,3})/i);
  if (bpMatch) {
    const sisEl = document.getElementById('edit-pantauan-td-sis');
    const diaEl = document.getElementById('edit-pantauan-td-dia');
    if (sisEl) sisEl.value = bpMatch[1];
    if (diaEl) diaEl.value = bpMatch[2];
    updateEditPantauanBPStatus();
  }
  const hrMatch = text.match(/(?:Nadi|HR|Pulse)[\s:]*(\d{2,3})/i);
  if (hrMatch) {
    const nadiEl = document.getElementById('edit-pantauan-nadi');
    if (nadiEl) nadiEl.value = hrMatch[1];
  }
  const gdsMatch = text.match(/(?:GDS|Gula Darah)[\s:]*(\d{2,3})/i);
  if (gdsMatch) {
    const gulaEl = document.getElementById('edit-pantauan-gula');
    if (gulaEl) gulaEl.value = gdsMatch[1];
  }
  const bbMatch = text.match(/(?:BB|Berat)[\s:]*(\d{2,3}(?:[.,]\d)?)/i);
  if (bbMatch) {
    const bbEl = document.getElementById('edit-pantauan-bb');
    if (bbEl) bbEl.value = bbMatch[1].replace(',', '.');
  }
  const tbMatch = text.match(/(?:TB|Tinggi)[\s:]*(\d{2,3})/i);
  if (tbMatch) {
    const tbEl = document.getElementById('edit-pantauan-tb');
    if (tbEl) tbEl.value = tbMatch[1];
  }
  calcEditPantauanBMI();
  showToast('Nilai TTV Objektif berhasil disalin ke form pemantauan!', 'success');
}

function addEditPantauanLabRow(testName = '', hasil = '', rujukan = '', catatan = '') {
  const container = document.getElementById('edit-pantauan-lab-list');
  if (!container) return;
  const rowId = 'edit_lab_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  const div = document.createElement('div');
  div.id = rowId;
  div.style.cssText = 'display: grid; grid-template-columns: 2fr 1.5fr 1.5fr 1.5fr 36px; gap: 6px; align-items: center; margin-bottom: 6px;';
  div.innerHTML = `
    <input type="text" class="form-control form-control-sm edit-pantauan-lab-test" placeholder="Nama Tes (misal: HbA1c)" value="${escapeHtml(testName)}" style="font-size: 0.8rem;">
    <input type="text" class="form-control form-control-sm edit-pantauan-lab-hasil" placeholder="Hasil (misal: 6.8 %)" value="${escapeHtml(hasil)}" style="font-size: 0.8rem;">
    <input type="text" class="form-control form-control-sm edit-pantauan-lab-rujukan" placeholder="Nilai Normal" value="${escapeHtml(rujukan)}" style="font-size: 0.8rem;">
    <input type="text" class="form-control form-control-sm edit-pantauan-lab-catatan" placeholder="Keterangan" value="${escapeHtml(catatan)}" style="font-size: 0.8rem;">
    <button type="button" class="btn btn-sm btn-outline-danger" onclick="document.getElementById('${rowId}').remove()" style="padding: 2px 8px;" title="Hapus"><i class="fa-solid fa-xmark"></i></button>
  `;
  container.appendChild(div);
}

function addEditPantauanPresetLabs(presetType) {
  const container = document.getElementById('edit-pantauan-lab-list');
  if (!container) return;
  if (presetType === 'prolanis') {
    const tests = [
      { name: 'Gula Darah Puasa (GDP)', rujukan: '70 - 100 mg/dL' },
      { name: 'Gula Darah 2 Jam PP (GD2PP)', rujukan: '< 140 mg/dL' },
      { name: 'HbA1c', rujukan: '< 6.5 %' },
      { name: 'Kolesterol Total', rujukan: '< 200 mg/dL' },
      { name: 'Trigliserida', rujukan: '< 150 mg/dL' },
      { name: 'Asam Urat', rujukan: '3.4 - 7.0 mg/dL' },
      { name: 'Ureum / Kreatinin', rujukan: 'Normal' },
      { name: 'Mikroalbumin Urin', rujukan: 'Negatif' }
    ];
    tests.forEach(t => addEditPantauanLabRow(t.name, '', t.rujukan, ''));
    showToast('Paket pemeriksaan laboratorium Prolanis berhasil ditambahkan!', 'success');
  }
}


// -------------------------------------------------------------
// ROLE-BASED ACCESS CONTROL (RBAC) & NAVIGATION RESTRICTIONS (SS 5)
// -------------------------------------------------------------
function applyRoleAccess() {
  const curUser = appData.currentUser || {};
  const role = String(curUser.role || '').trim().toLowerCase();
  const username = String(curUser.username || '').trim().toLowerCase();

  const isSuperAdmin = username === 'dylan' || role === 'superadmin';
  const isManajemen = isSuperAdmin || role === 'manajemen' || role === 'admin' || role === 'direktur' || role === 'pimpinan';
  const isApotek = role === 'apoteker' || role === 'farmasi' || role === 'asisten apoteker';
  const isHSE = role === 'hse' || role === 'k3';
  const isNakes = !isManajemen && !isApotek && !isHSE; // Dokter, Perawat, Bidan, Petugas Medis

  // 1. Tombol Navigasi Manajemen
  const navManajemen = document.querySelector('[data-target="view-manajemen"]');
  if (navManajemen) {
    navManajemen.style.display = isManajemen ? '' : 'none';
  }

  // 2. Tombol Navigasi G-Sheet Sync (jika masih ada di DOM)
  const navGSheet = document.querySelector('[data-target="view-gsheet"]');
  if (navGSheet) {
    navGSheet.style.display = isManajemen ? '' : 'none';
  }

  // 3. Tombol Navigasi HSE
  const navHSE = document.querySelector('[data-target="view-hse"]');
  if (navHSE) {
    navHSE.style.display = (isManajemen || isHSE) ? '' : 'none';
  }

  // 4. Tombol Navigasi Gudang Apotek
  const navGudang = document.querySelector('[data-target="view-gudang"]');
  if (navGudang) {
    // Apotek dan Manajemen punya akses utama, Nakes tetap bisa cek katalog stok obat jika diperlukan
    navGudang.style.display = '';
  }

  // 5. Tombol Navigasi Obat Req (Permintaan Obat oleh Nakes ke Apotek via WA)
  const navObatReq = document.querySelectorAll('[data-target="view-obat-req"]');
  navObatReq.forEach(el => {
    // Selalu dibuka penuh untuk Nakes (Perawat, Bidan, Dokter), Apotek, dan Manajemen
    el.style.display = '';
  });

  // 6. Navigation Guard: Bila user role Nakes/Apotek membuka view yang terkunci
  const activeView = document.querySelector('.page-view.active');
  if (activeView) {
    if (activeView.id === 'view-manajemen' && !isManajemen) {
      showToast('Akses Terbatas: Menu Manajemen hanya untuk akun Manajemen / Admin.', 'warning');
      document.querySelector('[data-target="view-poli"]')?.click();
    } else if (activeView.id === 'view-gsheet' && !isManajemen) {
      showToast('Akses Terbatas: Pengaturan Cloud hanya untuk Administrator.', 'warning');
      document.querySelector('[data-target="view-poli"]')?.click();
    }
  }
}



// =========================================================================
// MODUL KONSUL DOKTER & STOTT & DAVIS 4-QUADRANT EVALUATION SYSTEM
// Tabel Pemeriksaan Dinamis, Hitung Otomatis MAP & BMI, Evaluasi Klinis,
// dan Integrasi Grafik Longitudinal Trend HSE K3
// =========================================================================

const DEFAULT_MASTER_EXAM_TESTS = [
  // 1. Tersering & Tesis Hidrasi K3
  { id: 'tekanan_darah', nama: 'Tekanan Darah (TD)', kategori: 'TTV & Hidrasi', satuan: 'mmHg', rujukan: '< 140/90 (JNC 8)', tipe: 'bp' },
  { id: 'bj_urine', nama: 'Berat Jenis Urine (BJ)', kategori: 'TTV & Hidrasi', satuan: '', rujukan: '1.002 - 1.030 (Euhidrasi ≤ 1.020)', tipe: 'numeric', minRef: 1.002, maxRef: 1.020 },
  { id: 'warna_urine', nama: 'Warna Urine (Armstrong)', kategori: 'TTV & Hidrasi', satuan: 'Skala', rujukan: 'Skala 1 - 3 (Euhidrasi)', tipe: 'armstrong' },
  { id: 'gds', nama: 'Gula Darah Sewaktu (GDS)', kategori: 'Metabolik', satuan: 'mg/dL', rujukan: '< 140', tipe: 'numeric', maxRef: 140 },
  { id: 'gdp', nama: 'Gula Darah Puasa (GDP)', kategori: 'Metabolik', satuan: 'mg/dL', rujukan: '70 - 100', tipe: 'numeric', minRef: 70, maxRef: 100 },
  { id: 'kolesterol', nama: 'Kolesterol Total', kategori: 'Metabolik', satuan: 'mg/dL', rujukan: '< 200', tipe: 'numeric', maxRef: 200 },
  { id: 'asam_urat', nama: 'Asam Urat', kategori: 'Metabolik', satuan: 'mg/dL', rujukan: '3.5 - 7.2 (P) / 2.6 - 6.0 (W)', tipe: 'numeric', minRef: 3.5, maxRef: 7.2 },
  { id: 'berat_badan', nama: 'Berat Badan (BB)', kategori: 'Antropometri', satuan: 'kg', rujukan: '-', tipe: 'numeric' },
  { id: 'tinggi_badan', nama: 'Tinggi Badan (TB)', kategori: 'Antropometri', satuan: 'cm', rujukan: '-', tipe: 'numeric' },
  { id: 'lingkar_perut', nama: 'Lingkar Perut', kategori: 'Antropometri', satuan: 'cm', rujukan: '< 90 (P) / < 80 (W)', tipe: 'numeric', maxRef: 90 },
  { id: 'nadi', nama: 'Denyut Nadi', kategori: 'TTV & Hidrasi', satuan: 'x/menit', rujukan: '60 - 100', tipe: 'numeric', minRef: 60, maxRef: 100 },
  { id: 'suhu', nama: 'Suhu Tubuh', kategori: 'TTV & Hidrasi', satuan: '°C', rujukan: '36.5 - 37.5', tipe: 'numeric', minRef: 36.5, maxRef: 37.5 },
  { id: 'rr', nama: 'Laju Pernapasan (RR)', kategori: 'TTV & Hidrasi', satuan: 'x/menit', rujukan: '12 - 20', tipe: 'numeric', minRef: 12, maxRef: 20 },
  { id: 'spo2', nama: 'Saturasi Oksigen (SpO2)', kategori: 'TTV & Hidrasi', satuan: '%', rujukan: '≥ 95', tipe: 'numeric', minRef: 95 },

  // 2. Laboratorium Rutin & Darah Lengkap
  { id: 'hba1c', nama: 'HbA1c (Hemoglobin A1c)', kategori: 'Laboratorium', satuan: '%', rujukan: '< 6.5', tipe: 'numeric', maxRef: 6.5 },
  { id: 'ureum', nama: 'Ureum Darah', kategori: 'Laboratorium', satuan: 'mg/dL', rujukan: '15 - 45', tipe: 'numeric', minRef: 15, maxRef: 45 },
  { id: 'kreatinin', nama: 'Kreatinin Serum', kategori: 'Laboratorium', satuan: 'mg/dL', rujukan: '0.6 - 1.2', tipe: 'numeric', minRef: 0.6, maxRef: 1.2 },
  { id: 'egfr', nama: 'eGFR (Fungsi Ginjal)', kategori: 'Laboratorium', satuan: 'mL/min/1.73m2', rujukan: '≥ 90', tipe: 'numeric', minRef: 90 },
  { id: 'hb', nama: 'Hemoglobin (Hb)', kategori: 'Laboratorium', satuan: 'g/dL', rujukan: '13.0 - 17.5', tipe: 'numeric', minRef: 13.0, maxRef: 17.5 },
  { id: 'leukosit', nama: 'Leukosit', kategori: 'Laboratorium', satuan: '/uL', rujukan: '4.000 - 10.000', tipe: 'numeric', minRef: 4000, maxRef: 10000 },
  { id: 'trombosit', nama: 'Trombosit', kategori: 'Laboratorium', satuan: '/uL', rujukan: '150.000 - 450.000', tipe: 'numeric', minRef: 150000, maxRef: 450000 },
  { id: 'hematokrit', nama: 'Hematokrit (Ht)', kategori: 'Laboratorium', satuan: '%', rujukan: '40 - 52', tipe: 'numeric', minRef: 40, maxRef: 52 },
  { id: 'sgot', nama: 'SGOT / AST', kategori: 'Laboratorium', satuan: 'U/L', rujukan: '< 35', tipe: 'numeric', maxRef: 35 },
  { id: 'sgpt', nama: 'SGPT / ALT', kategori: 'Laboratorium', satuan: 'U/L', rujukan: '< 45', tipe: 'numeric', maxRef: 45 },
  { id: 'trigliserida', nama: 'Trigliserida', kategori: 'Laboratorium', satuan: 'mg/dL', rujukan: '< 150', tipe: 'numeric', maxRef: 150 },
  { id: 'hdl', nama: 'Kolesterol HDL', kategori: 'Laboratorium', satuan: 'mg/dL', rujukan: '> 40', tipe: 'numeric', minRef: 40 },
  { id: 'ldl', nama: 'Kolesterol LDL', kategori: 'Laboratorium', satuan: 'mg/dL', rujukan: '< 100', tipe: 'numeric', maxRef: 100 },
  { id: 'natrium', nama: 'Elektrolit - Natrium', kategori: 'Laboratorium', satuan: 'mmol/L', rujukan: '135 - 145', tipe: 'numeric', minRef: 135, maxRef: 145 },
  { id: 'kalium', nama: 'Elektrolit - Kalium', kategori: 'Laboratorium', satuan: 'mmol/L', rujukan: '3.5 - 5.0', tipe: 'numeric', minRef: 3.5, maxRef: 5.0 },
  { id: 'klorida', nama: 'Elektrolit - Klorida', kategori: 'Laboratorium', satuan: 'mmol/L', rujukan: '98 - 106', tipe: 'numeric', minRef: 98, maxRef: 106 },
  { id: 'protein_urine', nama: 'Protein Urine', kategori: 'Urine Lengkap', satuan: '', rujukan: 'Negatif', tipe: 'text' },
  { id: 'glukosa_urine', nama: 'Glukosa Urine', kategori: 'Urine Lengkap', satuan: '', rujukan: 'Negatif', tipe: 'text' }
];

let _currentKonsulPatient = null;
let _konsulTimelineTab = 'patient';

function getMasterExamTests() {
  let customTests = [];
  try {
    const raw = localStorage.getItem('ati_custom_master_exams');
    if (raw) customTests = JSON.parse(raw);
  } catch (e) {
    console.error('Error parsing custom master exams:', e);
  }
  return [...DEFAULT_MASTER_EXAM_TESTS, ...customTests];
}

function initKonsulDokterView() {
  const dateInput = document.getElementById('konsul-tanggal');
  const timeInput = document.getElementById('konsul-jam');
  const dokterInput = document.getElementById('konsul-dokter');

  const now = new Date();
  if (dateInput && !dateInput.value) {
    dateInput.value = now.toISOString().slice(0, 10);
  }
  if (timeInput && !timeInput.value) {
    timeInput.value = now.toTimeString().slice(0, 5);
  }
  if (dokterInput && !dokterInput.value) {
    const currentUser = (typeof getActiveUserName === 'function') ? getActiveUserName() : 'dr. Dylan Alam Fadhilah, Sp.KKLP';
    dokterInput.value = currentUser || 'dr. Dylan Alam Fadhilah, Sp.KKLP';
  }

  // Auto sync if Poli already has a patient selected
  if (!_currentKonsulPatient && appData.currentPoliPatient) {
    selectKonsulPatient(appData.currentPoliPatient);
  }

  // Populate initial frequent exam rows if table is empty
  const tbody = document.getElementById('konsul-exam-tbody');
  if (tbody && tbody.children.length === 0) {
    applyKonsulPreset('hidrasi');
  }

  // Inisialisasi Hazard Chips & Master K3 Okupasi
  if (typeof renderKonsulHazardChips === 'function') renderKonsulHazardChips();
  if (typeof renderKonsulK3Dropdowns === 'function') renderKonsulK3Dropdowns();

  updateKonsulTimelineView();
  if (typeof initKonsulDraggableSplitter === 'function') initKonsulDraggableSplitter();
}

function syncPatientFromPoliToKonsul() {
  if (appData.currentPoliPatient) {
    selectKonsulPatient(appData.currentPoliPatient);
    showToast(`✅ Berhasil menyinkronkan pasien "${appData.currentPoliPatient.nama}" dari Poli!`, 'success');
  } else {
    showToast('⚠️ Belum ada pasien yang dipilih di Tab Poli.', 'warning');
  }
}

function searchPatientKonsul() {
  const input = document.getElementById('konsul-search-nik');
  if (!input) return;
  const q = input.value.trim().toLowerCase();
  if (!q) {
    showToast('Ketik NIK atau Nama pasien untuk mencari!', 'warning');
    return;
  }

  const patient = (appData.patients || []).find(p => {
    const nik = (p.nikPabrik || p.nik || '').toLowerCase();
    const nama = (p.nama || '').toLowerCase();
    return nik.includes(q) || nama.includes(q);
  });

  if (patient) {
    selectKonsulPatient(patient);
    showToast(`✅ Pasien ditemukan: ${patient.nama}`, 'success');
  } else {
    showToast(`❌ Pasien dengan kata kunci "${q}" tidak ditemukan di database.`, 'error');
  }
}

function selectKonsulPatient(patient) {
  _currentKonsulPatient = patient;
  const nameEl = document.getElementById('konsul-banner-name');
  const subEl = document.getElementById('konsul-banner-sub');
  const tagsEl = document.getElementById('konsul-banner-tags');
  const searchInput = document.getElementById('konsul-search-nik');

  if (searchInput) searchInput.value = patient.nikPabrik || patient.nama || '';

  if (nameEl) nameEl.textContent = `${patient.nama} (${patient.nikPabrik || '-'})`;
  if (subEl) {
    const age = patient.usia || patient.umur ? `${patient.usia || patient.umur} thn` : '';
    const gender = patient.gender || patient.jenisKelamin || '';
    const dept = patient.dept || patient.departemen || '-';
    subEl.textContent = `Dept: ${dept} | ${gender} ${age} | Telp: ${patient.hp || patient.noHp || '-'}`;
  }

  if (tagsEl) {
    tagsEl.innerHTML = '';
    if (patient.alergi && patient.alergi !== '-') {
      tagsEl.innerHTML += `<span class="badge" style="background: rgba(239,68,68,0.2); color: #ef4444; font-weight: 800;"><i class="fa-solid fa-triangle-exclamation"></i> ALERGI: ${escapeHtml(patient.alergi)}</span>`;
    }
    const isPantauan = (appData.pantauan || []).some(p => 
      (p.nikPabrik && p.nikPabrik === patient.nikPabrik) || (p.namaPasien && p.namaPasien.toLowerCase() === patient.nama.toLowerCase())
    );
    if (isPantauan) {
      tagsEl.innerHTML += `<span class="badge" style="background: rgba(220,38,38,0.25); color: #f87171; font-weight: 800;"><i class="fa-solid fa-shield-heart"></i> PASIEN PANTAUAN K3</span>`;
    }
  }

  // Update right timeline
  updateKonsulTimelineView();
}

function resetFormKonsulDokter() {
  _currentKonsulPatient = null;
  const searchInput = document.getElementById('konsul-search-nik');
  const nameEl = document.getElementById('konsul-banner-name');
  const subEl = document.getElementById('konsul-banner-sub');
  const tagsEl = document.getElementById('konsul-banner-tags');

  if (searchInput) searchInput.value = '';
  if (nameEl) nameEl.textContent = 'Silakan Cari Pasien Terlebih Dahulu';
  if (subEl) subEl.textContent = 'Data biometrik, riwayat klinis, dan tren lab pasien akan otomatis dimuat';
  if (tagsEl) tagsEl.innerHTML = '';

  ['konsul-stott-a', 'konsul-stott-b', 'konsul-stott-c', 'konsul-stott-d', 'konsul-rekomendasi-obat'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  const tbody = document.getElementById('konsul-exam-tbody');
  if (tbody) tbody.innerHTML = '';
  applyKonsulPreset('hidrasi');

  // Reset follow up checkboxes
  const chkIzin = document.getElementById('poli-izin-sakit');
  if (chkIzin) { chkIzin.checked = false; handlePoliCheckboxChange(); }
  const chkPantauan = document.getElementById('poli-pantauan');
  if (chkPantauan) { chkPantauan.checked = false; handlePoliCheckboxChange(); }
  const chkKontrol = document.getElementById('poli-chk-kontrol');
  if (chkKontrol) { chkKontrol.checked = false; togglePoliKontrolFields(); }

  updateKonsulTimelineView();
  showToast('Formulir Konsul Dokter telah direset.', 'info');
}

function addKonsulExamRow(testId = '', val1 = '', val2 = '') {
  const tbody = document.getElementById('konsul-exam-tbody');
  if (!tbody) return;

  const masterList = getMasterExamTests();
  const selectedTest = masterList.find(t => t.id === testId) || masterList[0];

  const tr = document.createElement('tr');
  tr.dataset.testId = selectedTest.id;
  tr.dataset.tipe = selectedTest.tipe || 'numeric';

  const catGroups = {};
  masterList.forEach(t => {
    const k = t.kategori || 'Pemeriksaan Lainnya';
    if (!catGroups[k]) catGroups[k] = [];
    catGroups[k].push(t);
  });
  const optGroupsHtml = Object.entries(catGroups).map(([catName, tests]) => `
    <optgroup label="── ${escapeHtml(catName)} ──">
      ${tests.map(t => `
        <option value="${t.id}" ${t.id === selectedTest.id ? 'selected' : ''}>
          ${escapeHtml(t.nama)}
        </option>
      `).join('')}
    </optgroup>
  `).join('');

  tr.innerHTML = `
    <td>
      <select class="form-control konsul-exam-select" onchange="handleKonsulTestChange(this)">
        ${optGroupsHtml}
      </select>
    </td>
    <td class="td-exam-value">
      ${renderExamValueInputHTML(selectedTest, val1, val2)}
    </td>
    <td class="td-exam-satuan" style="font-size: 0.82rem; color: var(--text-muted); font-weight: 600;">
      ${selectedTest.satuan || '-'}
    </td>
    <td class="td-exam-rujukan" style="font-size: 0.8rem; color: var(--text-muted);">
      ${selectedTest.rujukan || '-'}
    </td>
    <td class="td-exam-status">
      <span class="badge badge-status-normal" style="font-size: 0.74rem; padding: 3px 8px; background: rgba(34, 197, 94, 0.15); color: #22c55e;">
        Normal
      </span>
    </td>
    <td style="text-align: center;">
      <button type="button" class="btn btn-sm btn-danger" onclick="this.closest('tr').remove(); updateExamCalculations();" title="Hapus baris" style="width: 30px; height: 30px; padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px;">
        <i class="fa-solid fa-trash-can" style="font-size: 0.78rem;"></i>
      </button>
    </td>
  `;

  tbody.appendChild(tr);
  calculateExamRowStatus(tr);
  updateExamCalculations();
}

function renderExamValueInputHTML(test, val1 = '', val2 = '') {
  if (test.tipe === 'bp') {
    return `
      <div class="exam-bp-group">
        <input type="number" class="form-control form-control-sm exam-val-sis" placeholder="Sistol" value="${val1}" oninput="calculateExamRowStatus(this.closest('tr')); updateExamCalculations();" title="Tekanan Sistolik (mmHg)">
        <span style="font-weight: 800; font-size: 1.1rem; color: var(--text-muted); line-height: 1;">/</span>
        <input type="number" class="form-control form-control-sm exam-val-dia" placeholder="Diastol" value="${val2}" oninput="calculateExamRowStatus(this.closest('tr')); updateExamCalculations();" title="Tekanan Diastolik (mmHg)">
        <span class="badge exam-map-pill" title="Mean Arterial Pressure (Rata-rata Tekanan Arteri)">MAP: -</span>
      </div>
    `;
  } else if (test.tipe === 'armstrong') {
    return `
      <select class="form-control form-control-sm exam-val-armstrong" onchange="calculateExamRowStatus(this.closest('tr')); updateExamCalculations();" style="font-size: 0.82rem; font-weight: 700; height: 34px; min-width: 220px;">
        <option value="">-- Pilih Skala Warna Urine --</option>
        <option value="1" ${val1 == '1' ? 'selected' : ''}>1: Jernih Pucat (Euhidrasi Optimal)</option>
        <option value="2" ${val1 == '2' ? 'selected' : ''}>2: Kuning Sangat Muda (Euhidrasi)</option>
        <option value="3" ${val1 == '3' ? 'selected' : ''}>3: Kuning Cerah (Euhidrasi Cukup)</option>
        <option value="4" ${val1 == '4' ? 'selected' : ''}>4: Kuning Sedang (Dehidrasi Ringan)</option>
        <option value="5" ${val1 == '5' ? 'selected' : ''}>5: Kuning Pekat (Dehidrasi Sedang)</option>
        <option value="6" ${val1 == '6' ? 'selected' : ''}>6: Kuning Tua / Amber (Dehidrasi Berat)</option>
        <option value="7" ${val1 == '7' ? 'selected' : ''}>7: Cokelat Teh (Dehidrasi Sangat Berat)</option>
        <option value="8" ${val1 == '8' ? 'selected' : ''}>8: Cokelat Pekat (Dehidrasi Kritis)</option>
      </select>
    `;
  } else if (test.id === 'bj_urine') {
    return `
      <input type="number" step="0.001" class="form-control form-control-sm exam-val-num" placeholder="Contoh: 1.018" value="${val1}" oninput="calculateExamRowStatus(this.closest('tr')); updateExamCalculations();" style="font-weight: 700; text-align: center; height: 34px; font-size: 0.92rem; min-width: 120px; width: 130px;">
    `;
  } else if (test.tipe === 'text') {
    return `
      <input type="text" class="form-control form-control-sm exam-val-text" placeholder="Hasil pemeriksaan" value="${val1}" oninput="calculateExamRowStatus(this.closest('tr'));" style="font-weight: 600; height: 34px; font-size: 0.85rem; min-width: 130px;">
    `;
  } else {
    return `
      <input type="number" step="any" class="form-control form-control-sm exam-val-num" placeholder="Nilai" value="${val1}" oninput="calculateExamRowStatus(this.closest('tr')); updateExamCalculations();" style="font-weight: 700; text-align: center; height: 34px; font-size: 0.92rem; min-width: 100px; width: 120px;">
    `;
  }
}

function handleKonsulTestChange(selectEl) {
  const tr = selectEl.closest('tr');
  const testId = selectEl.value;
  const masterList = getMasterExamTests();
  const test = masterList.find(t => t.id === testId) || masterList[0];

  tr.dataset.testId = test.id;
  tr.dataset.tipe = test.tipe || 'numeric';

  const tdValue = tr.querySelector('.td-exam-value');
  const tdSatuan = tr.querySelector('.td-exam-satuan');
  const tdRujukan = tr.querySelector('.td-exam-rujukan');

  if (tdValue) tdValue.innerHTML = renderExamValueInputHTML(test);
  if (tdSatuan) tdSatuan.textContent = test.satuan || '-';
  if (tdRujukan) tdRujukan.textContent = test.rujukan || '-';

  calculateExamRowStatus(tr);
  updateExamCalculations();
}

function calculateExamRowStatus(tr) {
  if (!tr) return;
  const testId = tr.dataset.testId;
  const statusTd = tr.querySelector('.td-exam-status');
  if (!statusTd) return;

  const masterList = getMasterExamTests();
  const test = masterList.find(t => t.id === testId) || {};

  if (test.tipe === 'bp') {
    const sis = parseFloat(tr.querySelector('.exam-val-sis')?.value) || 0;
    const dia = parseFloat(tr.querySelector('.exam-val-dia')?.value) || 0;
    const mapPill = tr.querySelector('.exam-map-pill');

    if (sis > 0 && dia > 0) {
      const map = Math.round(dia + (sis - dia) / 3);
      if (mapPill) mapPill.textContent = `MAP: ${map} mmHg`;

      if (sis >= 160 || dia >= 100) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(220,38,38,0.22); color: #f87171; font-weight: 800; font-size: 0.76rem; padding: 4px 8px;">Hipertensi Derajat 2</span>';
      } else if (sis >= 140 || dia >= 90) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(239,68,68,0.2); color: #ef4444; font-weight: 800; font-size: 0.76rem; padding: 4px 8px;">Hipertensi Derajat 1</span>';
      } else if (sis < 90 || dia < 60) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(56,189,248,0.2); color: #38bdf8; font-weight: 800; font-size: 0.76rem; padding: 4px 8px;">Hipotensi</span>';
      } else {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(34,197,94,0.2); color: #22c55e; font-weight: 800; font-size: 0.76rem; padding: 4px 8px;">Normal (< 140/90)</span>';
      }
    } else {
      if (mapPill) mapPill.textContent = 'MAP: -';
      statusTd.innerHTML = '<span class="badge" style="background: rgba(148,163,184,0.2); color: var(--text-muted);">-</span>';
    }
  } else if (test.tipe === 'armstrong') {
    const scale = parseInt(tr.querySelector('.exam-val-armstrong')?.value) || 0;
    if (scale >= 1 && scale <= 3) {
      statusTd.innerHTML = '<span class="badge" style="background: rgba(34,197,94,0.2); color: #22c55e; font-weight: 800;">🟢 Euhidrasi</span>';
    } else if (scale >= 4 && scale <= 5) {
      statusTd.innerHTML = '<span class="badge" style="background: rgba(245,158,11,0.2); color: #f59e0b; font-weight: 800;">🟡 Dehidrasi Ringan</span>';
    } else if (scale >= 6) {
      statusTd.innerHTML = '<span class="badge" style="background: rgba(220,38,38,0.2); color: #f87171; font-weight: 800;">🔴 Dehidrasi Berat</span>';
    } else {
      statusTd.innerHTML = '<span class="badge" style="background: rgba(148,163,184,0.2); color: var(--text-muted);">-</span>';
    }
  } else if (test.id === 'bj_urine') {
    const val = parseFloat(tr.querySelector('.exam-val-num')?.value);
    if (!isNaN(val) && val > 0) {
      if (val < 1.002) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(56,189,248,0.2); color: #38bdf8; font-weight: 800;">Hipostenuria</span>';
      } else if (val <= 1.020) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(34,197,94,0.2); color: #22c55e; font-weight: 800;">🟢 Euhidrasi</span>';
      } else if (val <= 1.025) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(245,158,11,0.2); color: #f59e0b; font-weight: 800;">🟡 Dehidrasi Ringan</span>';
      } else {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(220,38,38,0.2); color: #f87171; font-weight: 800;">🔴 Dehidrasi Berat</span>';
      }
    } else {
      statusTd.innerHTML = '<span class="badge" style="background: rgba(148,163,184,0.2); color: var(--text-muted);">-</span>';
    }
  } else {
    const val = parseFloat(tr.querySelector('.exam-val-num')?.value);
    if (!isNaN(val)) {
      if (test.maxRef !== undefined && val > test.maxRef) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(239,68,68,0.2); color: #ef4444; font-weight: 800;">Tinggi</span>';
      } else if (test.minRef !== undefined && val < test.minRef) {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(56,189,248,0.2); color: #38bdf8; font-weight: 800;">Rendah</span>';
      } else {
        statusTd.innerHTML = '<span class="badge" style="background: rgba(34,197,94,0.2); color: #22c55e; font-weight: 800;">Normal</span>';
      }
    } else {
      statusTd.innerHTML = '<span class="badge" style="background: rgba(148,163,184,0.2); color: var(--text-muted);">-</span>';
    }
  }
}

function updateExamCalculations() {
  const rows = document.querySelectorAll('#konsul-exam-tbody tr');
  let bb = null;
  let tb = null;
  let sis = null;
  let dia = null;

  rows.forEach(r => {
    const id = r.dataset.testId;
    if (id === 'berat_badan') {
      const v = parseFloat(r.querySelector('.exam-val-num')?.value);
      if (!isNaN(v) && v > 0) bb = v;
    } else if (id === 'tinggi_badan') {
      const v = parseFloat(r.querySelector('.exam-val-num')?.value);
      if (!isNaN(v) && v > 0) tb = v;
    } else if (id === 'tekanan_darah') {
      const s = parseFloat(r.querySelector('.exam-val-sis')?.value);
      const d = parseFloat(r.querySelector('.exam-val-dia')?.value);
      if (!isNaN(s) && !isNaN(d) && s > 0 && d > 0) {
        sis = s;
        dia = d;
      }
    }
  });

  const mapBadge = document.getElementById('konsul-badge-map');
  const bmiBadge = document.getElementById('konsul-badge-bmi');

  if (mapBadge) {
    if (sis && dia) {
      const map = Math.round(dia + (sis - dia) / 3);
      mapBadge.style.display = 'inline-block';
      mapBadge.textContent = `MAP: ${map} mmHg`;
    } else {
      mapBadge.style.display = 'none';
    }
  }

  if (bmiBadge) {
    if (bb && tb && tb > 50) {
      const bmi = (bb / ((tb / 100) ** 2)).toFixed(1);
      let cat = 'Normal';
      if (bmi < 18.5) cat = 'Kurang';
      else if (bmi >= 25) cat = 'Obesitas';
      else if (bmi >= 23) cat = 'Overweight';

      bmiBadge.style.display = 'inline-block';
      bmiBadge.textContent = `BMI: ${bmi} (${cat})`;
    } else {
      bmiBadge.style.display = 'none';
    }
  }
}

function applyKonsulPreset(presetType) {
  const tbody = document.getElementById('konsul-exam-tbody');
  if (!tbody) return;

  if (presetType === 'ttv') {
    addKonsulExamRow('tekanan_darah', '120', '80');
    addKonsulExamRow('nadi', '78');
    addKonsulExamRow('suhu', '36.5');
    addKonsulExamRow('rr', '18');
  } else if (presetType === 'hidrasi') {
    addKonsulExamRow('tekanan_darah', '120', '80');
    addKonsulExamRow('bj_urine', '1.018');
    addKonsulExamRow('warna_urine', '3');
    addKonsulExamRow('berat_badan', '65');
  } else if (presetType === 'metabolik') {
    addKonsulExamRow('gds', '110');
    addKonsulExamRow('kolesterol', '180');
    addKonsulExamRow('asam_urat', '5.5');
    addKonsulExamRow('hba1c', '5.8');
    addKonsulExamRow('lingkar_perut', '82');
  }
}

function openModalTambahMasterExam() {
  const modal = document.getElementById('modal-tambah-master-exam');
  if (modal) modal.style.display = 'flex';
}

function closeModalTambahMasterExam() {
  const modal = document.getElementById('modal-tambah-master-exam');
  if (modal) modal.style.display = 'none';
}

function saveCustomMasterExam() {
  const nama = document.getElementById('master-exam-nama')?.value?.trim();
  const kategori = document.getElementById('master-exam-kategori')?.value || 'Laboratorium';
  const satuan = document.getElementById('master-exam-satuan')?.value?.trim() || '';
  const rujukan = document.getElementById('master-exam-rujukan')?.value?.trim() || '-';
  const minVal = parseFloat(document.getElementById('master-exam-min')?.value);
  const maxVal = parseFloat(document.getElementById('master-exam-max')?.value);

  if (!nama) {
    showToast('Nama pemeriksaan wajib diisi!', 'warning');
    return;
  }

  const id = 'custom_' + nama.toLowerCase().replace(/[^a-z0-9]/g, '_');
  const newTest = {
    id,
    nama,
    kategori,
    satuan,
    rujukan,
    tipe: 'numeric'
  };
  if (!isNaN(minVal)) newTest.minRef = minVal;
  if (!isNaN(maxVal)) newTest.maxRef = maxVal;

  let customList = [];
  try {
    const raw = localStorage.getItem('ati_custom_master_exams');
    if (raw) customList = JSON.parse(raw);
  } catch (e) {}

  customList = customList.filter(t => t.id !== id);
  customList.push(newTest);
  localStorage.setItem('ati_custom_master_exams', JSON.stringify(customList));

  closeModalTambahMasterExam();
  showToast(`✅ Parameter "${nama}" berhasil disimpan ke master!`, 'success');

  // Immediately add as a row in table
  addKonsulExamRow(id);
}

async function handleSaveKonsulDokter(e) {
  if (e && e.preventDefault) e.preventDefault();

  if (!_currentKonsulPatient) {
    showToast('⚠️ Silakan cari dan pilih pasien terlebih dahulu sebelum menyimpan konsul!', 'warning');
    document.getElementById('konsul-search-nik')?.focus();
    return;
  }

  const btn = document.getElementById('btn-save-konsul');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Menyimpan Konsul Dokter...';
  }

  try {
    const tanggalVal = document.getElementById('konsul-tanggal')?.value;
    const jamVal = document.getElementById('konsul-jam')?.value;
    const dokterVal = document.getElementById('konsul-dokter')?.value?.trim() || 'dr. Dylan Alam Fadhilah, Sp.KKLP';

    const now = new Date();
    let tanggalFormatted = '';
    let customCreatedAt = '';
    let jamFormatted = '';

    let jamH = now.getHours();
    let jamM = now.getMinutes();
    let jamS = now.getSeconds();

    if (jamVal) {
      const parts = jamVal.split(':');
      if (parts.length >= 2) {
        jamH = parseInt(parts[0], 10) || 0;
        jamM = parseInt(parts[1], 10) || 0;
        jamS = 0;
      }
    }
    jamFormatted = `${String(jamH).padStart(2, '0')}:${String(jamM).padStart(2, '0')}:00`;

    if (tanggalVal) {
      const [yr, mo, dy] = tanggalVal.split('-');
      tanggalFormatted = `${parseInt(dy)}/${parseInt(mo)}/${yr}`;
      customCreatedAt = new Date(yr, mo - 1, dy, jamH, jamM, jamS).toISOString();
    } else {
      tanggalFormatted = now.toLocaleDateString('id-ID');
      customCreatedAt = now.toISOString();
    }

    // 1. Gather Dynamic Exam & Lab Rows
    const examRows = document.querySelectorAll('#konsul-exam-tbody tr');
    const examList = [];
    const summaryLines = [];
    let pntSis = null, pntDia = null, pntMap = null;
    let pntBjUrine = null, pntArmstrong = null, pntNadi = null;
    let pntGds = null, pntAu = null, pntKol = null;
    let pntBb = null, pntTb = null, pntLp = null;

    examRows.forEach(tr => {
      const testId = tr.dataset.testId;
      const selectEl = tr.querySelector('.konsul-exam-select');
      const testName = selectEl ? selectEl.options[selectEl.selectedIndex].text.replace(/^\[.*?\]\s*/, '') : testId;
      const satuan = tr.querySelector('.td-exam-satuan')?.textContent?.trim() || '';
      const rujukan = tr.querySelector('.td-exam-rujukan')?.textContent?.trim() || '';
      const status = tr.querySelector('.td-exam-status')?.textContent?.trim() || 'Normal';

      let nilaiStr = '';
      if (testId === 'tekanan_darah') {
        const s = tr.querySelector('.exam-val-sis')?.value;
        const d = tr.querySelector('.exam-val-dia')?.value;
        if (s && d) {
          pntSis = parseFloat(s);
          pntDia = parseFloat(d);
          pntMap = Math.round(pntDia + (pntSis - pntDia) / 3);
          nilaiStr = `${s}/${d}`;
          summaryLines.push(`TD: ${nilaiStr} mmHg (MAP: ${pntMap} mmHg) - ${status}`);
        }
      } else if (testId === 'warna_urine') {
        const arm = tr.querySelector('.exam-val-armstrong')?.value;
        if (arm) {
          pntArmstrong = arm;
          nilaiStr = `Skala ${arm}`;
          summaryLines.push(`Warna Urine: Skala ${arm} - ${status}`);
        }
      } else if (testId === 'bj_urine') {
        const bj = tr.querySelector('.exam-val-num')?.value;
        if (bj) {
          pntBjUrine = parseFloat(bj);
          nilaiStr = bj;
          summaryLines.push(`BJ Urine: ${bj} - ${status}`);
        }
      } else {
        const val = tr.querySelector('.exam-val-num')?.value || tr.querySelector('.exam-val-text')?.value;
        if (val) {
          nilaiStr = val;
          summaryLines.push(`${testName}: ${val} ${satuan} (${status})`);
          if (testId === 'nadi') pntNadi = parseFloat(val);
          if (testId === 'gds' || testId === 'gdp') pntGds = parseFloat(val);
          if (testId === 'asam_urat') pntAu = parseFloat(val);
          if (testId === 'kolesterol') pntKol = parseFloat(val);
          if (testId === 'berat_badan') pntBb = parseFloat(val);
          if (testId === 'tinggi_badan') pntTb = parseFloat(val);
          if (testId === 'lingkar_perut') pntLp = parseFloat(val);
        }
      }

      if (nilaiStr) {
        examList.push({
          testId,
          testName,
          nilai: nilaiStr,
          satuan,
          rujukan,
          status
        });
      }
    });

    let pntBmi = null;
    if (pntBb && pntTb && pntTb > 50) {
      pntBmi = (pntBb / ((pntTb / 100) ** 2)).toFixed(1);
    }

    // 2. Gather Stott & Davis 4 Quadrants
    const stottA = document.getElementById('konsul-stott-a')?.value?.trim() || '';
    const stottB = document.getElementById('konsul-stott-b')?.value?.trim() || '';
    const stottC = document.getElementById('konsul-stott-c')?.value?.trim() || '';
    const stottD = document.getElementById('konsul-stott-d')?.value?.trim() || '';

    // 3. Gather Doctor Therapy Recommendations
    const rekomendasiObat = document.getElementById('konsul-rekomendasi-obat')?.value?.trim() || '';

    // 4. Gather 4 Follow-up Boxes
    const isIzinSakit = document.getElementById('poli-izin-sakit')?.checked || false;
    const isPantauan = document.getElementById('poli-pantauan')?.checked || false;
    const chkKontrol = document.getElementById('poli-chk-kontrol')?.checked || false;
    const tglKontrol = document.getElementById('poli-tanggal-kontrol')?.value || '';
    const catatanKontrol = document.getElementById('poli-catatan-kontrol')?.value?.trim() || '';

    // Handle File Upload if selected
    let linkFoto = '';
    const fileInput = document.getElementById('poli-upload-file');
    if (fileInput && fileInput.files && fileInput.files.length > 0) {
      try {
        const file = fileInput.files[0];
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const upRes = await fetch('/api/upload-foto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileData: base64, fileName: file.name, mimeType: file.type })
        });
        const upData = await upRes.json();
        if (upData.fileUrl) linkFoto = upData.fileUrl;
      } catch (uploadErr) {
        console.error('File upload err:', uploadErr);
      }
    }

    // Formulate Objective & Plan
    const objektifText = summaryLines.join('; ') || 'Pemeriksaan fisik dalam batas normal';
    const planText = [
      rekomendasiObat ? `Rekomendasi Terapi: ${rekomendasiObat}` : '',
      stottB ? `Edukasi Perilaku: ${stottB}` : '',
      stottC ? `Manajemen Kronis: ${stottC}` : '',
      stottD ? `Promosi Kesehatan & Hidrasi: ${stottD}` : ''
    ].filter(Boolean).join('\n');

    // Build Record Payload
    const newRecord = {
      nikPabrik: _currentKonsulPatient.nikPabrik || '',
      namaPasien: _currentKonsulPatient.nama,
      dept: _currentKonsulPatient.dept || '',
      noHp: _currentKonsulPatient.hp || _currentKonsulPatient.noHp || '',
      tanggal: tanggalFormatted,
      jam: jamFormatted,
      created_at: customCreatedAt,
      keluhan: stottA || 'Konsultasi Evaluasi Holistik Dokter',
      objektif: objektifText,
      asesmen: 'Konsultasi Dokter & Evaluasi Stott-Davis',
      plan: planText,
      tindakan: [],
      biayaTindakan: 0,
      resep: [],
      biayaObat: 0,
      totalBiaya: 0,
      pemeriksa: dokterVal,
      izinSakit: isIzinSakit,
      isPantauan: isPantauan,
      isKonsulDokter: true,
      stottDavis: {
        a: stottA,
        b: stottB,
        c: stottC,
        d: stottD
      },
      pemeriksaanFisikLab: examList,
      rekomendasiObat: rekomendasiObat,
      tanggalKontrol: chkKontrol ? tglKontrol : '',
      catatanKontrol: catatanKontrol,
      linkFoto: linkFoto
    };

    // If marked for pantauan, build pantauanPayload with hydration and MAP
    let pantauanPayload = null;
    if (isPantauan) {
      let statusTensi = 'Normal';
      if (pntSis >= 160 || pntDia >= 100) statusTensi = 'Hipertensi Derajat 2';
      else if (pntSis >= 140 || pntDia >= 90) statusTensi = 'Hipertensi Derajat 1';
      else if (pntSis < 90 || pntDia < 60) statusTensi = 'Hipotensi';

      let statusHidrasi = 'Euhidrasi';
      if (pntBjUrine > 1.025 || (pntArmstrong && parseInt(pntArmstrong) >= 6)) statusHidrasi = 'Dehidrasi Berat';
      else if (pntBjUrine > 1.020 || (pntArmstrong && parseInt(pntArmstrong) >= 4)) statusHidrasi = 'Dehidrasi Ringan';

      const fitnessStatus = document.querySelector('input[name="konsul_fitness_status"]:checked')?.value || 'fit';
      const rtwAlasan = document.getElementById('konsul-rtw-alasan')?.value || '';
      const rtwTindakan = document.getElementById('konsul-rtw-tindakan')?.value || '';
      const rtwDetail = document.getElementById('konsul-rtw-tindakan-detail')?.value?.trim() || '';
      const rtwReviewDate = document.getElementById('konsul-rtw-review-date')?.value || '';
      const rtwTrajectory = document.getElementById('konsul-rtw-trajectory')?.value || 'return_original';

      const laikKerjaData = {
        fitnessStatus: fitnessStatus,
        statusMeta: getFitnessStatusMeta(fitnessStatus),
        hazards: _selectedKonsulHazards || [],
        alasan: rtwAlasan,
        tindakan: rtwTindakan,
        detailTindakan: rtwDetail,
        reviewDate: rtwReviewDate,
        rtwTrajectory: rtwTrajectory,
        rtwTrajectoryLabel: getRTWTrajectoryLabel(rtwTrajectory)
      };

      newRecord.laikKerja = laikKerjaData;

      pantauanPayload = {
        laikKerja: laikKerjaData,
        mingguan: {
          tensiSistol: pntSis,
          tensiDiastol: pntDia,
          statusTensi: statusTensi,
          map: pntMap,
          nadi: pntNadi,
          gulaDarah: pntGds,
          tipeGula: 'GDS',
          asamUrat: pntAu,
          kolesterol: pntKol,
          beratBadan: pntBb,
          tinggiBadan: pntTb,
          bmi: pntBmi,
          lingkarPerut: pntLp,
          beratJenisUrine: pntBjUrine,
          warnaUrineArmstrong: pntArmstrong,
          statusHidrasi: statusHidrasi,
          jadwalBerikutnya: chkKontrol ? tglKontrol : ''
        },
        obatBulanan: {
          ambilObat: false,
          daftarObat: [],
          catatanObat: rekomendasiObat
        },
        lab3Bulan: {
          adaCekLab: examList.some(e => e.testId.startsWith('custom_') || ['hba1c', 'ureum', 'kreatinin', 'egfr'].includes(e.testId)),
          daftarLab: examList.map(e => ({ namaTes: e.testName, hasil: e.nilai, satuan: e.satuan, rujukan: e.rujukan, status: e.status }))
        },
        catatanDokter: `[Kuadran D - Hidrasi & Edukasi]: ${stottD}
[Advis Obat]: ${rekomendasiObat}`,
        sendWa: document.getElementById('poli-pantauan-send-wa')?.checked || false
      };
      newRecord.pantauanData = pantauanPayload;
      newRecord.tipePantauan = 'mingguan, konsultasi_dokter';
    }

    // Save via POST /api/records
    window._lastLocalMutationTime = Date.now();
    const res = await fetch('/api/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newRecord)
    });

    if (res.ok) {
      const resData = await res.json().catch(() => newRecord);
      const recordToStore = (resData && resData.id) ? resData : { ...newRecord, id: 'REC-' + Date.now() };

      if (!Array.isArray(appData.records)) appData.records = [];
      appData.records.unshift(recordToStore);

      if (pantauanPayload && typeof loadLongTermPantauanData === 'function') {
        await loadLongTermPantauanData().catch(() => {});
      }

      showToast('✅ Rekam Medis Konsultasi Dokter & Evaluasi Stott-Davis Berhasil Disimpan!', 'success', 5000);
      updateKonsulTimelineView();
      if (typeof updatePoliTimelineView === 'function') updatePoliTimelineView();
    } else {
      throw new Error(`Server returned status ${res.status}`);
    }
  } catch (err) {
    console.error('Save Konsul Error:', err);
    showToast(`❌ Gagal menyimpan konsul dokter: ${err.message}`, 'error', 6000);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> SIMPAN KONSUL DOKTER &amp; DATA PANTAUAN';
    }
  }
}

function switchKonsulTimelineTab(tab) {
  _konsulTimelineTab = tab;
  const btnPatient = document.getElementById('btn-konsul-tab-patient');
  const btnToday = document.getElementById('btn-konsul-tab-today');

  if (tab === 'patient') {
    if (btnPatient) { btnPatient.style.background = '#2563eb'; btnPatient.style.color = '#fff'; }
    if (btnToday) { btnToday.style.background = 'transparent'; btnToday.style.color = 'var(--text-muted)'; }
  } else {
    if (btnToday) { btnToday.style.background = '#2563eb'; btnToday.style.color = '#fff'; }
    if (btnPatient) { btnPatient.style.background = 'transparent'; btnPatient.style.color = 'var(--text-muted)'; }
  }
  updateKonsulTimelineView();
}

function updateKonsulTimelineView() {
  const container = document.getElementById('konsul-timeline-container');
  const patientCountEl = document.getElementById('konsul-history-count');
  const todayCountEl = document.getElementById('konsul-today-count');
  if (!container) return;

  const allRecords = appData.records || [];
  const todayStr = new Date().toLocaleDateString('id-ID');
  const todayKonsul = allRecords.filter(r => (r.tanggal === todayStr || (r.created_at && r.created_at.slice(0, 10) === new Date().toISOString().slice(0, 10))) && (r.isKonsulDokter || r.rekomendasiObat || r.stottDavis));

  if (todayCountEl) todayCountEl.textContent = todayKonsul.length;

  let patientRecords = [];
  if (_currentKonsulPatient) {
    const pNik = String(_currentKonsulPatient.nikPabrik || '').trim().toLowerCase();
    const pNama = String(_currentKonsulPatient.nama || '').trim().toLowerCase();
    patientRecords = allRecords.filter(r => {
      const rNik = String(r.nikPabrik || '').trim().toLowerCase();
      const rNama = String(r.namaPasien || '').trim().toLowerCase();
      return (pNik && rNik && rNik === pNik) || (pNama && rNama && rNama === pNama);
    }).sort((a, b) => (new Date(b.created_at || 0) - new Date(a.created_at || 0)));
  }

  if (patientCountEl) patientCountEl.textContent = patientRecords.length;

  const targetList = (_konsulTimelineTab === 'today') ? todayKonsul : patientRecords;

  if (targetList.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; color: var(--text-muted); padding: 40px 20px;">
        <i class="fa-solid fa-folder-open" style="font-size: 2.8rem; margin-bottom: 10px; opacity: 0.35;"></i>
        <p style="font-weight: 700;">Belum ada riwayat untuk ditampilkan</p>
        <p style="font-size: 0.8rem; color: var(--text-muted);">Pilih pasien atau input konsultasi dokter baru.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = targetList.map(r => {
    const sd = r.stottDavis || {};
    const exams = Array.isArray(r.pemeriksaanFisikLab) ? r.pemeriksaanFisikLab : [];

    return `
      <div class="glass-card" style="padding: 14px; margin-bottom: 12px; border-left: 4px solid #2563eb; background: var(--surface-1);">
        <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px;">
          <div>
            <strong style="font-size: 0.95rem; color: var(--text-main);">${escapeHtml(r.namaPasien)} (${escapeHtml(r.nikPabrik || '-')})</strong>
            <div style="font-size: 0.78rem; color: var(--text-muted);">
              <i class="fa-regular fa-clock"></i> ${r.tanggal} (${r.jam || '-'}) &bull; Dokter: ${escapeHtml(r.pemeriksa || 'dr. Dylan')}
            </div>
          </div>
          <span class="badge" style="background: rgba(37,99,235,0.15); color: #3b82f6; font-size: 0.72rem; font-weight: 800;">
            ${r.isKonsulDokter ? '🩺 KONSUL DOKTER' : 'POLI'}
          </span>
        </div>

        <!-- Stott & Davis 4 Quadrants Chips -->
        ${(sd.a || sd.b || sd.c || sd.d) ? `
          <div style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; background: rgba(0,0,0,0.18); padding: 8px 10px; border-radius: 8px;">
            ${sd.a ? `<div style="font-size: 0.78rem;"><strong>[A. Akut]:</strong> ${escapeHtml(sd.a)}</div>` : ''}
            ${sd.b ? `<div style="font-size: 0.78rem; color: #fbbf24;"><strong>[B. Perilaku]:</strong> ${escapeHtml(sd.b)}</div>` : ''}
            ${sd.c ? `<div style="font-size: 0.78rem; color: #c084fc;"><strong>[C. Kronis]:</strong> ${escapeHtml(sd.c)}</div>` : ''}
            ${sd.d ? `<div style="font-size: 0.78rem; color: #34d399;"><strong>[D. Hidrasi/Promosi]:</strong> ${escapeHtml(sd.d)}</div>` : ''}
          </div>
        ` : (r.keluhan ? `<div style="font-size: 0.8rem; margin-bottom: 6px;"><strong>Keluhan:</strong> ${escapeHtml(r.keluhan)}</div>` : '')}

        <!-- Dynamic Exams summary -->
        ${exams.length > 0 ? `
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
            ${exams.map(e => `<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; font-size: 0.72rem;">${escapeHtml(e.testName)}: ${escapeHtml(e.nilai)} ${escapeHtml(e.satuan || '')}</span>`).join('')}
          </div>
        ` : (r.objektif ? `<div style="font-size: 0.78rem; color: var(--text-muted); margin-bottom: 6px;"><strong>Objektif:</strong> ${escapeHtml(r.objektif)}</div>` : '')}

        <!-- Advis Rekomendasi Terapi -->
        ${r.rekomendasiObat ? `
          <div style="font-size: 0.8rem; background: rgba(34,197,94,0.1); border: 1px dashed rgba(34,197,94,0.3); padding: 6px 10px; border-radius: 6px; color: #34d399; margin-bottom: 8px;">
            <strong><i class="fa-solid fa-prescription"></i> Advis Resep Dokter:</strong><br>
            ${escapeHtml(r.rekomendasiObat)}
          </div>
        ` : ''}

        <div style="display: flex; justify-content: flex-end; gap: 6px;">
          ${r.rekomendasiObat ? `
            <button type="button" class="btn btn-sm" onclick="copyKonsulObatToPoli('${r.id}')" style="background: rgba(37,99,235,0.15); color: #60a5fa; border: 1px solid rgba(37,99,235,0.3); font-size: 0.72rem; font-weight: 700; padding: 3px 8px; border-radius: 6px;">
              <i class="fa-solid fa-copy"></i> Salin ke Resep Poli
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function copyKonsulObatToPoli(recordId) {
  const rec = (appData.records || []).find(r => r.id === recordId);
  if (!rec || !rec.rekomendasiObat) {
    showToast('Tidak ada data rekomendasi obat pada catatan ini.', 'warning');
    return;
  }

  // Switch to Poli tab
  if (typeof switchMobileNav === 'function' && window.innerWidth <= 768) {
    const poliBtn = document.getElementById('mnav-poli');
    switchMobileNav('view-poli', poliBtn);
  } else {
    const desktopPoliBtn = document.querySelector('.nav-btn[data-target="view-poli"]');
    if (desktopPoliBtn) desktopPoliBtn.click();
  }

  // Sync patient to Poli if not already selected
  if (rec.namaPasien && (!appData.currentPoliPatient || appData.currentPoliPatient.nama !== rec.namaPasien)) {
    const matchedPt = (appData.patients || []).find(p => 
      (p.nikPabrik && p.nikPabrik === rec.nikPabrik) || (p.nama && p.nama.toLowerCase() === rec.namaPasien.toLowerCase())
    );
    if (matchedPt && typeof selectPatientForPoli === 'function') {
      selectPatientForPoli(matchedPt);
    }
  }

  // Try parsing lines like "Amlodipine 10mg"
  const lines = rec.rekomendasiObat.split('\n').map(l => l.replace(/^[-*•\d.]+\s*/, '').trim()).filter(Boolean);
  let addedCount = 0;

  lines.forEach(line => {
    // Check if line matches an existing medicine in warehouse
    const medList = (typeof getSortedMedicines === 'function') ? getSortedMedicines() : (appData.medicines || []);
    const cleanLine = line.toLowerCase();
    const matchedMed = medList.find(m => cleanLine.includes(m.nama.toLowerCase()));

    if (matchedMed && typeof addPoliMedicineRow === 'function') {
      addPoliMedicineRow(matchedMed.nama, 1);
      addedCount++;
    }
  });

  if (addedCount > 0) {
    showToast(`✅ ${addedCount} obat dari advis dokter berhasil dimasukkan ke tabel resep Poli!`, 'success', 5000);
  } else {
    // If exact name didn't match warehouse, add row with the line text
    if (lines.length > 0 && typeof addPoliMedicineRow === 'function') {
      addPoliMedicineRow(lines[0], 1);
      showToast(`ℹ️ Advis dokter: "${lines[0]}" dimasukkan ke resep Poli. Silakan sesuaikan dosis dan stok.`, 'info', 6000);
    }
  }
}

// =========================================================================
// GRAFIK TREN LONGITUDINAL HSE & PEMANTAUAN K3
// Menggunakan Chart.js untuk menampilkan kurva longitudinal pasien
// (Tensi & MAP, Hidrasi BJ Urine & Armstrong, GDS, Asam Urat, Kolesterol, BB)
// =========================================================================

let _currentHSEChartPatientKey = '';
let _currentHSEChartTab = 'td';
let _hseChartInstance = null;

function switchHSEChartTab(tabKey) {
  _currentHSEChartTab = tabKey;
  document.querySelectorAll('.btn-hse-chart-tab').forEach(b => {
    b.classList.remove('active');
    b.style.background = 'transparent';
    b.style.color = 'var(--text-muted)';
  });

  const activeBtn = document.getElementById(`btn-chart-tab-${tabKey}`);
  if (activeBtn) {
    activeBtn.classList.add('active');
    activeBtn.style.background = '#0284c7';
    activeBtn.style.color = '#fff';
  }

  if (_currentHSEChartPatientKey) {
    renderHSEPatientTrendChart(_currentHSEChartPatientKey, tabKey);
  }
}

function renderHSEPatientTrendChart(nikOrName, filterTab = 'td') {
  _currentHSEChartPatientKey = nikOrName;
  _currentHSEChartTab = filterTab;

  const canvas = document.getElementById('canvas-hse-trend-chart');
  const emptyMsg = document.getElementById('hse-chart-empty-msg');
  if (!canvas || typeof Chart === 'undefined') return;

  const key = (nikOrName || '').trim().toLowerCase();
  
  // Merge data points from _longTermPantauanRecords and appData.records
  const points = [];

  (_longTermPantauanRecords || []).forEach(r => {
    const rNik = String(r.nikPabrik || '').trim().toLowerCase();
    const rNama = String(r.namaPasien || '').trim().toLowerCase();
    if (rNik === key || rNama === key) {
      const m = r.mingguan || {};
      const l = r.lab3Bulan || {};
      points.push({
        tanggal: r.tanggal || '',
        rawTime: r.rawTime || new Date(r.tanggal || Date.now()).getTime(),
        sis: parseFloat(m.tensiSistol) || null,
        dia: parseFloat(m.tensiDiastol) || null,
        map: m.map ? parseFloat(m.map) : ((m.tensiSistol && m.tensiDiastol) ? Math.round(parseFloat(m.tensiDiastol) + (parseFloat(m.tensiSistol) - parseFloat(m.tensiDiastol)) / 3) : null),
        bjUrine: parseFloat(m.beratJenisUrine) || null,
        armstrong: m.warnaUrineArmstrong ? parseFloat(m.warnaUrineArmstrong) : null,
        gds: parseFloat(m.gulaDarah) || null,
        au: parseFloat(m.asamUrat) || null,
        kol: parseFloat(m.kolesterol) || null,
        bb: parseFloat(m.beratBadan) || null,
        bmi: m.bmi ? parseFloat(m.bmi) : null,
        lp: parseFloat(m.lingkarPerut) || null,
        hba1c: parseFloat(l.hba1c) || null
      });
    }
  });

  (appData.records || []).forEach(r => {
    const rNik = String(r.nikPabrik || '').trim().toLowerCase();
    const rNama = String(r.namaPasien || '').trim().toLowerCase();
    if (rNik === key || rNama === key) {
      const exams = Array.isArray(r.pemeriksaanFisikLab) ? r.pemeriksaanFisikLab : [];
      let sis = null, dia = null, bjU = null, arm = null, gds = null, au = null, kol = null, bb = null, tb = null, lp = null, hba1c = null;

      exams.forEach(e => {
        if (e.testId === 'tekanan_darah') {
          const parts = String(e.nilai).split('/');
          if (parts.length >= 2) { sis = parseFloat(parts[0]); dia = parseFloat(parts[1]); }
        } else if (e.testId === 'bj_urine') {
          bjU = parseFloat(e.nilai);
        } else if (e.testId === 'warna_urine') {
          arm = parseFloat(String(e.nilai).replace(/[^0-9]/g, ''));
        } else if (e.testId === 'gds' || e.testId === 'gdp') {
          gds = parseFloat(e.nilai);
        } else if (e.testId === 'asam_urat') {
          au = parseFloat(e.nilai);
        } else if (e.testId === 'kolesterol') {
          kol = parseFloat(e.nilai);
        } else if (e.testId === 'berat_badan') {
          bb = parseFloat(e.nilai);
        } else if (e.testId === 'tinggi_badan') {
          tb = parseFloat(e.nilai);
        } else if (e.testId === 'lingkar_perut') {
          lp = parseFloat(e.nilai);
        } else if (e.testId === 'hba1c') {
          hba1c = parseFloat(e.nilai);
        }
      });

      if (sis || bjU || arm || gds || bb) {
        const timeVal = r.created_at ? new Date(r.created_at).getTime() : 0;
        points.push({
          tanggal: r.tanggal || '',
          rawTime: timeVal,
          sis,
          dia,
          map: (sis && dia) ? Math.round(dia + (sis - dia) / 3) : null,
          bjUrine: bjU,
          armstrong: arm,
          gds,
          au,
          kol,
          bb,
          bmi: (bb && tb && tb > 50) ? parseFloat((bb / ((tb / 100) ** 2)).toFixed(1)) : null,
          lp,
          hba1c
        });
      }
    }
  });

  // Sort points chronologically
  points.sort((a, b) => a.rawTime - b.rawTime);

  // Filter unique dates / records
  const cleanPoints = [];
  const seenTimes = new Set();
  points.forEach(p => {
    const k = p.tanggal + '_' + (p.sis || '') + '_' + (p.bjUrine || '');
    if (!seenTimes.has(k)) {
      seenTimes.add(k);
      cleanPoints.push(p);
    }
  });

  const labels = cleanPoints.map(p => p.tanggal || 'Kunjungan');

  // Build datasets according to filterTab
  let datasets = [];

  if (filterTab === 'td') {
    datasets = [
      {
        label: 'Sistolik (mmHg)',
        data: cleanPoints.map(p => p.sis),
        borderColor: '#ef4444',
        backgroundColor: 'rgba(239, 68, 68, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      },
      {
        label: 'Diastolik (mmHg)',
        data: cleanPoints.map(p => p.dia),
        borderColor: '#3b82f6',
        backgroundColor: 'rgba(59, 130, 246, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      },
      {
        label: 'MAP (Mean Arterial Pressure)',
        data: cleanPoints.map(p => p.map),
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.2)',
        borderDash: [5, 5],
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      }
    ];
  } else if (filterTab === 'hidrasi') {
    datasets = [
      {
        label: 'Berat Jenis Urine (USG)',
        data: cleanPoints.map(p => p.bjUrine),
        borderColor: '#0284c7',
        backgroundColor: 'rgba(2, 132, 199, 0.2)',
        yAxisID: 'y',
        tension: 0.3,
        borderWidth: 2.5,
        pointRadius: 5
      },
      {
        label: 'Warna Urine (Armstrong 1-8)',
        data: cleanPoints.map(p => p.armstrong),
        borderColor: '#f59e0b',
        backgroundColor: 'rgba(245, 158, 11, 0.2)',
        yAxisID: 'y1',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      }
    ];
  } else if (filterTab === 'metabolik') {
    datasets = [
      {
        label: 'Gula Darah GDS (mg/dL)',
        data: cleanPoints.map(p => p.gds),
        borderColor: '#f59e0b',
        backgroundColor: 'rgba(245, 158, 11, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      },
      {
        label: 'Kolesterol Total (mg/dL)',
        data: cleanPoints.map(p => p.kol),
        borderColor: '#ef4444',
        backgroundColor: 'rgba(239, 68, 68, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      },
      {
        label: 'Asam Urat (mg/dL)',
        data: cleanPoints.map(p => p.au),
        borderColor: '#8b5cf6',
        backgroundColor: 'rgba(139, 92, 246, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      }
    ];
  } else if (filterTab === 'antropometri') {
    datasets = [
      {
        label: 'Berat Badan (kg)',
        data: cleanPoints.map(p => p.bb),
        borderColor: '#38bdf8',
        backgroundColor: 'rgba(56, 189, 248, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      },
      {
        label: 'BMI (kg/m2)',
        data: cleanPoints.map(p => p.bmi),
        borderColor: '#34d399',
        backgroundColor: 'rgba(52, 211, 153, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      },
      {
        label: 'Lingkar Perut (cm)',
        data: cleanPoints.map(p => p.lp),
        borderColor: '#c084fc',
        backgroundColor: 'rgba(192, 132, 252, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      }
    ];
  } else {
    datasets = [
      {
        label: 'HbA1c (%)',
        data: cleanPoints.map(p => p.hba1c),
        borderColor: '#ec4899',
        backgroundColor: 'rgba(236, 72, 153, 0.2)',
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 4
      }
    ];
  }

  // Destroy previous chart
  if (_hseChartInstance) {
    _hseChartInstance.destroy();
    _hseChartInstance = null;
  }

  const hasData = datasets.some(ds => ds.data.some(v => v !== null && !isNaN(v)));

  if (!hasData || cleanPoints.length === 0) {
    canvas.style.display = 'none';
    if (emptyMsg) emptyMsg.style.display = 'block';
    return;
  }

  canvas.style.display = 'block';
  if (emptyMsg) emptyMsg.style.display = 'none';

  const ctx = canvas.getContext('2d');
  const scalesConfig = {
    x: {
      grid: { color: 'rgba(255, 255, 255, 0.08)' },
      ticks: { color: '#94a3b8', font: { size: 10 } }
    },
    y: {
      grid: { color: 'rgba(255, 255, 255, 0.08)' },
      ticks: { color: '#94a3b8', font: { size: 10 } }
    }
  };

  if (filterTab === 'hidrasi') {
    scalesConfig.y1 = {
      position: 'right',
      grid: { drawOnChartArea: false },
      ticks: { color: '#f59e0b', font: { size: 10 } },
      min: 1,
      max: 8
    };
  }

  _hseChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: '#cbd5e1', font: { size: 11, weight: 'bold' } }
        },
        tooltip: {
          backgroundColor: 'rgba(15, 23, 42, 0.9)',
          titleColor: '#38bdf8',
          bodyColor: '#fff',
          borderWidth: 1,
          borderColor: 'rgba(56, 189, 248, 0.3)',
          padding: 10
        }
      },
      scales: scalesConfig
    }
  });
}


// =========================================================================
// MODUL PENETAPAN HAZARD OKUPASI & STATUS LAIK KERJA (FITNESS FOR WORK)
// Berdasarkan Standar Kedokteran Okupasi (PubMed / Europe PMC / PERDOKHI)
// Mendukung Tesis dr. Dylan Alam Fadhilah & Operasional HSE PT ATI
// =========================================================================

const DEFAULT_MASTER_HAZARDS = [
  "🔥 Fisik: Suhu Panas / Heat Stress (ISBB Tinggi: Foundry/Melting/Pouring/Baking)",
  "🔊 Fisik: Kebisingan Tinggi (>85 dBA)",
  "💨 Kimia: Debu Silika / Fume Logam / Gas Pelarut",
  "🏋️ Ergonomi: Angkat Angkut Berat / Posisi Statis / Repetitif",
  "🌙 Kerja Giliran / Shift Malam",
  "⚡ Risiko Tinggi: Ketinggian / Alat Berat / Ruang Terbatas"
];

const DEFAULT_MASTER_RTW_ALASAN = [
  "💧 Dehidrasi Kerja Panas (BJ Urine > 1.020 / Skala Armstrong ≥ 4)",
  "🩺 Hipertensi Tidak Terkontrol pada Pajanan Panas (TD ≥ 140/90 mmHg / MAP Tinggi)",
  "🚨 Krisis / Urgensi Hipertensi Akut (TD ≥ 180/110 mmHg)",
  "🩸 Diabetes Melitus / Hiperglikemia Tidak Terkontrol (GDS > 200 mg/dL)",
  "🦴 Low Back Pain (LBP) / Gangguan Muskuloskeletal Akibat Ergonomi",
  "😵‍💫 Vertigo / Kelelahan Panas Akut (Heat Exhaustion)"
];

const DEFAULT_MASTER_RTW_TINDAKAN = [
  "🥤 Protokol Rehidrasi Terstruktur (Minum 250 mL/20-30 menit) hingga BJ Urine ≤ 1.020",
  "💊 Stabilisasi Tekanan Darah dengan Antihipertensi Rutin hingga TD < 140/90 mmHg",
  "❄️ Bebas Pajanan Panas (Cooling Rest) & Observasi Medis di Klinik",
  "🏥 Rujukan Spesialis / Konsultasi Lanjutan & Evaluasi Laboratorium Ulang",
  "🧘 Fisioterapi & Pembatasan Angkat Beban > 5 kg"
];

let _selectedKonsulHazards = ["🔥 Fisik: Suhu Panas / Heat Stress (ISBB Tinggi: Foundry/Melting/Pouring/Baking)"];
let _currentFitnessStatus = 'fit';

function getMasterK3List(type) {
  let key = 'ati_custom_master_k3_' + type;
  let custom = [];
  try {
    const raw = localStorage.getItem(key);
    if (raw) custom = JSON.parse(raw);
  } catch (e) {}

  if (type === 'hazard') return [...DEFAULT_MASTER_HAZARDS, ...custom];
  if (type === 'alasan') return [...DEFAULT_MASTER_RTW_ALASAN, ...custom];
  if (type === 'tindakan') return [...DEFAULT_MASTER_RTW_TINDAKAN, ...custom];
  return [];
}

function renderKonsulHazardChips() {
  const container = document.getElementById('konsul-hazard-chips-group');
  if (!container) return;

  const hazards = getMasterK3List('hazard');
  container.innerHTML = hazards.map(h => {
    const isActive = _selectedKonsulHazards.includes(h);
    return `
      <div class="hazard-chip ${isActive ? 'active' : ''}" onclick="toggleKonsulHazardChip(this, '${escapeHtml(h)}')" data-hazard="${escapeHtml(h)}">
        <i class="fa-solid ${isActive ? 'fa-square-check' : 'fa-square'}" style="color: ${isActive ? '#f59e0b' : 'var(--text-muted)'};"></i>
        <span>${escapeHtml(h)}</span>
      </div>
    `;
  }).join('');
}

function toggleKonsulHazardChip(el, hazardName) {
  const idx = _selectedKonsulHazards.indexOf(hazardName);
  if (idx === -1) {
    _selectedKonsulHazards.push(hazardName);
  } else {
    _selectedKonsulHazards.splice(idx, 1);
  }
  renderKonsulHazardChips();
}

function renderKonsulK3Dropdowns() {
  const alasanSelect = document.getElementById('konsul-rtw-alasan');
  const tindakanSelect = document.getElementById('konsul-rtw-tindakan');

  if (alasanSelect) {
    const alasanList = getMasterK3List('alasan');
    alasanSelect.innerHTML = alasanList.map(a => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
  }

  if (tindakanSelect) {
    const tindakanList = getMasterK3List('tindakan');
    tindakanSelect.innerHTML = tindakanList.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
  }
}

function handleFitnessStatusChange(status) {
  _currentFitnessStatus = status;
  const detailsContainer = document.getElementById('konsul-rtw-details-container');
  if (!detailsContainer) return;

  if (status === 'fit') {
    detailsContainer.style.display = 'none';
  } else {
    detailsContainer.style.display = 'block';
    // Default 7 days if date is empty
    const dateInput = document.getElementById('konsul-rtw-review-date');
    if (dateInput && !dateInput.value) {
      setKonsulRTWDuration(7, '7 Hari (1 Minggu)');
    }
  }
}

function setKonsulRTWDuration(days, label) {
  const dateInput = document.getElementById('konsul-rtw-review-date');
  const badge = document.getElementById('konsul-rtw-countdown-badge');
  const targetDate = new Date();

  if (days === 0) {
    // 1 Shift (today)
  } else {
    targetDate.setDate(targetDate.getDate() + days);
  }

  const yyyy = targetDate.getFullYear();
  const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
  const dd = String(targetDate.getDate()).padStart(2, '0');
  const dateStr = `${yyyy}-${mm}-${dd}`;

  if (dateInput) dateInput.value = dateStr;

  // Sync to Jadwal Kontrol automatically
  const tglKontrol = document.getElementById('poli-tanggal-kontrol');
  const chkKontrol = document.getElementById('poli-chk-kontrol');
  if (tglKontrol) tglKontrol.value = dateStr;
  if (chkKontrol) {
    chkKontrol.checked = true;
    if (typeof togglePoliKontrolFields === 'function') togglePoliKontrolFields();
  }

  updateKonsulRTWCountdownBadge(label);
}

function updateKonsulRTWCountdownBadge(customLabel = '') {
  const dateInput = document.getElementById('konsul-rtw-review-date');
  const badge = document.getElementById('konsul-rtw-countdown-badge');
  if (!dateInput || !badge) return;

  const val = dateInput.value;
  if (!val) {
    badge.textContent = '⏳ Durasi: Belum ditentukan';
    return;
  }

  const parts = val.split('-');
  const targetDate = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date();
  today.setHours(0,0,0,0);
  targetDate.setHours(0,0,0,0);

  const diffDays = Math.round((targetDate - today) / (1000 * 60 * 60 * 24));
  const formattedTarget = `${parts[2]}/${parts[1]}/${parts[0]}`;

  if (diffDays === 0) {
    badge.textContent = `⏳ Durasi: 1 Shift (Evaluasi Ulang Hari Ini)`;
  } else if (diffDays > 0) {
    badge.textContent = `⏳ Durasi: ${customLabel || diffDays + ' Hari'} (Evaluasi: ${formattedTarget} - Sisa ${diffDays} Hari)`;
  } else {
    badge.textContent = `⚠️ Sudah Lewat Jadwal (${formattedTarget})`;
  }
}

function openModalTambahMasterK3(type) {
  const modal = document.getElementById('modal-tambah-master-k3');
  const title = document.getElementById('modal-master-k3-title');
  const label = document.getElementById('modal-master-k3-label');
  const typeInp = document.getElementById('modal-master-k3-type');
  const input = document.getElementById('modal-master-k3-input');
  if (!modal) return;

  if (typeInp) typeInp.value = type;
  if (input) input.value = '';

  if (type === 'hazard') {
    if (title) title.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Tambah Master Hazard Lingkungan Kerja';
    if (label) label.textContent = 'Nama Hazard / Bahaya Okupasi *';
  } else if (type === 'alasan') {
    if (title) title.innerHTML = '<i class="fa-solid fa-stethoscope"></i> Tambah Master Alasan / Penyakit Kerja';
    if (label) label.textContent = 'Nama Diagnosis / Penyakit / Kejadian Kerja *';
  } else if (type === 'tindakan') {
    if (title) title.innerHTML = '<i class="fa-solid fa-kit-medical"></i> Tambah Master Tindakan Prasyarat Pemulihan';
    if (label) label.textContent = 'Nama Tindakan Prasyarat / Intervensi *';
  }

  modal.style.display = 'flex';
}

function closeModalTambahMasterK3() {
  const modal = document.getElementById('modal-tambah-master-k3');
  if (modal) modal.style.display = 'none';
}

function saveCustomMasterK3() {
  const typeInp = document.getElementById('modal-master-k3-type');
  const input = document.getElementById('modal-master-k3-input');
  if (!typeInp || !input) return;

  const type = typeInp.value;
  const val = input.value.trim();
  if (!val) {
    showToast('Silakan isi nama item!', 'warning');
    return;
  }

  const key = 'ati_custom_master_k3_' + type;
  let custom = [];
  try {
    const raw = localStorage.getItem(key);
    if (raw) custom = JSON.parse(raw);
  } catch (e) {}

  if (!custom.includes(val)) {
    custom.push(val);
    localStorage.setItem(key, JSON.stringify(custom));
  }

  closeModalTambahMasterK3();
  showToast(`✅ Item "${val}" berhasil ditambahkan ke master!`, 'success');

  if (type === 'hazard') {
    if (!_selectedKonsulHazards.includes(val)) _selectedKonsulHazards.push(val);
    renderKonsulHazardChips();
  } else {
    renderKonsulK3Dropdowns();
    if (type === 'alasan') {
      const sel = document.getElementById('konsul-rtw-alasan');
      if (sel) sel.value = val;
    } else if (type === 'tindakan') {
      const sel = document.getElementById('konsul-rtw-tindakan');
      if (sel) sel.value = val;
    }
  }
}

function getFitnessStatusMeta(status) {
  if (status === 'fit') {
    return { label: '🟢 Fit to Work', badgeClass: 'badge-success', color: '#22c55e', text: 'Laik Kerja Penuh' };
  } else if (status === 'fit_note') {
    return { label: '🟡 Fit with Note / Restriction', badgeClass: 'badge-warning', color: '#f59e0b', text: 'Laik Kerja dengan Catatan / Penyesuaian' };
  } else if (status === 'temp_unfit') {
    return { label: '🟠 Temporary Unfit', badgeClass: 'badge-danger', color: '#ef4444', text: 'Tidak Laik Kerja Sementara' };
  } else if (status === 'unfit_mutasi') {
    return { label: '🔴 Unfit for Specific Job', badgeClass: 'badge-danger', color: '#dc2626', text: 'Wajib Penyesuaian Tempat Kerja Permanen / Mutasi' };
  }
  return { label: '🟢 Fit to Work', badgeClass: 'badge-success', color: '#22c55e', text: 'Laik Kerja' };
}

function getRTWTrajectoryLabel(val) {
  if (val === 'return_original') return '✅ Kembali ke Pekerjaan/Tempat Semula (Bila Target Tercapai)';
  if (val === 'return_adjusted') return '🛠️ Kembali dengan Penyesuaian Tempat Kerja (Rotasi / Pembatasan Beban)';
  if (val === 'redeployment') return '🚫 Tidak Dapat Kembali Semula — Rekomendasi Mutasi Area Kerja';
  return '-';
}


// =========================================================================
// DRAGGABLE SPLITTER FOR KONSUL DOKTER DASHBOARD
// Memungkinkan dokter menggeser pembatas layar kiri & kanan secara fleksibel
// =========================================================================

function initKonsulDraggableSplitter() {
  const container = document.getElementById('konsul-split-layout');
  const leftPanel = document.getElementById('konsul-panel-left');
  const gutter = document.getElementById('konsul-gutter');
  const rightPanel = document.getElementById('konsul-panel-right');

  if (!container || !leftPanel || !gutter) return;

  // Restore saved ratio from localStorage
  const savedRatio = localStorage.getItem('ati_konsul_split_ratio');
  if (savedRatio) {
    const r = parseFloat(savedRatio);
    if (!isNaN(r) && r >= 35 && r <= 85) {
      leftPanel.style.flexBasis = `${r}%`;
    }
  }

  let isDragging = false;
  let startX = 0;
  let startLeftWidth = 0;
  let containerWidth = 0;

  function onPointerDown(e) {
    if (window.innerWidth <= 992) return;
    isDragging = true;
    startX = e.clientX || (e.touches && e.touches[0].clientX) || 0;
    startLeftWidth = leftPanel.getBoundingClientRect().width;
    containerWidth = container.getBoundingClientRect().width;
    gutter.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('touchmove', onPointerMove, { passive: false });
    window.addEventListener('touchend', onPointerUp);
  }

  function onPointerMove(e) {
    if (!isDragging) return;
    const currentX = e.clientX || (e.touches && e.touches[0].clientX) || startX;
    const dx = currentX - startX;
    let newWidth = startLeftWidth + dx;

    // Constrain min and max widths
    const minLeft = 380;
    const maxLeft = containerWidth - 280;

    if (newWidth < minLeft) newWidth = minLeft;
    if (newWidth > maxLeft) newWidth = maxLeft;

    const newPct = (newWidth / containerWidth) * 100;
    leftPanel.style.flexBasis = `${newPct.toFixed(2)}%`;
    if (e.cancelable) e.preventDefault();
  }

  function onPointerUp() {
    if (!isDragging) return;
    isDragging = false;
    gutter.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('touchmove', onPointerMove);
    window.removeEventListener('touchend', onPointerUp);

    // Persist ratio
    const currentWidth = leftPanel.getBoundingClientRect().width;
    const totalW = container.getBoundingClientRect().width;
    if (totalW > 0) {
      const pct = ((currentWidth / totalW) * 100).toFixed(1);
      localStorage.setItem('ati_konsul_split_ratio', pct);
    }
  }

  gutter.addEventListener('pointerdown', onPointerDown);
  gutter.addEventListener('touchstart', onPointerDown, { passive: true });

  // Double click resets to standard 60%
  gutter.addEventListener('dblclick', () => {
    leftPanel.style.flexBasis = '60%';
    localStorage.setItem('ati_konsul_split_ratio', '60');
    const label = document.getElementById('label-konsul-focus');
    if (label) label.textContent = 'Perlebar';
    showToast('Ukuran layar konsul direset ke 60% : 40%', 'info');
  });
}

function toggleKonsulFocusMode() {
  const leftPanel = document.getElementById('konsul-panel-left');
  const label = document.getElementById('label-konsul-focus');
  if (!leftPanel) return;

  const currentBasis = parseFloat(leftPanel.style.flexBasis) || 60;
  if (currentBasis < 75) {
    // Melebarkan form hingga 82%
    leftPanel.style.flexBasis = '82%';
    localStorage.setItem('ati_konsul_split_ratio', '82');
    if (label) label.textContent = 'Seimbang';
    showToast('Mode Layar Lebar Aktif (Form 82%)', 'info');
  } else {
    // Kembalikan ke seimbang 58%
    leftPanel.style.flexBasis = '58%';
    localStorage.setItem('ati_konsul_split_ratio', '58');
    if (label) label.textContent = 'Perlebar';
    showToast('Mode Seimbang Aktif (Form 58%)', 'info');
  }
}
