const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const https = require('https');
const whatsappService = require('./services/whatsapp');
const compression = require('compression');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: { origin: '*' }
});
const PORT = process.env.PORT || 3000;

app.use(compression());
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Anti-cache header for all API responses to ensure real-time consistency
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.use(express.static(path.join(__dirname), {
  etag: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const CHATS_FILE = path.join(DATA_DIR, 'chat_sessions.json');
const KONTROL_FILE = path.join(DATA_DIR, 'kontrol_pasien.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Uploads folder for WhatsApp attachments & medical documents
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const multer = require('multer');
const waUploadStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '');
    const cleanBase = path.basename(file.originalname || 'file', ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    cb(null, `wa_${Date.now()}_${cleanBase}${ext}`);
  }
});
const waUpload = multer({
  storage: waUploadStorage,
  limits: { fileSize: 25 * 1024 * 1024 }
});

function loadChatSessions() {
  try {
    if (fs.existsSync(CHATS_FILE)) {
      const content = fs.readFileSync(CHATS_FILE, 'utf8');
      const loaded = JSON.parse(content);
      if (Array.isArray(loaded)) return loaded;
    }
  } catch (err) {
    console.error('[Chat Sessions] Error reading chat_sessions.json:', err.message);
  }
  return [];
}

function saveChatSessions(chats) {
  try {
    fs.writeFileSync(CHATS_FILE, JSON.stringify(chats, null, 2), 'utf8');
  } catch (err) {
    console.error('[Chat Sessions] Error saving chat_sessions.json:', err.message);
  }
}

let chatSessions = loadChatSessions();

function loadKontrolPasien() {
  try {
    if (fs.existsSync(KONTROL_FILE)) {
      const content = fs.readFileSync(KONTROL_FILE, 'utf8');
      const loaded = JSON.parse(content);
      if (Array.isArray(loaded)) return loaded;
    }
  } catch (err) {
    console.error('[Kontrol Pasien] Error reading kontrol_pasien.json:', err.message);
  }
  return [];
}

function saveKontrolPasien(list) {
  try {
    fs.writeFileSync(KONTROL_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    console.error('[Kontrol Pasien] Error saving kontrol_pasien.json:', err.message);
  }
}

// Helper ekstraksi dan pencocokan nama asli pasien WhatsApp
function resolvePatientInfo(phone, rawJid, text, fallbackName) {
  let db = {};
  try { db = readDB(); } catch (e) {}
  const pool = [...(db.employees || []), ...(db.patients || [])];
  const allRecords = db.records || [];

  const cleanDigits = (phone || '').replace(/\D/g, '');
  const suffix8 = cleanDigits.length >= 8 ? cleanDigits.slice(-8) : cleanDigits;

  // 1. Cek kecocokan nomor HP di data master karyawan / pasien
  if (suffix8 && suffix8.length >= 6) {
    const found = pool.find(p => {
      const pDigits = (p.hp || p.noHp || p.telepon || p.no_hp || '').replace(/\D/g, '');
      return pDigits && (pDigits.endsWith(suffix8) || suffix8.endsWith(pDigits));
    });
    if (found && found.nama) {
      return {
        nama: found.nama,
        nikPabrik: found.nikPabrik || found.nik || '',
        dept: found.dept || found.departemen || '-'
      };
    }

    // Cek di riwayat rekam medis
    const recFound = allRecords.find(r => {
      const rDigits = (r.noHp || r.telepon || '').replace(/\D/g, '');
      return rDigits && (rDigits.endsWith(suffix8) || suffix8.endsWith(rDigits));
    });
    if (recFound && recFound.namaPasien) {
      return {
        nama: recFound.namaPasien,
        nikPabrik: recFound.nikPabrik || '',
        dept: recFound.dept || '-'
      };
    }
  }

  // 2. Ekstraksi dari teks jika ada sapaan/nama dalam pesan
  if (text && typeof text === 'string') {
    const mGreeting = text.match(/(?:Halo rekan|Halo sdr\/i|Halo sdr|Halo pak\/bu|Halo)\s+([A-Za-z0-9\s.]+?)(?:\s*\(|,|\.|\n|$)/i);
    if (mGreeting && mGreeting[1] && mGreeting[1].trim().length >= 3 && !mGreeting[1].toLowerCase().includes('petugas')) {
      return {
        nama: mGreeting[1].trim(),
        nikPabrik: '',
        dept: '-'
      };
    }
    const cleanTextUpper = text.trim().toUpperCase();
    if (cleanTextUpper.length >= 3 && cleanTextUpper.length <= 35) {
      const matchEmp = pool.find(p => (p.nama || '').trim().toUpperCase() === cleanTextUpper);
      if (matchEmp) {
        return {
          nama: matchEmp.nama,
          nikPabrik: matchEmp.nikPabrik || matchEmp.nik || '',
          dept: matchEmp.dept || matchEmp.departemen || '-'
        };
      }
    }
  }

  // 3. Gunakan fallback name hanya jika bukan 'Petugas'
  if (fallbackName && !fallbackName.toLowerCase().startsWith('petugas') && !fallbackName.startsWith('Pasien Baru')) {
    return { nama: fallbackName, nikPabrik: '', dept: '-' };
  }

  const displayPhone = phone ? (phone.startsWith('62') ? '0' + phone.slice(2) : phone) : '';
  return {
    nama: displayPhone ? `Pasien (${displayPhone})` : 'Pasien',
    nikPabrik: '',
    dept: '-'
  };
}

// Hubungkan WhatsApp Service ke Socket.io
whatsappService.setSocketIO(io);

// Callback pesan WA masuk / keluar dari HP fisik
whatsappService.setOnMessageReceived(async (sessionType, msgData) => {
  const { senderPhone, senderName, text, rawJid, participant, mediaUrl, mediaType, fileName, isFromMe, messageId } = msgData;

  let formattedPhone = senderPhone;
  if (senderPhone.startsWith('62')) {
    formattedPhone = '0' + senderPhone.slice(2);
  }

  const cleanDigits = (senderPhone || '').replace(/\D/g, '');
  const suffix8 = cleanDigits.length >= 8 ? cleanDigits.slice(-8) : cleanDigits;

  let session = chatSessions.find(s => {
    if (s.rawJid && (s.rawJid === rawJid || s.rawJid === participant)) return true;
    if (rawJid && s.rawJid && (rawJid.includes(s.patientPhone) || s.rawJid.includes(senderPhone))) return true;
    if (s.patientPhone === senderPhone || s.patientPhone === formattedPhone) return true;
    const sDigits = (s.patientPhone || '').replace(/\D/g, '');
    if (suffix8 && sDigits.endsWith(suffix8)) return true;
    return false;
  });

  const resolved = resolvePatientInfo(formattedPhone || senderPhone, rawJid, text, (!isFromMe && senderName) ? senderName : '');

  if (!session) {
    session = {
      id: 'CHAT-' + Date.now(),
      patientId: resolved.nikPabrik || ('PAS-' + Date.now().toString().slice(-4)),
      patientName: resolved.nama,
      patientPhone: formattedPhone || senderPhone,
      nikPabrik: resolved.nikPabrik || '',
      dept: resolved.dept || '',
      rawJid: rawJid,
      sessionType: sessionType,
      updatedAt: Date.now(),
      unreadCount: isFromMe ? 0 : 1,
      messages: []
    };
    chatSessions.unshift(session);
  } else {
    if (rawJid && (!session.rawJid || session.rawJid.includes('@lid'))) {
      session.rawJid = rawJid;
    }
    // Perbaiki nama jika sebelumnya 'Petugas' atau default
    if (!session.patientName || session.patientName.toLowerCase().startsWith('petugas') || session.patientName.startsWith('Pasien ')) {
      if (resolved.nama && !resolved.nama.toLowerCase().startsWith('petugas')) {
        session.patientName = resolved.nama;
        if (resolved.nikPabrik) session.nikPabrik = resolved.nikPabrik;
        if (resolved.dept) session.dept = resolved.dept;
      }
    }
    if (!isFromMe) {
      session.unreadCount = (session.unreadCount || 0) + 1;
    }
    session.updatedAt = Date.now();
    const sIdx = chatSessions.indexOf(session);
    if (sIdx > 0) {
      chatSessions.splice(sIdx, 1);
      chatSessions.unshift(session);
    }
  }

  if (messageId && session.messages.some(m => m.messageId === messageId)) {
    return;
  }

  const timestamp = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

  const newMsg = {
    messageId: messageId || null,
    sender: isFromMe ? 'staff' : 'patient',
    staffName: isFromMe ? (sessionType === 'apotek' ? 'Apotek (via HP)' : 'Klinik (via HP)') : undefined,
    text: text,
    mediaUrl: mediaUrl || null,
    mediaType: mediaType || null,
    fileName: fileName || null,
    timestamp: timestamp,
    rawTime: Date.now()
  };

  session.messages.push(newMsg);
  saveChatSessions(chatSessions);

  io.emit('wa_new_message', {
    chatId: session.id,
    sessionType: sessionType,
    message: newMsg,
    chatSession: session
  });
});


const DEFAULT_USERS = [
  { id: 'usr-1', username: 'dr.dylan', nama: 'dr. Dylan Fadhilah', role: 'Dokter', password: 'dylan', noWa: '081291868456', created_at: '2026-08-01T00:00:00.000Z' },
  { id: 'usr-2', username: 'dr.medika', nama: 'dr. Medika', role: 'Dokter', password: 'medika', noWa: '081234567890', created_at: '2026-08-01T00:00:00.000Z' },
  { id: 'usr-3', username: 'perawat', nama: 'Ns. Perawat Jaga', role: 'Perawat', password: 'perawat', noWa: '089651512933', created_at: '2026-08-01T00:00:00.000Z' }
];

const DEFAULT_TINDAKAN = [
  { id: 'TND-1', nama: 'Rawat Luka / Ganti Perban', tarif: 35000, kategori: 'Tindakan Medis' },
  { id: 'TND-2', nama: 'Injeksi / Suntik Obat', tarif: 25000, kategori: 'Tindakan Medis' },
  { id: 'TND-3', nama: 'Jahit Luka / Hecting', tarif: 75000, kategori: 'Tindakan Bedah Minor' },
  { id: 'TND-4', nama: 'Nebulisasi / Terapi Uap', tarif: 50000, kategori: 'Terapi Saluran Napas' },
  { id: 'TND-5', nama: 'Cek Gula Darah Sewaktu (GDS)', tarif: 20000, kategori: 'Laboratorium Sederhana' },
  { id: 'TND-6', nama: 'Cek Asam Urat', tarif: 25000, kategori: 'Laboratorium Sederhana' },
  { id: 'TND-7', nama: 'Cek Kolesterol Total', tarif: 30000, kategori: 'Laboratorium Sederhana' },
  { id: 'TND-8', nama: 'EKG / Rekam Jantung', tarif: 100000, kategori: 'Diagnostik' },
  { id: 'TND-9', nama: 'Oksigenasi / Pasang O2', tarif: 30000, kategori: 'Tindakan Medis' },
  { id: 'TND-10', nama: 'Ekstraksi Benda Asing / Korpus Alienum', tarif: 50000, kategori: 'Tindakan Medis' }
];

let _dbCache = null;
let _dbLastMtime = 0;

function initDBOnce(data) {
  let modified = false;
  if (!Array.isArray(data.users) || data.users.length === 0) {
    data.users = [...DEFAULT_USERS];
    modified = true;
  } else {
    data.users.forEach(u => {
      if (!u.noWa) {
        if (u.username === 'dr.dylan') u.noWa = '081291868456';
        else if (u.username === 'dr.medika') u.noWa = '081234567890';
        else if (u.username === 'perawat') u.noWa = '089651512933';
        else u.noWa = '';
        modified = true;
      }
    });
  }
  if (!Array.isArray(data.tindakan) || data.tindakan.length === 0) {
    data.tindakan = [...DEFAULT_TINDAKAN];
    modified = true;
  }
  if (!Array.isArray(data.surat_sakit_luar)) {
    data.surat_sakit_luar = [];
    modified = true;
  }

  // Auto-repair dept, nama & alias fields in surat_sakit_luar
  if (Array.isArray(data.surat_sakit_luar) && Array.isArray(data.employees)) {
    data.surat_sakit_luar.forEach(s => {
      const emp = data.employees.find(e => 
        (e.nikPabrik && s.nikPabrik && String(e.nikPabrik).trim().toLowerCase() === String(s.nikPabrik).trim().toLowerCase()) ||
        (e.nik && s.nik && String(e.nik).trim().toLowerCase() === String(s.nik).trim().toLowerCase()) ||
        (e.nama && s.namaPasien && String(e.nama).trim().toLowerCase() === String(s.namaPasien).trim().toLowerCase())
      );
      if (emp) {
        if (!s.dept || s.dept === '-') {
          s.dept = emp.dept || emp.departemen || '-';
          modified = true;
        }
        if (!s.namaPasien || s.namaPasien === s.nikPabrik) {
          s.namaPasien = emp.nama;
          modified = true;
        }
      }
      if (!s.nama) s.nama = s.namaPasien;
      if (!s.departemen) s.departemen = s.dept;
      if (!s.nik) s.nik = s.nikPabrik;
      if (!s.npk) s.npk = s.nikPabrik;
      if (!s.faskes) s.faskes = s.namaFaskes || s.faskesLuar;
      if (!s.diagnosis) s.diagnosis = s.diagnosa;
      if (!s.tglMulai) s.tglMulai = s.tanggalMulai;
      if (!s.tglSelesai) s.tglSelesai = s.tanggalSelesai;
      if (!s.lamaHari) s.lamaHari = s.durasiHari || 1;
      if (!s.tanggal) s.tanggal = s.tanggalMulai;
    });
  }

  // Auto-enrich master WHO ICD-10 dataset
  const masterIcdFile = path.join(__dirname, 'icd10_master.json');
  if (fs.existsSync(masterIcdFile)) {
    try {
      const masterList = JSON.parse(fs.readFileSync(masterIcdFile, 'utf8'));
      if (Array.isArray(masterList) && masterList.length > 0) {
        if (!Array.isArray(data.icd10) || data.icd10.length < masterList.length) {
          const currentCodes = new Set((data.icd10 || []).map(i => (i.code || i.kode || '').trim().toUpperCase()));
          data.icd10 = data.icd10 || [];
          let addedCount = 0;
          masterList.forEach(m => {
            const code = (m.code || '').trim().toUpperCase();
            if (code && !currentCodes.has(code)) {
              data.icd10.push({ id: `ICD-${data.icd10.length}`, code: m.code, description: m.description });
              currentCodes.add(code);
              addedCount++;
            }
          });
          if (addedCount > 0) modified = true;
        }
      }
    } catch (e) {}
  }

  // Auto-enrich master 1,142 employees dataset
  const masterEmpFile = path.join(__dirname, 'employees_master.json');
  if (fs.existsSync(masterEmpFile)) {
    try {
      const masterEmps = JSON.parse(fs.readFileSync(masterEmpFile, 'utf8'));
      if (Array.isArray(masterEmps) && masterEmps.length > 0) {
        if (!Array.isArray(data.employees) || data.employees.length === 0) {
          data.employees = [...masterEmps];
          data.patients = [...masterEmps];
          modified = true;
        }
      }
    } catch (e) {}
  }

  // Optimize DB: Migrate embedded base64 images in records to physical files in uploads/
  if (Array.isArray(data.records)) {
    data.records.forEach((r, idx) => {
      if (r.linkFoto && typeof r.linkFoto === 'string' && r.linkFoto.startsWith('data:image')) {
        try {
          const matches = r.linkFoto.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
          if (matches) {
            const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
            const buffer = Buffer.from(matches[2], 'base64');
            const fileName = `foto_rm_${r.id || idx}_${Date.now()}.${ext}`;
            fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buffer);
            r.linkFoto = `/uploads/${fileName}`;
            modified = true;
            console.log(`📦 [DB Optimization] Migrated record ${r.id} base64 image to /uploads/${fileName}`);
          }
        } catch (imgErr) {
          console.warn('[DB Optimization] Failed to migrate image:', imgErr.message);
        }
      }
    });
  }

  // Sanitasi otomatis pantauan_records: pastikan obat rutin hanya dari ceklis pemantauan, bukan resep poli akut
  if (Array.isArray(data.pantauan_records) && data.pantauan_records.length > 0) {
    const patientValidMeds = {};
    data.pantauan_records.forEach(r => {
      const k = (r.nikPabrik || r.namaPasien || '').trim().toLowerCase();
      if (!k) return;
      const ob = r.obatBulanan || {};
      const doMeds = ob.daftarObat || [];
      const isFallback = doMeds.some(m => m.aturan === 'Sesuai resep');
      if (doMeds.length > 0 && !isFallback && !patientValidMeds[k]) {
        patientValidMeds[k] = JSON.parse(JSON.stringify(doMeds));
      }
    });

    data.pantauan_records.forEach(r => {
      const k = (r.nikPabrik || r.namaPasien || '').trim().toLowerCase();
      const ob = r.obatBulanan || {};
      const doMeds = ob.daftarObat || [];
      const isFallback = doMeds.some(m => m.aturan === 'Sesuai resep');
      if (isFallback) {
        if (k && patientValidMeds[k]) {
          ob.daftarObat = JSON.parse(JSON.stringify(patientValidMeds[k]));
          ob.isResepPoliFallback = false;
        } else {
          ob.daftarObat = [];
          ob.ambilObat = false;
          ob.isResepPoliFallback = true;
        }
        modified = true;
      }
    });
  }

  return modified;
}

function readDB() {
  try {
    if (!fs.existsSync(DB_FILE)) return {};
    const stat = fs.statSync(DB_FILE);

    // Fast-path: return in-memory cache if valid and file hasn't changed on disk
    if (_dbCache && stat.mtimeMs <= _dbLastMtime) {
      return _dbCache;
    }

    const content = fs.readFileSync(DB_FILE, 'utf8');
    const data = JSON.parse(content);

    // Initial load / startup enrichment
    if (!_dbCache) {
      const wasModified = initDBOnce(data);
      if (wasModified) {
        fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
        const newStat = fs.statSync(DB_FILE);
        _dbLastMtime = newStat.mtimeMs;
      } else {
        _dbLastMtime = stat.mtimeMs;
      }
    } else {
      _dbLastMtime = stat.mtimeMs;
    }

    _dbCache = data;
    return _dbCache;
  } catch (err) {
    console.error('Error reading DB:', err);
    return _dbCache || {};
  }
}

let sseClients = [];

function notifyClients() {
  const payload = `data: update\n\n`;
  sseClients = sseClients.filter(client => {
    try {
      client.res.write(payload);
      if (typeof client.res.flush === 'function') client.res.flush();
      return true;
    } catch (e) {
      return false;
    }
  });
}

function writeDB(data) {
  try {
    _dbCache = data;
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
    const stat = fs.statSync(DB_FILE);
    _dbLastMtime = stat.mtimeMs;
    notifyClients();
  } catch (err) {
    console.error('Error writing DB:', err);
  }
}

function findMedicineInDb(medicines, searchName, searchId) {
  if (!Array.isArray(medicines)) return null;
  const cleanId = String(searchId || '').trim().toLowerCase();
  const cleanName = String(searchName || '').trim().toLowerCase();

  // 1. Match by ID if provided
  if (cleanId) {
    const byId = medicines.find(m => String(m.id || '').trim().toLowerCase() === cleanId);
    if (byId) return byId;
  }

  if (!cleanName) return null;

  // 2. Exact match (case-insensitive & trimmed)
  const exactMatch = medicines.find(m => String(m.nama || '').trim().toLowerCase() === cleanName);
  if (exactMatch) return exactMatch;

  // 3. Normalized match (remove non-alphanumeric differences e.g. extra spaces/dashes)
  const normClean = cleanName.replace(/[^a-z0-9]/g, '');
  if (normClean) {
    const normMatch = medicines.find(m => String(m.nama || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normClean);
    if (normMatch) return normMatch;
  }

  return null;
}

function logStockMutation(db, mutation) {
  if (!Array.isArray(db.stock_mutations)) db.stock_mutations = [];
  const now = new Date();
  const nowIndo = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'numeric', year: 'numeric' });
  const entry = {
    id: mutation.id || `MUT-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    tanggal: mutation.tanggal || nowIndo,
    created_at: mutation.created_at || now.toISOString(),
    type: mutation.type || 'OUT', // 'IN' | 'OUT' | 'ADJUST'
    namaObat: String(mutation.namaObat || mutation.nama || 'Obat').trim(),
    satuan: mutation.satuan || 'tab',
    qty: Math.abs(parseInt(mutation.qty) || 0),
    delta: parseInt(mutation.delta) || 0, // positive or negative
    stokSebelum: parseInt(mutation.stokSebelum) || 0,
    stokSesudah: parseInt(mutation.stokSesudah) || 0,
    refType: mutation.refType || 'RESEP_POLI', // 'SURAT_JALAN' | 'RESEP_POLI' | 'REVISI_RECORD' | 'BATAL_BEROBAT' | 'STOK_OPNAME'
    refId: mutation.refId || '',
    refDoc: mutation.refDoc || '',
    pasien: mutation.pasien || '',
    nik: mutation.nik || '',
    petugas: mutation.petugas || 'Petugas Medis',
    keterangan: mutation.keterangan || ''
  };
  db.stock_mutations.unshift(entry);
  if (db.stock_mutations.length > 5000) {
    db.stock_mutations = db.stock_mutations.slice(0, 5000);
  }
  return entry;
}


app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  res.write(`data: connected\n\n`);
  if (typeof res.flush === 'function') res.flush();
  
  const client = { id: Date.now() + Math.random(), res };
  sseClients.push(client);

  const pingInterval = setInterval(() => {
    try {
      res.write(': ping\n\n');
      if (typeof res.flush === 'function') res.flush();
    } catch (e) {
      clearInterval(pingInterval);
    }
  }, 5000);
  
  req.on('close', () => {
    clearInterval(pingInterval);
    sseClients = sseClients.filter(c => c.id !== client.id);
  });
});

// Markdown to Telegram HTML Converter
function formatTelegramHtml(text) {
  if (!text) return '';
  if (/<[a-z][\s\S]*>/i.test(text)) {
    return text;
  }
  let t = String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  t = t.replace(/\*([^*]+)\*/g, '<b>$1</b>');
  t = t.replace(/_([^_]+)_/g, '<i>$1</i>');
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  return t;
}

// Telegram Helper Function (Async / Promise based with Auto Fallback)
function sendTelegramNotif(message, customToken, customChatId, parseMode = 'HTML') {
  return new Promise((resolve) => {
    const db = readDB();
    const botToken = customToken || db.settings?.telegram_token || "8584899750:AAESDB2sLqsTCMqocFPs15o_tKLUcWrjDmE";
    const chatId = customChatId || db.settings?.telegram_chat_id || "-1003726103172";

    if (!botToken || !chatId) {
      console.warn('[Telegram] Token atau Chat ID belum dikonfigurasi.');
      return resolve({ success: false, error: 'Token atau Chat ID Telegram belum diatur.' });
    }

    let payloadText = message;
    if (parseMode === 'HTML') {
      payloadText = formatTelegramHtml(message);
    }

    const sendReq = (mode) => {
      const bodyObj = {
        chat_id: chatId,
        text: payloadText
      };
      if (mode) bodyObj.parse_mode = mode;

      const postData = JSON.stringify(bodyObj);
      const req = https.request({
        hostname: 'api.telegram.org',
        path: `/bot${botToken}/sendMessage`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let respData = '';
        res.on('data', chunk => respData += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(respData);
            if (parsed.ok) {
              resolve({ success: true, result: parsed.result });
            } else {
              // Jika gagal karena HTML entity parsing error, fallback kirim sebagai plain text tanpa parse_mode
              if (mode === 'HTML' && (parsed.error_code === 400 || String(parsed.description).includes('parse'))) {
                console.warn('[Telegram] HTML parse error, retrying as plain text...', parsed.description);
                payloadText = String(message).replace(/<[^>]*>?/gm, ''); // strip html tags
                return sendReq(null);
              }
              console.warn('[Telegram] Send error:', parsed.description);
              resolve({ success: false, error: parsed.description, error_code: parsed.error_code });
            }
          } catch (e) {
            resolve({ success: false, error: e.message });
          }
        });
      });

      req.on('error', (e) => {
        console.error('[Telegram] Network error:', e.message);
        resolve({ success: false, error: e.message });
      });

      req.write(postData);
      req.end();
    };

    sendReq(parseMode);
  });
}

// WhaCenter WhatsApp Helper Function
function sendWhaCenterNotif(number, message) {
  const db = readDB();
  const deviceId = db.settings?.whacenter_device_id || "83f3428d66d811ef2f2d78e289bae57c";

  if (!number || !message) return Promise.resolve(null);

  let cleanNumber = String(number).replace(/[^0-9]/g, '');
  if (cleanNumber.startsWith('0')) {
    cleanNumber = '62' + cleanNumber.substring(1);
  }

  try {
    const postData = JSON.stringify({
      device_id: deviceId,
      number: cleanNumber,
      message: message
    });

    return new Promise((resolve) => {
      const req = https.request({
        hostname: 'app.whacenter.com',
        path: '/api/send',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          console.log('WhaCenter API Response:', body);
          resolve(body);
        });
      });

      req.on('error', (err) => {
        console.error('WhaCenter HTTP Error:', err);
        resolve(null);
      });

      req.write(postData);
      req.end();
    });
  } catch (e) {
    console.error('WhaCenter Exception:', e);
    return Promise.resolve(null);
  }
}

// ============================================================
// AUTHENTICATION & USER MANAGEMENT ENDPOINTS
// ============================================================

// Helper: Format nomor WhatsApp ke standar 62...
function formatNoWa(p) {
  let s = String(p || '').trim().replace(/[^0-9]/g, '');
  if (!s) return '';
  if (s.startsWith('0')) s = '62' + s.slice(1);
  else if (s.startsWith('8')) s = '62' + s;
  return s;
}

// Universal User Login (Multi-Account)
app.post('/api/auth/login', (req, res) => {
  const { username, password, userId } = req.body;
  if ((!username && !userId) || !password) {
    return res.status(400).json({ success: false, error: 'Username / Akun dan Kata Sandi wajib diisi!' });
  }

  const db = readDB();
  const users = db.users || [];
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password).trim();
  const masterPass = db.settings?.gate_password || "231067";

  // 1. Cari user secara hierarki yang presisi:
  // a. Berdasarkan ID
  let matchedUser = userId ? users.find(u => u.id === userId) : null;
  // b. Berdasarkan Username PERSIS (Case-insensitive)
  if (!matchedUser && cleanUser) {
    matchedUser = users.find(u => u.username && u.username.trim().toLowerCase() === cleanUser);
  }
  // c. Berdasarkan Nama Lengkap PERSIS (Case-insensitive)
  if (!matchedUser && cleanUser) {
    matchedUser = users.find(u => u.nama && u.nama.trim().toLowerCase() === cleanUser);
  }
  // d. Fallback prefix (hanya jika pencarian persis tidak ketemu)
  if (!matchedUser && cleanUser) {
    matchedUser = users.find(u => 
      (u.username && u.username.trim().toLowerCase().startsWith(cleanUser)) ||
      (u.nama && u.nama.trim().toLowerCase().startsWith(cleanUser))
    );
  }

  // 2. Jika menggunakan Master Password / PIN Klinik (231067)
  if (cleanPass === masterPass) {
    if (!matchedUser) {
      matchedUser = {
        id: 'usr-master',
        username: cleanUser || 'master',
        nama: cleanUser ? (cleanUser.startsWith('dr.') ? cleanUser : `dr. ${cleanUser}`) : 'Petugas Medis',
        role: 'Dokter',
        created_at: new Date().toISOString()
      };
    }
    const { password: _, ...safeUser } = matchedUser;
    return res.json({ success: true, status: 'SUCCESS', user: safeUser, message: 'Login berhasil (Master Key)' });
  }

  // 3. Jika user ditemukan
  if (matchedUser) {
    // Toleransi akun migrasi lama yang belum memiliki password tersimpan di db.json
    if (!matchedUser.password || String(matchedUser.password).trim() === '') {
      matchedUser.password = cleanPass;
      writeDB(db);
      notifyClients();
      const { password: _, ...safeUser } = matchedUser;
      return res.json({ success: true, status: 'SUCCESS', user: safeUser, message: 'Login berhasil (Kata sandi baru diaktifkan)' });
    }

    // Cek kesesuaian password normal
    if (String(matchedUser.password).trim() === cleanPass) {
      const { password: _, ...safeUser } = matchedUser;
      return res.json({ success: true, status: 'SUCCESS', user: safeUser, message: 'Login berhasil' });
    }

    return res.status(401).json({ success: false, error: 'Kata sandi salah! Masukkan password akun atau master key (231067).' });
  }

  return res.status(401).json({ success: false, error: 'Akun petugas tidak ditemukan!' });
});

// User Registration (Buat Akun Petugas Baru)
app.post('/api/auth/register', async (req, res) => {
  const { nama, username, role, password, noWa, hp } = req.body;
  if (!nama || !username || !password) {
    return res.status(400).json({ success: false, error: 'Nama, Username, dan Password wajib diisi!' });
  }

  const db = readDB();
  if (!db.users) db.users = [];

  // Bersihkan spasi dan karakter khusus di username
  const cleanUser = String(username).trim().toLowerCase().replace(/\s+/g, '_');
  const exists = db.users.some(u => u.username && u.username.toLowerCase() === cleanUser);
  if (exists) {
    return res.status(400).json({ success: false, error: 'Username sudah digunakan, silakan pilih username lain.' });
  }

  const cleanPhone = formatNoWa(noWa || hp);

  const newUser = {
    id: 'usr-' + Date.now(),
    nama: String(nama).trim(),
    username: cleanUser,
    role: role || 'Perawat',
    noWa: cleanPhone,
    password: String(password).trim(),
    created_at: new Date().toISOString()
  };

  db.users.push(newUser);
  writeDB(db);
  notifyClients();

  // Otomatis kirim pesan sambutan WhatsApp ke nomor petugas jika bot terhubung
  if (cleanPhone) {
    const session = whatsappService.sessions?.klinik;
    const isConnected = session && session.sock && session.status === 'CONNECTED';
    if (isConnected) {
      const welcomeMsg = `🏥 *KLINIK PRATAMA PT ATI*\n\nHalo Rekan Medis *${newUser.nama}* (${newUser.role}),\n\nAkun petugas Anda telah berhasil didaftarkan di Sistem Rekam Medis PT ATI:\n👤 *Username:* ${newUser.username}\n💼 *Profesi:* ${newUser.role}\n📱 *No. WA:* ${cleanPhone}\n\nNomor ini terdaftar untuk menerima laporan oper shift jaga dan notifikasi pasien klinik.\n\n_Selamat bertugas!_`;
      whatsappService.sendWhatsAppMessage('klinik', cleanPhone, welcomeMsg).catch(e => console.warn('Welcome WA err:', e));
    }
  }

  const { password: _, ...safeUser } = newUser;
  return res.status(201).json({ success: true, user: safeUser, message: 'Akun petugas berhasil dibuat!' });
});

// Change Password & Profile for Logged-In User
app.post('/api/auth/change-password', (req, res) => {
  const { username, currentPassword, newPassword, userId, nama, role, noWa, hp } = req.body;
  if (!username && !userId) {
    return res.status(400).json({ success: false, error: 'Identitas user wajib disertakan!' });
  }

  const db = readDB();
  if (!db.users) db.users = [];
  const cleanUser = String(username || '').trim().toLowerCase();
  const masterPass = db.settings?.gate_password || "231067";

  let userIdx = db.users.findIndex(u => 
    (userId && u.id === userId) ||
    (u.username && u.username.toLowerCase() === cleanUser) ||
    (u.nama && u.nama.toLowerCase() === cleanUser)
  );

  // If user is not yet in db.users, add as new record
  if (userIdx === -1) {
    const newUser = {
      id: userId || ('usr-' + Date.now()),
      nama: nama || username,
      username: cleanUser,
      role: role || 'Dokter',
      noWa: formatNoWa(noWa || hp),
      password: newPassword ? String(newPassword).trim() : '123456',
      created_at: new Date().toISOString()
    };
    db.users.push(newUser);
    writeDB(db);
    notifyClients();
    const { password: _, ...safeUser } = newUser;
    return res.json({ success: true, message: 'Profil petugas berhasil disimpan!', user: safeUser });
  }

  // Jika HANYA update profil (nama / noWa) tanpa ganti password
  if (!newPassword || String(newPassword).trim() === '') {
    if (nama && String(nama).trim() !== '') db.users[userIdx].nama = String(nama).trim();
    if (role && String(role).trim() !== '') db.users[userIdx].role = role;
    if (noWa !== undefined || hp !== undefined) db.users[userIdx].noWa = formatNoWa(noWa || hp);
    db.users[userIdx].updated_at = new Date().toISOString();
    writeDB(db);
    notifyClients();
    const { password: _, ...safeUser } = db.users[userIdx];
    return res.json({ success: true, message: 'Profil & Nomor WhatsApp berhasil diperbarui!', user: safeUser });
  }

  // Jika GANTI password
  if (String(newPassword).trim().length < 4) {
    return res.status(400).json({ success: false, error: 'Kata sandi baru minimal 4 karakter!' });
  }

  const existingUser = db.users[userIdx];
  if (currentPassword) {
    const cleanCurrent = String(currentPassword).trim();
    if (cleanCurrent !== masterPass && String(existingUser.password).trim() !== cleanCurrent) {
      return res.status(400).json({ success: false, error: 'Kata sandi lama salah! Gunakan password lama atau master key (231067).' });
    }
  }

  db.users[userIdx].password = String(newPassword).trim();
  if (nama && String(nama).trim() !== '') db.users[userIdx].nama = String(nama).trim();
  if (role && String(role).trim() !== '') db.users[userIdx].role = role;
  if (noWa !== undefined || hp !== undefined) db.users[userIdx].noWa = formatNoWa(noWa || hp);
  db.users[userIdx].updated_at = new Date().toISOString();
  writeDB(db);
  notifyClients();
  const { password: _, ...safeUser } = db.users[userIdx];
  return res.json({ success: true, message: 'Kata sandi dan profil berhasil diperbarui!', user: safeUser });
});

// Endpoint: Tes Kirim WA Langsung ke Nomor Petugas
app.post('/api/auth/test-wa-petugas', async (req, res) => {
  const { phone, nama, role } = req.body;
  const cleanPhone = formatNoWa(phone);
  if (!cleanPhone) {
    return res.status(400).json({ success: false, error: 'Nomor WhatsApp belum diisi atau tidak valid!' });
  }

  const textMsg = `🏥 *KLINIK PRATAMA PT ATI*\n\nHalo Rekan Medis *${nama || 'Petugas'}* (${role || 'Tenaga Medis'}),\n\nIni adalah pesan konfirmasi bahwa nomor WhatsApp Anda aktif dan terhubung ke Sistem Rekam Medis PT ATI.\n\n📱 *No. Terdaftar:* ${cleanPhone}\n⏰ *Waktu Verifikasi:* ${new Date().toLocaleString('id-ID')}\n\nNomor ini siap menerima Laporan Oper Shift Jaga dan notifikasi klinik.\n\n_Salam Sehat, Tim Medis & IT PT ATI_`;

  const session = whatsappService.sessions?.klinik;
  const isConnected = session && session.sock && session.status === 'CONNECTED';
  if (isConnected) {
    try {
      const waRes = await whatsappService.sendWhatsAppMessage('klinik', cleanPhone, textMsg);
      if (waRes && (waRes.success || waRes.realSent)) {
        return res.json({ success: true, method: 'bot', message: `✅ Pesan konfirmasi WhatsApp berhasil terkirim ke HP ${cleanPhone}!` });
      }
    } catch (e) {
      console.warn('Bot WA send error:', e);
    }
  }

  const encoded = encodeURIComponent(textMsg);
  const directLink = `https://wa.me/${cleanPhone}?text=${encoded}`;
  return res.json({
    success: true,
    method: 'direct',
    waMeLink: directLink,
    message: `Nomor terverifikasi: ${cleanPhone}. Silakan klik tombol untuk membuka obrolan langsung via WhatsApp.`
  });
});

// Legacy Gate Login (Pass: 231067)
app.post('/api/auth/gate', (req, res) => {
  const { password } = req.body;
  const db = readDB();
  const correctPass = db.settings?.gate_password || "231067";
  if (password === correctPass) {
    return res.json({ status: 'SUCCESS', success: true, message: 'Akses Diterima' });
  } else {
    return res.status(401).json({ status: 'WRONG', success: false, error: 'Password Kode Akses Salah!' });
  }
});

// Get Users List (For Direktur & Dropdowns)
app.get('/api/users', (req, res) => {
  const db = readDB();
  const users = (db.users || []).map(({ password, ...u }) => u);
  res.json(users);
});

// Create User (Admin)
app.post('/api/users', (req, res) => {
  const { nama, username, role, password, noWa, hp } = req.body;
  if (!nama || !username) {
    return res.status(400).json({ error: 'Nama dan Username wajib diisi' });
  }
  const db = readDB();
  if (!db.users) db.users = [];
  const cleanUser = String(username).trim().toLowerCase();
  if (db.users.some(u => u.username && u.username.toLowerCase() === cleanUser)) {
    return res.status(400).json({ error: 'Username sudah digunakan' });
  }
  const newUser = {
    id: 'usr-' + Date.now(),
    nama: String(nama).trim(),
    username: cleanUser,
    role: role || 'Perawat',
    noWa: formatNoWa(noWa || hp),
    password: password ? String(password).trim() : '123456',
    created_at: new Date().toISOString()
  };
  db.users.push(newUser);
  writeDB(db);
  notifyClients();
  const { password: _, ...safeUser } = newUser;
  res.status(201).json({ success: true, user: safeUser });
});

// Update User
app.put('/api/users/:id', (req, res) => {
  const db = readDB();
  if (!db.users) return res.status(404).json({ error: 'User tidak ditemukan' });
  const idx = db.users.findIndex(u => u.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'User tidak ditemukan' });

  const { nama, username, role, password, noWa, hp } = req.body;
  if (nama) db.users[idx].nama = String(nama).trim();
  if (username) db.users[idx].username = String(username).trim().toLowerCase();
  if (role) db.users[idx].role = role;
  if (noWa !== undefined || hp !== undefined) db.users[idx].noWa = formatNoWa(noWa || hp);
  if (password && String(password).trim() !== '') {
    db.users[idx].password = String(password).trim();
  }
  writeDB(db);
  notifyClients();
  const { password: _, ...safeUser } = db.users[idx];
  res.json({ success: true, user: safeUser });
});

// Delete User
app.delete('/api/users/:id', (req, res) => {
  const db = readDB();
  if (!db.users) return res.status(404).json({ error: 'User tidak ditemukan' });
  db.users = db.users.filter(u => u.id !== req.params.id);
  writeDB(db);
  notifyClients();
  res.json({ success: true });
});

// Gudang Obat (Pass: nafila123)
app.post('/api/auth/gudang', (req, res) => {
  const { password } = req.body;
  const db = readDB();
  const correctPass = db.settings?.gudang_password || "nafila123";
  if (password === correctPass) {
    return res.json({ status: 'SUCCESS', success: true, message: 'Akses Gudang Diberikan' });
  } else {
    return res.status(401).json({ status: 'WRONG', success: false, error: 'Sandi Gudang Salah!' });
  }
});

// Direktur (Pass: direktur)
app.post('/api/auth/direktur', (req, res) => {
  const { password } = req.body;
  const db = readDB();
  const correctPass = db.settings?.direktur_password || "direktur";
  if (password === correctPass) {
    return res.json({ status: 'SUCCESS', success: true, message: 'Akses Direktur Diberikan' });
  } else {
    return res.status(401).json({ status: 'WRONG', success: false, error: 'Password Direktur Salah!' });
  }
});

// ============================================================
// TINDAKAN MEDIS & TARIF ENDPOINTS
// ============================================================

app.get('/api/tindakan', (req, res) => {
  const db = readDB();
  res.json(db.tindakan || []);
});

app.post('/api/tindakan', (req, res) => {
  const { nama, tarif, kategori } = req.body;
  if (!nama) {
    return res.status(400).json({ error: 'Nama tindakan wajib diisi' });
  }
  const db = readDB();
  if (!db.tindakan) db.tindakan = [];
  const newTindakan = {
    id: 'TND-' + Date.now(),
    nama: String(nama).trim(),
    tarif: parseSafeInt(tarif, 0),
    kategori: kategori ? String(kategori).trim() : 'Tindakan Medis',
    created_at: new Date().toISOString()
  };
  db.tindakan.unshift(newTindakan);
  writeDB(db);
  res.status(201).json({ success: true, tindakan: newTindakan });
});

app.put('/api/tindakan/:id', (req, res) => {
  const db = readDB();
  if (!db.tindakan) return res.status(404).json({ error: 'Tindakan tidak ditemukan' });
  const idx = db.tindakan.findIndex(t => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Tindakan tidak ditemukan' });

  const { nama, tarif, kategori } = req.body;
  if (nama) db.tindakan[idx].nama = String(nama).trim();
  if (tarif !== undefined) db.tindakan[idx].tarif = parseSafeInt(tarif, 0);
  if (kategori) db.tindakan[idx].kategori = String(kategori).trim();
  
  writeDB(db);
  res.json({ success: true, tindakan: db.tindakan[idx] });
});

app.delete('/api/tindakan/:id', (req, res) => {
  const db = readDB();
  if (!db.tindakan) return res.status(404).json({ error: 'Tindakan tidak ditemukan' });
  db.tindakan = db.tindakan.filter(t => t.id !== req.params.id);
  writeDB(db);
  res.json({ success: true });
});

// ============================================================
// GOOGLE SHEETS SYNC ENDPOINT
// ============================================================

// Helper: Parse integer number safely (handles '40.000', 'Rp 40.000', '0', 0, undefined, etc.)
function parseSafeInt(val, fallback = 0) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : Math.round(val);
  const str = String(val).trim();
  // Remove currency, text, dots/commas as thousands separators
  const cleaned = str.replace(/[^0-9-]/g, '');
  if (!cleaned) return fallback;
  const num = parseInt(cleaned, 10);
  return isNaN(num) ? fallback : num;
}

// Helper: Parse a single CSV line properly handling quotes
function parseCSVLine(text) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (inQuotes && text[i+1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return result;
}

// Helper: Kirim POST JSON ke Google Apps Script dengan penanganan otomatis Redirect HTTP 302/307
function postToGAS(targetUrl, payload) {
  return new Promise((resolve) => {
    try {
      const postData = JSON.stringify(payload);
      const urlObj = new URL(targetUrl);
      
      const options = {
        hostname: urlObj.hostname,
        path: urlObj.pathname + urlObj.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RekamMedisATI/1.0'
        }
      };

      const req = https.request(options, (res) => {
        // Jika GAS me-redirect (302/307), ikuti lokasi redirect dengan GET
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          https.get(res.headers.location, (redirectRes) => {
            let body = '';
            redirectRes.on('data', chunk => body += chunk);
            redirectRes.on('end', () => {
              try {
                const parsed = JSON.parse(body);
                resolve({ success: true, data: parsed });
              } catch(e) {
                resolve({ success: true, raw: body });
              }
            });
          }).on('error', (err) => {
            resolve({ success: true, warning: err.message });
          });
          return;
        }

        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve({ success: true, data: parsed });
          } catch(e) {
            resolve({ success: true, raw: data });
          }
        });
      });

      req.on('error', (err) => {
        resolve({ success: false, error: err.message });
      });

      req.setTimeout(45000, () => {
        req.destroy();
        resolve({ success: false, error: 'Koneksi ke Google Sheets timeout (45s)' });
      });

      req.write(postData);
      req.end();
    } catch(err) {
      resolve({ success: false, error: err.message });
    }
  });
}

// Helper: Push seluruh data (ICD-10, Obat, Karyawan, Tindakan, Rekam Medis, Surat Jalan, Mutasi Stok, Surat Sakit) satu arah ke Google Sheets (One-Way)
async function pushAllDataToGSheet(db, gsheetUrl) {
  if (!gsheetUrl) return { success: false, error: 'URL Google Apps Script belum diatur di tab Pengaturan' };

  // 1. Master Diagnosis (ICD-10)
  const icd10 = (db.icd10 || []).map(i => ({
    code: String(i.code || '').trim(),
    description: String(i.description || '').trim()
  })).filter(x => x.code || x.description);

  // 2. Master Obat / Farmasi
  const medicines = (db.medicines || []).map(m => ({
    id: String(m.id || '').trim(),
    kode: String(m.kode || m.id || '').trim(),
    nama: String(m.nama || '').trim(),
    stok: parseSafeInt(m.stok, 0),
    satuan: String(m.satuan || 'strip').trim(),
    harga: parseSafeInt(m.harga, 0),
    kategori: String(m.kategori || 'Obat').trim()
  })).filter(x => x.nama);

  // 3. Master Karyawan
  const employees = (db.employees || []).map(e => ({
    nikPabrik: String(e.nikPabrik || e.nik || '').trim(),
    nama: String(e.nama || '').trim(),
    dept: String(e.dept || e.departemen || '').trim(),
    gender: String(e.gender || '').trim(),
    golDarah: String(e.golDarah || '-').trim(),
    tglLahir: String(e.tglLahir || e.tgl_lahir || '').trim(),
    birthPlace: String(e.birthPlace || '').trim(),
    hp: String(e.hp || e.no_hp || '').trim(),
    saldoObat: e.saldoObat !== undefined ? e.saldoObat : '',
    sectionName: String(e.sectionName || '').trim()
  })).filter(x => x.nikPabrik || x.nama);

  // 4. Master Tindakan
  const tindakan = (db.tindakan || []).map(t => ({
    id: String(t.id || '').trim(),
    nama: String(t.nama || '').trim(),
    tarif: parseSafeInt(t.tarif, 0),
    kategori: String(t.kategori || 'Tindakan Medis').trim()
  })).filter(x => x.nama);

  // 5. Kunjungan / Rekam Medis (diinput perawat/dokter saat kunjungan pasien)
  const records = (db.records || []).map(r => {
    let namaTindakan = '';
    if (Array.isArray(r.tindakan)) {
      namaTindakan = r.tindakan.map(t => typeof t === 'object' ? (t.nama || '') : t).filter(Boolean).join(', ');
    } else if (r.tindakan) {
      namaTindakan = String(r.tindakan);
    }
    return {
      id: String(r.id || '').trim(),
      tanggal: String(r.tanggal || '').trim(),
      jam: String(r.jam || '').trim(),
      nikPabrik: String(r.nikPabrik || '').trim(),
      namaPasien: String(r.namaPasien || '').trim(),
      dept: String(r.dept || '').trim(),
      noHp: String(r.noHp || '').trim(),
      keluhan: String(r.keluhan || '').trim(),
      objektif: String(r.objektif || '').trim(),
      asesmen: String(r.asesmen || '').trim(),
      tindakan: namaTindakan,
      plan: String(r.plan || '').trim(),
      biayaObat: parseSafeInt(r.biayaObat, 0),
      biayaTindakan: parseSafeInt(r.biayaTindakan, 0),
      totalBiaya: parseSafeInt(r.totalBiaya, 0),
      pemeriksa: String(r.pemeriksa || '').trim(),
      statusKontrol: r.isPantauan ? 'Pantauan/Kontrol' : (r.izinSakit ? 'Izin Sakit' : 'Selesai'),
      catatanKontrol: String(r.catatanKontrol || '').trim(),
      linkFoto: String(r.linkFoto || '').trim()
    };
  });

  // 6. Surat Jalan (diinput apotik saat mutasi/kirim obat)
  const suratJalan = [];
  (db.surat_jalan || []).forEach(sj => {
    const items = Array.isArray(sj.items) && sj.items.length > 0 ? sj.items : [null];
    items.forEach(it => {
      suratJalan.push({
        noSurat: String(sj.noSurat || sj.id || '').trim(),
        tanggal: String(sj.tanggal || '').trim(),
        sender: String(sj.sender || '').trim(),
        receiver: String(sj.receiver || '').trim(),
        namaObat: it ? String(it.name || it.nama || '').trim() : '-',
        qty: it ? parseSafeInt(it.qty, 0) : 0,
        satuan: it ? String(it.satuan || '').trim() : '-',
        stokAwal: it ? parseSafeInt(it.initial, 0) : 0,
        stokAkhir: it ? parseSafeInt(it.final, 0) : 0,
        createdAt: String(sj.created_at || '').trim()
      });
    });
  });

  // 7. Mutasi Stok Obat (semua riwayat obat keluar & masuk dari apotik & klinik)
  const stockMutations = (db.stock_mutations || []).map(m => ({
    id: String(m.id || '').trim(),
    tanggal: String(m.tanggal || '').trim(),
    createdAt: String(m.created_at || '').trim(),
    type: String(m.type || '').trim(),
    namaObat: String(m.namaObat || '').trim(),
    qty: parseSafeInt(m.qty, 0),
    satuan: String(m.satuan || '').trim(),
    stokSebelum: m.stokSebelum !== undefined ? parseSafeInt(m.stokSebelum, 0) : '',
    stokSesudah: m.stokSesudah !== undefined ? parseSafeInt(m.stokSesudah, 0) : '',
    refDoc: String(m.refDoc || m.refType || '').trim(),
    pasien: String(m.pasien || (m.nik ? (m.pasien + ' (' + m.nik + ')') : '')).trim(),
    petugas: String(m.petugas || '').trim(),
    keterangan: String(m.keterangan || '').trim()
  }));

  // 8. Surat Sakit Luar
  const suratSakitLuar = (db.surat_sakit_luar || []).map(s => ({
    id: String(s.id || '').trim(),
    tanggal: String(s.tanggal || s.tanggalMulai || s.tglMulai || s.created_at || '').trim(),
    nikPabrik: String(s.nikPabrik || s.nik || s.npk || '').trim(),
    nama: String(s.namaPasien || s.nama || '').trim(),
    dept: String(s.dept || s.departemen || '').trim(),
    faskes: String(s.namaFaskes || s.faskesLuar || s.fasyankes || s.faskes || '').trim(),
    dokter: String(s.namaDokterLuar || s.dokter || '').trim(),
    diagnosis: String(s.diagnosa || s.diagnosis || '').trim(),
    lamaHari: parseSafeInt(s.durasiHari || s.lamaHari, 1),
    tglMulai: String(s.tanggalMulai || s.tglMulai || '').trim(),
    tglSelesai: String(s.tanggalSelesai || s.tglSelesai || '').trim(),
    keterangan: String(s.catatan || s.keterangan || '').trim(),
    linkFoto: String(s.linkFoto || s.fotoBukti || '').trim()
  }));

  const payload = {
    action: 'seedMaster',
    icd10,
    medicines,
    employees,
    tindakan,
    records,
    suratJalan,
    stockMutations,
    suratSakitLuar
  };

  const res = await postToGAS(gsheetUrl, payload);
  if (res.success) {
    return {
      success: true,
      message: `Semua data master (${icd10.length} Diagnosis, ${medicines.length} Obat, ${employees.length} Karyawan, ${tindakan.length} Tindakan), ` +
               `${suratJalan.length} Baris Surat Jalan, ${stockMutations.length} Mutasi Stok, ` +
               `${records.length} Kunjungan Pasien & ${suratSakitLuar.length} Surat Sakit berhasil diekspor satu arah ke Google Sheets!`
    };
  } else {
    return {
      success: false,
      error: res.error || 'Gagal mengirim data ke Google Sheets'
    };
  }
}

// Endpoint Sinkronisasi Manual: HANYA SATU ARAH (VPS Database -> Google Sheets)
// Menjamin TIDAK PERNAH menimpa atau mengosongkan data di VPS!
async function performGSheetSync(db, gsheetUrl) {
  return await pushAllDataToGSheet(db, gsheetUrl);
}

app.post('/api/gsheet/sync', async (req, res) => {
  const db = readDB();
  const gsheetUrl = req.body?.gsheetUrl || db.settings?.gsheet_url;
  
  if (!gsheetUrl) {
    return res.status(400).json({ error: 'URL Google Apps Script tidak ada. Konfigurasi di tab Pengaturan.' });
  }

  try {
    const result = await pushAllDataToGSheet(db, gsheetUrl);
    if (result.success) {
      if (!db.settings) db.settings = {};
      db.settings.last_sync = new Date().toISOString();
      writeDB(db);
      res.json({ 
        success: true, 
        message: result.message,
        lastSync: db.settings.last_sync
      });
    } else {
      res.status(500).json({ error: result.error });
    }
  } catch (err) {
    console.error('GSheet sync error:', err);
    res.status(500).json({ error: 'Gagal sinkronisasi: ' + err.message });
  }
});

// Backup Otomatis 1x 24 Jam ke Google Sheets (Satu Arah: Database VPS -> Google Sheets)
async function performDailyGSheetBackup() {
  try {
    const db = readDB();
    const gsheetUrl = db.settings?.gsheet_url;
    if (!gsheetUrl) return;

    console.log('⏰ [Backup 24 Jam - 03:00 WIB] Menjalankan backup otomatis ke Google Sheets...');
    const result = await pushAllDataToGSheet(db, gsheetUrl);
    if (result.success) {
      if (!db.settings) db.settings = {};
      db.settings.last_sync = new Date().toISOString();
      writeDB(db);
      console.log('✅ [Backup 24 Jam - 03:00 WIB] Berhasil:', result.message);
    } else {
      console.warn('⚠️ [Backup 24 Jam - 03:00 WIB] Gagal:', result.error);
    }
  } catch (err) {
    console.error('⚠️ [Backup 24 Jam - 03:00 WIB] Exception:', err.message);
  }
}

// Penjadwalan Otomatis: Tepat jam 03:00 Subuh WIB (Asia/Jakarta UTC+7) setiap 24 jam sekali
function scheduleDaily3AMBackup() {
  function getMsUntilNext3AM() {
    const now = new Date();
    // Konversi waktu sekarang ke WIB (UTC+7)
    const utcTime = now.getTime() + (now.getTimezoneOffset() * 60000);
    const jakartaTime = new Date(utcTime + (7 * 3600000));
    
    const target = new Date(jakartaTime);
    target.setHours(3, 0, 0, 0); // 03:00:00.000 Subuh WIB
    
    // Jika sudah lewat jam 03:00 hari ini di Jakarta, jadwalkan besok subuh jam 03:00
    if (jakartaTime.getTime() >= target.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    
    return target.getTime() - jakartaTime.getTime();
  }

  const delayMs = getMsUntilNext3AM();
  const hoursUntil = (delayMs / (1000 * 60 * 60)).toFixed(2);
  console.log(`⏰ [Auto-Backup GSheet] Terjadwal pada pukul 03:00 Subuh WIB (dalam ${hoursUntil} jam lagi)`);

  setTimeout(async () => {
    try {
      await performDailyGSheetBackup();
    } catch (e) {
      console.error('Error saat auto-backup 03:00 Subuh:', e);
    }
    // Jadwalkan untuk hari berikutnya
    scheduleDaily3AMBackup();
  }, delayMs);
}

scheduleDaily3AMBackup();

// Upload foto/dokumen rekam medis ke Google Drive via Apps Script atau penyimpanan disk lokal
app.post('/api/upload-foto', async (req, res) => {
  const db = readDB();
  const gsheetUrl = db.settings?.gsheet_url;
  const { fileData, fileName, mimeType } = req.body;

  if (!fileData) {
    return res.status(400).json({ error: 'Data file tidak valid' });
  }

  // Helper untuk menyimpan base64 ke folder uploads/ lokal agar db.json tidak membengkak
  const saveToLocalUploads = () => {
    try {
      const matches = String(fileData).match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
      const ext = matches ? (matches[1] === 'jpeg' ? 'jpg' : matches[1]) : (path.extname(fileName || '') || '.jpg').replace('.', '');
      const rawData = matches ? matches[2] : fileData;
      const buffer = Buffer.from(rawData, 'base64');
      const safeName = `foto_rm_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buffer);
      return `/uploads/${safeName}`;
    } catch (e) {
      console.error('Error saving uploaded file locally:', e);
      return fileData;
    }
  };

  // Jika ada Google Apps Script URL, coba kirim ke Google Drive terlebih dahulu
  if (gsheetUrl) {
    try {
      const payload = JSON.stringify({
        action: 'uploadFile',
        fileData,
        fileName: fileName || `Foto_RM_${Date.now()}.jpg`,
        mimeType: mimeType || 'image/jpeg'
      });

      const urlObj = new URL(gsheetUrl);
      const pushReq = https.request({
        hostname: urlObj.hostname,
        path: urlObj.pathname + urlObj.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      }, (response) => {
        let data = '';
        response.on('data', chunk => data += chunk);
        response.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (parsed.fileUrl) {
              return res.json({ success: true, fileUrl: parsed.fileUrl });
            }
          } catch(e) {}
          // Fallback lokal disk
          res.json({ success: true, fileUrl: saveToLocalUploads() });
        });
      });

      pushReq.on('error', (e) => {
        res.json({ success: true, fileUrl: saveToLocalUploads() });
      });

      pushReq.write(payload);
      pushReq.end();
      return;
    } catch(err) {
      console.error('Upload foto error:', err);
    }
  }

  // Fallback lokal jika GSheet tidak diatur
  res.json({ success: true, fileUrl: saveToLocalUploads() });
});

// Push all master data & records to Google Sheets (One-Click On-Demand)
app.post('/api/gsheet/push-all-master', async (req, res) => {
  const db = readDB();
  const gsheetUrl = db.settings?.gsheet_url;
  
  if (!gsheetUrl) {
    return res.status(400).json({ error: 'URL Google Apps Script belum diatur di tab G-SHEET SYNC' });
  }

  const result = await pushAllDataToGSheet(db, gsheetUrl);
  if (result.success) {
    if (!db.settings) db.settings = {};
    db.settings.last_sync = new Date().toISOString();
    writeDB(db);
    return res.json({ success: true, message: result.message });
  } else {
    return res.status(500).json({ error: result.error });
  }
});

// Push records/resep data to Google Sheets
app.post('/api/gsheet/push-records', async (req, res) => {
  const db = readDB();
  const gsheetUrl = db.settings?.gsheet_url;
  
  if (!gsheetUrl) {
    return res.status(400).json({ error: 'URL Google Apps Script belum diatur di tab G-SHEET SYNC' });
  }
  
  const records = db.records || [];
  const postData = JSON.stringify({
    action: 'pushRecords',
    records: records
  });
  
  try {
    const urlObj = new URL(gsheetUrl);
    const pushReq = https.request({
      hostname: urlObj.hostname,
      path: urlObj.pathname + urlObj.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (response) => {
      let data = '';
      response.on('data', chunk => data += chunk);
      response.on('end', () => {
        res.json({ success: true, message: `Data rekam medis (${records.length} kunjungan) terkirim ke Google Sheets` });
      });
    });
    
    pushReq.on('error', (e) => {
      res.status(500).json({ error: 'Gagal push ke GSheet: ' + e.message });
    });
    
    pushReq.write(postData);
    pushReq.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get GSheet settings
app.get('/api/gsheet/settings', (req, res) => {
  const db = readDB();
  res.json({
    gsheetUrl: db.settings?.gsheet_url || '',
    lastSync: db.settings?.last_sync || null
  });
});

// ============================================================
// MASTER DATA: ICD-10
// ============================================================

app.get('/api/icd10', (req, res) => {
  const db = readDB();
  res.json(db.icd10 || []);
});

// ============================================================
// MASTER DATA: MEDICINES / STOK OBAT
// ============================================================

// Helper: Auto-sync Medicines to Google Sheets
function autoPushMedicinesToGSheet(db) {
  // Dinonaktifkan sesuai permintaan: sinkronisasi ke GSheet kini murni 1-arah On-Click & Backup 24 Jam
  return;
}

// Helper: Auto-backfill Expire Date dari Riwayat Surat Jalan ke Master Obat
function backfillMedicineExpDatesFromSuratJalan(db) {
  if (!db || !Array.isArray(db.medicines) || !Array.isArray(db.surat_jalan)) return false;
  let hasChanges = false;
  const sortedSJ = [...db.surat_jalan].sort((a, b) => {
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    return timeB - timeA;
  });

  const latestExpById = new Map();
  const latestExpByName = new Map();

  for (const sj of sortedSJ) {
    if (Array.isArray(sj.items)) {
      for (const it of sj.items) {
        const exp = String(it.expDate || it.expiredDate || it.tglKadaluarsa || '').trim();
        if (exp && exp !== '-') {
          const itId = String(it.id || '').trim().toLowerCase();
          const itName = String(it.name || it.nama || '').trim().toLowerCase();
          if (itId && !latestExpById.has(itId)) latestExpById.set(itId, exp);
          if (itName && !latestExpByName.has(itName)) latestExpByName.set(itName, exp);
        }
      }
    }
  }

  for (const m of db.medicines) {
    const curExp = String(m.expDate || '').trim();
    if (!curExp || curExp === '-') {
      const mId = String(m.id || '').trim().toLowerCase();
      const mName = String(m.nama || '').trim().toLowerCase();
      const foundExp = latestExpById.get(mId) || latestExpByName.get(mName);
      if (foundExp) {
        m.expDate = foundExp;
        hasChanges = true;
      }
    }
  }

  return hasChanges;
}

app.get('/api/medicines', (req, res) => {
  const db = readDB();
  const changed = backfillMedicineExpDatesFromSuratJalan(db);
  if (changed) writeDB(db);
  let medicines = db.medicines || [];
  medicines.sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  res.json(medicines);
});

app.post('/api/medicines', (req, res) => {
  const db = readDB();
  const newMed = req.body;
  if (!newMed.id) newMed.id = 'MED-' + Date.now();
  newMed.stok = parseSafeInt(newMed.stok, 0);
  const rawJual = newMed.hargaJual !== undefined ? newMed.hargaJual : newMed.harga;
  newMed.harga = parseSafeInt(rawJual, 0);
  newMed.hargaJual = newMed.harga;
  newMed.hargaModal = parseSafeInt(newMed.hargaModal, 0);
  newMed.expDate = newMed.expDate ? String(newMed.expDate).trim() : '-';
  if (!db.medicines) db.medicines = [];
  db.medicines.unshift(newMed);
  db.medicines.sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  writeDB(db);
  autoPushMedicinesToGSheet(db);
  notifyClients();
  res.status(201).json(newMed);
});

app.put('/api/medicines/:id', (req, res) => {
  const db = readDB();
  if (!db.medicines) return res.status(404).json({ error: 'Obat tidak ditemukan' });
  const targetId = String(req.params.id).trim().toLowerCase();
  let idx = db.medicines.findIndex(m => String(m.id || '').trim().toLowerCase() === targetId);
  if (idx === -1 && req.body.nama) {
    const targetName = String(req.body.nama).trim().toLowerCase();
    idx = db.medicines.findIndex(m => String(m.nama || '').trim().toLowerCase() === targetName);
  }

  if (idx !== -1) {
    const oldMed = { ...db.medicines[idx] };
    const { nama, stok, harga, hargaJual, hargaModal, satuan, kategori, expDate, petugas, alasan, sendTelegram } = req.body;

    const newNama = nama !== undefined ? String(nama).trim() : oldMed.nama;
    const newStok = stok !== undefined ? parseSafeInt(stok, oldMed.stok) : oldMed.stok;
    const rawHargaJual = hargaJual !== undefined ? hargaJual : harga;
    const newHarga = rawHargaJual !== undefined ? parseSafeInt(rawHargaJual, oldMed.harga) : oldMed.harga;
    const newHargaModal = hargaModal !== undefined ? parseSafeInt(hargaModal, oldMed.hargaModal || 0) : parseSafeInt(oldMed.hargaModal, 0);
    const newSatuan = satuan !== undefined ? String(satuan).trim() : oldMed.satuan;
    const newKategori = kategori !== undefined ? String(kategori).trim() : oldMed.kategori;
    const newExpDate = expDate !== undefined ? (String(expDate).trim() || '-') : (oldMed.expDate || '-');
    const namaPetugas = petugas || 'Petugas Gudang / Apoteker';
    const alasanEdit = alasan || 'Pembaruan data obat';

    const diff = newStok - (parseInt(oldMed.stok) || 0);
    if (diff !== 0) {
      logStockMutation(db, {
        type: 'ADJUST',
        namaObat: newNama,
        satuan: newSatuan,
        qty: Math.abs(diff),
        delta: diff,
        stokSebelum: parseInt(oldMed.stok) || 0,
        stokSesudah: newStok,
        refType: 'STOK_OPNAME',
        refDoc: 'Penyesuaian Manual / Opname',
        petugas: namaPetugas,
        keterangan: alasanEdit
      });
    }

    db.medicines[idx] = {
      ...oldMed,
      id: oldMed.id || req.params.id,
      nama: newNama,
      stok: newStok,
      harga: newHarga,
      hargaJual: newHarga,
      hargaModal: newHargaModal,
      satuan: newSatuan,
      kategori: newKategori,
      expDate: newExpDate
    };
    writeDB(db);
    autoPushMedicinesToGSheet(db);
    notifyClients();

    // Kirim Audit Log ke Telegram Bot hanya jika diminta secara eksplisit
    if (sendTelegram === true) {
      try {
        const nowWIB = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
        const telegramText = 
`🔔 *[AUDIT LOG - PERUBAHAN DATA OBAT]* 🔔
━━━━━━━━━━━━━━━━━━━━
📦 *Nama Obat:* ${newNama}
👤 *Petugas:* ${namaPetugas}
📝 *Alasan:* ${alasanEdit}
━━━━━━━━━━━━━━━━━━━━
📊 *Rincian Perubahan:*
• Sisa Stok: *${oldMed.stok}* ➔ *${newStok}* ${newSatuan}
• Harga Modal: *Rp ${(parseInt(oldMed.hargaModal)||0).toLocaleString('id-ID')}* ➔ *Rp ${(parseInt(newHargaModal)||0).toLocaleString('id-ID')}*
• Harga Jual: *Rp ${(parseInt(oldMed.harga)||0).toLocaleString('id-ID')}* ➔ *Rp ${(parseInt(newHarga)||0).toLocaleString('id-ID')}*
• Satuan: *${oldMed.satuan || '-'}* ➔ *${newSatuan}*
• Kategori: *${oldMed.kategori || '-'}* ➔ *${newKategori}*

⏱ _Waktu: ${nowWIB} WIB_
🏥 _Sistem Rekam Medis PT ATI_`;

        sendTelegramNotif(telegramText);
      } catch (errTele) {
        console.error('Non-blocking telegram notif error:', errTele.message);
      }
    }

    return res.json({ success: true, medicine: db.medicines[idx] });
  }
  res.status(404).json({ error: 'Obat tidak ditemukan' });
});

app.delete('/api/medicines/:id', (req, res) => {
  const db = readDB();
  if (!db.medicines) return res.status(404).json({ error: 'Obat tidak ditemukan' });
  const targetId = String(req.params.id).trim().toLowerCase();
  db.medicines = db.medicines.filter(m => String(m.id || '').trim().toLowerCase() !== targetId);
  writeDB(db);
  autoPushMedicinesToGSheet(db);
  res.json({ success: true, message: 'Obat dihapus' });
});

// Bulk Import Master Obat (Excel/CSV)
app.post('/api/medicines/bulk-import', (req, res) => {
  const db = readDB();
  if (!Array.isArray(db.medicines)) db.medicines = [];

  const { medicines, mode } = req.body; // mode: 'update' (tambah stok) | 'overwrite' (timpa) | 'skip'
  if (!Array.isArray(medicines) || medicines.length === 0) {
    return res.status(400).json({ success: false, error: 'Daftar obat tidak boleh kosong.' });
  }

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const item of medicines) {
    const nama = String(item.nama || item.namaObat || '').trim();
    if (!nama) continue;

    const stok = parseInt(item.stok) || 0;
    const satuan = String(item.satuan || 'tab').trim();
    const harga = parseFloat(item.harga) || 0;
    const kategori = String(item.kategori || 'Obat').trim();
    const kode = item.kode !== undefined ? String(item.kode).trim() : undefined;
    const expDate = item.expDate !== undefined ? String(item.expDate).trim() : undefined;
    const hargaModal = (item.hargaModal !== undefined && item.hargaModal !== '') ? (parseFloat(item.hargaModal) || 0) : undefined;

    const existingIndex = db.medicines.findIndex(m => m.nama.toLowerCase() === nama.toLowerCase());

    if (existingIndex !== -1) {
      if (mode === 'overwrite') {
        db.medicines[existingIndex] = {
          ...db.medicines[existingIndex],
          stok,
          satuan,
          harga,
          kategori,
          ...(kode !== undefined && kode !== '-' ? { kode } : {}),
          ...(expDate !== undefined && expDate !== '-' ? { expDate } : {}),
          ...(hargaModal !== undefined ? { hargaModal } : {})
        };
        updated++;
      } else if (mode === 'update') {
        db.medicines[existingIndex].stok = (parseInt(db.medicines[existingIndex].stok) || 0) + stok;
        if (satuan) db.medicines[existingIndex].satuan = satuan;
        if (harga > 0) db.medicines[existingIndex].harga = harga;
        if (kategori) db.medicines[existingIndex].kategori = kategori;
        if (kode && kode !== '-') db.medicines[existingIndex].kode = kode;
        if (expDate && expDate !== '-') db.medicines[existingIndex].expDate = expDate;
        if (hargaModal !== undefined && hargaModal >= 0) db.medicines[existingIndex].hargaModal = hargaModal;
        updated++;
      } else {
        skipped++;
      }
    } else {
      db.medicines.push({
        id: 'MED-' + (Date.now() + Math.floor(Math.random() * 1000)),
        nama,
        stok,
        satuan,
        harga,
        kategori,
        ...(kode && kode !== '-' ? { kode } : {}),
        ...(expDate && expDate !== '-' ? { expDate } : {}),
        ...(hargaModal !== undefined ? { hargaModal } : {})
      });
      added++;
    }
  }

  writeDB(db);
  autoPushMedicinesToGSheet(db);
  res.json({
    success: true,
    message: `Import obat selesai: ${added} baru, ${updated} diperbarui, ${skipped} dilewati.`,
    summary: { added, updated, skipped },
    totalMedicines: db.medicines.length,
    medicines: db.medicines
  });
});

// Reset Master Obat (PIN: 231067)
app.post('/api/medicines/reset', (req, res) => {
  const { pin } = req.body;
  const MASTER_PIN = '231067';
  if (pin !== MASTER_PIN) {
    return res.status(401).json({ success: false, error: 'Kunci Master PIN Salah!' });
  }

  const db = readDB();
  db.medicines = [];
  writeDB(db);
  res.json({ success: true, message: 'Seluruh master obat berhasil dikosongkan!' });
});

app.post('/api/medicines/transfer', (req, res) => {
  const db = readDB();
  if (!db.medicines) db.medicines = [];

  const { sender, receiver, items } = req.body;
  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Daftar obat kosong atau tidak valid' });
  }

  // 1. Idempotency Guard: Cegah double click / spam-klik dalam rentang 2 menit
  const nowMs = Date.now();
  const recentDuplicateSJ = (db.surat_jalan || []).find(sj => {
    const sjTime = sj.created_at ? new Date(sj.created_at).getTime() : 0;
    if (!sjTime || Math.abs(nowMs - sjTime) > 2 * 60 * 1000) return false;

    const sameSender = String(sj.sender || '').trim().toLowerCase() === String(sender || '').trim().toLowerCase();
    const sameReceiver = String(sj.receiver || '').trim().toLowerCase() === String(receiver || '').trim().toLowerCase();
    if (!sameSender || !sameReceiver) return false;

    if (!Array.isArray(sj.items) || sj.items.length !== items.length) return false;

    const allItemsMatch = items.every(it => {
      const itName = String(it.name || it.nama || '').trim().toLowerCase();
      const itQty = parseSafeInt(it.qty, 0);
      return sj.items.some(sji => 
        String(sji.name || sji.nama || '').trim().toLowerCase() === itName && 
        parseSafeInt(sji.qty, 0) === itQty
      );
    });

    return allItemsMatch;
  });

  if (recentDuplicateSJ) {
    console.log(`⚡ [IDEMPOTENCY] Mencegah pengiriman obat ganda dari ${sender} ke ${receiver} dalam 2 menit.`);
    return res.status(200).json({
      success: true,
      _isDuplicatePrevented: true,
      message: 'Pengiriman obat sudah berhasil tersimpan sebelumnya. Penambahan stok ganda dicegah.',
      suratJalan: recentDuplicateSJ,
      updated: []
    });
  }

  const updatedMedicines = [];
  const auditLogs = [];
  const noSurat = `SJ-${Date.now()}`;
  const nowIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  for (const item of items) {
    const itemName = String(item.name || item.nama || '').trim().toLowerCase();
    const itemId = item.id ? String(item.id).trim().toLowerCase() : '';

    const idx = db.medicines.findIndex(m => {
      const mId = String(m.id || '').trim().toLowerCase();
      const mName = String(m.nama || '').trim().toLowerCase();
      return (itemId && mId === itemId) || (itemName && mName === itemName);
    });

    if (idx !== -1) {
      const oldMed = { ...db.medicines[idx] };
      const qtySent = parseSafeInt(item.qty, 0);
      const prevStok = parseSafeInt(oldMed.stok, 0);
      const newStok = prevStok + qtySent;

      const incomingExp = String(item.expDate || item.expiredDate || item.tglKadaluarsa || '').trim();
      const updatedExpDate = (incomingExp && incomingExp !== '-') ? incomingExp : (oldMed.expDate || '-');

      db.medicines[idx] = {
        ...oldMed,
        stok: newStok,
        expDate: updatedExpDate
      };

      logStockMutation(db, {
        tanggal: nowIndo,
        created_at: new Date().toISOString(),
        type: 'IN',
        namaObat: oldMed.nama,
        satuan: oldMed.satuan || item.satuan || 'tab',
        qty: qtySent,
        delta: +qtySent,
        stokSebelum: prevStok,
        stokSesudah: newStok,
        refType: 'SURAT_JALAN',
        refId: noSurat,
        refDoc: noSurat,
        petugas: `${sender || 'Apotek Nafila'} ➔ ${receiver || 'Perawat PT ATI'}`,
        keterangan: `Surat Jalan Pengiriman Obat No: ${noSurat} (${sender || 'Apotek Nafila'})`
      });

      updatedMedicines.push(db.medicines[idx]);
      auditLogs.push(`• ${oldMed.nama}: *${oldMed.stok || 0}* ➔ *${newStok}* (+${qtySent} ${oldMed.satuan || 'strip'})`);
    } else {
      const qtySent = parseSafeInt(item.qty, 0);
      auditLogs.push(`• ${item.name || item.nama || 'Obat'}: (+${qtySent} ${item.satuan || 'strip'})`);
    }
  }

  // Save Surat Jalan to database ALWAYS
  const newSuratJalan = {
    id: 'SJ-' + Date.now(),
    noSurat: noSurat,
    tanggal: nowIndo,
    created_at: new Date().toISOString(),
    sender: sender || 'Apotek Nafila',
    receiver: receiver || 'Perawat PT ATI',
    items: items.map(item => {
      const itemName = String(item.name || item.nama || '').trim().toLowerCase();
      const itemId = item.id ? String(item.id).trim().toLowerCase() : '';
      const matched = db.medicines.find(m => {
        const mId = String(m.id || '').trim().toLowerCase();
        const mName = String(m.nama || '').trim().toLowerCase();
        return (itemId && mId === itemId) || (itemName && mName === itemName);
      });

      const qty = parseSafeInt(item.qty, 0);
      const initial = item.initial !== undefined ? parseSafeInt(item.initial, 0) : (matched ? (matched.stok - qty) : 0);
      const final = item.final !== undefined ? parseSafeInt(item.final, 0) : (matched ? matched.stok : qty);

      const hModal = item.hargaModal !== undefined ? parseSafeInt(item.hargaModal, 0) : (matched ? parseSafeInt(matched.hargaModal, 0) : 0);

      return {
        id: item.id || (matched ? matched.id : ('MED-TEMP-' + Date.now())),
        name: item.name || item.nama || (matched ? matched.nama : 'Obat'),
        qty: qty,
        initial: initial,
        final: final,
        satuan: item.satuan || (matched ? matched.satuan : 'strip'),
        expDate: item.expDate || item.expiredDate || item.tglKadaluarsa || '-',
        hargaModal: hModal
      };
    })
  };

  if (!db.surat_jalan) db.surat_jalan = [];
  db.surat_jalan.unshift(newSuratJalan);

  writeDB(db);
  autoPushMedicinesToGSheet(db);
  notifyClients();

  // Kirim Audit Log ke Telegram Bot (non-blocking)
  try {
    const nowWIB = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    const telegramText = 
`🚚 *[SURAT JALAN - PENGIRIMAN OBAT]* 🚚
━━━━━━━━━━━━━━━━━━━━
📄 *No. Surat Jalan:* \`${noSurat}\`
👤 *Pengirim (Apotek):* ${sender || '-'}
👤 *Penerima (PT ATI):* ${receiver || '-'}
━━━━━━━━━━━━━━━━━━━━
📦 *Daftar Obat Terkirim:*
${auditLogs.join('\n')}

⏱ _Waktu: ${nowWIB} WIB_
🏥 _Sistem Rekam Medis PT ATI_`;

    sendTelegramNotif(telegramText);
  } catch (errTele) {
    console.error('Non-blocking telegram notif error:', errTele.message);
  }

  res.json({ success: true, updated: updatedMedicines, suratJalan: newSuratJalan });
});

// Endpoint Riwayat Surat Jalan
app.get('/api/surat-jalan', (req, res) => {
  const db = readDB();
  const list = db.surat_jalan || [];
  res.json(list);
});

// Endpoint Ambil Detail Surat Jalan Spesifik
app.get('/api/surat-jalan/:id', (req, res) => {
  const db = readDB();
  const list = db.surat_jalan || [];
  const targetId = String(req.params.id || '').trim();
  const sj = list.find(s => s.id === targetId || s.noSurat === targetId);
  if (!sj) {
    return res.status(404).json({ success: false, error: 'Surat Jalan tidak ditemukan' });
  }
  res.json(sj);
});

// Endpoint Edit / Koreksi Surat Jalan & Stok Obat
app.put('/api/surat-jalan/:id', (req, res) => {
  const db = readDB();
  if (!db.surat_jalan) return res.status(404).json({ success: false, error: 'Tidak ada data surat jalan' });

  const targetId = String(req.params.id || '').trim();
  const sjIndex = db.surat_jalan.findIndex(s => s.id === targetId || s.noSurat === targetId);
  if (sjIndex === -1) {
    return res.status(404).json({ success: false, error: 'Surat Jalan tidak ditemukan' });
  }

  const targetSJ = db.surat_jalan[sjIndex];
  const noSurat = targetSJ.noSurat || targetSJ.id;
  const nowIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const { sender, receiver, tanggal, items, petugas } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, error: 'Daftar item obat tidak boleh kosong' });
  }

  const oldItems = Array.isArray(targetSJ.items) ? [...targetSJ.items] : [];
  if (!db.medicines) db.medicines = [];

  // Helper pencari index obat di master data obat
  const findMedIndex = (item) => {
    const itemName = String(item.name || item.nama || '').trim().toLowerCase();
    const itemId = item.id ? String(item.id).trim().toLowerCase() : '';
    return db.medicines.findIndex(m => {
      const mId = String(m.id || '').trim().toLowerCase();
      const mName = String(m.nama || '').trim().toLowerCase();
      return (itemId && mId === itemId) || (itemName && mName === itemName);
    });
  };

  // 1. Hitung penyesuaian delta stok setiap obat:
  // medDeltas map: key (id / lowercase name) -> { mIdx, name, satuan, oldQty, newQty }
  const medDeltas = new Map();

  oldItems.forEach(oldIt => {
    const qty = parseSafeInt(oldIt.qty || oldIt.jumlah, 0);
    const mIdx = findMedIndex(oldIt);
    const key = mIdx !== -1 ? String(db.medicines[mIdx].id).toLowerCase() : String(oldIt.name || oldIt.nama || '').trim().toLowerCase();
    const name = mIdx !== -1 ? db.medicines[mIdx].nama : (oldIt.name || oldIt.nama || 'Obat');
    const satuan = mIdx !== -1 ? (db.medicines[mIdx].satuan || 'tab') : (oldIt.satuan || 'tab');

    if (!medDeltas.has(key)) {
      medDeltas.set(key, { mIdx, name, satuan, oldQty: 0, newQty: 0 });
    }
    const entry = medDeltas.get(key);
    entry.oldQty += qty;
  });

  items.forEach(newIt => {
    const qty = parseSafeInt(newIt.qty || newIt.jumlah, 0);
    const mIdx = findMedIndex(newIt);
    const key = mIdx !== -1 ? String(db.medicines[mIdx].id).toLowerCase() : String(newIt.name || newIt.nama || '').trim().toLowerCase();
    const name = mIdx !== -1 ? db.medicines[mIdx].nama : (newIt.name || newIt.nama || 'Obat');
    const satuan = mIdx !== -1 ? (db.medicines[mIdx].satuan || 'tab') : (newIt.satuan || 'tab');

    if (!medDeltas.has(key)) {
      medDeltas.set(key, { mIdx, name, satuan, oldQty: 0, newQty: 0 });
    }
    const entry = medDeltas.get(key);
    entry.newQty += qty;
    if (mIdx !== -1 && entry.mIdx === -1) {
      entry.mIdx = mIdx;
      entry.name = db.medicines[mIdx].nama;
      entry.satuan = db.medicines[mIdx].satuan || entry.satuan;
    }
  });

  const auditLogs = [];
  const updatedMedicines = [];

  // Terapkan penyesuaian delta ke master data obat & rekam mutasi stok
  medDeltas.forEach((info, key) => {
    const diff = info.newQty - info.oldQty; // Positif = tambah kirim, Negatif = kurangi kirim
    if (info.mIdx !== -1 && diff !== 0) {
      const oldMed = { ...db.medicines[info.mIdx] };
      const prevStok = parseSafeInt(oldMed.stok, 0);
      const nextStok = Math.max(0, prevStok + diff);
      db.medicines[info.mIdx].stok = nextStok;

      logStockMutation(db, {
        tanggal: nowIndo,
        created_at: new Date().toISOString(),
        type: diff > 0 ? 'IN' : 'OUT',
        namaObat: oldMed.nama,
        satuan: oldMed.satuan || info.satuan || 'tab',
        qty: Math.abs(diff),
        delta: diff,
        stokSebelum: prevStok,
        stokSesudah: nextStok,
        refType: 'EDIT_SURAT_JALAN',
        refId: noSurat,
        refDoc: noSurat,
        petugas: petugas || `${sender || 'Petugas'} (Koreksi SJ)`,
        keterangan: `Revisi Surat Jalan No: ${noSurat} (${diff > 0 ? '+' : ''}${diff} ${oldMed.satuan || 'item'})`
      });

      updatedMedicines.push(db.medicines[info.mIdx]);
      auditLogs.push(`• ${oldMed.nama}: *${prevStok}* ➔ *${nextStok}* (${diff > 0 ? '+' : ''}${diff} ${oldMed.satuan || 'item'})`);
    } else if (diff !== 0) {
      auditLogs.push(`• ${info.name}: (${diff > 0 ? '+' : ''}${diff} ${info.satuan})`);
    }
  });

  // Sinkronkan juga perubahan Exp Date dari revisi Surat Jalan ke master obat
  items.forEach(newIt => {
    const mIdx = findMedIndex(newIt);
    const incomingExp = String(newIt.expDate || newIt.expiredDate || newIt.tglKadaluarsa || '').trim();
    if (mIdx !== -1 && incomingExp && incomingExp !== '-') {
      db.medicines[mIdx].expDate = incomingExp;
    }
  });

  // 2. Format ulang rincian item obat pada surat jalan
  const updatedItems = items.map(it => {
    const mIdx = findMedIndex(it);
    const matched = mIdx !== -1 ? db.medicines[mIdx] : null;
    const qty = parseSafeInt(it.qty || it.jumlah, 0);

    // Cari referensi item lama untuk menjaga kesinambungan stok awal
    const existingOldItem = oldItems.find(oi => {
      const oId = String(oi.id || '').trim().toLowerCase();
      const oName = String(oi.name || oi.nama || '').trim().toLowerCase();
      const itId = String(it.id || '').trim().toLowerCase();
      const itName = String(it.name || it.nama || '').trim().toLowerCase();
      return (itId && oId === itId) || (itName && oName === itName);
    });

    let initial = 0;
    if (existingOldItem && existingOldItem.initial !== undefined) {
      initial = parseSafeInt(existingOldItem.initial, 0);
    } else if (it.initial !== undefined) {
      initial = parseSafeInt(it.initial, 0);
    } else if (matched) {
      initial = Math.max(0, parseSafeInt(matched.stok, 0) - qty);
    }

    const final = initial + qty;

    const hModal = it.hargaModal !== undefined ? parseSafeInt(it.hargaModal, 0) : (matched ? parseSafeInt(matched.hargaModal, 0) : 0);

    return {
      id: it.id || (matched ? matched.id : ('MED-TEMP-' + Date.now())),
      name: it.name || it.nama || (matched ? matched.nama : 'Obat'),
      qty: qty,
      initial: initial,
      final: final,
      satuan: it.satuan || (matched ? matched.satuan : 'tab'),
      expDate: it.expDate || it.expiredDate || it.tglKadaluarsa || '-',
      hargaModal: hModal
    };
  });

  // 3. Simpan perubahan pada Surat Jalan
  targetSJ.sender = sender !== undefined ? sender : targetSJ.sender;
  targetSJ.receiver = receiver !== undefined ? receiver : targetSJ.receiver;
  targetSJ.tanggal = tanggal || targetSJ.tanggal || nowIndo;
  targetSJ.items = updatedItems;
  targetSJ.updated_at = new Date().toISOString();
  targetSJ.updated_by = petugas || 'Petugas Apotek / Klinik';

  writeDB(db);
  autoPushMedicinesToGSheet(db);
  notifyClients();

  // Kirim Audit Log ke Telegram Bot (non-blocking)
  try {
    const nowWIB = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
    const telegramText = 
`✏️ <b>[SURAT JALAN DIREVISI / DI-EDIT]</b> ✏️
━━━━━━━━━━━━━━━━━━━━
📄 <b>No. Surat Jalan:</b> <code>${noSurat}</code>
👤 <b>Pengirim (Apotek):</b> ${targetSJ.sender || '-'}
👤 <b>Penerima (PT ATI):</b> ${targetSJ.receiver || '-'}
👨‍⚕️ <b>Petugas Koreksi:</b> ${petugas || 'Petugas Apotek/Klinik'}
━━━━━━━━━━━━━━━━━━━━
📦 <b>Item Setelah Koreksi:</b>
${updatedItems.map(it => `• ${it.name}: <b>${it.qty} ${it.satuan}</b> (Exp: ${it.expDate})`).join('\n')}
${auditLogs.length > 0 ? `\n📊 <b>Koreksi Stok Medis:</b>\n${auditLogs.join('\n')}` : ''}
⏱ <i>Waktu: ${nowWIB} WIB</i>
🏥 <i>Sistem Rekam Medis PT ATI</i>`;

    sendTelegramNotif(telegramText);
  } catch (errTele) {
    console.error('Non-blocking telegram notif error on edit SJ:', errTele.message);
  }

  res.json({
    success: true,
    message: `Surat Jalan ${noSurat} berhasil diperbarui dan sisa stok telah disesuaikan!`,
    suratJalan: targetSJ,
    updatedMedicines: updatedMedicines
  });
});

app.delete('/api/surat-jalan/:id', (req, res) => {
  const db = readDB();
  if (!db.surat_jalan) return res.json({ success: true, message: 'Tidak ada surat jalan' });

  const targetId = String(req.params.id || '').trim();
  const sjIndex = db.surat_jalan.findIndex(s => s.id === targetId || s.noSurat === targetId);
  if (sjIndex === -1) {
    return res.status(404).json({ success: false, error: 'Surat Jalan tidak ditemukan' });
  }

  const targetSJ = db.surat_jalan[sjIndex];
  const nowIndo = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const noSurat = targetSJ.noSurat || targetSJ.id;
  const deletedBy = req.body?.petugas || req.query?.petugas || 'Petugas Apotek / Gudang';
  const rolledBackItems = [];

  // Rollback medicine stocks added by this Surat Jalan
  if (Array.isArray(targetSJ.items) && db.medicines) {
    targetSJ.items.forEach(item => {
      const itemName = String(item.name || item.nama || '').trim().toLowerCase();
      const itemId = item.id ? String(item.id).trim().toLowerCase() : '';
      const qtySent = parseSafeInt(item.qty || item.jumlah, 0);

      const medIdx = db.medicines.findIndex(m => {
        const mId = String(m.id || '').trim().toLowerCase();
        const mName = String(m.nama || '').trim().toLowerCase();
        return (itemId && mId === itemId) || (itemName && mName === itemName);
      });

      if (medIdx !== -1 && qtySent > 0) {
        const oldMed = { ...db.medicines[medIdx] };
        const prevStok = parseSafeInt(oldMed.stok, 0);
        const nextStok = Math.max(0, prevStok - qtySent);
        db.medicines[medIdx].stok = nextStok;

        logStockMutation(db, {
          tanggal: nowIndo,
          created_at: new Date().toISOString(),
          type: 'OUT',
          namaObat: oldMed.nama,
          satuan: oldMed.satuan || item.satuan || 'tab',
          qty: qtySent,
          delta: -qtySent,
          stokSebelum: prevStok,
          stokSesudah: nextStok,
          refType: 'BATAL_SURAT_JALAN',
          refId: noSurat,
          refDoc: noSurat,
          petugas: deletedBy,
          keterangan: `Pembatalan/Hapus Surat Jalan No: ${noSurat} (-${qtySent} ${oldMed.satuan || 'item'})`
        });

        rolledBackItems.push(`${oldMed.nama} (-${qtySent})`);
      }
    });
  }

  // Remove from database
  db.surat_jalan.splice(sjIndex, 1);
  writeDB(db);
  autoPushMedicinesToGSheet(db);
  notifyClients();

  res.json({ 
    success: true, 
    message: `Surat Jalan ${noSurat} berhasil dibatalkan dan stok dikembalikan!`,
    rolledBack: rolledBackItems 
  });
});

// Endpoint Riwayat & Audit Mutasi Stok Obat (In - Out - Audit Trail)
app.get('/api/stock-mutations', (req, res) => {
  const db = readDB();
  let mutations = db.stock_mutations || [];
  const { startDate, endDate, medicine, type } = req.query;

  if (startDate) {
    const sDate = new Date(`${startDate}T00:00:00`);
    mutations = mutations.filter(m => {
      const d = new Date(m.created_at || m.tanggal);
      return isNaN(d.getTime()) || d >= sDate;
    });
  }
  if (endDate) {
    const eDate = new Date(`${endDate}T23:59:59`);
    mutations = mutations.filter(m => {
      const d = new Date(m.created_at || m.tanggal);
      return isNaN(d.getTime()) || d <= eDate;
    });
  }
  if (medicine) {
    const mClean = String(medicine).toLowerCase().trim();
    mutations = mutations.filter(m => m.namaObat && m.namaObat.toLowerCase().includes(mClean));
  }
  if (type) {
    mutations = mutations.filter(m => m.type === type);
  }

  // Default limit 200 items to prevent massive 600+ KB payloads on regular loads
  const limit = req.query.limit ? (req.query.limit === 'all' ? mutations.length : parseInt(req.query.limit)) : 200;
  res.json(mutations.slice(0, limit));
});

// ============================================================
// MASTER DATA: EMPLOYEES / PATIENTS
// ============================================================

app.get('/api/patients', (req, res) => {
  const db = readDB();
  res.json(db.employees || []);
});

// ============================================================
// MEDICAL CHECK UP (MCU) RECORDS
// ============================================================
app.get('/api/mcu', (req, res) => {
  const db = readDB();
  res.json(db.mcu_records || []);
});

app.get('/api/mcu/:nik', (req, res) => {
  const db = readDB();
  const rawParam = decodeURIComponent(req.params.nik || '').trim().toLowerCase();
  const list = (db.mcu_records || []).filter(m => 
    (m.NIK && String(m.NIK).toLowerCase() === rawParam) ||
    (m.Nama && String(m.Nama).toLowerCase() === rawParam)
  );
  res.json(list);
});

app.post('/api/patients', (req, res) => {
  const db = readDB();
  const newEmp = req.body;
  if (!newEmp.id) newEmp.id = 'EMP-' + Date.now();
  newEmp.created_at = newEmp.created_at || new Date().toISOString();
  if (!db.employees) db.employees = [];
  db.employees.unshift(newEmp);
  writeDB(db);
  res.status(201).json(newEmp);
});

app.put('/api/patients/:id', (req, res) => {
  const db = readDB();
  if (!db.employees) db.employees = [];
  const rawParam = req.params.id ? String(req.params.id) : '';
  const param = decodeURIComponent(rawParam).trim();
  const idx = db.employees.findIndex(e => 
    String(e.id || '').trim() === param || 
    String(e.nikPabrik || '').trim() === param || 
    String(e.nik || '').trim() === param ||
    (e.nama && String(e.nama).trim().toLowerCase() === param.toLowerCase())
  );

  const rawSaldo = req.body.saldoObat;
  const cleanSaldo = rawSaldo !== undefined && rawSaldo !== null
    ? parseInt(String(rawSaldo).replace(/[^\d-]/g, '')) || 0
    : (idx !== -1 ? (parseInt(String(db.employees[idx].saldoObat || db.employees[idx].sisaLimit || '0').replace(/[^\d-]/g, '')) || 0) : 0);

  if (idx !== -1) {
    db.employees[idx] = {
      ...db.employees[idx],
      ...req.body,
      nikPabrik: req.body.nikPabrik !== undefined ? String(req.body.nikPabrik).trim() : db.employees[idx].nikPabrik,
      nik: req.body.nikPabrik !== undefined ? String(req.body.nikPabrik).trim() : (db.employees[idx].nik || db.employees[idx].nikPabrik),
      nama: req.body.nama !== undefined ? String(req.body.nama).trim() : db.employees[idx].nama,
      dept: req.body.dept !== undefined ? String(req.body.dept).trim() : db.employees[idx].dept,
      departemen: req.body.dept !== undefined ? String(req.body.dept).trim() : (db.employees[idx].departemen || db.employees[idx].dept),
      gender: req.body.gender || req.body.jenisKelamin || db.employees[idx].gender,
      golDarah: req.body.golDarah || req.body.golonganDarah || db.employees[idx].golDarah || '-',
      tglLahir: req.body.tglLahir !== undefined ? String(req.body.tglLahir).trim() : db.employees[idx].tglLahir,
      tgl_lahir: req.body.tglLahir !== undefined ? String(req.body.tglLahir).trim() : (db.employees[idx].tgl_lahir || db.employees[idx].tglLahir),
      hp: req.body.hp !== undefined ? String(req.body.hp).trim() : (db.employees[idx].hp || ''),
      no_hp: req.body.hp !== undefined ? String(req.body.hp).trim() : (db.employees[idx].no_hp || db.employees[idx].hp || ''),
      alamat: req.body.alamat !== undefined ? req.body.alamat : (db.employees[idx].alamat || ''),
      alergi: req.body.alergi !== undefined ? req.body.alergi : (db.employees[idx].alergi || ''),
      riwayatAlergi: req.body.alergi !== undefined ? req.body.alergi : (db.employees[idx].riwayatAlergi || ''),
      saldoObat: cleanSaldo,
      sectionName: req.body.sectionName !== undefined ? req.body.sectionName : (db.employees[idx].sectionName || ''),
      birthPlace: req.body.birthPlace !== undefined ? req.body.birthPlace : (db.employees[idx].birthPlace || '')
    };
    writeDB(db);
    return res.json({ success: true, employee: db.employees[idx] });
  } else {
    const newEmp = {
      id: req.body.id || `EMP-${Date.now()}`,
      nikPabrik: String(req.body.nikPabrik || req.body.nik || param).trim(),
      nik: String(req.body.nik || req.body.nikPabrik || param).trim(),
      nama: String(req.body.nama || req.body.namaPasien || '').trim(),
      dept: String(req.body.dept || req.body.departemen || '-').trim(),
      departemen: String(req.body.departemen || req.body.dept || '-').trim(),
      gender: req.body.gender || req.body.jenisKelamin || 'Laki-laki',
      golDarah: req.body.golDarah || req.body.golonganDarah || '-',
      tglLahir: String(req.body.tglLahir || req.body.tgl_lahir || '').trim(),
      tgl_lahir: String(req.body.tgl_lahir || req.body.tglLahir || '').trim(),
      hp: String(req.body.hp || req.body.no_hp || req.body.noHp || '').trim(),
      no_hp: String(req.body.no_hp || req.body.hp || '').trim(),
      alamat: req.body.alamat || '',
      alergi: req.body.alergi || '',
      riwayatAlergi: req.body.alergi || '',
      saldoObat: cleanSaldo,
      sectionName: req.body.sectionName || '',
      birthPlace: req.body.birthPlace || '',
      created_at: new Date().toISOString()
    };
    db.employees.unshift(newEmp);
    writeDB(db);
    return res.json({ success: true, employee: newEmp });
  }
});

app.delete('/api/patients/:id', (req, res) => {
  const db = readDB();
  if (!db.employees) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
  const rawParam = req.params.id ? String(req.params.id) : '';
  const param = decodeURIComponent(rawParam).trim();
  const initialLen = db.employees.length;
  db.employees = db.employees.filter(e => 
    String(e.id || '').trim() !== param && 
    String(e.nikPabrik || '').trim() !== param && 
    String(e.nik || '').trim() !== param &&
    (e.nama ? String(e.nama).trim().toLowerCase() !== param.toLowerCase() : true)
  );
  if (db.employees.length === initialLen) {
    return res.status(404).json({ error: 'Data pasien tidak ditemukan untuk dihapus' });
  }
  writeDB(db);
  res.json({ success: true, deleted: param });
});

app.get('/api/employees', (req, res) => {
  const db = readDB();
  res.json(db.employees || []);
});

app.post('/api/employees', (req, res) => {
  const db = readDB();
  const newEmp = req.body;
  if (!newEmp.id) newEmp.id = 'EMP-' + Date.now();
  if (!db.employees) db.employees = [];
  db.employees.unshift(newEmp);
  writeDB(db);
  res.status(201).json(newEmp);
});

// Bulk Import Employees from Excel / CSV
app.post('/api/employees/bulk-import', (req, res) => {
  const { employees, mode } = req.body; // mode: 'skip' | 'overwrite'
  if (!Array.isArray(employees) || employees.length === 0) {
    return res.status(400).json({ success: false, error: 'Data karyawan tidak ditemukan atau kosong' });
  }

  const db = readDB();
  if (!Array.isArray(db.employees)) db.employees = [];

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  employees.forEach((emp, index) => {
    const rawNik = String(emp.nikPabrik || emp.nik || emp.npk || '').trim();
    const nama = String(emp.nama || emp.namaKaryawan || '').trim();
    if (!rawNik || !nama) {
      skipped++;
      return;
    }

    const cleanNik = rawNik;
    const existingIdx = db.employees.findIndex(e => 
      String(e.nikPabrik || e.nik || '').trim().toLowerCase() === cleanNik.toLowerCase()
    );

    const empRecord = {
      id: existingIdx >= 0 ? db.employees[existingIdx].id : `EMP-${Date.now()}-${index}`,
      no: existingIdx >= 0 ? db.employees[existingIdx].no : String(db.employees.length + 1),
      nikPabrik: cleanNik,
      nik: cleanNik,
      nama: nama,
      dept: String(emp.dept || emp.departemen || 'Umum').trim(),
      departemen: String(emp.dept || emp.departemen || 'Umum').trim(),
      gender: String(emp.gender || emp.jenisKelamin || 'Pria').trim(),
      golDarah: String(emp.golDarah || emp.gol_darah || '-').trim(),
      tglLahir: String(emp.tglLahir || emp.tgl_lahir || '').trim(),
      tgl_lahir: String(emp.tglLahir || emp.tgl_lahir || '').trim(),
      hp: String(emp.hp || emp.noHp || emp.telepon || '').replace(/\D/g, ''),
      no_hp: String(emp.hp || emp.noHp || emp.telepon || '').replace(/\D/g, ''),
      saldoObat: parseInt(String(emp.saldoObat || '10000000').replace(/\./g, '')) || 10000000,
      sectionName: String(emp.sectionName || emp.section || emp.bagian || '').trim(),
      birthPlace: String(emp.birthPlace || emp.tempatLahir || '').trim(),
      alamat: String(emp.alamat || '').trim()
    };

    if (existingIdx >= 0) {
      if (mode === 'overwrite') {
        db.employees[existingIdx] = { ...db.employees[existingIdx], ...empRecord };
        updated++;
      } else {
        skipped++;
      }
    } else {
      db.employees.push(empRecord);
      inserted++;
    }
  });

  writeDB(db);
  res.json({
    success: true,
    total: employees.length,
    inserted,
    updated,
    skipped,
    message: `Berhasil import data karyawan: ${inserted} baru, ${updated} diperbarui, ${skipped} dilewati.`
  });
});

// Reset / Clear Employees (Master PIN Protected)
app.post('/api/employees/reset', (req, res) => {
  const { pin } = req.body;
  const db = readDB();
  const masterPass = db.settings?.gate_password || "231067";
  if (String(pin).trim() !== masterPass) {
    return res.status(401).json({ success: false, error: 'PIN Master Klinik salah!' });
  }

  const prevCount = (db.employees || []).length;
  db.employees = [];
  writeDB(db);
  res.json({ success: true, message: `Seluruh data karyawan (${prevCount} data) berhasil direset.` });
});

// ============================================================
// SURAT SAKIT LUAR (FASKES EKSTERNAL)
// ============================================================

app.get('/api/surat-luar', (req, res) => {
  const db = readDB();
  let list = db.surat_sakit_luar || [];
  const { nik, tglMulai, tglSelesai, dept } = req.query;
  if (nik) {
    const qNik = nik.toLowerCase();
    list = list.filter(s => 
      (s.nikPabrik && s.nikPabrik.toLowerCase().includes(qNik)) || 
      (s.nik && s.nik.toLowerCase().includes(qNik)) || 
      (s.namaPasien && s.namaPasien.toLowerCase().includes(qNik)) ||
      (s.nama && s.nama.toLowerCase().includes(qNik))
    );
  }
  if (dept) {
    const qDept = dept.toLowerCase();
    list = list.filter(s => 
      (s.dept && s.dept.toLowerCase() === qDept) ||
      (s.departemen && s.departemen.toLowerCase() === qDept)
    );
  }
  if (tglMulai) {
    list = list.filter(s => {
      const d = s.tanggalMulai || s.tglMulai || s.created_at;
      return d && d >= tglMulai;
    });
  }
  if (tglSelesai) {
    list = list.filter(s => {
      const d = s.tanggalMulai || s.tglMulai || s.created_at;
      return d && d <= tglSelesai;
    });
  }
  list.sort((a, b) => new Date(b.created_at || b.tanggalMulai || b.tglMulai) - new Date(a.created_at || a.tanggalMulai || a.tglMulai));
  res.json(list);
});

app.post('/api/surat-luar', (req, res) => {
  const db = readDB();
  if (!Array.isArray(db.surat_sakit_luar)) db.surat_sakit_luar = [];

  const nikPabrik = req.body.nikPabrik || req.body.nik || req.body.npk;
  let namaPasien = req.body.namaPasien || req.body.nama;
  let dept = req.body.dept || req.body.departemen;
  const namaFaskes = req.body.namaFaskes || req.body.faskesLuar || req.body.faskes || 'RS/Klinik Luar';
  const namaDokterLuar = req.body.namaDokterLuar || req.body.dokter || '-';
  const tanggalMulai = req.body.tanggalMulai || req.body.tglMulai;
  const tanggalSelesai = req.body.tanggalSelesai || req.body.tglSelesai || tanggalMulai;
  const durasiHari = parseInt(req.body.durasiHari || req.body.lamaHari) || 1;
  const diagnosa = req.body.diagnosa || req.body.diagnosis || '-';
  const linkFoto = req.body.linkFoto || req.body.fotoBukti || (Array.isArray(req.body.fotoList) && req.body.fotoList.length > 0 ? req.body.fotoList[0] : null);
  const fotoList = Array.isArray(req.body.fotoList) ? req.body.fotoList : (linkFoto ? [linkFoto] : []);
  const pemeriksaKlinik = req.body.pemeriksaKlinik || req.body.namaPerawat || req.body.petugas || 'Petugas Medis';
  const catatan = req.body.catatan || req.body.keterangan || '';

  if (!nikPabrik || !tanggalMulai) {
    return res.status(400).json({ success: false, error: 'NIK Karyawan dan Tanggal Mulai Istirahat wajib diisi!' });
  }

  // Auto-resolve nama dan departemen dari database master karyawan jika belum ada / masih '-'
  const emp = (db.employees || []).find(e => 
    String(e.nikPabrik || e.nik || '').trim().toLowerCase() === String(nikPabrik).trim().toLowerCase() ||
    (namaPasien && e.nama && String(e.nama).trim().toLowerCase() === String(namaPasien).trim().toLowerCase())
  );
  if (emp) {
    if (!namaPasien || namaPasien === nikPabrik) namaPasien = emp.nama;
    if (!dept || dept === '-') dept = emp.dept || emp.departemen || '-';
  }
  if (!namaPasien) namaPasien = nikPabrik;
  if (!dept) dept = '-';

  const now = new Date();
  const timeStr = now.toLocaleTimeString('id-ID', { hour12: false, timeZone: 'Asia/Jakarta' }).replace(/\./g, ':');
  const dateStr = now.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta' });
  const isoStr = now.toISOString();
  const tglInputStr = `${dateStr} ${timeStr}`;

  const newSurat = {
    id: 'SSL-' + Date.now(),
    nikPabrik: String(nikPabrik).trim(),
    nik: String(nikPabrik).trim(),
    npk: String(nikPabrik).trim(),
    namaPasien: String(namaPasien).trim(),
    nama: String(namaPasien).trim(),
    dept: String(dept).trim(),
    departemen: String(dept).trim(),
    namaFaskes: String(namaFaskes).trim(),
    faskesLuar: String(namaFaskes).trim(),
    fasyankes: String(namaFaskes).trim(),
    faskes: String(namaFaskes).trim(),
    namaDokterLuar: String(namaDokterLuar).trim(),
    dokter: String(namaDokterLuar).trim(),
    tanggalMulai: tanggalMulai,
    tglMulai: tanggalMulai,
    tanggalSelesai: tanggalSelesai,
    tglSelesai: tanggalSelesai,
    durasiHari: durasiHari,
    lamaHari: durasiHari,
    diagnosa: String(diagnosa).trim(),
    diagnosis: String(diagnosa).trim(),
    linkFoto: linkFoto || '',
    fotoBukti: linkFoto || '',
    fotoList: fotoList,
    pemeriksaKlinik: String(pemeriksaKlinik).trim(),
    petugas: String(pemeriksaKlinik).trim(),
    catatan: String(catatan).trim(),
    keterangan: String(catatan).trim(),
    tanggalInput: tglInputStr,
    tanggal: tanggalMulai,
    created_at: isoStr,
    createdAt: isoStr
  };

  db.surat_sakit_luar.unshift(newSurat);
  writeDB(db);

  // Auto-record ke jadwal kontrol & pemantauan DHSE
  try {
    let kontrolList = loadKontrolPasien();
    const ktrItem = {
      id: 'KTR-' + Date.now(),
      recordId: newSurat.id,
      nikPabrik: newSurat.nikPabrik,
      npkPabrik: newSurat.nikPabrik,
      namaPasien: newSurat.namaPasien,
      dept: newSurat.dept,
      departemen: newSurat.dept,
      noHp: emp ? (emp.hp || emp.noHp || emp.telepon || '') : '',
      noHpPasien: emp ? (emp.hp || emp.noHp || emp.telepon || '') : '',
      tanggalPeriksa: newSurat.tanggalMulai,
      tanggalKontrol: newSurat.tanggalSelesai,
      catatanKontrol: `Evaluasi Akhir Istirahat Sakit (${newSurat.namaFaskes}): ${newSurat.diagnosa} (${newSurat.durasiHari} Hari)`,
      catatan: `Surat Sakit Luar: ${newSurat.namaFaskes}`,
      asesmen: newSurat.diagnosa,
      diagnosa: newSurat.diagnosa,
      isIzinSakit: true,
      isPantauan: false,
      pemeriksa: newSurat.pemeriksaKlinik,
      status: 'MENUNGGU',
      created_at: newSurat.created_at
    };
    kontrolList.unshift(ktrItem);
    saveKontrolPasien(kontrolList);
  } catch (ktrErr) {
    console.error('Error auto-creating kontrol from surat luar:', ktrErr);
  }

  res.status(201).json({ success: true, data: newSurat, message: 'Surat Sakit Luar berhasil disimpan & terhubung ke seluruh sistem pelaporan!' });

  // Kirim Notifikasi Resmi ke Grup Telegram Tim Medis & Manajemen
  setImmediate(async () => {
    try {
      const isTeleActive = db.settings?.telegram_send_patient !== false;
      if (isTeleActive) {
        const nowWIB = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
        const namaPtKlinik = db.settings?.nama_pt || 'PT ATI';
        const tM = formatShiftDateDDMMYYYY(newSurat.tanggalMulai);
        const tS = formatShiftDateDDMMYYYY(newSurat.tanggalSelesai);
        const izinStr = (tM === tS) ? `${tM} (1 Hari)` : `${tM} s/d ${tS} (${newSurat.durasiHari} Hari)`;

        const telegramText = 
`📑 <b>LAPORAN SURAT SAKIT FASKES LUAR (${namaPtKlinik})</b>
━━━━━━━━━━━━━━━━━━━━
🕐 <b>Waktu Terima:</b> ${nowWIB} WIB
👤 <b>Pasien:</b> <b>${newSurat.namaPasien}</b>
🔢 <b>NPK / NIK:</b> <code>${newSurat.nikPabrik}</code>
🏢 <b>Bagian / Dept:</b> ${newSurat.dept}
🏥 <b>Faskes Penerbit:</b> ${newSurat.namaFaskes}
👨‍⚕️ <b>Dokter Luar:</b> ${newSurat.namaDokterLuar}
━━━━━━━━━━━━━━━━━━━━
🔬 <b>DIAGNOSIS:</b>
  ${newSurat.diagnosa}

🛌 <b>PERIODE ISTIRAHAT:</b>
  ${izinStr}

📝 <b>Catatan:</b>
  ${newSurat.catatan || '-'}

👩‍⚕️ <b>Petugas Penerima:</b> ${newSurat.pemeriksaKlinik}`;

        sendTelegramNotif(telegramText);
      }
    } catch (errTele) {
      console.error('Non-blocking telegram notif error (surat luar):', errTele.message);
    }
  });
});

app.delete('/api/surat-luar/:id', (req, res) => {
  const db = readDB();
  if (!Array.isArray(db.surat_sakit_luar)) return res.status(404).json({ error: 'Data kosong' });
  const prevLen = db.surat_sakit_luar.length;
  db.surat_sakit_luar = db.surat_sakit_luar.filter(s => s.id !== req.params.id);
  if (db.surat_sakit_luar.length === prevLen) {
    return res.status(404).json({ error: 'Surat Sakit Luar tidak ditemukan' });
  }
  writeDB(db);
  res.json({ success: true, message: 'Surat Sakit Luar berhasil dihapus' });
});

// ============================================================
// RECORDS / KUNJUNGAN POLI (WITH AUTO STOCK DEDUCT)
// ============================================================

app.get('/api/records', (req, res) => {
  const db = readDB();
  const { nik, nikPabrik } = req.query;
  let records = db.records || [];
  if (nik) records = records.filter(r => r.nik === nik || r.nikPabrik === nik);
  if (nikPabrik) records = records.filter(r => r.nikPabrik === nikPabrik);
  records.sort((a, b) => new Date(b.created_at || b.tanggal) - new Date(a.created_at || a.tanggal));
  res.json(records);
});

// Bulk Import Riwayat Rekam Medis Pasien dari PT Sebelumnya
app.post('/api/records/bulk-import', (req, res) => {
  const db = readDB();
  if (!Array.isArray(db.records)) db.records = [];

  const { records } = req.body;
  if (!Array.isArray(records) || records.length === 0) {
    return res.status(400).json({ success: false, error: 'Daftar riwayat rekam medis tidak boleh kosong.' });
  }

  let added = 0;
  for (const item of records) {
    const namaPasien = String(item.namaPasien || item.nama || '').trim();
    if (!namaPasien) continue;

    const nikPabrik = String(item.nikPabrik || item.npk || item.nik || '-').trim();
    const dept = String(item.dept || item.departemen || '-').trim();
    const tanggal = String(item.tanggal || item.tanggalBerobat || new Date().toLocaleDateString('id-ID')).trim();
    const keluhan = String(item.keluhan || item.keluhanSubjektif || '-').trim();
    const objektif = String(item.objektif || item.pemeriksaanFisik || '-').trim();
    const asesmen = String(item.asesmen || item.diagnosa || '-').trim();
    const plan = String(item.plan || item.terapi || item.resep || '-').trim();
    const pemeriksa = String(item.pemeriksa || item.dokter || 'Dokter/Perawat').trim();

    db.records.unshift({
      id: 'REC-' + (Date.now() + Math.floor(Math.random() * 10000)),
      nikPabrik,
      namaPasien,
      dept,
      noHp: String(item.noHp || item.hp || '').trim(),
      tanggal,
      created_at: item.created_at || new Date().toISOString(),
      keluhan,
      objektif,
      asesmen,
      plan,
      tindakan: [],
      biayaTindakan: 0,
      resep: [],
      biayaObat: 0,
      totalBiaya: 0,
      pemeriksa,
      izinSakit: Boolean(item.izinSakit),
      isPantauan: Boolean(item.isPantauan),
      linkFoto: ''
    });
    added++;
  }

  writeDB(db);
  res.json({
    success: true,
    message: `Berhasil mengimpor ${added} riwayat rekam medis pasien.`,
    totalRecords: db.records.length,
    records: db.records
  });
});

// Reset Riwayat Rekam Medis (PIN: 231067)
app.post('/api/records/reset', (req, res) => {
  const { pin } = req.body;
  const MASTER_PIN = '231067';
  if (pin !== MASTER_PIN) {
    return res.status(401).json({ success: false, error: 'Kunci Master PIN Salah!' });
  }

  const db = readDB();
  db.records = [];
  writeDB(db);
  res.json({ success: true, message: 'Seluruh riwayat rekam medis berhasil dikosongkan!' });
});

app.post('/api/records', async (req, res) => {
  const db = readDB();
  const newRecord = req.body;
  if (!newRecord || !newRecord.namaPasien) {
    return res.status(400).json({ error: 'Nama pasien wajib diisi.' });
  }

  // 1. SMART DEDUPLICATION GUARD (Anti-Double Click / Sinyal Lola)
  // Cek apakah ada kunjungan yang sama persis untuk pasien yang sama dalam 2 menit terakhir (120 detik)
  if (!db.records) db.records = [];
  const nowMs = Date.now();
  const DUPLICATE_WINDOW_MS = 2 * 60 * 1000; // 2 Menit

  const recentDuplicate = db.records.find(r => {
    const rTime = r.created_at ? new Date(r.created_at).getTime() : 0;
    if (rTime <= 0 || Math.abs(nowMs - rTime) > DUPLICATE_WINDOW_MS) return false;

    const rNik = String(r.nikPabrik || '').trim().toLowerCase();
    const newNik = String(newRecord.nikPabrik || '').trim().toLowerCase();
    const rNama = String(r.namaPasien || '').trim().toLowerCase();
    const newNama = String(newRecord.namaPasien || '').trim().toLowerCase();

    const isSamePatient = (newNik && rNik === newNik) || (newNama && rNama === newNama);
    if (!isSamePatient) return false;

    const rKeluhan = String(r.keluhan || '').trim().toLowerCase();
    const newKeluhan = String(newRecord.keluhan || '').trim().toLowerCase();
    const rAsesmen = String(r.asesmen || '').trim().toLowerCase();
    const newAsesmen = String(newRecord.asesmen || '').trim().toLowerCase();

    return (rKeluhan === newKeluhan) || (rAsesmen === newAsesmen);
  });

  if (recentDuplicate) {
    console.log(`⚡ [IDEMPOTENCY] Mencegah input ganda: ${newRecord.namaPasien} (${newRecord.nikPabrik || '-'}) dalam 2 menit.`);
    return res.status(200).json({
      ...recentDuplicate,
      _isDuplicatePrevented: true,
      _message: 'Data kunjungan sudah tercatat sebelumnya. Pemotongan stok ganda dicegah.'
    });
  }

  // Generate ID & Created At
  newRecord.id = 'REC-' + Date.now();
  newRecord.created_at = newRecord.created_at || new Date().toISOString();
  if (!newRecord.jam) {
    const nowWIB = new Date();
    const timeStr = nowWIB.toLocaleTimeString('id-ID', { hour12: false, timeZone: 'Asia/Jakarta' });
    newRecord.jam = timeStr.replace(/\./g, ':');
  } else {
    newRecord.jam = String(newRecord.jam).replace(/[()]/g, '').trim().replace(/\./g, ':');
  }
  
  // 2. Auto-Deduct Stock from resep list & Log Mutation
  const logObatTeks = [];
  if (Array.isArray(newRecord.resep)) {
    if (!db.medicines) db.medicines = [];
    newRecord.resep.forEach(item => {
      const namaObat = item.namaObat || item.obat || '';
      const qty = parseSafeInt(item.qty || item.jumlah, 1);
      if (namaObat) {
        const med = findMedicineInDb(db.medicines, namaObat, item.id);
        if (med) {
          const prevStok = parseSafeInt(med.stok, 0);
          const nextStok = Math.max(0, prevStok - qty);
          med.stok = nextStok;
          logStockMutation(db, {
            tanggal: newRecord.tanggal,
            created_at: newRecord.created_at,
            type: 'OUT',
            namaObat: med.nama,
            satuan: med.satuan || 'tab',
            qty: qty,
            delta: -qty,
            stokSebelum: prevStok,
            stokSesudah: nextStok,
            refType: 'RESEP_POLI',
            refId: newRecord.id,
            refDoc: 'Kunjungan Pasien',
            pasien: newRecord.namaPasien || '',
            nik: newRecord.nikPabrik || '',
            petugas: newRecord.pemeriksa || 'Petugas Medis',
            keterangan: `Resep Kunjungan: ${newRecord.namaPasien || ''} (${newRecord.asesmen || 'Pemeriksaan'})`
          });
          logObatTeks.push(`${med.nama} (${qty}) - Sisa: ${med.stok}`);
        }
      }
    });
  }

  // 3. Potong Saldo Obat Pasien Secara Atomik di Server
  const grandTotalBiaya = Number(newRecord.totalBiaya || 0);
  const empList = db.employees || db.patients || [];
  if (grandTotalBiaya > 0 && Array.isArray(empList)) {
    const pIdx = empList.findIndex(p => 
      (p.nikPabrik && newRecord.nikPabrik && String(p.nikPabrik).toLowerCase() === String(newRecord.nikPabrik).toLowerCase()) ||
      (p.nama && newRecord.namaPasien && p.nama.toLowerCase() === newRecord.namaPasien.toLowerCase())
    );
    if (pIdx !== -1) {
      const oldSaldo = parseInt(empList[pIdx].saldoObat) || 0;
      empList[pIdx].saldoObat = oldSaldo - grandTotalBiaya;
    }
  }

  // 4. Mark as pantauan if flagged (Deduplicate per employee & record to db.pantauan_records)
  if (newRecord.isPantauan) {
    if (!db.pantauan) db.pantauan = [];
    if (!db.pantauan_records) db.pantauan_records = [];

    const existIdx = db.pantauan.findIndex(p => 
      (p.nikPabrik && p.nikPabrik === newRecord.nikPabrik) || 
      (p.namaPasien && p.namaPasien.toLowerCase() === newRecord.namaPasien.toLowerCase())
    );

    const bpMatch = String(newRecord.objektif || '').match(/(?:TD|Tensi|BP)?[\s:]*(\d{2,3})\s*[\/]\s*(\d{2,3})/i);
    const gdsMatch = String(newRecord.objektif || '').match(/(?:GDS|GDP|Gula)[\s:]*(\d{2,3})/i);
    const auMatch = String(newRecord.objektif || '').match(/(?:AU|Asam\s*Urat)[\s:]*([\d\.]+)/i);
    const kolMatch = String(newRecord.objektif || '').match(/(?:Kol|Kolesterol)[\s:]*(\d{2,3})/i);

    const pd = newRecord.pantauanData || {};
    const pdMingguan = pd.mingguan || {};
    const pdObat = pd.obatBulanan || {};
    const pdLab = pd.lab3Bulan || {};

    const curSis = (pdMingguan.tensiSistol != null && pdMingguan.tensiSistol !== '') ? parseInt(pdMingguan.tensiSistol) : (bpMatch ? parseInt(bpMatch[1]) : null);
    const curDia = (pdMingguan.tensiDiastol != null && pdMingguan.tensiDiastol !== '') ? parseInt(pdMingguan.tensiDiastol) : (bpMatch ? parseInt(bpMatch[2]) : null);
    const curGds = (pdMingguan.gulaDarah != null && pdMingguan.gulaDarah !== '') ? parseInt(pdMingguan.gulaDarah) : (gdsMatch ? parseInt(gdsMatch[1]) : null);
    const curAu = (pdMingguan.asamUrat != null && pdMingguan.asamUrat !== '') ? parseFloat(pdMingguan.asamUrat) : (auMatch ? parseFloat(auMatch[1]) : null);
    const curKol = (pdMingguan.kolesterol != null && pdMingguan.kolesterol !== '') ? parseInt(pdMingguan.kolesterol) : (kolMatch ? parseInt(kolMatch[1]) : null);

    let statusTensi = pdMingguan.statusTensi || 'Normal';
    if (!pdMingguan.statusTensi) {
      if (curSis >= 160 || curDia >= 100) statusTensi = 'Hipertensi Tk 2';
      else if (curSis >= 140 || curDia >= 90) statusTensi = 'Hipertensi Tk 1';
      else if (curSis >= 120 || curDia >= 80) statusTensi = 'Pre-Hipertensi';
      else if (curSis && curSis < 90) statusTensi = 'Hipotensi';
    }

    const tipeP = String(newRecord.tipePantauan || 'mingguan').toLowerCase();
    const tglKontrol = newRecord.tanggalKontrol || '';

    // Ambil obat rutin HANYA dari input ceklis pemantauan (pdObat.daftarObat)
    // JANGAN PERNAH mengambil / fallback ke resep poli (newRecord.resep) karena resep poli adalah pengobatan akut!
    const hasCeklisObat = Array.isArray(pdObat.daftarObat) && pdObat.daftarObat.length > 0;
    const isAmbilObat = (pdObat.ambilObat !== undefined) ? Boolean(pdObat.ambilObat) : (tipeP.includes('obat') && hasCeklisObat);

    let finalDaftarObat = [];
    if (hasCeklisObat) {
      finalDaftarObat = pdObat.daftarObat.map(o => ({
        nama: (o.nama || o.namaObat || '').trim(),
        jumlah: Number(o.jumlah || o.qty) || 30,
        aturan: (o.aturan || '1x1').trim(),
        evaluasi: o.evaluasi || 'tetap'
      })).filter(o => o.nama !== '');
    } else {
      // Jika pada kunjungan ini tidak ada ceklis obat rutin baru, pertahankan daftar obat rutin sah sebelumnya
      const prevPantauanRec = (db.pantauan_records || []).find(r => 
        ((r.nikPabrik && r.nikPabrik === newRecord.nikPabrik) || (r.namaPasien && r.namaPasien.toLowerCase() === (newRecord.namaPasien || '').toLowerCase())) &&
        Array.isArray(r.obatBulanan?.daftarObat) && r.obatBulanan.daftarObat.length > 0 &&
        !r.obatBulanan.isResepPoliFallback &&
        !r.obatBulanan.daftarObat.every(m => m.aturan === 'Sesuai resep')
      );
      if (prevPantauanRec) {
        finalDaftarObat = prevPantauanRec.obatBulanan.daftarObat;
      }
    }

    const pntRecord = {
      id: 'PNT-' + Date.now(),
      nikPabrik: newRecord.nikPabrik || '',
      namaPasien: newRecord.namaPasien,
      dept: newRecord.dept || '-',
      noHp: newRecord.noHp || (existIdx !== -1 ? db.pantauan[existIdx].noHp : ''),
      tanggal: newRecord.tanggal || new Date().toLocaleDateString('id-ID'),
      jam: newRecord.jam || new Date().toLocaleTimeString('id-ID'),
      rawTime: Date.now(),
      pemeriksa: newRecord.pemeriksa || 'Dokter Poli',
      keluhan: newRecord.keluhan || '-',
      mingguan: {
        tensiSistol: curSis,
        tensiDiastol: curDia,
        statusTensi,
        nadi: (pdMingguan.nadi != null && pdMingguan.nadi !== '') ? parseInt(pdMingguan.nadi) : null,
        gulaDarah: curGds,
        tipeGula: pdMingguan.tipeGula || 'GDS',
        asamUrat: curAu,
        kolesterol: curKol,
        beratBadan: (pdMingguan.beratBadan != null && pdMingguan.beratBadan !== '') ? parseFloat(pdMingguan.beratBadan) : null,
        tinggiBadan: (pdMingguan.tinggiBadan != null && pdMingguan.tinggiBadan !== '') ? parseFloat(pdMingguan.tinggiBadan) : null,
        bmi: pdMingguan.bmi || null,
        lingkarPerut: (pdMingguan.lingkarPerut != null && pdMingguan.lingkarPerut !== '') ? parseFloat(pdMingguan.lingkarPerut) : null,
        jadwalBerikutnya: pdMingguan.jadwalBerikutnya || (tipeP.includes('mingguan') ? tglKontrol : null)
      },
      obatBulanan: {
        ambilObat: isAmbilObat,
        daftarObat: finalDaftarObat,
        catatanObat: pdObat.catatanObat || '',
        jadwalAmbilBerikutnya: (isAmbilObat && pdObat.jadwalAmbilBerikutnya) ? pdObat.jadwalAmbilBerikutnya : (pdObat.jadwalAmbilBerikutnya || (tipeP.includes('obat') ? tglKontrol : null))
      },
      lab3Bulan: {
        adaCekLab: (pdLab.adaCekLab !== undefined) ? Boolean(pdLab.adaCekLab) : tipeP.includes('lab'),
        tanggalLab: newRecord.tanggal || new Date().toLocaleDateString('id-ID'),
        hba1c: (pdLab.hba1c != null && pdLab.hba1c !== '') ? parseFloat(pdLab.hba1c) : null,
        ureum: (pdLab.ureum != null && pdLab.ureum !== '') ? parseFloat(pdLab.ureum) : null,
        creatinin: (pdLab.creatinin != null && pdLab.creatinin !== '') ? parseFloat(pdLab.creatinin) : null,
        elektrolit: {
          natrium: (pdLab.elektrolit && pdLab.elektrolit.natrium != null && pdLab.elektrolit.natrium !== '') ? parseFloat(pdLab.elektrolit.natrium) : null,
          kalium: (pdLab.elektrolit && pdLab.elektrolit.kalium != null && pdLab.elektrolit.kalium !== '') ? parseFloat(pdLab.elektrolit.kalium) : null,
          klorida: (pdLab.elektrolit && pdLab.elektrolit.klorida != null && pdLab.elektrolit.klorida !== '') ? parseFloat(pdLab.elektrolit.klorida) : null
        },
        customLabs: Array.isArray(pdLab.customLabs) ? pdLab.customLabs : (Array.isArray(pdLab.daftarLab) ? pdLab.daftarLab : []),
        daftarLab: Array.isArray(pdLab.daftarLab) ? pdLab.daftarLab : (Array.isArray(pdLab.customLabs) ? pdLab.customLabs : []),
        catatanLab: pdLab.catatanLab || '',
        jadwalLabBerikutnya: pdLab.jadwalLabBerikutnya || (tipeP.includes('lab') ? tglKontrol : null)
      },
      catatanDokter: pd.catatanDokter || newRecord.catatanKontrol || newRecord.plan || '',
      waSent: false,
      waSentAt: null
    };

    db.pantauan_records.unshift(pntRecord);

    const pantauanItem = {
      id: existIdx !== -1 ? db.pantauan[existIdx].id : ('PP-' + Date.now()),
      nikPabrik: newRecord.nikPabrik,
      namaPasien: newRecord.namaPasien,
      dept: newRecord.dept || '-',
      keluhan: newRecord.keluhan,
      asesmen: newRecord.asesmen,
      status: 'AKTIF',
      tanggal: newRecord.tanggal || new Date().toLocaleDateString('id-ID'),
      noHp: newRecord.noHp || (existIdx !== -1 ? db.pantauan[existIdx].noHp : ''),
      lastCheck: newRecord.tanggal || new Date().toLocaleDateString('id-ID'),
      jadwalMingguan: pntRecord.mingguan.jadwalBerikutnya || (existIdx !== -1 ? db.pantauan[existIdx].jadwalMingguan : null),
      jadwalObatBulanan: pntRecord.obatBulanan.jadwalAmbilBerikutnya || (existIdx !== -1 ? db.pantauan[existIdx].jadwalObatBulanan : null),
      jadwalLab3Bulan: pntRecord.lab3Bulan.jadwalLabBerikutnya || (existIdx !== -1 ? db.pantauan[existIdx].jadwalLab3Bulan : null)
    };
    if (existIdx !== -1) {
      db.pantauan[existIdx] = pantauanItem;
    } else {
      db.pantauan.unshift(pantauanItem);
    }

    if (pd.sendWa && pntRecord.noHp) {
      const destHp = pntRecord.noHp;
      const waMsg = buildPantauanWaMessage(pntRecord);
      whatsappService.sendWhatsAppMessage('klinik', destHp, waMsg)
        .then(waRes => {
          if (waRes && (waRes.success || waRes.realSent)) {
            pntRecord.waSent = true;
            pntRecord.waSentAt = new Date().toLocaleString('id-ID');
            writeDB(db);
          }
        })
        .catch(wErr => console.warn('Pantauan WA send error:', wErr));
    }
  }

  // 4b. Auto-Integrasi Jadwal Kontrol Pasien (Berdasarkan NIK/NPK dari Poli)
  if (newRecord.tanggalKontrol) {
    try {
      let kontrolList = loadKontrolPasien();
      const cleanTgl = String(newRecord.tanggalKontrol).trim();
      if (cleanTgl) {
        let targetHp = newRecord.noHp || '';
        if (!targetHp && Array.isArray(empList)) {
          const emp = empList.find(p => 
            (p.nikPabrik && newRecord.nikPabrik && String(p.nikPabrik).toLowerCase() === String(newRecord.nikPabrik).toLowerCase()) ||
            (p.nama && newRecord.namaPasien && p.nama.toLowerCase() === newRecord.namaPasien.toLowerCase())
          );
          if (emp) targetHp = emp.hp || emp.noHp || emp.telepon || '';
        }

        const rawNotes = newRecord.catatanKontrol || (newRecord.izinSakit ? 'Evaluasi Akhir Istirahat Sakit (Surkes)' : (newRecord.isPantauan ? 'Evaluasi Berkala Pasien Pantauan K3' : 'Kontrol Lanjutan Pengobatan'));
        const rawDiag = newRecord.asesmen || 'Pemeriksaan Umum';
        const rawDept = newRecord.dept || '-';
        const rawNik = newRecord.nikPabrik || '';

        const ktrItem = {
          id: 'KTR-' + Date.now(),
          recordId: newRecord.id,
          nikPabrik: rawNik,
          npkPabrik: rawNik,
          namaPasien: newRecord.namaPasien || '',
          dept: rawDept,
          departemen: rawDept,
          noHp: targetHp,
          noHpPasien: targetHp,
          tanggalPeriksa: newRecord.tanggal || new Date().toLocaleDateString('id-ID'),
          tanggalKontrol: cleanTgl,
          catatanKontrol: rawNotes,
          catatan: rawNotes,
          asesmen: rawDiag,
          diagnosa: rawDiag,
          isIzinSakit: !!newRecord.izinSakit,
          isPantauan: !!newRecord.isPantauan,
          pemeriksa: newRecord.pemeriksa || 'Petugas Medis',
          status: 'MENUNGGU',
          created_at: new Date().toISOString()
        };

        const existIdx = kontrolList.findIndex(k => 
          k.status === 'MENUNGGU' && (
            (k.nikPabrik && newRecord.nikPabrik && k.nikPabrik === newRecord.nikPabrik) ||
            (k.namaPasien && newRecord.namaPasien && k.namaPasien.toLowerCase() === newRecord.namaPasien.toLowerCase())
          )
        );
        if (existIdx !== -1) {
          kontrolList[existIdx] = { ...kontrolList[existIdx], ...ktrItem, id: kontrolList[existIdx].id };
        } else {
          kontrolList.unshift(ktrItem);
        }
        saveKontrolPasien(kontrolList);
      }
    } catch (ktrErr) {
      console.error('Error auto-creating jadwal kontrol:', ktrErr);
    }
  }

  // 5. Simpan Record ke Database
  db.records.unshift(newRecord);
  writeDB(db);

  // 6. RESPON CEPAT KE BROWSER PETUGAS (Agar Layar HP Tidak Menggantung / Loading Lama)
  res.status(201).json(newRecord);

  // 7. PENGIRIMAN NOTIFIKASI TELEGRAM & G-SHEET DI BACKGROUND (ASINKRON)
  setImmediate(() => {
    try {
      const nowWIB = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
      
      let kelaikanList = [];
      if (newRecord.izinSakit) kelaikanList.push('📄 ISTIRAHAT SAKIT (Surkes)');
      if (newRecord.isPantauan) kelaikanList.push('🔴 PASIEN PANTAUAN K3');
      if (kelaikanList.length === 0) kelaikanList.push('🟢 FIT TO WORK');
      const statusKelaikanTeks = kelaikanList.join(' | ');

      const logTindakanTeks = Array.isArray(newRecord.tindakan) && newRecord.tindakan.length > 0
        ? newRecord.tindakan.map(t => `• ${t.nama || 'Tindakan'} (${t.qty || 1}x) [Tarif: Rp ${(t.subtotal || 0).toLocaleString('id-ID')}]`).join('\n')
        : '• -';

      const obatDetailTeks = logObatTeks.length > 0
        ? logObatTeks.map(o => `• ${o}`).join('\n')
        : (Array.isArray(newRecord.resep) && newRecord.resep.length > 0
            ? newRecord.resep.map(r => `• ${r.namaObat || r.obat} (${r.qty || 1})`).join('\n')
            : '• -');

      const totalBiayaTeks = Number(newRecord.totalBiaya || 0).toLocaleString('id-ID');
      const biayaTindakanTeks = Number(newRecord.biayaTindakan || 0).toLocaleString('id-ID');
      const biayaObatTeks = Number(newRecord.biayaObat || 0).toLocaleString('id-ID');

      const namaPtKlinik = db.settings?.nama_pt || 'PT ATI';
      const telegramText = 
`🏥 <b>LAPORAN HASIL PEMERIKSAAN PASIEN (${namaPtKlinik})</b>
━━━━━━━━━━━━━━━━━━━━
🕐 <b>Waktu:</b> ${nowWIB} WIB
👤 <b>Pasien:</b> <b>${newRecord.namaPasien || '-'}</b>
🔢 <b>NPK / NIK:</b> <code>${newRecord.nikPabrik || '-'}</code>
🏢 <b>Bagian / Dept:</b> ${newRecord.dept || namaPtKlinik}
━━━━━━━━━━━━━━━━━━━━
📋 <b>DATA REKAM MEDIS (SOAP):</b>
• <b>[S] Keluhan Utama:</b>
  ${newRecord.keluhan || '-'}

• <b>[O] Pemeriksaan Fisik & Tanda Vital:</b>
  ${newRecord.objektif || '-'}

• <b>[A] Diagnosis (ICD-10):</b>
  ${newRecord.asesmen || '-'}

• <b>[P] Tindakan Medis:</b>
${logTindakanTeks}

• <b>[P] Terapi Obat & Sisa Stok:</b>
${obatDetailTeks}
━━━━━━━━━━━━━━━━━━━━
⚖️ <b>STATUS KELAIKAN:</b>
<b>${statusKelaikanTeks}</b>

💰 <b>RINCIAN BIAYA BEROBAT:</b>
• Biaya Tindakan : Rp ${biayaTindakanTeks}
• Biaya Obat     : Rp ${biayaObatTeks}
• <b>TOTAL TAGIHAN : Rp ${totalBiayaTeks}</b>

👨‍⚕️ <b>Nakes Pemeriksa:</b> <b>${newRecord.pemeriksa || '-'}</b>
━━━━━━━━━━━━━━━━━━━━
🏥 <i>Sistem Rekam Medis & Manajemen Klinik ${namaPtKlinik}</i>`;

      if (db.settings?.telegram_send_patient !== false) {
        sendTelegramNotif(telegramText);
      }
    } catch (err) {
      console.error('Telegram notification error:', err);
    }

    // Auto Push to Google Sheets if configured
    try {
      autoPushMedicinesToGSheet(db);
    } catch (err) {
      console.error('Auto push medicines error:', err);
    }

    const gsheetUrl = db.settings?.gsheet_url;
    if (gsheetUrl) {
      try {
        const payload = JSON.stringify({
          action: 'pushRecords',
          records: [newRecord]
        });
        const urlObj = new URL(gsheetUrl);
        const pushReq = https.request({
          hostname: urlObj.hostname,
          path: urlObj.pathname + urlObj.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload)
          }
        });
        pushReq.on('error', () => {});
        pushReq.write(payload);
        pushReq.end();
      } catch (e) {}
    }
  });
});

// Edit Record & Auto Stock Correction
app.put('/api/records/:id', (req, res) => {
  const db = readDB();
  if (!db.records) return res.status(404).json({ error: 'Data kunjungan tidak ditemukan' });
  
  const idx = db.records.findIndex(r => r.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Data kunjungan tidak ditemukan' });
  }

  const oldRecord = db.records[idx];
  const updatedData = req.body;
  const alasanKoreksi = updatedData.alasanKoreksi || 'Revisi / Koreksi Data Rekam Medis';
  const petugasKoreksi = updatedData.pemeriksa || oldRecord.pemeriksa || 'Petugas Medis';

  // 1. Restore old medicine stock
  if (Array.isArray(oldRecord.resep) && oldRecord.resep.length > 0 && db.medicines) {
    oldRecord.resep.forEach(item => {
      const namaObat = (item.namaObat || item.obat || '').trim();
      const qty = parseInt(item.qty || item.jumlah) || 1;
      if (namaObat) {
        const med = findMedicineInDb(db.medicines, namaObat, item.id);
        if (med) {
          const prevStok = parseInt(med.stok) || 0;
          const nextStok = prevStok + qty;
          med.stok = nextStok;
          logStockMutation(db, {
            tanggal: updatedData.tanggal || oldRecord.tanggal,
            type: 'ADJUST',
            namaObat: med.nama,
            satuan: med.satuan || 'tab',
            qty: qty,
            delta: +qty,
            stokSebelum: prevStok,
            stokSesudah: nextStok,
            refType: 'REVISI_RECORD',
            refId: oldRecord.id,
            refDoc: 'Revisi (Kembalikan Resep Lama)',
            pasien: oldRecord.namaPasien || '',
            nik: oldRecord.nikPabrik || '',
            petugas: petugasKoreksi,
            keterangan: `Revisi Resep Lama: ${oldRecord.namaPasien || ''} (+${qty} ${med.satuan || 'tab'}) - ${alasanKoreksi}`
          });
        }
      }
    });
  } else if (oldRecord.plan && db.medicines) {
    // Fallback if old record had legacy plan text
    let cleaned = String(oldRecord.plan).replace(/Resep:\s*/i, '').replace(/\[Total:\s*Rp\s*[^\]]+\]/gi, '').trim();
    const planItems = cleaned.split(/[;,]/).map(p => p.trim()).filter(Boolean);
    planItems.forEach(p => {
      const match = p.match(/^(.+?)(?:\s+\d+x\d+)?\s+No\.(\d+)/i) || p.match(/^(.+?)(?:\s+(\d+))?$/);
      const name = match ? match[1].replace(/\[.*?\]/g, '').trim() : p.replace(/\[.*?\]/g, '').trim();
      const qty = match && match[2] ? parseInt(match[2]) : 1;
      if (name) {
        const med = findMedicineInDb(db.medicines, name);
        if (med) {
          const prevStok = parseInt(med.stok) || 0;
          const nextStok = prevStok + qty;
          med.stok = nextStok;
          logStockMutation(db, {
            tanggal: updatedData.tanggal || oldRecord.tanggal,
            type: 'ADJUST',
            namaObat: med.nama,
            satuan: med.satuan || 'tab',
            qty: qty,
            delta: +qty,
            stokSebelum: prevStok,
            stokSesudah: nextStok,
            refType: 'REVISI_RECORD',
            refId: oldRecord.id,
            refDoc: 'Revisi (Kembalikan Resep Lama)',
            pasien: oldRecord.namaPasien || '',
            nik: oldRecord.nikPabrik || '',
            petugas: petugasKoreksi,
            keterangan: `Revisi Resep Lama: ${oldRecord.namaPasien || ''} (+${qty})`
          });
        }
      }
    });
  }

  // 2. Deduct new medicine stock
  if (Array.isArray(updatedData.resep) && updatedData.resep.length > 0 && db.medicines) {
    updatedData.resep.forEach(item => {
      const namaObat = (item.namaObat || item.obat || '').trim();
      const qty = parseInt(item.qty || item.jumlah) || 1;
      if (namaObat) {
        const med = findMedicineInDb(db.medicines, namaObat, item.id);
        if (med) {
          const prevStok = parseInt(med.stok) || 0;
          const nextStok = Math.max(0, prevStok - qty);
          med.stok = nextStok;
          logStockMutation(db, {
            tanggal: updatedData.tanggal || oldRecord.tanggal,
            type: 'OUT',
            namaObat: med.nama,
            satuan: med.satuan || 'tab',
            qty: qty,
            delta: -qty,
            stokSebelum: prevStok,
            stokSesudah: nextStok,
            refType: 'REVISI_RECORD',
            refId: oldRecord.id,
            refDoc: 'Revisi (Resep Baru)',
            pasien: updatedData.namaPasien || oldRecord.namaPasien || '',
            nik: updatedData.nikPabrik || oldRecord.nikPabrik || '',
            petugas: petugasKoreksi,
            keterangan: `Revisi Resep Baru: ${updatedData.namaPasien || oldRecord.namaPasien || ''} (-${qty} ${med.satuan || 'tab'})`
          });
        }
      }
    });
  }

  // 3. Update Saldo Obat Pasien Secara Atomik (Termasuk jika Karyawan Diganti)
  const oldTotalBiaya = Number(oldRecord.totalBiaya || 0);
  const newTotalBiaya = Number(updatedData.totalBiaya !== undefined ? updatedData.totalBiaya : oldTotalBiaya);

  if (Array.isArray(db.patients)) {
    const oldNik = String(oldRecord.nikPabrik || '').trim();
    const oldNama = String(oldRecord.namaPasien || '').trim().toLowerCase();
    const newNik = String(updatedData.nikPabrik || oldRecord.nikPabrik || '').trim();
    const newNama = String(updatedData.namaPasien || oldRecord.namaPasien || '').trim().toLowerCase();

    const isSamePatient = (oldNik && newNik && oldNik === newNik) || (oldNama && newNama && oldNama === newNama);

    if (isSamePatient) {
      // Pasien sama: sesuaikan selisih biaya
      const delta = oldTotalBiaya - newTotalBiaya;
      if (delta !== 0) {
        const pIdx = db.patients.findIndex(p => 
          (newNik && (p.nikPabrik === newNik || p.nik === newNik)) ||
          (newNama && p.nama && p.nama.toLowerCase() === newNama)
        );
        if (pIdx !== -1) {
          db.patients[pIdx].saldoObat = (parseInt(db.patients[pIdx].saldoObat) || 0) + delta;
        }
      }
    } else {
      // Pasien BERBEDA (karena koreksi salah pilih karyawan saat berobat):
      // 1) Kembalikan biaya lama ke pasien yang lama
      if (oldTotalBiaya > 0) {
        const oldPIdx = db.patients.findIndex(p => 
          (oldNik && (p.nikPabrik === oldNik || p.nik === oldNik)) ||
          (oldNama && p.nama && p.nama.toLowerCase() === oldNama)
        );
        if (oldPIdx !== -1) {
          db.patients[oldPIdx].saldoObat = (parseInt(db.patients[oldPIdx].saldoObat) || 0) + oldTotalBiaya;
        }
      }
      // 2) Potong biaya baru dari pasien yang baru
      if (newTotalBiaya > 0) {
        const newPIdx = db.patients.findIndex(p => 
          (newNik && (p.nikPabrik === newNik || p.nik === newNik)) ||
          (newNama && p.nama && p.nama.toLowerCase() === newNama)
        );
        if (newPIdx !== -1) {
          db.patients[newPIdx].saldoObat = (parseInt(db.patients[newPIdx].saldoObat) || 0) - newTotalBiaya;
        }
      }
    }
  }

  // 4. Update status Pantauan K3 jika ada perubahan
  if (updatedData.isPantauan !== undefined) {
    if (!db.pantauan) db.pantauan = [];
    const targetNik = updatedData.nikPabrik || oldRecord.nikPabrik;
    const targetNama = updatedData.namaPasien || oldRecord.namaPasien;
    const pIdx = db.pantauan.findIndex(p => 
      (p.nikPabrik && p.nikPabrik === targetNik) ||
      (p.namaPasien && p.namaPasien.toLowerCase() === targetNama.toLowerCase())
    );

    if (updatedData.isPantauan) {
      const item = {
        id: pIdx !== -1 ? db.pantauan[pIdx].id : ('PP-' + Date.now()),
        nikPabrik: targetNik || '',
        namaPasien: targetNama || '',
        dept: updatedData.dept || oldRecord.dept || '-',
        keluhan: updatedData.keluhan || oldRecord.keluhan || '-',
        asesmen: updatedData.asesmen || oldRecord.asesmen || '-',
        status: 'AKTIF',
        tanggal: updatedData.tanggal || oldRecord.tanggal || new Date().toLocaleDateString('id-ID')
      };
      if (pIdx !== -1) {
        db.pantauan[pIdx] = item;
      } else {
        db.pantauan.unshift(item);
      }
    }
  }

  db.records[idx] = { ...oldRecord, ...updatedData };
  writeDB(db);
  autoPushMedicinesToGSheet(db);
  res.json(db.records[idx]);
});

app.delete('/api/records/:id', (req, res) => {
  const db = readDB();
  if (!db.records) return res.status(404).json({ error: 'Data rekam medis tidak ditemukan' });
  
  const recordIndex = db.records.findIndex(r => r.id === req.params.id);
  if (recordIndex === -1) {
    return res.status(404).json({ error: 'Data rekam medis tidak ditemukan' });
  }

  const oldRecord = db.records[recordIndex];
  const deletedBy = req.body?.deletedBy || 'Petugas Medis';
  const reason = req.body?.reason || 'Pasien batal berobat / Koreksi data';

  // 1. Restore medicine stock
  const restoredMeds = [];
  if (Array.isArray(oldRecord.resep) && oldRecord.resep.length > 0 && db.medicines) {
    oldRecord.resep.forEach(item => {
      const namaObat = (item.namaObat || item.obat || '').trim();
      const qty = parseInt(item.qty || item.jumlah) || 1;
      if (namaObat) {
        const med = findMedicineInDb(db.medicines, namaObat, item.id);
        if (med) {
          const prevStok = parseInt(med.stok) || 0;
          const nextStok = prevStok + qty;
          med.stok = nextStok;
          logStockMutation(db, {
            tanggal: oldRecord.tanggal,
            type: 'ADJUST',
            namaObat: med.nama,
            satuan: med.satuan || 'tab',
            qty: qty,
            delta: +qty,
            stokSebelum: prevStok,
            stokSesudah: nextStok,
            refType: 'BATAL_BEROBAT',
            refId: oldRecord.id,
            refDoc: 'Batal Berobat (Hapus Rekam Medis)',
            pasien: oldRecord.namaPasien || '',
            nik: oldRecord.nikPabrik || '',
            petugas: deletedBy,
            keterangan: `Pembatalan Berobat (${reason}): Kembalikan stok pasien ${oldRecord.namaPasien || ''} (+${qty} ${med.satuan || 'tab'})`
          });
          restoredMeds.push(`${med.nama} (+${qty} ${med.satuan || 'item'})`);
        }
      }
    });
  } else if (oldRecord.plan && db.medicines) {
    let cleaned = String(oldRecord.plan).replace(/Resep:\s*/i, '').replace(/\[Total:\s*Rp\s*[^\]]+\]/gi, '').trim();
    const planItems = cleaned.split(/[;,]/).map(p => p.trim()).filter(Boolean);
    planItems.forEach(p => {
      const match = p.match(/^(.+?)(?:\s+\d+x\d+)?\s+No\.(\d+)/i) || p.match(/^(.+?)(?:\s+(\d+))?$/);
      const name = match ? match[1].replace(/\[.*?\]/g, '').trim() : p.replace(/\[.*?\]/g, '').trim();
      const qty = match && match[2] ? parseInt(match[2]) : 1;
      if (name) {
        const med = findMedicineInDb(db.medicines, name);
        if (med) {
          const prevStok = parseInt(med.stok) || 0;
          const nextStok = prevStok + qty;
          med.stok = nextStok;
          logStockMutation(db, {
            tanggal: oldRecord.tanggal,
            type: 'ADJUST',
            namaObat: med.nama,
            satuan: med.satuan || 'tab',
            qty: qty,
            delta: +qty,
            stokSebelum: prevStok,
            stokSesudah: nextStok,
            refType: 'BATAL_BEROBAT',
            refId: oldRecord.id,
            refDoc: 'Batal Berobat (Hapus Rekam Medis)',
            pasien: oldRecord.namaPasien || '',
            nik: oldRecord.nikPabrik || '',
            petugas: deletedBy,
            keterangan: `Pembatalan Berobat (${reason}): Kembalikan stok pasien ${oldRecord.namaPasien || ''} (+${qty})`
          });
          restoredMeds.push(`${med.nama} (+${qty} ${med.satuan || 'item'})`);
        }
      }
    });
  }

  // 2. Remove record from db.records
  db.records.splice(recordIndex, 1);

  // 3. Remove from pantauan if applicable
  if (Array.isArray(db.pantauan) && oldRecord.nikPabrik) {
    db.pantauan = db.pantauan.filter(p => p.nikPabrik !== oldRecord.nikPabrik);
  }

  // 4. Save to database
  writeDB(db);
  autoPushMedicinesToGSheet(db);
  notifyClients();

  // 5. Send Telegram Audit Notification
  const resepText = restoredMeds.length > 0
    ? restoredMeds.map(m => `• ${m}`).join('\n')
    : (Array.isArray(oldRecord.resep) && oldRecord.resep.length > 0
        ? oldRecord.resep.map(r => `• ${r.namaObat || r.obat} (${r.qty || 1} item)`).join('\n')
        : '• Tidak ada obat yang diresepkan');

  const nowWIB = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });

  const telegramMsg = 
`🗑️ <b>AUDIT TRAIL: PENGHAPUSAN REKAM MEDIS</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━
👤 <b>Pasien:</b> ${oldRecord.namaPasien || '-'} (NPK: ${oldRecord.nikPabrik || '-'})
🏢 <b>Bagian/Dept:</b> ${oldRecord.dept || 'PT ATI'}
📅 <b>Tgl Berobat:</b> ${oldRecord.tanggal || '-'}
🩺 <b>Keluhan / Diag:</b> ${oldRecord.keluhan || '-'} | ${oldRecord.asesmen || '-'}

💊 <b>Stok Obat Dikembalikan ke Gudang:</b>
${resepText}

💰 <b>Billing Dibatalkan:</b> Rp ${(oldRecord.totalBiaya || 0).toLocaleString('id-ID')}

⚠️ <b>Alasan Penghapusan:</b>
<i>"${reason}"</i>

👨‍⚕️ <b>Dihapus Oleh:</b> <b>${deletedBy}</b>
⏰ <b>Waktu Hapus:</b> ${nowWIB} WIB
━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ <i>Status: Data rekam medis telah dihapus, stok obat otomatis dikembalikan, dan penagihan billing telah dikoreksi.</i>`;

  sendTelegramNotif(telegramMsg);

  res.json({
    success: true,
    message: 'Rekam medis berhasil dihapus, stok obat dikembalikan, dan laporan audit terkirim ke Telegram.',
    restoredMedicines: restoredMeds,
    deletedRecord: oldRecord
  });
});

// ============================================================
// PASIEN PANTAUAN
// ============================================================

app.get('/api/pantauan', (req, res) => {
  const db = readDB();
  res.json(db.pantauan || []);
});

app.put('/api/pantauan/:id/lepas', (req, res) => {
  const db = readDB();
  const p = (db.pantauan || []).find(item => item.id === req.params.id);
  if (p) {
    p.status = 'SELESAI';
    writeDB(db);
    return res.json({ success: true, message: 'Status pantauan dilepaskan' });
  }
  res.status(404).json({ error: 'Data pantauan tidak ditemukan' });
});

// ============================================================
// ABSEN DOKTER
// ============================================================

app.get('/api/absen-dokter', (req, res) => {
  const db = readDB();
  res.json(db.absen || []);
});

app.get('/api/absen', (req, res) => {
  const db = readDB();
  res.json(db.absen || []);
});

app.post('/api/absen-dokter', (req, res) => {
  const db = readDB();
  const newAbsen = req.body;
  newAbsen.id = 'ABS-' + Date.now();
  newAbsen.tarifShift = 400000;
  if (!db.absen) db.absen = [];
  db.absen.unshift(newAbsen);
  writeDB(db);

  const msg = 
    `👨‍⚕️ <b>ABSENSI DOKTER HADIR</b>\n` +
    `━━━━━━━━━━━━━\n` +
    `👤 <b>Nama:</b> ${newAbsen.namaDokter || newAbsen.nama || '-'}\n` +
    `📅 <b>Tanggal:</b> ${newAbsen.tanggal}\n` +
    `⏰ <b>Waktu:</b> ${newAbsen.jamMulai || '-'} - ${newAbsen.jamSelesai || '-'}\n` +
    `✅ <b>Status:</b> Kehadiran Tercatat (Tarif Rp 400.000)`;

  sendTelegramNotif(msg);
  res.status(201).json(newAbsen);
});

app.post('/api/absen', (req, res) => {
  const db = readDB();
  const newAbsen = req.body;
  newAbsen.id = 'ABS-' + Date.now();
  newAbsen.tarifShift = 400000;
  if (!db.absen) db.absen = [];
  db.absen.unshift(newAbsen);
  writeDB(db);
  res.status(201).json(newAbsen);
});

// ============================================================
// SHIFT REPORTS (WHATSAPP WEB - SISTEM MARUNDA)
// ============================================================

function formatShiftDateDDMMYYYY(dStr) {
  if (!dStr) return '-';
  let d, m, y;
  if (typeof dStr === 'string') {
    const cleanStr = dStr.trim().split(/\s+/)[0];
    if (cleanStr.includes('-')) {
      const p = cleanStr.split('-');
      if (p[0].length === 4) { y = p[0]; m = p[1]; d = p[2]; }
      else { d = p[0]; m = p[1]; y = p[2]; }
    } else if (cleanStr.includes('/')) {
      const p = cleanStr.split('/');
      if (p[0].length === 4) { y = p[0]; m = p[1]; d = p[2]; }
      else { d = p[0]; m = p[1]; y = p[2]; }
    }
  } else if (dStr instanceof Date && !isNaN(dStr.getTime())) {
    d = String(dStr.getDate()).padStart(2, '0');
    m = String(dStr.getMonth() + 1).padStart(2, '0');
    y = String(dStr.getFullYear());
  }
  if (y && m && d) {
    return `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}`;
  }
  return String(dStr);
}

function formatShiftJam(jStr) {
  if (!jStr) return '00:00';
  const clean = String(jStr).replace(/[()]/g, '').trim();
  const p = clean.split(/[:.]/);
  return `${(p[0] || '0').padStart(2, '0')}:${(p[1] || '0').padStart(2, '0')}`;
}

function formatShiftTglJam(tglStr, jamStr, isoFallback) {
  if (typeof tglStr === 'string' && tglStr.trim().includes(' ')) {
    const parts = tglStr.trim().split(/\s+/);
    if (!jamStr || jamStr === '00:00') {
      jamStr = parts[1];
    }
  }
  if ((!jamStr || jamStr === '00:00') && isoFallback) {
    const raw = new Date(isoFallback);
    if (!isNaN(raw.getTime())) {
      const wib = new Date(raw.getTime() + 7 * 3600 * 1000);
      jamStr = `${String(wib.getUTCHours()).padStart(2, '0')}:${String(wib.getUTCMinutes()).padStart(2, '0')}`;
    }
  }
  const d = formatShiftDateDDMMYYYY(tglStr).replace(/-/g, '/');
  const j = formatShiftJam(jamStr);
  return `${d} ${j}`;
}

function prepareEndJam(jamStr, defaultJam = '23:59:59') {
  if (!jamStr) return defaultJam;
  const clean = String(jamStr).replace(/[()]/g, '').trim().replace(/\./g, ':');
  const parts = clean.split(':');
  const hh = (parts[0] || '0').padStart(2, '0');
  const mm = (parts[1] || '0').padStart(2, '0');
  return `${hh}:${mm}:59`;
}

function parseShiftDateTime(dateStr, timeStr, isoFallback) {
  if (!dateStr && !isoFallback) return null;
  let d, m, y;
  let hh = 0, mm = 0, ss = 0;
  let timeSet = false;

  // 1. Ambil Jam dari timeStr jika ada
  if (timeStr && typeof timeStr === 'string') {
    const cleanTime = timeStr.replace(/[()]/g, '').trim();
    const tParts = cleanTime.split(/[:.]/).map(Number);
    if (tParts.length >= 2 && !isNaN(tParts[0]) && !isNaN(tParts[1])) {
      hh = tParts[0];
      mm = tParts[1];
      ss = tParts[2] || 0;
      timeSet = true;
    }
  }

  // 2. Jika dateStr adalah ISO string (mengandung 'T')
  if (typeof dateStr === 'string' && dateStr.includes('T')) {
    const raw = new Date(dateStr);
    if (!isNaN(raw.getTime())) {
      const wib = new Date(raw.getTime() + 7 * 3600 * 1000);
      y = wib.getUTCFullYear();
      m = wib.getUTCMonth();
      d = wib.getUTCDate();
      if (!timeSet) {
        hh = wib.getUTCHours();
        mm = wib.getUTCMinutes();
        ss = wib.getUTCSeconds();
        timeSet = true;
      }
    }
  }

  // 3. Normalisasi dateStr jika ada spasi / jam di dalamnya (misal '27/09/2026 14:30')
  if (typeof dateStr === 'string' && !dateStr.includes('T') && (dateStr.includes(' ') || dateStr.includes('('))) {
    const clean = dateStr.replace(/[()]/g, ' ').trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      dateStr = parts[0];
      if (!timeSet) {
        const tParts = parts[1].split(/[:.]/).map(Number);
        if (tParts.length >= 2 && !isNaN(tParts[0]) && !isNaN(tParts[1])) {
          hh = tParts[0];
          mm = tParts[1];
          ss = tParts[2] || 0;
          timeSet = true;
        }
      }
    }
  }

  // 4. Jika jam belum ada, gunakan isoFallback (created_at)
  if (!timeSet && isoFallback) {
    const raw = new Date(isoFallback);
    if (!isNaN(raw.getTime())) {
      const wib = new Date(raw.getTime() + 7 * 3600 * 1000);
      hh = wib.getUTCHours();
      mm = wib.getUTCMinutes();
      ss = wib.getUTCSeconds();
      timeSet = true;
    }
  }

  // 5. Parse tanggal (d, m, y)
  if (typeof dateStr === 'string' && !dateStr.includes('T')) {
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/');
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          y = parseInt(parts[0], 10);
          m = parseInt(parts[1], 10) - 1;
          d = parseInt(parts[2], 10);
        } else {
          d = parseInt(parts[0], 10);
          m = parseInt(parts[1], 10) - 1;
          y = parseInt(parts[2], 10);
        }
      }
    } else if (dateStr.includes('-')) {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          y = parseInt(parts[0], 10);
          m = parseInt(parts[1], 10) - 1;
          d = parseInt(parts[2], 10);
        } else {
          d = parseInt(parts[0], 10);
          m = parseInt(parts[1], 10) - 1;
          y = parseInt(parts[2], 10);
        }
      }
    }
  }

  if (y !== undefined && m !== undefined && d !== undefined) {
    return new Date(Date.UTC(y, m, d, hh, mm, ss));
  }

  if (isoFallback) {
    const raw = new Date(isoFallback);
    if (!isNaN(raw.getTime())) {
      const wib = new Date(raw.getTime() + 7 * 3600 * 1000);
      return new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), wib.getUTCHours(), wib.getUTCMinutes(), wib.getUTCSeconds()));
    }
  }

  return null;
}

app.post('/api/shift/format1', async (req, res) => {
  const { tglMulai, tglSelesai, jamMulai, jamSelesai, dari, ke, targetWa, targetPhone } = req.body;
  const db = readDB();
  const records = db.records || [];
  const suratLuar = db.surat_sakit_luar || [];

  let start = parseShiftDateTime(tglMulai, jamMulai || '00:00');
  let end = parseShiftDateTime(tglSelesai, prepareEndJam(jamSelesai));

  if (start && end && end < start) {
    // Shift lintas malam / pergantian hari (misal 23:00 - 07:00 pada tanggal yang sama)
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  }

  const filtered = records.filter(r => {
    const d = parseShiftDateTime(r.tanggal, r.jam, r.created_at);
    return d && d >= start && d <= end;
  });

  filtered.sort((a, b) => {
    const da = parseShiftDateTime(a.tanggal, a.jam, a.created_at);
    const db = parseShiftDateTime(b.tanggal, b.jam, b.created_at);
    return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
  });

  const suratLuarFiltered = suratLuar.filter(s => {
    const dInput = parseShiftDateTime(s.tanggalInput || s.created_at || s.createdAt, null, s.created_at || s.createdAt);
    const dMulai = parseShiftDateTime(s.tanggalMulai || s.tglMulai, '00:00:00');
    const dSelesai = parseShiftDateTime(s.tanggalSelesai || s.tglSelesai || s.tanggalMulai || s.tglMulai, '23:59:59');
    return (dInput && dInput >= start && dInput <= end) || (dMulai && dMulai <= end && dSelesai && dSelesai >= start);
  });

  suratLuarFiltered.sort((a, b) => {
    const da = parseShiftDateTime(a.tanggalInput || a.created_at || a.createdAt, null, a.created_at || a.createdAt) || parseShiftDateTime(a.tanggalMulai || a.tglMulai);
    const db = parseShiftDateTime(b.tanggalInput || b.created_at || b.createdAt, null, b.created_at || b.createdAt) || parseShiftDateTime(b.tanggalMulai || b.tglMulai);
    return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
  });

  // Filter pasien / karyawan baru yang diinput dalam rentang shift
  const newEmpsFiltered = (db.employees || []).filter(e => {
    let t = null;
    if (e.created_at) {
      t = parseShiftDateTime(null, null, e.created_at);
    } else if (e.id && String(e.id).startsWith('EMP-17')) {
      const ms = parseInt(e.id.replace('EMP-', ''), 10);
      if (!isNaN(ms)) {
        t = parseShiftDateTime(null, null, new Date(ms).toISOString());
      }
    }
    return t && t >= start && t <= end;
  });

  let msg = 
    `📋 LAPORAN OPER SHIFT KLINIK\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📅 Periode : ${formatShiftDateDDMMYYYY(tglMulai)} s/d ${formatShiftDateDDMMYYYY(tglSelesai)}\n` +
    `⏰ Waktu   : ${formatShiftJam(jamMulai)} - ${formatShiftJam(jamSelesai)}\n` +
    `👥 Serah   : ${dari || '-'} ➜ ${ke || '-'}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n`;

  if (newEmpsFiltered.length > 0) {
    msg += `🆕 PASIEN / KARYAWAN BARU DIINPUT (${newEmpsFiltered.length} Orang):\n`;
    newEmpsFiltered.forEach((e, idx) => {
      const eNama = e.nama || '-';
      const eDept = e.dept || e.departemen || '-';
      const eNpk = e.nikPabrik || e.nik || '-';
      msg += `   ${idx + 1}. 👤 ${eNama} (${eDept}) 🪪 NPK: ${eNpk}\n`;
    });
    msg += `\n`;
  }

  msg += `🏥 KUNJUNGAN PASIEN:\n`;
  if (filtered.length > 0) {
    const pasienBlocks = filtered.map((r, idx) => {
      const nama = r.namaPasien || r.nama || '-';
      const npk = r.nikPabrik || r.npk || r.nik || '-';
      const dept = r.dept || r.departemen || '-';
      const keluhan = r.keluhan || r.keluhanUtama || r.anamnesa || '-';
      let periksa = (r.objektif || r.pemeriksaanFisik || r.ttv || '').trim();
      if (!periksa || periksa === '-') periksa = '-';

      const diagRaw = (r.asesmen || r.diagnosa || r.diagnosis || r.icd10 || '').trim();
      let diags = [];
      if (diagRaw) {
        diags = diagRaw.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
      }
      if (diags.length === 0) diags = ['-'];
      const diagStr = diags.map(d => `      ▪️ ${d}`).join('\n');

      let obatStr = '';
      if (Array.isArray(r.resep) && r.resep.length > 0) {
        const items = r.resep.map(o => {
          const nom = (o.namaObat || o.obat || o.nama || '').trim();
          const qty = o.qty !== undefined && o.qty !== null ? o.qty : (o.jumlah || 1);
          return nom ? `      💊 ${nom} (${qty})` : null;
        }).filter(Boolean);
        obatStr = items.length > 0 ? items.join('\n') : `      💊 -`;
      } else {
        obatStr = `      💊 -`;
      }

      const nakes = r.pemeriksa || r.nakes || r.dokter || '-';
      const jamFull = formatShiftTglJam(r.tanggal || tglMulai, r.jam || '00:00', r.created_at);
      const surkesKet = r.izinSakit ? `\n   📄 Surkes  : ⚠️ DIBERIKAN SURAT SAKIT (SURKES)${r.tanggalKontrol ? ` s/d ${formatShiftDateDDMMYYYY(r.tanggalKontrol)}` : ''}` : '';

      return `${idx + 1}. 👤 ${nama}\n` +
        `   🪪 NPK/NIK : ${npk}\n` +
        `   🏢 Dept    : ${dept}\n` +
        `   🗣️ Keluhan : ${keluhan}\n` +
        `   🩺 Periksa : ${periksa}\n` +
        `   🔬 Diag    :\n${diagStr}\n` +
        `   📦 Obat    :\n${obatStr}\n` +
        `   👨‍⚕️ Nakes   : ${nakes}\n` +
        `   🕒 Jam     : ${jamFull}${surkesKet}`;
    });
    msg += pasienBlocks.join('\n\n') + '\n\n';
  } else {
    msg += `(Tidak ada kunjungan pasien dalam shift ini)\n\n`;
  }

  // 1b. Rekap Surat Sakit Internal Poli (Surkes)
  const surkesPoliFiltered = filtered.filter(r => r.izinSakit === true);
  if (surkesPoliFiltered.length > 0) {
    msg += `📑 SURAT SAKIT DARI POLI (SURKES - ${surkesPoliFiltered.length} Pasien):\n`;
    surkesPoliFiltered.forEach((r, idx) => {
      const nama = r.namaPasien || r.nama || '-';
      const dept = r.dept || r.departemen || '-';
      const npk = r.nikPabrik || r.npk || r.nik || '-';
      const diag = (r.asesmen || r.diagnosa || r.diagnosis || '-').trim();
      const dokter = r.pemeriksa || r.dokter || 'Dokter Klinik';
      const tglIzin = r.tanggalKontrol ? `Istirahat s/d ${formatShiftDateDDMMYYYY(r.tanggalKontrol)}` : `Istirahat Sakit (1 Hari)`;
      msg += `   ${idx + 1}. 👤 ${nama} (${dept}) 🪪 NPK: ${npk}\n` +
             `      🔬 Diag   : ${diag}\n` +
             `      🛌 Izin   : ${tglIzin}\n` +
             `      👨‍⚕️ Dokter : ${dokter}\n`;
    });
    msg += `\n`;
  }

  msg += `📄 SURAT SAKIT (LUAR):\n`;
  if (suratLuarFiltered.length > 0) {
    const suratBlocks = suratLuarFiltered.map((s, idx) => {
      const nama = s.namaPasien || s.nama || '-';
      const emp = (db.employees || []).find(e => String(e.nikPabrik || e.nik || '').toLowerCase() === String(s.nikPabrik || s.nik || '').toLowerCase());
      const dept = (s.dept && s.dept !== '-') ? s.dept : (emp ? (emp.dept || emp.departemen || '-') : '-');
      const diag = s.diagnosa || s.diagnosis || '-';
      const faskes = s.namaFaskes || s.fasyankes || s.faskesLuar || '-';
      const tglM = formatShiftDateDDMMYYYY(s.tanggalMulai || s.tglMulai);
      const tglS = formatShiftDateDDMMYYYY(s.tanggalSelesai || s.tglSelesai || s.tanggalMulai || s.tglMulai);
      const dur = s.durasiHari || s.lamaHari || 1;
      const izin = (tglM === tglS) ? `${tglM} (${dur} Hari)` : `${tglM} s/d ${tglS} (${dur} Hari)`;

      return `${idx + 1}. 👤 ${nama}\n` +
        `   🏢 Dept   : ${dept}\n` +
        `   🔬 Diag   : ${diag}\n` +
        `   🏥 Faskes : ${faskes}\n` +
        `   🛌 Izin   : ${izin}`;
    });
    msg += suratBlocks.join('\n\n') + '\n';
  } else {
    msg += `(Tidak ada surat sakit luar dalam shift ini)\n`;
  }

  // Resolusi nomor tujuan WA
  let destWa = String(targetWa || targetPhone || '').trim();
  if (!destWa) {
    const loggedUser = (db.users || []).find(u => u.nama === dari || u.username === dari);
    if (loggedUser && loggedUser.noWa) destWa = loggedUser.noWa;
  }
  if (!destWa && db.settings?.wa_contacts?.length > 0) {
    destWa = db.settings.wa_contacts[0].hp;
  }

  let waResult = { success: false };
  if (destWa) {
    try {
      waResult = await whatsappService.sendWhatsAppMessage('klinik', destWa, msg);
    } catch (e) {
      console.error('[Shift 1] WA send error:', e.message);
    }
  }

  // Kirim otomatis ke Grup Telegram jika fitur diaktifkan
  let tgResult = { success: false };
  if (db.settings?.telegram_send_shift !== false) {
    try {
      tgResult = await sendTelegramNotif(msg);
    } catch (e) {
      console.error('[Shift 1] Telegram send error:', e.message);
    }
  }

  const isRealWaSent = Boolean(waResult?.realSent);
  const isTgSent = Boolean(tgResult?.success);
  let statusMsg = `Laporan Oper Shift disiapkan (${filtered.length} Pasien, ${suratLuarFiltered.length} Surat Sakit).`;
  if (isRealWaSent && isTgSent) {
    statusMsg = `Laporan Oper Shift terkirim ke WhatsApp ${destWa} & Grup Telegram!`;
  } else if (isTgSent) {
    statusMsg = `Laporan Oper Shift terkirim ke Grup Telegram & siap dibuka di WhatsApp!`;
  } else if (isRealWaSent) {
    statusMsg = `Laporan Oper Shift berhasil dikirim ke WhatsApp ${destWa}!`;
  }

  res.json({
    success: true,
    destWa: destWa,
    waResult: waResult,
    tgResult: tgResult,
    preview: msg,
    totalPasien: filtered.length,
    totalSurat: suratLuarFiltered.length,
    totalPasienBaru: newEmpsFiltered.length,
    message: statusMsg
  });
});

app.post('/api/shift/format2', async (req, res) => {
  const { tglMulai, tglSelesai, jamMulai, jamSelesai, petugas1, petugas2, petugas3, targetWa, targetPhone } = req.body;
  const db = readDB();
  const records = db.records || [];
  const suratLuar = db.surat_sakit_luar || [];

  const start = parseShiftDateTime(tglMulai, jamMulai || '07:00');
  let end = parseShiftDateTime(tglSelesai, prepareEndJam(jamSelesai || '07:00'));

  if (start && end) {
    if (end < start || (end.getTime() - start.getTime()) < 3600 * 1000) {
      end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
    }
  }

  // 1. Kunjungan Klinik
  const filteredRecords = records.filter(r => {
    const d = parseShiftDateTime(r.tanggal, r.jam, r.created_at);
    return d && d >= start && d <= end;
  });

  filteredRecords.sort((a, b) => {
    const da = parseShiftDateTime(a.tanggal, a.jam, a.created_at);
    const db = parseShiftDateTime(b.tanggal, b.jam, b.created_at);
    return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
  });

  const deptKunjunganMap = {};
  filteredRecords.forEach(r => {
    const dept = (r.dept || r.departemen || 'Lain-lain').trim();
    deptKunjunganMap[dept] = (deptKunjunganMap[dept] || 0) + 1;
  });

  let deptKunjunganLines = '';
  const deptKunjunganKeys = Object.keys(deptKunjunganMap).sort((a, b) => deptKunjunganMap[b] - deptKunjunganMap[a]);
  if (deptKunjunganKeys.length > 0) {
    deptKunjunganLines = deptKunjunganKeys.map(dept => {
      const label = dept.toLowerCase().startsWith('dept') ? dept : `Dept ${dept}`;
      return `  🔹 ${label} : ${deptKunjunganMap[dept]}`;
    }).join('\n');
  } else {
    deptKunjunganLines = `  🔹 -`;
  }

  // Detail Pasien Kunjungan
  let detailKunjunganLines = '';
  if (filteredRecords.length > 0) {
    detailKunjunganLines = filteredRecords.map(r => {
      const nama = r.namaPasien || r.nama || '-';
      const dept = r.dept || r.departemen || '-';
      const diagRaw = (r.asesmen || r.diagnosa || r.diagnosis || 'Pemeriksaan').trim();
      const jam = r.jam ? String(r.jam).replace(/\./g, ':').substring(0, 5) : '-';
      return `   ▪️ ${nama} (${dept}) ➜ ${diagRaw} [${jam}]`;
    }).join('\n');
  } else {
    detailKunjunganLines = `   ▪️ -`;
  }

  // 2. Surat Sakit Poli (Surkes)
  const surkesPoliRecords = filteredRecords.filter(r => r.izinSakit === true);
  const deptSurkesPoliMap = {};
  surkesPoliRecords.forEach(r => {
    const dept = (r.dept || r.departemen || 'Lain-lain').trim();
    deptSurkesPoliMap[dept] = (deptSurkesPoliMap[dept] || 0) + 1;
  });

  let deptSurkesPoliLines = '';
  const deptSurkesKeys = Object.keys(deptSurkesPoliMap).sort((a, b) => deptSurkesPoliMap[b] - deptSurkesPoliMap[a]);
  if (deptSurkesKeys.length > 0) {
    deptSurkesPoliLines = deptSurkesKeys.map(dept => {
      const label = dept.toLowerCase().startsWith('dept') ? dept : `Dept ${dept}`;
      return `  🔹 ${label} : ${deptSurkesPoliMap[dept]}`;
    }).join('\n');
  } else {
    deptSurkesPoliLines = `  🔹 -`;
  }

  let detailSurkesPoliLines = '';
  if (surkesPoliRecords.length > 0) {
    detailSurkesPoliLines = surkesPoliRecords.map(r => {
      const nama = r.namaPasien || r.nama || '-';
      const dept = r.dept || r.departemen || '-';
      const diagRaw = (r.asesmen || r.diagnosa || r.diagnosis || 'Pemeriksaan').trim();
      const nakes = r.pemeriksa || r.dokter || 'Dokter Klinik';
      return `   ▪️ ${nama} (${dept}) ➜ ${diagRaw} [${nakes}]`;
    }).join('\n');
  } else {
    detailSurkesPoliLines = `   ▪️ -`;
  }

  // 3. Surat Sakit Luar
  const filteredSuratLuar = suratLuar.filter(s => {
    const dInput = parseShiftDateTime(s.tanggalInput || s.created_at || s.createdAt, null, s.created_at || s.createdAt);
    const dMulai = parseShiftDateTime(s.tanggalMulai || s.tglMulai, '00:00:00');
    const dSelesai = parseShiftDateTime(s.tanggalSelesai || s.tglSelesai || s.tanggalMulai || s.tglMulai, '23:59:59');
    return (dInput && dInput >= start && dInput <= end) || (dMulai && dMulai <= end && dSelesai && dSelesai >= start);
  });

  filteredSuratLuar.sort((a, b) => {
    const da = parseShiftDateTime(a.tanggalInput || a.created_at || a.createdAt, null, a.created_at || a.createdAt) || parseShiftDateTime(a.tanggalMulai || a.tglMulai);
    const db = parseShiftDateTime(b.tanggalInput || b.created_at || b.createdAt, null, b.created_at || b.createdAt) || parseShiftDateTime(b.tanggalMulai || b.tglMulai);
    return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
  });

  const deptSuratMap = {};
  filteredSuratLuar.forEach(s => {
    const emp = (db.employees || []).find(e => String(e.nikPabrik || e.nik || '').toLowerCase() === String(s.nikPabrik || s.nik || '').toLowerCase());
    const dept = ((s.dept && s.dept !== '-') ? s.dept : (emp ? (emp.dept || emp.departemen || 'Lain-lain') : 'Lain-lain')).trim();
    deptSuratMap[dept] = (deptSuratMap[dept] || 0) + 1;
  });

  let deptSuratLines = '';
  const deptSuratKeys = Object.keys(deptSuratMap).sort((a, b) => deptSuratMap[b] - deptSuratMap[a]);
  if (deptSuratKeys.length > 0) {
    deptSuratLines = deptSuratKeys.map(dept => {
      const label = dept.toLowerCase().startsWith('dept') ? dept : `Dept ${dept}`;
      return `  🔹 ${label} : ${deptSuratMap[dept]}`;
    }).join('\n');
  } else {
    deptSuratLines = `  🔹 -`;
  }

  let detailSuratLines = '';
  if (filteredSuratLuar.length > 0) {
    detailSuratLines = filteredSuratLuar.map(s => {
      const nama = s.namaPasien || s.nama || '-';
      const emp = (db.employees || []).find(e => String(e.nikPabrik || e.nik || '').toLowerCase() === String(s.nikPabrik || s.nik || '').toLowerCase());
      const dept = (s.dept && s.dept !== '-') ? s.dept : (emp ? (emp.dept || emp.departemen || '-') : '-');
      const faskes = s.namaFaskes || s.fasyankes || s.faskesLuar || '-';
      const diag = s.diagnosa || s.diagnosis || '-';
      const dur = s.durasiHari || s.lamaHari || 1;
      return `   ▪️ ${nama} (${dept}) ➜ ${faskes} [${diag} - ${dur} Hari]`;
    }).join('\n');
  } else {
    detailSuratLines = `   ▪️ -`;
  }

  // Filter pasien / karyawan baru yang diinput dalam rentang shift
  const newEmpsFiltered = (db.employees || []).filter(e => {
    let t = null;
    if (e.created_at) {
      t = parseShiftDateTime(null, null, e.created_at);
    } else if (e.id && String(e.id).startsWith('EMP-17')) {
      const ms = parseInt(e.id.replace('EMP-', ''), 10);
      if (!isNaN(ms)) {
        t = parseShiftDateTime(null, null, new Date(ms).toISOString());
      }
    }
    return t && t >= start && t <= end;
  });

  let newEmpLines = '';
  if (newEmpsFiltered.length > 0) {
    newEmpLines = `🆕 PASIEN BARU TERDAFTAR : ${newEmpsFiltered.length} Orang\n` +
      newEmpsFiltered.map(e => `   ▪️ ${e.nama || '-'} (${e.dept || e.departemen || '-'}) - NPK: ${e.nikPabrik || e.nik || '-'}`).join('\n') + '\n\n';
  }

  const msg = 
    `🌅 Selamat Pagi Bapak/Ibu 🙏🏻\n` +
    `Berikut Rekap Laporan Kunjungan & Surat Sakit\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📅 Periode : ${formatShiftDateDDMMYYYY(tglMulai)} s/d ${formatShiftDateDDMMYYYY(tglSelesai)}\n` +
    `⏰ Waktu   : ${formatShiftJam(jamMulai || '07:00')} - ${formatShiftJam(jamSelesai || '07:00')}\n\n` +
    `🏥 KUNJUNGAN KLINIK :\n` +
    `${deptKunjunganLines}\n` +
    `📋 Total : ${filteredRecords.length} Kunjungan\n` +
    `Detail Pasien Berobat:\n` +
    `${detailKunjunganLines}\n\n` +
    `${newEmpLines}` +
    (surkesPoliRecords.length > 0 ? 
    `📑 SURAT SAKIT POLI (SURKES) :\n` +
    `${deptSurkesPoliLines}\n` +
    `📋 Total : ${surkesPoliRecords.length} Surat\n` +
    `Detail Surkes Poli:\n` +
    `${detailSurkesPoliLines}\n\n` : '') +
    `📄 SURAT SAKIT (LUAR) :\n` +
    `${deptSuratLines}\n` +
    `📋 Total : ${filteredSuratLuar.length} Surat\n` +
    `Detail Surat Sakit:\n` +
    `${detailSuratLines}\n\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👨‍⚕️ Petugas Medis:\n` +
    `  ☀️ Shift 1 : ${petugas1 || '-'}\n` +
    `  🌇 Shift 2 : ${petugas2 || '-'}\n` +
    `  🌙 Shift 3 : ${petugas3 || '-'}\n\n` +
    `Terima kasih, tetap utamakan keselamatan kerja! ⛑️`;

  // Resolusi nomor tujuan WA
  let destWa = String(targetWa || targetPhone || '').trim();
  if (!destWa && db.settings?.wa_contacts?.length > 0) {
    destWa = db.settings.wa_contacts[0].hp;
  }

  let waResult = { success: false };
  if (destWa) {
    try {
      waResult = await whatsappService.sendWhatsAppMessage('klinik', destWa, msg);
    } catch (e) {
      console.error('[Shift 2] WA send error:', e.message);
    }
  }

  // Kirim otomatis ke Grup Telegram jika fitur diaktifkan
  let tgResult = { success: false };
  if (db.settings?.telegram_send_shift !== false) {
    try {
      tgResult = await sendTelegramNotif(msg);
    } catch (e) {
      console.error('[Shift 2] Telegram send error:', e.message);
    }
  }

  const isRealWaSent = Boolean(waResult?.realSent);
  const isTgSent = Boolean(tgResult?.success);
  let statusMsg = `Rekap 24H disiapkan (${filteredRecords.length} Kunjungan, ${filteredSuratLuar.length} Surat Sakit).`;
  if (isRealWaSent && isTgSent) {
    statusMsg = `Rekap 24H terkirim ke WhatsApp ${destWa} & Grup Telegram!`;
  } else if (isTgSent) {
    statusMsg = `Rekap 24H terkirim ke Grup Telegram & siap dibuka di WhatsApp!`;
  } else if (isRealWaSent) {
    statusMsg = `Rekap 24H berhasil dikirim ke WhatsApp ${destWa}!`;
  }

  res.json({
    success: true,
    destWa: destWa,
    waResult: waResult,
    tgResult: tgResult,
    preview: msg,
    totalKunjungan: filteredRecords.length,
    totalSurat: filteredSuratLuar.length,
    message: statusMsg
  });
});

// ============================================================
// SETTINGS & BACKUP
// ============================================================

app.post('/api/send-wa', async (req, res) => {
  try {
    const { number, message } = req.body;
    if (!number || !message) {
      return res.status(400).json({ success: false, error: 'Nomor dan pesan wajib diisi' });
    }

    const rawResponse = await sendWhaCenterNotif(number, message);
    let parsed = null;
    let isOk = false;
    try {
      if (rawResponse) {
        parsed = typeof rawResponse === 'string' ? JSON.parse(rawResponse) : rawResponse;
        if (parsed.status === true || parsed.status === 'true' || parsed.status === 'success' || parsed.status === 200 || parsed.status === '200') {
          isOk = true;
        }
      }
    } catch (errParse) {
      console.log('Error parsing JSON from WhaCenter:', errParse.message);
    }

    res.json({ success: isOk, response: parsed || rawResponse });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get('/api/settings', (req, res) => {
  const db = readDB();
  if (!db.settings) db.settings = {};
  if (!db.settings.nama_pt) db.settings.nama_pt = 'PT ATI';
  if (!db.settings.nama_klinik) db.settings.nama_klinik = 'Mobile Klinik System';
  if (!db.settings.sub_title) db.settings.sub_title = 'Klinik Nafila Medika & ' + (db.settings.nama_pt || 'PT ATI');
  if (!db.settings.logo_pt) db.settings.logo_pt = 'ATI Logo.png';
  if (!db.settings.logo_nafila) db.settings.logo_nafila = 'Salinan Logo nafila.webp';
  if (!db.settings.telegram_token) db.settings.telegram_token = '8584899750:AAESDB2sLqsTCMqocFPs15o_tKLUcWrjDmE';
  if (!db.settings.telegram_chat_id) db.settings.telegram_chat_id = '-1003726103172';
  if (db.settings.telegram_send_patient === undefined) db.settings.telegram_send_patient = true;
  if (db.settings.telegram_send_shift === undefined) db.settings.telegram_send_shift = true;
  if (db.settings.telegram_send_audit === undefined) db.settings.telegram_send_audit = true;
  res.json(db.settings);
});

app.post('/api/settings', (req, res) => {
  const db = readDB();
  if (!db.settings) db.settings = {};
  db.settings = { ...db.settings, ...req.body };
  writeDB(db);
  res.json({ success: true, settings: db.settings });
});

// Endpoint Uji Coba Koneksi Bot & Grup Telegram
app.post('/api/telegram/test', async (req, res) => {
  const { token, chatId } = req.body;
  const db = readDB();
  const botToken = token || db.settings?.telegram_token || '8584899750:AAESDB2sLqsTCMqocFPs15o_tKLUcWrjDmE';
  const targetChatId = chatId || db.settings?.telegram_chat_id || '-1003726103172';

  if (!botToken || !targetChatId) {
    return res.status(400).json({ success: false, error: 'Bot API Token dan ID Grup / Chat ID Telegram wajib diisi!' });
  }

  const testMsg = 
    `🏥 <b>TEST KONEKSI TELEGRAM BOT SISTEM MEDIS</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `✅ <b>Status:</b> Bot & Grup Berhasil Terhubung!\n` +
    `🏢 <b>Klinik:</b> ${db.settings?.nama_pt || 'Klinik PT ATI'}\n` +
    `⏰ <b>Waktu:</b> ${new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `<i>Sistem siap mengirimkan laporan otomatis kunjungan pasien, oper shift, dan notifikasi audit rekam medis.</i>`;

  const sendRes = await sendTelegramNotif(testMsg, botToken, targetChatId, 'HTML');
  if (sendRes.success) {
    const chatTitle = sendRes.result?.chat?.title || targetChatId;
    return res.json({
      success: true,
      chatTitle: chatTitle,
      message: `Berhasil terhubung! Pesan uji coba berhasil dikirim ke grup "${chatTitle}".`,
      result: sendRes.result
    });
  } else {
    return res.status(400).json({
      success: false,
      error: sendRes.error || 'Gagal mengirim pesan ke Telegram. Pastikan Bot Token benar dan Bot sudah dimasukkan ke Grup sebagai Admin.'
    });
  }
});

app.get('/api/backup/export', (req, res) => {
  const db = readDB();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename=backup-klinik-${Date.now()}.json`);
  res.send(JSON.stringify(db, null, 2));
});

app.post('/api/backup/import', (req, res) => {
  try {
    const importedData = req.body;
    if (importedData && (Array.isArray(importedData.employees) || Array.isArray(importedData.medicines))) {
      writeDB(importedData);
      return res.json({ success: true, message: 'Database berhasil dipulihkan!' });
    } else {
      return res.status(400).json({ error: 'Format JSON backup tidak valid' });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// BATCH OFFLINE SYNC (SOLUSI SINYAL FLAKY / PUTUS-NYAMBUNG DI PABRIK)
// ============================================================
app.post('/api/records/offline-sync', (req, res) => {
  const db = readDB();
  const incomingRecords = req.body.records;

  if (!Array.isArray(incomingRecords) || incomingRecords.length === 0) {
    return res.status(400).json({ error: 'Tidak ada data antrean offline yang dikirim' });
  }

  if (!db.records) db.records = [];
  if (!db.medicines) db.medicines = [];
  const empList = db.employees || db.patients || [];
  let kontrolList = loadKontrolPasien();

  let processedCount = 0;
  let skippedDuplicates = 0;
  const syncedRecords = [];

  incomingRecords.forEach(rec => {
    if (!rec || !rec.namaPasien) return;

    // Idempotency / Duplicate Check
    const recId = rec.id || '';
    const existById = recId ? db.records.find(r => r.id === recId) : null;
    if (existById) {
      skippedDuplicates++;
      syncedRecords.push(existById);
      return;
    }

    const recTime = rec.created_at ? new Date(rec.created_at).getTime() : 0;
    const existByPatient = db.records.find(r => {
      const rTime = r.created_at ? new Date(r.created_at).getTime() : 0;
      if (recTime && rTime && Math.abs(recTime - rTime) < 3 * 60 * 1000) {
        const isSame = (rec.nikPabrik && r.nikPabrik === rec.nikPabrik) ||
                       (rec.namaPasien && r.namaPasien.toLowerCase() === rec.namaPasien.toLowerCase());
        return isSame && (r.keluhan === rec.keluhan || r.asesmen === rec.asesmen);
      }
      return false;
    });

    if (existByPatient) {
      skippedDuplicates++;
      syncedRecords.push(existByPatient);
      return;
    }

    const recordToSave = {
      ...rec,
      id: rec.id || ('REC-' + Date.now() + '-' + Math.floor(Math.random() * 1000)),
      created_at: rec.created_at || new Date().toISOString(),
      synced_at: new Date().toISOString()
    };

    // 1. Potong stok obat
    if (Array.isArray(recordToSave.resep)) {
      recordToSave.resep.forEach(item => {
        const namaObat = item.namaObat || item.obat || '';
        const qty = parseSafeInt(item.qty || item.jumlah, 1);
        if (namaObat) {
          const med = findMedicineInDb(db.medicines, namaObat, item.id);
          if (med) {
            const prevStok = parseSafeInt(med.stok, 0);
            const nextStok = Math.max(0, prevStok - qty);
            med.stok = nextStok;
            logStockMutation(db, {
              tanggal: recordToSave.tanggal,
              created_at: recordToSave.created_at,
              type: 'OUT',
              namaObat: med.nama,
              satuan: med.satuan || 'tab',
              qty: qty,
              delta: -qty,
              stokSebelum: prevStok,
              stokSesudah: nextStok,
              refType: 'RESEP_POLI_OFFLINE',
              refId: recordToSave.id,
              refDoc: 'Kunjungan Offline Sync',
              pasien: recordToSave.namaPasien || '',
              nik: recordToSave.nikPabrik || '',
              petugas: recordToSave.pemeriksa || 'Petugas Medis',
              keterangan: `Sync Offline: ${recordToSave.namaPasien || ''} (${recordToSave.asesmen || 'Pemeriksaan'})`
            });
          }
        }
      });
    }

    // 2. Potong Saldo Obat Pasien
    const grandTotalBiaya = Number(recordToSave.totalBiaya || 0);
    if (grandTotalBiaya > 0 && Array.isArray(empList)) {
      const pIdx = empList.findIndex(p => 
        (p.nikPabrik && recordToSave.nikPabrik && String(p.nikPabrik).toLowerCase() === String(recordToSave.nikPabrik).toLowerCase()) ||
        (p.nama && recordToSave.namaPasien && p.nama.toLowerCase() === recordToSave.namaPasien.toLowerCase())
      );
      if (pIdx !== -1) {
        const oldSaldo = parseInt(empList[pIdx].saldoObat) || 0;
        empList[pIdx].saldoObat = oldSaldo - grandTotalBiaya;
      }
    }

    // 3. Mark as pantauan if flagged
    if (recordToSave.isPantauan) {
      if (!db.pantauan) db.pantauan = [];
      const existIdx = db.pantauan.findIndex(p => 
        (p.nikPabrik && p.nikPabrik === recordToSave.nikPabrik) || 
        (p.namaPasien && p.namaPasien.toLowerCase() === recordToSave.namaPasien.toLowerCase())
      );
      const pantauanItem = {
        id: existIdx !== -1 ? db.pantauan[existIdx].id : ('PP-' + Date.now()),
        nikPabrik: recordToSave.nikPabrik,
        namaPasien: recordToSave.namaPasien,
        dept: recordToSave.dept || '-',
        keluhan: recordToSave.keluhan,
        asesmen: recordToSave.asesmen,
        status: 'AKTIF',
        tanggal: recordToSave.tanggal || new Date().toLocaleDateString('id-ID')
      };
      if (existIdx !== -1) {
        db.pantauan[existIdx] = pantauanItem;
      } else {
        db.pantauan.unshift(pantauanItem);
      }
    }

    // 4. Jadwal Kontrol auto-integrasi
    if (recordToSave.tanggalKontrol) {
      const cleanTgl = String(recordToSave.tanggalKontrol).trim();
      if (cleanTgl) {
        let targetHp = recordToSave.noHp || '';
        if (!targetHp && Array.isArray(empList)) {
          const emp = empList.find(p => 
            (p.nikPabrik && recordToSave.nikPabrik && String(p.nikPabrik).toLowerCase() === String(recordToSave.nikPabrik).toLowerCase()) ||
            (p.nama && recordToSave.namaPasien && p.nama.toLowerCase() === recordToSave.namaPasien.toLowerCase())
          );
          if (emp) targetHp = emp.hp || emp.noHp || emp.telepon || '';
        }

        const ktrItem = {
          id: 'KTR-' + Date.now() + '-' + Math.floor(Math.random() * 100),
          recordId: recordToSave.id,
          nikPabrik: recordToSave.nikPabrik || '',
          namaPasien: recordToSave.namaPasien || '',
          dept: recordToSave.dept || '-',
          noHp: targetHp,
          tanggalPeriksa: recordToSave.tanggal || new Date().toLocaleDateString('id-ID'),
          tanggalKontrol: cleanTgl,
          catatanKontrol: recordToSave.catatanKontrol || (recordToSave.izinSakit ? 'Evaluasi Akhir Istirahat Sakit (Surkes)' : (recordToSave.isPantauan ? 'Evaluasi Berkala Pasien Pantauan K3' : 'Kontrol Lanjutan Pengobatan')),
          asesmen: recordToSave.asesmen || 'Pemeriksaan Umum',
          isIzinSakit: !!recordToSave.izinSakit,
          isPantauan: !!recordToSave.isPantauan,
          pemeriksa: recordToSave.pemeriksa || 'Petugas Medis',
          status: 'MENUNGGU',
          created_at: new Date().toISOString()
        };

        const existKtr = kontrolList.findIndex(k => 
          k.status === 'MENUNGGU' && (
            (k.nikPabrik && recordToSave.nikPabrik && k.nikPabrik === recordToSave.nikPabrik) ||
            (k.namaPasien && recordToSave.namaPasien && k.namaPasien.toLowerCase() === recordToSave.namaPasien.toLowerCase())
          )
        );
        if (existKtr !== -1) {
          kontrolList[existKtr] = { ...kontrolList[existKtr], ...ktrItem, id: kontrolList[existKtr].id };
        } else {
          kontrolList.unshift(ktrItem);
        }
      }
    }

    db.records.unshift(recordToSave);
    syncedRecords.push(recordToSave);
    processedCount++;
  });

  saveKontrolPasien(kontrolList);
  writeDB(db);

  console.log(`📡 [OFFLINE SYNC] Sukses memproses ${processedCount} data antrean offline (${skippedDuplicates} duplikat dicegah).`);
  res.json({
    success: true,
    processedCount,
    skippedDuplicates,
    total: incomingRecords.length,
    syncedRecords
  });
});

// ============================================================
// WHATSAPP WEB ENGINE ENDPOINTS (BAILEYS MULTI-DEVICE)
// ============================================================

app.get(['/api/wa/sessions', '/api/wa/status'], (req, res) => {
  const result = {};
  Object.keys(whatsappService.sessions).forEach(k => {
    const s = whatsappService.sessions[k];
    result[k] = {
      id: s.id,
      sessionName: k,
      deviceName: s.deviceName,
      number: s.number,
      phone: s.number,
      status: s.status,
      isConnected: s.status === 'CONNECTED',
      battery: s.battery,
      qrDataUrl: s.qrDataUrl,
      lastSync: s.lastSync
    };
  });
  // Top-level helpers for backwards compatibility
  const defaultSession = result.klinik || { isConnected: false, status: 'DISCONNECTED' };
  result.isConnected = defaultSession.isConnected;
  result.phone = defaultSession.number || defaultSession.phone;
  result.status = defaultSession.status;
  result.sessionName = 'klinik';
  res.json(result);
});

app.get('/api/wa/qr', (req, res) => {
  const sessionType = req.query.sessionType || req.query.sessionName || 'klinik';
  const s = whatsappService.sessions[sessionType] || {};
  res.json({
    success: true,
    isConnected: s.status === 'CONNECTED',
    sessionName: sessionType,
    phone: s.number,
    qr: s.qrDataUrl,
    status: s.status
  });
});

app.post('/api/wa/qr', async (req, res) => {
  const sessionType = req.body.sessionType || req.body.sessionName || 'klinik';
  const s = whatsappService.sessions[sessionType] || {};

  // 1. Jika sudah connected, kirim status connected langsung
  if (s.status === 'CONNECTED') {
    return res.json({
      success: true,
      isConnected: true,
      sessionName: sessionType,
      phone: s.number
    });
  }

  // 2. Jika QR data URL sudah ada di memori, kirim seketika (instant, tanpa delay)!
  if (s.qrDataUrl) {
    return res.json({
      success: true,
      isConnected: false,
      sessionName: sessionType,
      qr: s.qrDataUrl
    });
  }

  // 3. Jika belum ada atau socket mati, inisialisasi session
  try {
    if (!s.sock || s.status === 'DISCONNECTED') {
      whatsappService.initSession(sessionType).catch(e => console.warn('Init WA session err:', e));
    }

    // Tunggu maksimal 4 detik sampai QR di-generate Baileys
    let waited = 0;
    while (waited < 4000 && !s.qrDataUrl && s.status !== 'CONNECTED') {
      await new Promise(r => setTimeout(r, 250));
      waited += 250;
    }

    res.json({
      success: true,
      isConnected: s.status === 'CONNECTED',
      sessionName: sessionType,
      phone: s.number,
      qr: s.qrDataUrl
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/wa/chats', (req, res) => {
  const sessionType = req.query.sessionType || req.query.sessionName || 'klinik';
  const chats = chatSessions.filter(c => !sessionType || c.sessionType === sessionType);
  let hasChanges = false;

  const formatted = chats.map(c => {
    const lastMsg = (c.messages && c.messages.length > 0) ? c.messages[c.messages.length - 1] : null;
    const phone = c.patientPhone || '';
    const cleanNum = phone.replace(/\D/g, '');
    const cleanPhoneForWA = cleanNum.startsWith('0') ? ('62' + cleanNum.slice(1)) : cleanNum;
    const jid = c.rawJid || (cleanPhoneForWA ? `${cleanPhoneForWA}@s.whatsapp.net` : `chat_${c.id}@s.whatsapp.net`);

    // Perbaiki jika nama masih 'Petugas' atau default
    if (!c.patientName || c.patientName.toLowerCase().startsWith('petugas') || c.patientName.startsWith('Pasien ')) {
      const allText = (c.messages || []).map(m => m.text || '').join(' ');
      const resolved = resolvePatientInfo(phone, c.rawJid, allText, c.patientName);
      if (resolved && resolved.nama && !resolved.nama.toLowerCase().startsWith('petugas')) {
        c.patientName = resolved.nama;
        if (resolved.nikPabrik && !c.nikPabrik) c.nikPabrik = resolved.nikPabrik;
        if (resolved.dept && (!c.dept || c.dept === '-')) c.dept = resolved.dept;
        hasChanges = true;
      }
    }

    let finalDisplayName = c.patientName;
    if (!finalDisplayName || finalDisplayName.toLowerCase().startsWith('petugas')) {
      finalDisplayName = phone ? `Pasien (${phone})` : (jid ? jid.split('@')[0] : 'Pasien');
    }

    return {
      ...c,
      id: c.id,
      jid: jid,
      name: finalDisplayName,
      phone: phone,
      lastMessage: lastMsg ? (lastMsg.text || (lastMsg.mediaType === 'image' ? '[Foto]' : '[Berkas Dokumen]')) : '',
      lastTimestamp: c.updatedAt || (lastMsg ? lastMsg.rawTime : Date.now()),
      unreadCount: c.unreadCount || 0,
      messages: (c.messages || []).map(m => ({
        ...m,
        fromMe: m.fromMe !== undefined ? m.fromMe : (m.sender === 'staff')
      }))
    };
  });

  if (hasChanges) {
    try { saveChatSessions(chatSessions); } catch (e) {}
  }

  res.json(formatted);
});

app.post('/api/wa/send', waUpload.single('file'), async (req, res) => {
  const sessionType = req.body.sessionType || req.body.sessionName || 'klinik';
  const text = req.body.text || req.body.message || '';
  let targetDest = req.body.targetPhone || req.body.phone || req.body.jid || '';

  if (!targetDest || (!text && !req.file && !req.body.mediaBase64)) {
    return res.status(400).json({ error: 'Nomor tujuan dan isi pesan / lampiran wajib diisi.' });
  }

  let options = {};
  let mediaUrl = null;
  let mediaType = req.body.mediaType || null;
  let fileName = req.body.fileName || null;

  if (req.file) {
    const isImage = (req.file.mimetype || '').startsWith('image/');
    mediaUrl = `/uploads/${req.file.filename}`;
    mediaType = isImage ? 'image' : 'document';
    fileName = req.file.originalname;
    options = {
      mediaBuffer: fs.readFileSync(req.file.path),
      mediaType: mediaType,
      fileName: fileName,
      mimetype: req.file.mimetype
    };
  } else if (req.body.mediaBase64) {
    try {
      const buffer = Buffer.from(req.body.mediaBase64.replace(/^data:.*?;base64,/, ''), 'base64');
      const cleanFileName = `out_${Date.now()}_${(fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, cleanFileName), buffer);
      mediaUrl = `/uploads/${cleanFileName}`;
      options = {
        mediaBuffer: buffer,
        mediaType: mediaType || 'document',
        fileName: fileName || cleanFileName,
        mimetype: mediaType === 'image' ? 'image/jpeg' : 'application/pdf'
      };
    } catch (bErr) {
      console.error('Error saving media attachment:', bErr);
    }
  }

  const result = await whatsappService.sendWhatsAppMessage(sessionType, targetDest, text, options);

  let cleanDigits = targetDest.replace(/\D/g, '');
  if (cleanDigits.startsWith('62')) cleanDigits = '0' + cleanDigits.slice(2);
  const suffix8 = cleanDigits.length >= 8 ? cleanDigits.slice(-8) : cleanDigits;

  let session = chatSessions.find(s => {
    if (s.sessionType !== sessionType) return false;
    if (s.rawJid && targetDest.includes('@') && s.rawJid === targetDest) return true;
    const sDigits = (s.patientPhone || '').replace(/\D/g, '');
    return (suffix8 && sDigits.endsWith(suffix8)) || s.patientPhone === cleanDigits || s.patientPhone === targetDest;
  });

  const timestamp = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

  const newMsg = {
    messageId: result.id || ('MSG-' + Date.now()),
    sender: 'staff',
    fromMe: true,
    staffName: 'Petugas Medis',
    text: text || (mediaType === 'image' ? '[Foto]' : '[Dokumen]'),
    mediaUrl: mediaUrl,
    mediaType: mediaType || null,
    fileName: fileName || null,
    timestamp: timestamp,
    rawTime: Date.now()
  };

  const rawJid = targetDest.includes('@') ? targetDest : `${cleanDigits.replace(/^0/, '62')}@s.whatsapp.net`;

  if (!session) {
    const resolved = resolvePatientInfo(cleanDigits || targetDest, rawJid, text, req.body.patientName);
    session = {
      id: 'CHAT-' + Date.now(),
      patientId: resolved.nikPabrik || ('PAS-' + Date.now().toString().slice(-4)),
      patientName: req.body.patientName || resolved.nama,
      patientPhone: cleanDigits || targetDest,
      nikPabrik: resolved.nikPabrik || '',
      dept: resolved.dept || '',
      rawJid: rawJid,
      sessionType: sessionType,
      updatedAt: Date.now(),
      unreadCount: 0,
      messages: [newMsg]
    };
    chatSessions.unshift(session);
  } else {
    if (!session.rawJid || session.rawJid.includes('@lid')) {
      session.rawJid = rawJid;
    }
    if (req.body.patientName) {
      session.patientName = req.body.patientName;
    } else if (!session.patientName || session.patientName.toLowerCase().startsWith('petugas')) {
      const resolved = resolvePatientInfo(cleanDigits || targetDest, rawJid, text, session.patientName);
      if (resolved && resolved.nama && !resolved.nama.toLowerCase().startsWith('petugas')) {
        session.patientName = resolved.nama;
      }
    }
    session.updatedAt = Date.now();
    session.messages.push(newMsg);
    const sIdx = chatSessions.indexOf(session);
    if (sIdx > 0) {
      chatSessions.splice(sIdx, 1);
      chatSessions.unshift(session);
    }
  }

  saveChatSessions(chatSessions);

  io.emit('wa_new_message', {
    chatId: session.id,
    sessionType: sessionType,
    message: newMsg,
    chatSession: session
  });

  res.json({ success: true, result, message: newMsg, chatSession: session });
});

app.post(['/api/wa/logout', '/api/wa/disconnect'], async (req, res) => {
  const sessionType = req.body.sessionType || req.body.sessionName || 'klinik';
  const clearChats = req.body.clearChats !== false; // Default true: sekali logout, otomatis clear chat!
  try {
    await whatsappService.logoutSession(sessionType);
    if (clearChats) {
      chatSessions = [];
      saveChatSessions(chatSessions);
      if (io) {
        io.emit('wa_chats_cleared', { sessionType, all: true });
      }
    }
    res.json({
      success: true,
      message: clearChats
        ? `WhatsApp berhasil Logout dan seluruh riwayat chat di dasbor telah dibersihkan.`
        : `Sesi ${sessionType} berhasil diputuskan.`
    });
  } catch (err) {
    console.error('[WA Logout] Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/wa/clear-chats', (req, res) => {
  const sessionType = req.body.sessionType || req.body.sessionName || 'klinik';
  const { chatId, jid, all } = req.body;

  try {
    if (all || (!chatId && !jid)) {
      chatSessions = [];
      saveChatSessions(chatSessions);
      if (io) {
        io.emit('wa_chats_cleared', { sessionType, all: true });
      }
      return res.json({ success: true, message: 'Seluruh riwayat chat di dasbor berhasil dibersihkan.' });
    }

    const cleanDigits = jid ? jid.replace(/\D/g, '') : '';
    const suffix8 = cleanDigits.length >= 8 ? cleanDigits.slice(-8) : cleanDigits;

    chatSessions = chatSessions.filter(c => {
      if (chatId && c.id === chatId) return false;
      if (jid && (c.rawJid === jid || c.jid === jid || c.patientPhone === jid)) return false;
      if (suffix8 && c.patientPhone && c.patientPhone.replace(/\D/g, '').endsWith(suffix8)) return false;
      return true;
    });

    saveChatSessions(chatSessions);
    if (io) {
      io.emit('wa_chats_cleared', { sessionType, chatId, jid });
    }
    return res.json({ success: true, message: 'Riwayat obrolan pasien ini berhasil dibersihkan.' });
  } catch (err) {
    console.error('[WA Clear Chats] Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/wa/read', (req, res) => {
  const { chatId, jid } = req.body;
  const cleanJidDigits = jid ? jid.replace(/\D/g, '') : '';
  const suffix8 = cleanJidDigits.length >= 8 ? cleanJidDigits.slice(-8) : cleanJidDigits;
  const session = chatSessions.find(s => {
    if (chatId && s.id === chatId) return true;
    if (jid && (s.rawJid === jid || (s.patientPhone && jid.includes(s.patientPhone)))) return true;
    if (suffix8 && s.patientPhone && s.patientPhone.replace(/\D/g, '').endsWith(suffix8)) return true;
    return false;
  });
  if (session) {
    session.unreadCount = 0;
    saveChatSessions(chatSessions);
  }
  res.json({ success: true });
});

app.post('/api/wa/read-all', (req, res) => {
  chatSessions.forEach(s => {
    s.unreadCount = 0;
  });
  saveChatSessions(chatSessions);
  res.json({ success: true, message: 'Semua obrolan ditandai sudah dibaca' });
});

app.post('/api/wa/test-send', async (req, res) => {
  const targetPhone = req.body.phone || '081291868456';
  const session = whatsappService.sessions?.klinik;
  const isConnected = session && session.sock && session.status === 'CONNECTED';

  if (!isConnected) {
    return res.json({
      success: false,
      isConnected: false,
      message: 'WhatsApp HP Klinik belum tertaut barcode. Silakan klik tombol "Tautkan HP" dan scan barcode QR terlebih dahulu untuk mengaktifkan koneksi.'
    });
  }

  const customText = req.body.message || `Halo dr. Dylan Fadhilah,\n\nIni adalah pesan pengujian otomatis dari Sistem Rekam Medis PT ATI & Klinik Nafila Medika.\n\nStatus Sesi: 🟢 TERHUBUNG (ONLINE)\nDomain Resmi: https://nafilamedika.my.id\nWaktu Kirim: ${new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB\n\nSistem WhatsApp siap digunakan untuk melayani pasien dan karyawan PT ATI.`;

  try {
    const result = await whatsappService.sendWhatsAppMessage('klinik', targetPhone, customText);
    return res.json({
      success: result.success,
      isConnected: true,
      realSent: result.realSent,
      target: targetPhone,
      message: result.success ? `Pesan tes berhasil dikirim ke ${targetPhone}!` : `Gagal mengirim pesan: ${result.error}`
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// MODUL PEMANTAUAN JANGKA PANJANG HSE & PROLANIS (SS 2 & SS 3)
// Mingguan (Vital/Biometrik) - Bulanan (Obat) - 3 Bulan (Lab Dinamis)
// ============================================================

app.get('/api/pantauan/longterm', (req, res) => {
  const db = readDB();
  const pantauanList = db.pantauan || [];
  const records = db.pantauan_records || [];
  const employees = db.employees || [];
  const patients = db.patients || [];

  // Sinkronkan info HP dan Dept terbaru dari database karyawan/pasien
  const enrichedList = pantauanList.map(item => {
    const key = (item.nikPabrik || item.namaPasien || '').trim().toLowerCase();
    const emp = employees.find(e => (e.nikPabrik || e.nik || '').trim().toLowerCase() === key || (e.nama || '').trim().toLowerCase() === key)
      || patients.find(p => (p.nikPabrik || p.nik || '').trim().toLowerCase() === key || (p.nama || '').trim().toLowerCase() === key)
      || {};

    const patientRecords = records.filter(r => (r.nikPabrik && r.nikPabrik === item.nikPabrik) || (r.namaPasien && r.namaPasien.toLowerCase() === (item.namaPasien || '').toLowerCase()));
    patientRecords.sort((a, b) => (b.rawTime || 0) - (a.rawTime || 0));

    return {
      ...item,
      noHp: item.noHp || emp.hp || emp.noHp || emp.telepon || '',
      dept: item.dept || emp.dept || emp.departemen || '-',
      jabatan: emp.jabatan || '-',
      historyCount: patientRecords.length,
      latestRecord: patientRecords[0] || null
    };
  });

  res.json({
    success: true,
    pantauan: enrichedList,
    records: records
  });
});

app.post('/api/pantauan/record', async (req, res) => {
  try {
    const db = readDB();
    if (!Array.isArray(db.pantauan_records)) db.pantauan_records = [];
    if (!Array.isArray(db.pantauan)) db.pantauan = [];

    const {
      nikPabrik,
      namaPasien,
      dept,
      noHp,
      pemeriksa,
      keluhan,
      mingguan = {},
      obatBulanan = {},
      lab3Bulan = {},
      catatanDokter,
      sendWa = true
    } = req.body;

    if (!namaPasien) {
      return res.status(400).json({ success: false, error: 'Nama pasien wajib diisi.' });
    }

    const now = new Date();
    const tanggalStr = now.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const jamStr = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    const newRecord = {
      id: 'PNT-' + Date.now(),
      nikPabrik: nikPabrik || '',
      namaPasien: namaPasien,
      dept: dept || '-',
      noHp: noHp || '',
      tanggal: tanggalStr,
      jam: jamStr,
      rawTime: Date.now(),
      pemeriksa: pemeriksa || 'Tim Medis & HSE PT ATI',
      keluhan: keluhan || '-',
      mingguan: {
        tensiSistol: Number(mingguan.tensiSistol) || null,
        tensiDiastol: Number(mingguan.tensiDiastol) || null,
        statusTensi: mingguan.statusTensi || 'Normal',
        nadi: Number(mingguan.nadi) || null,
        gulaDarah: Number(mingguan.gulaDarah) || null,
        tipeGula: mingguan.tipeGula || 'GDS',
        asamUrat: Number(mingguan.asamUrat) || null,
        kolesterol: Number(mingguan.kolesterol) || null,
        beratBadan: Number(mingguan.beratBadan) || null,
        tinggiBadan: Number(mingguan.tinggiBadan) || null,
        bmi: mingguan.bmi || null,
        lingkarPerut: Number(mingguan.lingkarPerut) || null,
        evaluasiLingkarPerut: mingguan.evaluasiLingkarPerut || '',
        deltaLingkarPerut: mingguan.deltaLingkarPerut !== undefined ? Number(mingguan.deltaLingkarPerut) : null,
        jadwalBerikutnya: mingguan.jadwalBerikutnya || null
      },
      obatBulanan: {
        ambilObat: Boolean(obatBulanan.ambilObat),
        daftarObat: Array.isArray(obatBulanan.daftarObat) ? obatBulanan.daftarObat : [],
        catatanObat: obatBulanan.catatanObat || '',
        jadwalAmbilBerikutnya: obatBulanan.jadwalAmbilBerikutnya || null
      },
      lab3Bulan: {
        adaCekLab: Boolean(lab3Bulan.adaCekLab),
        tanggalLab: lab3Bulan.tanggalLab || tanggalStr,
        kategoriPaket: lab3Bulan.kategoriPaket || 'umum',
        gdp: Number(lab3Bulan.gdp) || null,
        gd2pp: Number(lab3Bulan.gd2pp) || null,
        hba1c: Number(lab3Bulan.hba1c) || null,
        ldl: Number(lab3Bulan.ldl) || null,
        hdl: Number(lab3Bulan.hdl) || null,
        trigliserida: Number(lab3Bulan.trigliserida) || null,
        ureum: Number(lab3Bulan.ureum) || null,
        creatinin: Number(lab3Bulan.creatinin) || null,
        mikroalbumin: lab3Bulan.mikroalbumin || '',
        elektrolit: {
          natrium: Number(lab3Bulan.elektrolit?.natrium) || null,
          kalium: Number(lab3Bulan.elektrolit?.kalium) || null,
          klorida: Number(lab3Bulan.elektrolit?.klorida) || null
        },
        customLabs: Array.isArray(lab3Bulan.customLabs) ? lab3Bulan.customLabs : [],
        evaluasiLabStatus: lab3Bulan.evaluasiLabStatus || '',
        catatanLab: lab3Bulan.catatanLab || '',
        jadwalLabBerikutnya: lab3Bulan.jadwalLabBerikutnya || null
      },
      statusEvaluasiKlinis: req.body.statusEvaluasiKlinis || '',
      catatanDokter: catatanDokter || '',
      waSent: false,
      waSentAt: null
    };

    // Update Profil Pasien di db.pantauan
    let patientProfile = db.pantauan.find(p => (nikPabrik && p.nikPabrik === nikPabrik) || (p.namaPasien && p.namaPasien.toLowerCase() === namaPasien.toLowerCase()));
    if (!patientProfile) {
      patientProfile = {
        id: 'PP-' + Date.now(),
        nikPabrik: nikPabrik || '',
        namaPasien: namaPasien,
        dept: dept || '-',
        noHp: noHp || '',
        status: 'AKTIF',
        tanggal: tanggalStr
      };
      db.pantauan.push(patientProfile);
    }

    patientProfile.noHp = noHp || patientProfile.noHp || '';
    patientProfile.dept = dept || patientProfile.dept || '-';
    patientProfile.lastCheck = tanggalStr;
    patientProfile.jadwalMingguan = mingguan.jadwalBerikutnya || patientProfile.jadwalMingguan || null;
    patientProfile.jadwalObatBulanan = obatBulanan.jadwalAmbilBerikutnya || patientProfile.jadwalObatBulanan || null;
    patientProfile.jadwalLab3Bulan = lab3Bulan.jadwalLabBerikutnya || patientProfile.jadwalLab3Bulan || null;

    db.pantauan_records.unshift(newRecord);
    writeDB(db);

    // Kirim Notifikasi WhatsApp Otomatis ke Pasien jika No HP terisi
    let waResult = null;
    if (sendWa && (noHp || patientProfile.noHp)) {
      const destHp = noHp || patientProfile.noHp;
      const waMsg = buildPantauanWaMessage(newRecord);
      waResult = await whatsappService.sendWhatsAppMessage('klinik', destHp, waMsg);
      if (waResult && (waResult.success || waResult.realSent)) {
        newRecord.waSent = true;
        newRecord.waSentAt = new Date().toLocaleString('id-ID');
        writeDB(db);
      }
    }

    res.json({
      success: true,
      message: 'Data pemantauan jangka panjang berhasil disimpan.',
      record: newRecord,
      waResult
    });
  } catch (err) {
    console.error('Error saving pantauan record:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/pantauan/send-wa', async (req, res) => {
  const { recordId, customPhone } = req.body;
  const db = readDB();
  const records = db.pantauan_records || [];
  const rec = records.find(r => r.id === recordId);

  if (!rec) {
    return res.status(404).json({ success: false, error: 'Rekam pemantauan tidak ditemukan.' });
  }

  const destHp = customPhone || rec.noHp;
  if (!destHp) {
    return res.status(400).json({ success: false, error: 'Nomor WhatsApp pasien tidak tersedia.' });
  }

  const waMsg = buildPantauanWaMessage(rec);
  const waResult = await whatsappService.sendWhatsAppMessage('klinik', destHp, waMsg);

  if (waResult && (waResult.success || waResult.realSent)) {
    rec.waSent = true;
    rec.waSentAt = new Date().toLocaleString('id-ID');
    writeDB(db);
  }

  res.json({ success: true, waResult, message: 'Laporan pemantauan dikirim ke WhatsApp pasien.' });
});

// Helper: Format Pesan WhatsApp Rangkuman Pemantauan Jangka Panjang
function buildPantauanWaMessage(r) {
  const m = r.mingguan || {};
  const o = r.obatBulanan || {};
  const l = r.lab3Bulan || {};

  let text = `🏥 *EVALUASI PEMANTAUAN KESEHATAN KLINIK PT ATI*\n`;
  text += `_Program Pemantauan Jangka Panjang Tim HSE & Medis_\n\n`;
  text += `Halo Rekan *${r.namaPasien}* (${r.nikPabrik || '-'}),\n`;
  text += `Berikut rangkuman hasil evaluasi pemantauan kesehatan Anda:\n\n`;
  text += `🗓 *Tanggal Evaluasi:* ${r.tanggal} (${r.jam})\n`;
  text += `👨‍⚕️ *Pemeriksa:* ${r.pemeriksa}\n\n`;

  // Status Klinis
  if (r.statusEvaluasiKlinis) {
    let evalText = '';
    if (r.statusEvaluasiKlinis === 'rutin_membaik') evalText = '🟢 RUTIN KONTROL & PROGRES MEMBAIK (Target Tercapai)';
    else if (r.statusEvaluasiKlinis === 'rutin_belum_berubah') evalText = '🟡 RUTIN KONTROL - PERLU PENYESUAIAN TERAPI';
    else if (r.statusEvaluasiKlinis === 'tidak_rutin') evalText = '🔴 TIDAK RUTIN KONTROL / PERLU JEMPUT BOLA';
    else if (r.statusEvaluasiKlinis === 'tidak_terkontrol') evalText = '⚠️ TIDAK TERKONTROL / PERLU PERHATIAN KHUSUS';
    if (evalText) text += `📌 *Status Pemantauan HSE:* ${evalText}\n\n`;
  }

  text += `📊 *HASIL PEMERIKSAAN FISIK & RUTIN:*\n`;
  if (m.tensiSistol && m.tensiDiastol) {
    text += `• Tekanan Darah: *${m.tensiSistol}/${m.tensiDiastol} mmHg* (${m.statusTensi || 'Terpantau'})\n`;
  }
  if (m.nadi) text += `• Nadi: ${m.nadi} x/menit\n`;
  if (m.gulaDarah) text += `• Gula Darah (${m.tipeGula || 'GDS'}): *${m.gulaDarah} mg/dL*\n`;
  if (m.asamUrat) text += `• Asam Urat: *${m.asamUrat} mg/dL*\n`;
  if (m.kolesterol) text += `• Kolesterol Total: *${m.kolesterol} mg/dL*\n`;
  if (m.beratBadan) text += `• Berat Badan: ${m.beratBadan} kg ${m.bmi ? `(BMI: ${m.bmi})` : ''}\n`;
  if (m.lingkarPerut) {
    let lpDesc = `• Lingkar Perut: *${m.lingkarPerut} cm*`;
    if (m.deltaLingkarPerut !== null && m.deltaLingkarPerut !== undefined) {
      if (m.deltaLingkarPerut < 0) lpDesc += ` (🟢 Turun ${Math.abs(m.deltaLingkarPerut)} cm - Membaik)`;
      else if (m.deltaLingkarPerut > 0) lpDesc += ` (🔴 Bertambah +${m.deltaLingkarPerut} cm)`;
      else lpDesc += ` (Stabil)`;
    }
    text += lpDesc + `\n`;
  }

  if (o.ambilObat && Array.isArray(o.daftarObat) && o.daftarObat.length > 0) {
    text += `\n💊 *EVALUASI OBAT RUTIN BULANAN:*\n`;
    o.daftarObat.forEach(med => {
      let evalTag = '';
      if (med.evaluasi === 'turun') evalTag = ' ➔ [🟢 Penurunan Dosis]';
      else if (med.evaluasi === 'tambah') evalTag = ' ➔ [🟠 Tambah/Naik Dosis]';
      else if (med.evaluasi === 'stop') evalTag = ' ➔ [⚪ Dihentikan]';
      else if (med.evaluasi === 'tetap') evalTag = ' ➔ [🔵 Dosis Tetap]';
      text += `• *${med.nama || med.namaObat}* (${med.jumlah || med.qty || '-'} tab) - ${med.aturan || 'Sesuai resep'}${evalTag}\n`;
    });
    if (o.catatanObat) text += `  _Catatan Obat: ${o.catatanObat}_\n`;
  }

  if (l.adaCekLab) {
    text += `\n🧪 *HASIL LABORATORIUM PROLANIS / BERKALA:*\n`;
    if (l.gdp) text += `• Gula Darah Puasa (GDP): *${l.gdp} mg/dL*\n`;
    if (l.gd2pp) text += `• Gula Darah 2 Jam PP: *${l.gd2pp} mg/dL*\n`;
    if (l.hba1c) text += `• HbA1c: *${l.hba1c}%* ${l.hba1c < 7.0 ? '(🟢 Terkontrol)' : '(⚠️ Di atas target)'}\n`;
    if (l.ldl) text += `• Kolesterol LDL: *${l.ldl} mg/dL*\n`;
    if (l.hdl) text += `• Kolesterol HDL: *${l.hdl} mg/dL*\n`;
    if (l.trigliserida) text += `• Trigliserida: *${l.trigliserida} mg/dL*\n`;
    if (l.ureum) text += `• Ureum: *${l.ureum} mg/dL*\n`;
    if (l.creatinin) text += `• Creatinin: *${l.creatinin} mg/dL*\n`;
    if (l.mikroalbumin) text += `• Mikroalbumin/Protein Urine: *${l.mikroalbumin}*\n`;
    if (l.elektrolit && (l.elektrolit.natrium || l.elektrolit.kalium || l.elektrolit.klorida)) {
      text += `• Elektrolit: Na ${l.elektrolit.natrium || '-'} | K ${l.elektrolit.kalium || '-'} | Cl ${l.elektrolit.klorida || '-'} mmol/L\n`;
    }
    if (Array.isArray(l.customLabs) && l.customLabs.length > 0) {
      l.customLabs.forEach(cl => {
        text += `• ${cl.namaTes}: *${cl.hasil} ${cl.satuan || ''}* ${cl.rujukan ? `(Ref: ${cl.rujukan})` : ''}\n`;
      });
    }
    if (l.evaluasiLabStatus) {
      text += `  _Evaluasi Lab: ${l.evaluasiLabStatus}_\n`;
    }
    if (l.catatanLab) text += `  _Catatan Lab: ${l.catatanLab}_\n`;
  }

  if (r.catatanDokter) {
    text += `\n💡 *Anjuran & Saran Tim Medis:*\n_${r.catatanDokter}_\n`;
  }

  text += `\n📅 *JADWAL KONTROL BERIKUTNYA:*\n`;
  if (m.jadwalBerikutnya) text += `• Cek Rutin Mingguan: *${m.jadwalBerikutnya}*\n`;
  if (o.jadwalAmbilBerikutnya) text += `• Ambil Obat Rutin: *${o.jadwalAmbilBerikutnya}*\n`;
  if (l.jadwalLabBerikutnya) text += `• Cek Lab 3 Bulan: *${l.jadwalLabBerikutnya}*\n`;

  text += `\nTetap semangat menjaga pola hidup sehat! Apabila ada keluhan mendadak, segera kunjungi Tim Medis PT ATI.\n`;
  text += `_Salam Sehat, Tim Medis & HSE PT ATI_`;

  return text;
}

// ============================================================
// INTEGRASI VPS CLOUDFLARE & AUTO-REMINDER WA H-1 JADWAL KONTROL
// ============================================================
let VPS_CONFIG = {
  vps_url: "https://nafilamedika.my.id",
  mode: "auto"
};

function getVpsConfig() {
  try {
    const cfgPath = path.join(__dirname, 'config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed.vps_url) VPS_CONFIG.vps_url = parsed.vps_url.replace(/\/+$/, '');
      if (parsed.mode) VPS_CONFIG.mode = parsed.mode;
    }
  } catch (e) {}
  return VPS_CONFIG;
}

// Background Cron Scheduler: Pengingat Otomatis WhatsApp Pasien Kontrol & Pantauan
// Strictly sent 1 day before control (H-1) or day-of if morning (Jam 08:00 - 10:00 WIB)
let lastAutoReminderCheckTime = 0;
setInterval(async () => {
  try {
    const now = new Date();
    if (Date.now() - lastAutoReminderCheckTime < 15 * 60 * 1000) return;
    lastAutoReminderCheckTime = Date.now();

    const todayStr = now.toISOString().slice(0, 10);
    const besokDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const besokStr = besokDate.toISOString().slice(0, 10);

    const db = readDB();
    const empList = db.employees || db.patients || [];
    let kontrolList = loadKontrolPasien();
    let kontrolUpdated = false;

    // 1. Cek Jadwal Kontrol dari Pasien Poli & Surkes & Pantauan (kontrol_pasien.json)
    for (const k of kontrolList) {
      if (k.status !== 'MENUNGGU' || k.waReminderSent) continue;
      const tgl = String(k.tanggalKontrol || '').trim();
      if (!tgl) continue;

      const isHMinus1 = (tgl === besokStr);
      const isToday = (tgl === todayStr);

      if (isHMinus1 || isToday) {
        let destHp = k.noHp || k.noHpPasien || '';
        if (!destHp && Array.isArray(empList)) {
          const emp = empList.find(e => 
            (e.nikPabrik && k.nikPabrik && String(e.nikPabrik).toLowerCase() === String(k.nikPabrik).toLowerCase()) ||
            (e.nama && k.namaPasien && e.nama.toLowerCase() === k.namaPasien.toLowerCase())
          );
          if (emp) destHp = emp.hp || emp.noHp || emp.telepon || '';
        }

        if (destHp) {
          const waktuKet = isHMinus1 ? 'Besok' : 'Hari Ini';
          let reminderMsg = '';
          if (k.isIzinSakit) {
            reminderMsg = `🔔 *PENGINGAT KONTROL EVALUASI KERJA KLINIK PT ATI*\n\nHalo Rekan *${k.namaPasien}* (${k.nikPabrik || '-'}),\n\nMengingatkan jadwal kontrol evaluasi pasca istirahat sakit Anda di Klinik PT ATI adalah *${waktuKet}* (*${k.tanggalKontrol}*).\n📋 Catatan: ${k.catatanKontrol || 'Evaluasi kebugaran kerja'}\n\nSilakan datang ke klinik untuk pemeriksaan Fit to Work. Terima kasih!\n_Tim Medis & HSE PT ATI_`;
          } else if (k.isPantauan) {
            reminderMsg = `🔔 *PENGINGAT PEMANTAUAN KESEHATAN (K3) KLINIK PT ATI*\n\nHalo Rekan *${k.namaPasien}* (${k.nikPabrik || '-'}),\n\nMengingatkan jadwal pemeriksaan & pemantauan kesehatan rutin Anda di Klinik PT ATI adalah *${waktuKet}* (*${k.tanggalKontrol}*).\n📋 Evaluasi: ${k.catatanKontrol || 'Pemeriksaan tensi & evaluasi berkala'}\n\nMohon luangkan waktu singgah ke klinik. Terima kasih!\n_Tim Medis & HSE PT ATI_`;
          } else {
            reminderMsg = `🔔 *PENGINGAT JADWAL KONTROL BEROBAT KLINIK PT ATI*\n\nHalo Rekan *${k.namaPasien}* (${k.nikPabrik || '-'}),\n\nMengingatkan jadwal kontrol pengobatan Anda di Klinik PT ATI adalah *${waktuKet}* (*${k.tanggalKontrol}*).\n📋 Catatan: ${k.catatanKontrol || 'Evaluasi lanjutan pengobatan'}\n\nMohon hadir sesuai jadwal. Terima kasih!\n_Tim Medis & HSE PT ATI_`;
          }

          console.log(`📲 [Auto WA H-1] Mengirim pengingat kontrol ke ${k.namaPasien} (${destHp}) untuk tgl ${k.tanggalKontrol}...`);
          try {
            const sendRes = await whatsappService.sendWhatsAppMessage('klinik', destHp, reminderMsg);
            if (sendRes && (sendRes.success || sendRes.realSent)) {
              k.waReminderSent = true;
              k.waReminderSentAt = new Date().toISOString();
              kontrolUpdated = true;
            }
          } catch (waErr) {
            console.warn('[Auto WA H-1] Error sending:', waErr.message);
          }
          await new Promise(r => setTimeout(r, 2000));
        }
      }
    }

    if (kontrolUpdated) {
      saveKontrolPasien(kontrolList);
    }

    // 2. Cek Jadwal dari db.pantauan (Mingguan / Obat / Lab)
    const pantauan = db.pantauan || [];
    let pantauanUpdated = false;
    for (const p of pantauan) {
      if (p.status !== 'AKTIF' || !p.noHp) continue;

      if ((p.jadwalMingguan === besokStr || p.jadwalMingguan === todayStr) && p.lastWaMingguanSent !== p.jadwalMingguan) {
        const reminderMsg = `🔔 *PENGINGAT CEK KESEHATAN MINGGUAN KLINIK PT ATI*\n\nHalo Rekan *${p.namaPasien}*,\nMengingatkan bahwa jadwal pemeriksaan tensi darah dan evaluasi rutin mingguan Anda di Klinik PT ATI adalah pada *${p.jadwalMingguan}*.\n\nMohon luangkan waktu untuk singgah ke klinik. Terima kasih!\n_Tim Medis & HSE PT ATI_`;
        const res = await whatsappService.sendWhatsAppMessage('klinik', p.noHp, reminderMsg);
        if (res && (res.success || res.realSent)) {
          p.lastWaMingguanSent = p.jadwalMingguan;
          pantauanUpdated = true;
        }
        await new Promise(r => setTimeout(r, 2000));
      }

      if ((p.jadwalObatBulanan === besokStr || p.jadwalObatBulanan === todayStr) && p.lastWaObatSent !== p.jadwalObatBulanan) {
        const medMsg = `💊 *PENGINGAT AMBIL OBAT RUTIN KLINIK PT ATI*\n\nHalo Rekan *${p.namaPasien}*,\nJadwal pengambilan obat rutin bulanan Anda jatuh tempo pada *${p.jadwalObatBulanan}*.\n\nSilakan ambil resep obat rutin Anda di Klinik PT ATI agar terapi tetap berkesinambungan.\n_Tim Medis & HSE PT ATI_`;
        const res = await whatsappService.sendWhatsAppMessage('klinik', p.noHp, medMsg);
        if (res && (res.success || res.realSent)) {
          p.lastWaObatSent = p.jadwalObatBulanan;
          pantauanUpdated = true;
        }
        await new Promise(r => setTimeout(r, 2000));
      }

      if ((p.jadwalLab3Bulan === besokStr || p.jadwalLab3Bulan === todayStr) && p.lastWaLabSent !== p.jadwalLab3Bulan) {
        const labMsg = `🧪 *PENGINGAT EVALUASI LAB 3 BULANAN KLINIK PT ATI*\n\nHalo Rekan *${p.namaPasien}*,\nMengingatkan jadwal cek laboratorium berkala 3 bulanan Anda (HbA1c / Fungsi Ginjal / Elektrolit) pada *${p.jadwalLab3Bulan}*.\n\nSilakan koordinasikan dengan Tim Medis Klinik PT ATI. Terima kasih!\n_Tim Medis & HSE PT ATI_`;
        const res = await whatsappService.sendWhatsAppMessage('klinik', p.noHp, labMsg);
        if (res && (res.success || res.realSent)) {
          p.lastWaLabSent = p.jadwalLab3Bulan;
          pantauanUpdated = true;
        }
        await new Promise(r => setTimeout(r, 2000));
      }
    }

    if (pantauanUpdated) {
      writeDB(db);
    }
  } catch (autoErr) {
    console.warn('[Auto Reminder WA] Error in scheduler:', autoErr.message);
  }
}, 15 * 60 * 1000); // Check every 15 minutes

// ============================================================
// VPS CLOUDFLARE SYNC ENDPOINTS
// ============================================================
app.get('/api/vps/status', async (req, res) => {
  const cfg = getVpsConfig();
  let vpsOnline = false;
  let latencyMs = 0;
  try {
    const t0 = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch(`${cfg.vps_url}/api/kontrol`, { signal: controller.signal });
    clearTimeout(timeout);
    if (resp.ok) {
      vpsOnline = true;
      latencyMs = Date.now() - t0;
    }
  } catch (e) {
    vpsOnline = false;
  }
  res.json({
    configuredUrl: cfg.vps_url,
    mode: cfg.mode,
    online: vpsOnline,
    latencyMs
  });
});

app.post('/api/vps/sync', async (req, res) => {
  const cfg = getVpsConfig();
  const db = readDB();
  const localRecords = db.records || [];

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    
    // 1. Push local records ke VPS
    const pushRes = await fetch(`${cfg.vps_url}/api/records/offline-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: localRecords.slice(0, 100) }),
      signal: controller.signal
    });
    clearTimeout(timeout);

    let pushData = {};
    if (pushRes.ok) {
      pushData = await pushRes.json();
    }

    // 2. Tarik master data terbaru dari VPS jika perlu
    let pulledCount = 0;
    try {
      const getRes = await fetch(`${cfg.vps_url}/api/records?limit=100`, { cache: 'no-store' });
      if (getRes.ok) {
        const vpsRecords = await getRes.json();
        const vpsList = Array.isArray(vpsRecords) ? vpsRecords : (vpsRecords.records || []);
        vpsList.forEach(vr => {
          if (!vr || !vr.id) return;
          const exist = db.records.find(lr => lr.id === vr.id);
          if (!exist) {
            db.records.push(vr);
            pulledCount++;
          }
        });
        if (pulledCount > 0) {
          writeDB(db);
        }
      }
    } catch (pullErr) {
      console.warn('[VPS Sync] Pull warning:', pullErr.message);
    }

    res.json({
      success: true,
      vpsUrl: cfg.vps_url,
      pushedCount: pushData.savedCount || 0,
      pulledCount,
      message: 'Sinkronisasi offline dengan Cloud VPS berhasil'
    });
  } catch (syncErr) {
    console.warn('[VPS Sync] Error:', syncErr.message);
    res.status(502).json({
      success: false,
      error: 'Tidak dapat terhubung ke VPS: ' + syncErr.message,
      vpsUrl: cfg.vps_url
    });
  }
});

// ============================================================
// JADWAL KONTROL PASIEN ENDPOINTS (TERINTEGRASI POLI & DHSE)
// ============================================================

app.get('/api/kontrol', (req, res) => {
  const list = loadKontrolPasien();
  const todayStr = new Date().toISOString().split('T')[0];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  let hariIniCount = 0;
  let besokCount = 0;
  let mendatangCount = 0;
  let izinSakitCount = 0;
  let pantauanCount = 0;

  list.forEach(k => {
    const tgl = k.tanggalKontrol || '';
    const isMenunggu = (k.status || '').toUpperCase() === 'MENUNGGU';
    if (isMenunggu) {
      if (tgl === todayStr) hariIniCount++;
      else if (tgl === tomorrowStr) besokCount++;
      else if (tgl > todayStr) mendatangCount++;
    }
    if (k.isIzinSakit) izinSakitCount++;
    if (k.isPantauan) pantauanCount++;
  });

  // Urutkan jadwal: Yang MENUNGGU lebih dulu, lalu terdekat berdasarkan tanggal
  list.sort((a, b) => {
    const aWait = (a.status || '').toUpperCase() === 'MENUNGGU';
    const bWait = (b.status || '').toUpperCase() === 'MENUNGGU';
    if (aWait && !bWait) return -1;
    if (!aWait && bWait) return 1;
    return (a.tanggalKontrol || '').localeCompare(b.tanggalKontrol || '');
  });

  res.json({
    list,
    stats: {
      hariIni: hariIniCount,
      besok: besokCount,
      mendatang: mendatangCount,
      totalMendatang: hariIniCount + besokCount + mendatangCount,
      izinSakit: izinSakitCount,
      pantauan: pantauanCount,
      totalSemua: list.length
    }
  });
});

app.post('/api/kontrol', (req, res) => {
  const nikVal = req.body.nikPabrik || req.body.npkPabrik || '';
  const namaVal = req.body.namaPasien || '';
  const deptVal = req.body.dept || req.body.departemen || '-';
  const hpVal = req.body.noHp || req.body.noHpPasien || '';
  const tglVal = req.body.tanggalKontrol || '';
  const notesVal = req.body.catatanKontrol || req.body.catatan || 'Kontrol rutin pengobatan';
  const diagVal = req.body.asesmen || req.body.diagnosa || 'Pemeriksaan Umum';

  if (!namaVal || !tglVal) {
    return res.status(400).json({ error: 'Nama pasien dan tanggal kontrol wajib diisi.' });
  }

  const list = loadKontrolPasien();
  const newKtr = {
    id: 'KTR-' + Date.now(),
    nikPabrik: nikVal,
    npkPabrik: nikVal,
    namaPasien: namaVal,
    dept: deptVal,
    departemen: deptVal,
    noHp: hpVal,
    noHpPasien: hpVal,
    tanggalPeriksa: req.body.tanggalPeriksa || new Date().toLocaleDateString('id-ID'),
    tanggalKontrol: String(tglVal).trim(),
    catatanKontrol: notesVal,
    catatan: notesVal,
    asesmen: diagVal,
    diagnosa: diagVal,
    isIzinSakit: !!(req.body.isIzinSakit || req.body.kategori === 'izinSakit'),
    isPantauan: !!(req.body.isPantauan || req.body.kategori === 'pantauan'),
    pemeriksa: req.body.pemeriksa || 'Petugas Medis',
    status: 'MENUNGGU',
    created_at: new Date().toISOString()
  };

  list.unshift(newKtr);
  saveKontrolPasien(list);
  res.status(201).json(newKtr);
});

// Laporan DHSE (Departemen K3/HSE PT ATI) - HARUS sebelum route /:id
app.get('/api/kontrol/laporan-dhse', (req, res) => {
  const list = loadKontrolPasien();
  const { startDate, endDate, kategori, dept } = req.query;

  let filtered = list.filter(k => k.isIzinSakit || k.isPantauan);

  if (startDate) {
    filtered = filtered.filter(k => (k.tanggalKontrol || k.tanggalPeriksa) >= startDate);
  }
  if (endDate) {
    filtered = filtered.filter(k => (k.tanggalKontrol || k.tanggalPeriksa) <= endDate);
  }
  if (kategori === 'izinSakit') {
    filtered = filtered.filter(k => k.isIzinSakit);
  } else if (kategori === 'pantauan') {
    filtered = filtered.filter(k => k.isPantauan);
  }
  if (dept) {
    filtered = filtered.filter(k => (k.dept || '').toLowerCase().includes(dept.toLowerCase()));
  }

  res.json({
    total: filtered.length,
    izinSakitCount: filtered.filter(k => k.isIzinSakit).length,
    pantauanCount: filtered.filter(k => k.isPantauan).length,
    data: filtered
  });


app.put('/api/kontrol/:id', (req, res) => {
  const list = loadKontrolPasien();
  const targetId = String(req.params.id);
  const idx = list.findIndex(k => String(k.id) === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Jadwal kontrol tidak ditemukan.' });
  }

  list[idx] = { 
    ...list[idx], 
    ...req.body,
    updated_at: new Date().toISOString()
  };
  saveKontrolPasien(list);
  res.json(list[idx]);
});

app.delete('/api/kontrol/:id', (req, res) => {
  let list = loadKontrolPasien();
  const targetId = String(req.params.id);
  const initialLen = list.length;
  list = list.filter(k => String(k.id) !== targetId);
  if (list.length === initialLen) {
    return res.status(404).json({ error: 'Jadwal kontrol tidak ditemukan.' });
  }
  saveKontrolPasien(list);
  res.json({ success: true, message: 'Jadwal kontrol berhasil dihapus.' });
});
});

// Catch-all: serve index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`=================================================`);
  console.log(`Mobile Klinik System PT ATI running on port ${PORT}`);
  console.log(`- Akses Lokal:  http://localhost:${PORT}`);
  console.log(`- Akses Wi-Fi:  http://10.125.149.122:${PORT} (atau sesuaikan IP Wi-Fi Anda)`);
  console.log(`System status: READY & SECURE (Multi-Device WA & Offline Sync Active)`);
  console.log(`=================================================`);

  // Start WhatsApp Engine
  whatsappService.initEngine().catch(e => {
    console.error('[WhatsApp Engine] Inisialisasi awal error:', e.message);
  });
});
