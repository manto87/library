/* Libreria di casa — web app */
'use strict';

// ---------------- stato ----------------
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage pieno o non disponibile */ } }
};

let cfg = LS.get('cfg', { url: '', key: '', name: '' });
let data = LS.get('data', { libri: [], ripiani: [], proprietari: ['Enrico', 'Moglie', 'Figlie', 'Famiglia'] });
let queue = LS.get('queue', []);
let prefs = LS.get('prefs', { curRipiano: '', curProprietario: '', autoSave: false });
let session = [];
let editing = null;          // libro in modifica (null = nuovo)
let scanner = null;
let scanning = false;
let lastCode = '', lastCodeAt = 0;
let audioCtx = null;
let flushing = false;
let inflight = null;       // operazione in corso di invio

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function saveData() { LS.set('data', data); }
function saveQueue() { LS.set('queue', queue); updateBadge(); }
function savePrefs() { LS.set('prefs', prefs); }

function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

function beep() {
  try {
    if (!audioCtx) return;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 1200; g.gain.value = 0.08;
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.08);
  } catch (e) { /* nessun audio */ }
  if (navigator.vibrate) navigator.vibrate(60);
}

// ---------------- API ----------------
async function api(action, payload = {}) {
  if (!cfg.url || !cfg.key) throw new Error('App non configurata');
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita il preflight CORS
    body: JSON.stringify(Object.assign({ key: cfg.key, action }, payload)),
    redirect: 'follow'
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  if (!j.ok) { const e = new Error(j.error || 'Errore'); e.server = true; throw e; }
  return j.data;
}

async function loadAll(silent) {
  if (!cfg.url) return;
  try {
    const d = await api('init');
    data = d;
    // i libri aggiunti offline e non ancora inviati restano visibili
    queue.forEach(op => {
      if (op.action === 'add') data.libri.push(op.book);
      if (op.action === 'addMany') op.books.forEach(b => data.libri.push(b));
    });
    saveData();
    renderAll();
    if (!silent) toast('Archivio aggiornato: ' + data.libri.length + ' libri');
  } catch (e) {
    if (!silent) toast('Non riesco a leggere l\'archivio: ' + e.message, 3500);
  }
}

// coda delle modifiche: ogni operazione viene inviata in ordine, e se manca la rete resta in attesa
function enqueue(op) { queue.push(op); saveQueue(); flush(); }

async function flush() {
  if (flushing || !queue.length || !cfg.url) return;
  flushing = true;
  try {
    while (queue.length) {
      const op = queue[0];
      inflight = op;
      try {
        if (op.action === 'addMany') {
          const saved = await api('addMany', { books: op.books.map(stripLocal) });
          op.books.forEach((b, i) => { if (saved[i]) replaceTempId(b.id, saved[i]); });
        } else if (op.action === 'add') {
          const saved = await api('add', { book: stripLocal(op.book) });
          replaceTempId(op.book.id, saved);
        } else if (op.action === 'update') {
          const saved = await api('update', { book: stripLocal(op.book) });
          const i = data.libri.findIndex(b => b.id === saved.id);
          if (i >= 0) data.libri[i] = saved;
        } else if (op.action === 'delete') {
          await api('delete', { id: op.id });
        } else if (op.action === 'addRipiano') {
          await api('addRipiano', { ripiano: op.ripiano });
        }
        queue = queue.filter(x => x !== op);
        saveQueue(); saveData();
      } catch (e) {
        if (e.server && /non trovato/i.test(e.message)) { queue = queue.filter(x => x !== op); saveQueue(); continue; }
        if (e.server) toast('Errore dal foglio: ' + e.message, 4000);
        break; // rete assente o errore: riprovo più tardi
      }
    }
  } finally {
    flushing = false;
    inflight = null;
    renderAll();
  }
}

function stripLocal(b) { const c = Object.assign({}, b); delete c._local; return c; }

function replaceTempId(tempId, saved) {
  const i = data.libri.findIndex(b => b.id === tempId);
  if (i >= 0) data.libri[i] = saved;
  else queue.push({ action: 'delete', id: saved.id }); // eliminato mentre era in invio
  queue.forEach(op => {
    if (op.book && op.book.id === tempId) op.book.id = saved.id;
    if (op.id === tempId) op.id = saved.id;
  });
  session.forEach(s => { if (s.id === tempId) s.id = saved.id; });
}

function updateBadge() {
  const b = $('queueBadge');
  b.textContent = queue.length;
  b.classList.toggle('hidden', !queue.length);
}

// ---------------- ISBN ----------------
function isValidIsbn13(code) {
  if (!/^97[89]\d{10}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (+code[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === +code[12];
}

function isbn10to13(isbn10) {
  const core = '978' + isbn10.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (+core[i]) * (i % 2 ? 3 : 1);
  return core + ((10 - (sum % 10)) % 10);
}

function normalizeIsbn(raw) {
  const s = String(raw || '').replace(/[^0-9X]/gi, '').toUpperCase();
  if (s.length === 10) return isbn10to13(s);
  return s;
}

async function fetchJson(url, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function fromGoogle(v) {
  const i = v.volumeInfo || {};
  const img = (i.imageLinks && (i.imageLinks.thumbnail || i.imageLinks.smallThumbnail)) || '';
  const ids = i.industryIdentifiers || [];
  const isbn13 = (ids.find(x => x.type === 'ISBN_13') || {}).identifier || '';
  const isbn10 = (ids.find(x => x.type === 'ISBN_10') || {}).identifier || '';
  return {
    titolo: [i.title, i.subtitle].filter(Boolean).join(': '),
    autore: (i.authors || []).join(', '),
    editore: i.publisher || '',
    anno: (i.publishedDate || '').slice(0, 4),
    copertina: img.replace('http://', 'https://').replace('&edge=curl', ''),
    isbn: isbn13 || (isbn10 ? isbn10to13(isbn10) : '')
  };
}

async function lookupIsbn(isbn) {
  // 1) Google Books
  try {
    const j = await fetchJson('https://www.googleapis.com/books/v1/volumes?q=isbn:' + isbn);
    if (j.items && j.items.length) {
      const r = fromGoogle(j.items[0]);
      if (r.titolo) return Object.assign(r, { isbn });
    }
  } catch (e) { /* passo alla fonte successiva */ }
  // 2) Open Library
  try {
    const j = await fetchJson('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn + '&format=json&jscmd=data');
    const b = j['ISBN:' + isbn];
    if (b && b.title) {
      return {
        isbn,
        titolo: [b.title, b.subtitle].filter(Boolean).join(': '),
        autore: (b.authors || []).map(a => a.name).join(', '),
        editore: (b.publishers || []).map(p => p.name).join(', '),
        anno: ((b.publish_date || '').match(/\d{4}/) || [''])[0],
        copertina: (b.cover && (b.cover.medium || b.cover.small)) || ''
      };
    }
  } catch (e) { /* nessun risultato */ }
  return null;
}

async function searchByTitle(q) {
  const j = await fetchJson('https://www.googleapis.com/books/v1/volumes?maxResults=8&q=' + encodeURIComponent(q));
  return (j.items || []).map(fromGoogle).filter(r => r.titolo);
}

// ---------------- scanner ----------------
async function startScanner() {
  if (!window.Html5Qrcode) { toast('Libreria scanner non caricata'); return; }
  try {
    if (!audioCtx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* ok */ }
  if (!scanner) {
    const F = window.Html5QrcodeSupportedFormats;
    scanner = new Html5Qrcode('reader', {
      formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A],
      verbose: false,
      experimentalFeatures: { useBarCodeDetectorIfSupported: true }
    });
  }
  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        fps: 12,
        // area di lettura larga e bassa, adatta ai codici a barre lineari
        qrbox: (w, h) => ({ width: Math.floor(w * 0.9), height: Math.floor(Math.max(80, Math.min(h * 0.45, w * 0.45))) }),
        aspectRatio: 1.7777778,
        disableFlip: true,
        // risoluzione più alta del default: su iPhone le barre sottili diventano leggibili
        videoConstraints: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        }
      },
      onScan,
      () => {}
    );
    scanning = true;
    $('scanToggle').textContent = 'Ferma scanner';
    setupCamControls();
  } catch (e) {
    toast('Fotocamera non disponibile: ' + (e.message || e), 4000);
  }
}

function setupCamControls() {
  let caps = {};
  try { caps = scanner.getRunningTrackCapabilities() || {}; } catch (e) { caps = {}; }
  const box = $('camControls');
  let any = false;
  // zoom: con lo zoom si tiene il libro più lontano, dove l'iPhone mette a fuoco
  if (caps.zoom && caps.zoom.max > caps.zoom.min) {
    const z = $('zoom');
    z.min = caps.zoom.min; z.max = Math.min(caps.zoom.max, 5); z.step = caps.zoom.step || 0.1;
    const wanted = Math.min(Math.max(prefs.zoom || 2, +z.min), +z.max);
    z.value = wanted;
    applyZoom(wanted);
    $('zoomWrap').classList.remove('hidden');
    any = true;
  } else {
    $('zoomWrap').classList.add('hidden');
  }
  if (caps.torch) { $('torchBtn').classList.remove('hidden'); $('torchBtn').classList.remove('on'); any = true; }
  else $('torchBtn').classList.add('hidden');
  box.classList.toggle('hidden', !any);
}

function applyZoom(v) {
  $('zoomVal').textContent = (+v).toFixed(1) + '×';
  try { scanner.applyVideoConstraints({ advanced: [{ zoom: +v }] }).catch(() => {}); } catch (e) { /* non supportato */ }
}

async function toggleTorch() {
  const btn = $('torchBtn');
  const on = !btn.classList.contains('on');
  try {
    await scanner.applyVideoConstraints({ advanced: [{ torch: on }] });
    btn.classList.toggle('on', on);
  } catch (e) { toast('Torcia non disponibile'); }
}

// ---- lettura da foto: usa la fotocamera nativa dell'iPhone (messa a fuoco e risoluzione piene)
let fileScanner = null;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Immagine non leggibile'));
    img.src = URL.createObjectURL(file);
  });
}

function imageVariants(img) {
  // versioni ridimensionate (e ruotata) della foto: ZXing lavora meglio su 1200-1600 px che su 12 MP
  const out = [];
  const make = (maxSide, rotate) => {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = rotate ? h : w; c.height = rotate ? w : h;
    const ctx = c.getContext('2d');
    if (rotate) { ctx.translate(h, 0); ctx.rotate(Math.PI / 2); }
    ctx.drawImage(img, 0, 0, w, h);
    return c;
  };
  out.push(make(1600, false), make(1100, false), make(1600, true));
  return out;
}

function canvasToFile(c) {
  return new Promise(res => c.toBlob(b => res(new File([b], 'barcode.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92));
}

async function scanPhoto(file) {
  if (!file) return;
  const wasScanning = scanning;
  if (wasScanning) await stopScanner();
  if (!fileScanner) {
    const F = window.Html5QrcodeSupportedFormats;
    fileScanner = new Html5Qrcode('reader-file', { formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A], verbose: false });
  }
  $('scanHint').textContent = 'Leggo la foto…';
  let code = null;
  try {
    const img = await loadImage(file);
    for (const c of imageVariants(img)) {
      try { code = await fileScanner.scanFile(await canvasToFile(c), false); if (code) break; } catch (e) { /* provo la variante successiva */ }
    }
    URL.revokeObjectURL(img.src);
  } catch (e) { /* immagine non valida */ }
  $('scanHint').textContent = 'Tieni il libro a 20-25 cm, codice orizzontale e ben illuminato';
  if (!code) { toast('Nessun codice trovato: avvicinati, riempi la foto con il barcode e riprova', 3500); return; }
  lastCode = ''; // permetto di rileggere lo stesso codice
  await onScan(code);
}

async function stopScanner() {
  if (scanner && scanning) { try { await scanner.stop(); } catch (e) { /* già fermo */ } }
  scanning = false;
  $('scanToggle').textContent = 'Avvia scanner';
  $('camControls').classList.add('hidden');
}

function pauseScanner() { if (scanner && scanning) { try { scanner.pause(true); } catch (e) { /* ok */ } } }
function resumeScanner() { if (scanner && scanning) { try { scanner.resume(); } catch (e) { /* ok */ } } }

async function onScan(text) {
  const code = String(text).trim();
  const now = Date.now();
  if (code === lastCode && now - lastCodeAt < 4000) return;
  lastCode = code; lastCodeAt = now;
  if (!$('sheet').classList.contains('hidden') || !$('spineSheet').classList.contains('hidden')) return;

  let isbn = code;
  if (code.length === 12) isbn = '0' + code; // UPC-A
  if (!isValidIsbn13(isbn)) {
    toast('Questo non è un ISBN (' + code + '). Usa "Senza barcode".', 3000);
    return;
  }
  beep();
  pauseScanner();
  await handleIsbn(isbn);
}

async function handleIsbn(isbn) {
  if (!prefs.curRipiano) { toast('Prima scegli o crea il ripiano corrente'); resumeScanner(); return; }
  const dup = data.libri.filter(b => b.isbn === isbn);
  $('scanHint').textContent = 'Cerco ' + isbn + '…';
  const info = await lookupIsbn(isbn);
  $('scanHint').textContent = 'Tieni il libro a 20-25 cm, codice orizzontale e ben illuminato';
  const book = Object.assign({ isbn, titolo: '', autore: '', editore: '', anno: '', copertina: '' }, info || {});

  if (!dup.length && info && prefs.autoSave) {
    addBook(book);
    toast('Salvato: ' + book.titolo);
    resumeScanner();
    return;
  }
  openSheet(book, { isNew: true, duplicates: dup, notFound: !info });
}

// ---------------- libri ----------------
function addBook(fields) {
  const b = Object.assign({
    id: 'tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    isbn: '', titolo: '', autore: '', editore: '', anno: '',
    proprietario: prefs.curProprietario || '', ripiano: prefs.curRipiano || '',
    note: '', copertina: '', aggiuntoIl: new Date().toISOString(), aggiuntoDa: cfg.name || '', _local: true
  }, fields);
  data.libri.push(b);
  session.unshift(b);
  saveData();
  enqueue({ action: 'add', book: b });
  renderSession();
  return b;
}

function updateBook(b) {
  const i = data.libri.findIndex(x => x.id === b.id);
  if (i >= 0) data.libri[i] = b;
  saveData();
  const pend = findPendingAdd(b.id);
  if (pend) {
    if (pend.op.action === 'add') pend.op.book = b; else pend.op.books[pend.idx] = b;
    saveQueue(); flush();
  } else enqueue({ action: 'update', book: b });
  renderAll();
}

// un libro ancora da inviare (non già in volo) dentro un'operazione add o addMany
function findPendingAdd(id) {
  for (const op of queue) {
    if (op === inflight) continue;
    if (op.action === 'add' && op.book.id === id) return { op, idx: 0 };
    if (op.action === 'addMany') { const idx = op.books.findIndex(x => x.id === id); if (idx >= 0) return { op, idx }; }
  }
  return null;
}

function deleteBook(b) {
  data.libri = data.libri.filter(x => x.id !== b.id);
  session = session.filter(x => x.id !== b.id);
  saveData();
  const pend = findPendingAdd(b.id);
  if (pend && pend.op.action === 'addMany') {
    pend.op.books.splice(pend.idx, 1);
    if (!pend.op.books.length) queue = queue.filter(op => op !== pend.op);
  }
  queue = queue.filter(op => op === inflight || !(op.book && op.book.id === b.id));
  if (String(b.id).startsWith('tmp-')) saveQueue(); // mai arrivato al foglio, o lo cancella replaceTempId
  else enqueue({ action: 'delete', id: b.id });
  renderAll();
}

// ---------------- foglio modale ----------------
function fillSelect(sel, items, value, emptyLabel) {
  sel.innerHTML = (emptyLabel !== undefined ? '<option value="">' + esc(emptyLabel) + '</option>' : '') +
    items.map(it => '<option value="' + esc(it.value) + '">' + esc(it.label) + '</option>').join('');
  sel.value = value || '';
}

function ripianoItems() {
  const codes = new Map();
  data.ripiani.forEach(r => codes.set(r.codice, r));
  data.libri.forEach(b => { if (b.ripiano && !codes.has(b.ripiano)) codes.set(b.ripiano, { codice: b.ripiano }); });
  return [...codes.values()]
    .sort((a, b) => a.codice.localeCompare(b.codice, 'it', { numeric: true }))
    .map(r => ({ value: r.codice, label: r.codice + (r.stanza ? ' · ' + r.stanza : '') }));
}
function proprietarioItems() { return data.proprietari.map(p => ({ value: p, label: p })); }

function openSheet(book, opts = {}) {
  editing = opts.isNew ? null : book;
  $('sheetTitle').textContent = opts.isNew ? (opts.notFound && book.isbn ? 'Non trovato: inserisci a mano' : 'Nuovo libro') : 'Modifica libro';
  $('fTitolo').value = book.titolo || '';
  $('fAutore').value = book.autore || '';
  $('fEditore').value = book.editore || '';
  $('fAnno').value = book.anno || '';
  $('fIsbn').value = book.isbn || '';
  $('fNote').value = book.note || '';
  setCover(book.copertina);
  fillSelect($('fRipiano'), ripianoItems(), book.ripiano || prefs.curRipiano, '—');
  fillSelect($('fProprietario'), proprietarioItems(), book.proprietario || prefs.curProprietario, '—');
  $('fDelete').classList.toggle('hidden', !!opts.isNew);
  $('fSearchTitle').classList.toggle('hidden', !opts.isNew);
  $('fCoverRead').classList.toggle('hidden', !data.vision);
  $('titleResults').classList.add('hidden');
  $('titleResults').innerHTML = '';

  const dw = $('dupWarn');
  if (opts.duplicates && opts.duplicates.length) {
    const d = opts.duplicates[0];
    dw.innerHTML = 'Questo libro è già in archivio' + (opts.duplicates.length > 1 ? ' (' + opts.duplicates.length + ' copie)' : '') +
      ': ripiano <b>' + esc(d.ripiano || '—') + '</b>' + (d.proprietario ? ', di ' + esc(d.proprietario) : '') + '.' +
      '<div class="row"><button class="btn small secondary" id="dupMove">Sposta nel ripiano corrente</button></div>' +
      '<div class="hint">Oppure premi Salva per registrare un\'altra copia.</div>';
    dw.classList.remove('hidden');
    $('dupMove').onclick = () => {
      updateBook(Object.assign({}, d, { ripiano: prefs.curRipiano }));
      toast('Spostato in ' + prefs.curRipiano);
      closeSheet();
    };
  } else {
    dw.classList.add('hidden');
    dw.innerHTML = '';
  }
  $('sheet').dataset.cover = book.copertina || '';
  $('sheet').classList.remove('hidden');
}

function setCover(url) {
  const img = $('fCover');
  if (url) { img.src = url; img.classList.remove('hidden'); } else { img.removeAttribute('src'); img.classList.add('hidden'); }
  $('sheet').dataset.cover = url || '';
}

function closeSheet() {
  $('sheet').classList.add('hidden');
  editing = null;
  resumeScanner();
}

function readSheet() {
  return {
    titolo: $('fTitolo').value.trim(),
    autore: $('fAutore').value.trim(),
    editore: $('fEditore').value.trim(),
    anno: $('fAnno').value.trim(),
    isbn: normalizeIsbn($('fIsbn').value),
    ripiano: $('fRipiano').value,
    proprietario: $('fProprietario').value,
    note: $('fNote').value.trim(),
    copertina: $('sheet').dataset.cover || ''
  };
}

function onSheetSave() {
  const f = readSheet();
  if (!f.titolo) { toast('Serve almeno il titolo'); return; }
  if (editing) {
    updateBook(Object.assign({}, editing, f));
    toast('Modifiche salvate');
  } else {
    addBook(f);
    toast('Salvato: ' + f.titolo);
  }
  closeSheet();
}

async function onSheetLookup() {
  const isbn = normalizeIsbn($('fIsbn').value);
  if (!isValidIsbn13(isbn)) { toast('ISBN non valido'); return; }
  $('fLookup').disabled = true;
  const info = await lookupIsbn(isbn);
  $('fLookup').disabled = false;
  if (!info) { toast('Nessun dato trovato per questo ISBN'); return; }
  applyInfo(info);
}

function applyInfo(info) {
  ['titolo', 'autore', 'editore', 'anno'].forEach(k => {
    const el = $('f' + k[0].toUpperCase() + k.slice(1));
    if (info[k]) el.value = info[k];
  });
  if (info.isbn) $('fIsbn').value = info.isbn;
  if (info.copertina) setCover(info.copertina);
}

async function onSearchTitle() {
  const q = [$('fTitolo').value, $('fAutore').value].filter(Boolean).join(' ').trim();
  if (!q) { toast('Scrivi prima titolo o autore'); return; }
  const box = $('titleResults');
  box.innerHTML = '<div class="hint">Cerco…</div>';
  box.classList.remove('hidden');
  try {
    const res = await searchByTitle(q);
    if (!res.length) { box.innerHTML = '<div class="hint">Nessun risultato: salva con i dati che hai inserito.</div>'; return; }
    box.innerHTML = res.map((r, i) => '<div class="opt" data-i="' + i + '"><b>' + esc(r.titolo) + '</b>' +
      esc([r.autore, r.editore, r.anno].filter(Boolean).join(' · ')) + '</div>').join('');
    box.querySelectorAll('.opt').forEach(el => el.onclick = () => {
      applyInfo(res[+el.dataset.i]);
      box.classList.add('hidden');
    });
  } catch (e) {
    box.innerHTML = '<div class="hint">Ricerca non riuscita: ' + esc(e.message) + '</div>';
  }
}

// ---------------- lettura da foto (dorsi e copertina) ----------------
function busy(text) { $('busyText').textContent = text; $('busy').classList.remove('hidden'); }
function unbusy() { $('busy').classList.add('hidden'); }

async function photoToBase64(file, maxSide = 2000, quality = 0.85) {
  const img = await loadImage(file);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  const url = c.toDataURL('image/jpeg', quality);
  return { b64: url.slice(url.indexOf(',') + 1), preview: url };
}

const ARTICLES = /^(il|lo|la|i|gli|le|l|un|uno|una|the|a|an)\s+/;
function titleKey(t) {
  return norm(t).replace(/['’]/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().replace(ARTICLES, '');
}
function findSimilar(titolo, autore) {
  const k = titleKey(titolo);
  if (!k) return null;
  const surname = norm(autore).split(/[\s,]+/).filter(w => w.length > 2).pop() || '';
  return data.libri.find(b => {
    const bk = titleKey(b.titolo);
    if (!bk) return false;
    const sameTitle = bk === k || (Math.min(bk.length, k.length) >= 8 && (bk.includes(k) || k.includes(bk)));
    if (!sameTitle) return false;
    return !surname || !b.autore || norm(b.autore).includes(surname);
  }) || null;
}

let spineItems = [];

async function onSpinePhoto(file) {
  if (!file) return;
  busy('Leggo i dorsi… può volerci fino a mezzo minuto');
  try {
    const { b64, preview } = await photoToBase64(file, 2000, 0.85);
    const res = await api('vision', { mode: 'spines', image: b64 });
    openSpineSheet(res, preview);
  } catch (e) {
    toast('Lettura non riuscita: ' + e.message, 4500);
  } finally { unbusy(); }
}

function openSpineSheet(res, preview) {
  spineItems = (res.libri || []).map(b => {
    const titolo = String(b.titolo || '').trim(), autore = String(b.autore || '').trim();
    const dup = findSimilar(titolo, autore);
    return { titolo, autore, editore: String(b.editore || '').trim(), certezza: b.certezza || 'media',
             dup, on: !dup && b.certezza !== 'bassa' };
  });
  const ill = res.illeggibili || 0;
  $('spineInfo').textContent = 'Ripiano ' + prefs.curRipiano + ' · ' + spineItems.length + ' libri riconosciuti' +
    (ill ? ', ' + ill + ' dorsi illeggibili (inseriscili a mano o rifai la foto più da vicino)' : '') +
    '. Controlla titoli e autori prima di aggiungere.';
  $('spinePreview').src = preview;
  renderSpineList();
  pauseScanner();
  $('spineSheet').classList.remove('hidden');
}

function renderSpineList() {
  const ul = $('spineList');
  if (!spineItems.length) {
    ul.innerHTML = '<li><div class="fields hint">Non ho riconosciuto nessun dorso. Prova con una foto più vicina, dritta e con più luce.</div></li>';
  } else {
    ul.innerHTML = spineItems.map((it, i) => '<li class="' + (it.on ? '' : 'off') + '" data-i="' + i + '">' +
      '<input type="checkbox" ' + (it.on ? 'checked' : '') + '>' +
      '<div class="fields"><input class="t" type="text" value="' + esc(it.titolo) + '" placeholder="Titolo">' +
      '<input class="a" type="text" value="' + esc(it.autore) + '" placeholder="Autore">' +
      '<div class="flags">' + [it.editore && esc(it.editore),
        it.certezza === 'bassa' ? 'lettura incerta' : it.certezza === 'media' ? 'lettura parziale' : '',
        it.dup ? '<span class="dup">già in archivio (' + esc(it.dup.ripiano || '—') + ')</span>' : ''].filter(Boolean).join(' · ') +
      '</div></div></li>').join('');
    ul.querySelectorAll('li[data-i]').forEach(li => {
      const it = spineItems[+li.dataset.i];
      li.querySelector('input[type=checkbox]').onchange = e => { it.on = e.target.checked; li.classList.toggle('off', !it.on); updateSpineCount(); };
      li.querySelector('input.t').oninput = e => { it.titolo = e.target.value; };
      li.querySelector('input.a').oninput = e => { it.autore = e.target.value; };
    });
  }
  updateSpineCount();
}

function updateSpineCount() {
  const n = spineItems.filter(it => it.on && it.titolo.trim()).length;
  $('spineSave').textContent = n ? 'Aggiungi ' + n + (n === 1 ? ' libro' : ' libri') : 'Nessun libro selezionato';
  $('spineSave').disabled = !n;
}

function closeSpineSheet() { $('spineSheet').classList.add('hidden'); resumeScanner(); }

function onSpineSave() {
  const chosen = spineItems.filter(it => it.on && it.titolo.trim());
  if (!chosen.length) return;
  addMany(chosen.map(it => ({ titolo: it.titolo.trim(), autore: it.autore.trim(), editore: it.editore, note: '' })));
  toast('Aggiunti ' + chosen.length + ' libri in ' + prefs.curRipiano);
  closeSpineSheet();
}

function addMany(list) {
  const base = Date.now();
  const books = list.map((f, i) => Object.assign({
    id: 'tmp-' + base + '-' + i + '-' + Math.random().toString(36).slice(2, 6),
    isbn: '', titolo: '', autore: '', editore: '', anno: '',
    proprietario: prefs.curProprietario || '', ripiano: prefs.curRipiano || '',
    note: '', copertina: '', aggiuntoIl: new Date().toISOString(), aggiuntoDa: cfg.name || '', _local: true
  }, f));
  books.forEach(b => { data.libri.push(b); session.unshift(b); });
  saveData();
  enqueue({ action: 'addMany', books });
  renderSession();
}

async function onCoverPhoto(file) {
  if (!file) return;
  busy('Leggo la copertina…');
  try {
    const { b64 } = await photoToBase64(file, 1600, 0.85);
    const r = await api('vision', { mode: 'cover', image: b64 });
    const isbn = normalizeIsbn(r.isbn);
    const info = { titolo: r.titolo, autore: r.autore, editore: r.editore, anno: String(r.anno || '').slice(0, 4) };
    if (isValidIsbn13(isbn)) info.isbn = isbn;
    applyInfo(info);
    toast(r.titolo ? 'Dati letti dalla copertina: controllali' : 'Non sono riuscito a leggere il titolo', 3000);
  } catch (e) {
    toast('Lettura non riuscita: ' + e.message, 4500);
  } finally { unbusy(); }
}

// ---------------- ripiani ----------------
function openShelfSheet() {
  ['sStanza', 'sLibreria', 'sRipiano', 'sCodice', 'sNote'].forEach(id => $(id).value = '');
  $('sCodice').dataset.touched = '';
  $('shelfSheet').classList.remove('hidden');
  pauseScanner();
}
function closeShelfSheet() { $('shelfSheet').classList.add('hidden'); resumeScanner(); }

function suggestCode() {
  if ($('sCodice').dataset.touched) return;
  const st = norm($('sStanza').value).replace(/[^a-z]/g, '').slice(0, 3).toUpperCase();
  const lib = $('sLibreria').value.trim().toUpperCase();
  const rp = $('sRipiano').value.trim();
  $('sCodice').value = st ? st + '-' + lib + rp : '';
}

function onShelfSave() {
  const r = {
    codice: $('sCodice').value.trim().toUpperCase(),
    stanza: $('sStanza').value.trim(),
    libreria: $('sLibreria').value.trim().toUpperCase(),
    ripiano: $('sRipiano').value.trim(),
    note: $('sNote').value.trim()
  };
  if (!r.codice) { toast('Serve un codice'); return; }
  if (!data.ripiani.find(x => x.codice === r.codice)) {
    data.ripiani.push(r);
    saveData();
    enqueue({ action: 'addRipiano', ripiano: r });
  }
  prefs.curRipiano = r.codice; savePrefs();
  renderAll();
  closeShelfSheet();
  toast('Ripiano corrente: ' + r.codice);
}

// ---------------- render ----------------
function bookLi(b) {
  const thumb = b.copertina ? '<img class="thumb" loading="lazy" src="' + esc(b.copertina) + '" alt="" onerror="this.removeAttribute(\'src\')">' : '<div class="thumb"></div>';
  return '<li data-id="' + esc(b.id) + '">' + thumb + '<div class="meta"><div class="t">' + esc(b.titolo || '(senza titolo)') + '</div>' +
    '<div class="a">' + esc(b.autore || '') + '</div>' +
    '<div class="p"><span class="tag">' + esc(b.ripiano || '—') + '</span>' + esc(b.proprietario || '') +
    (String(b.id).startsWith('tmp-') ? ' · da inviare' : '') + '</div></div></li>';
}

function bindBookClicks(ul) {
  ul.querySelectorAll('li[data-id]').forEach(li => li.onclick = () => {
    const b = data.libri.find(x => x.id === li.dataset.id);
    if (b) { pauseScanner(); openSheet(b, { isNew: false }); }
  });
}

function renderSession() {
  $('lastAdded').classList.toggle('hidden', !session.length);
  const ul = $('sessionList');
  ul.innerHTML = session.slice(0, 15).map(bookLi).join('');
  bindBookClicks(ul);
}

function renderContext() {
  fillSelect($('curRipiano'), ripianoItems(), prefs.curRipiano, 'Scegli…');
  fillSelect($('curProprietario'), proprietarioItems(), prefs.curProprietario, '—');
  const fr = $('filterRipiano').value, fp = $('filterProprietario').value;
  fillSelect($('filterRipiano'), ripianoItems(), fr, 'Tutti i ripiani');
  fillSelect($('filterProprietario'), proprietarioItems(), fp, 'Tutti');
  $('autoSave').checked = !!prefs.autoSave;
  $('spineCard').classList.toggle('hidden', !data.vision);
}

function renderSearch() {
  const q = norm($('searchInput').value).trim();
  const fr = $('filterRipiano').value, fp = $('filterProprietario').value;
  const terms = q.split(/\s+/).filter(Boolean);
  const list = data.libri.filter(b => {
    if (fr && b.ripiano !== fr) return false;
    if (fp && b.proprietario !== fp) return false;
    if (!terms.length) return true;
    const hay = norm([b.titolo, b.autore, b.isbn, b.editore, b.note].join(' '));
    return terms.every(t => hay.includes(t));
  }).sort((a, b) => (a.titolo || '').localeCompare(b.titolo || '', 'it'));
  $('searchCount').textContent = list.length + ' di ' + data.libri.length + ' libri' + (list.length > 200 ? ' (mostro i primi 200)' : '');
  const ul = $('results');
  ul.innerHTML = list.slice(0, 200).map(bookLi).join('');
  bindBookClicks(ul);
}

function renderShelves() {
  const counts = {};
  data.libri.forEach(b => { const k = b.ripiano || '—'; counts[k] = (counts[k] || 0) + 1; });
  const items = ripianoItems();
  const rows = items.map(it => {
    const r = data.ripiani.find(x => x.codice === it.value) || {};
    const desc = [r.stanza, r.libreria && 'libreria ' + r.libreria, r.ripiano && 'ripiano ' + r.ripiano].filter(Boolean).join(', ');
    return '<li data-code="' + esc(it.value) + '"><span class="code">' + esc(it.value) + '</span><span class="desc">' + esc(desc) +
      '</span><span class="count">' + (counts[it.value] || 0) + '</span></li>';
  });
  if (counts['—']) rows.push('<li data-code=""><span class="code">—</span><span class="desc">Senza ripiano</span><span class="count">' + counts['—'] + '</span></li>');
  $('shelfList').innerHTML = rows.join('') || '<li><span class="desc">Nessun ripiano. Creane uno da "Scansiona".</span></li>';
  $('shelfList').querySelectorAll('li[data-code]').forEach(li => li.onclick = () => {
    $('filterRipiano').value = li.dataset.code;
    $('searchInput').value = '';
    showView('search');
  });
}

function renderAll() {
  renderContext();
  renderSearch();
  renderShelves();
  renderSession();
  updateBadge();
}

function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  if (name !== 'scan') stopScanner();
  if (name === 'search') renderSearch();
  if (name === 'shelves') renderShelves();
  window.scrollTo(0, 0);
}

// ---------------- impostazioni ----------------
function encodeCfg() { return btoa(unescape(encodeURIComponent(JSON.stringify({ u: cfg.url, k: cfg.key })))); }
function decodeCfg(s) {
  const o = JSON.parse(decodeURIComponent(escape(atob(s.trim()))));
  if (!o.u || !o.k) throw new Error('Codice incompleto');
  return o;
}

async function applyCfg(url, key, name) {
  cfg = { url: url.trim(), key: key.trim(), name: (name || '').trim() };
  LS.set('cfg', cfg);
  $('cfgStatus').textContent = 'Provo il collegamento…';
  try {
    await api('init');
    $('cfgStatus').textContent = 'Collegato.';
    await loadAll();
    flush();
  } catch (e) {
    $('cfgStatus').textContent = 'Collegamento non riuscito: ' + e.message;
  }
}

function fillCfgForm() {
  $('cfgUrl').value = cfg.url || '';
  $('cfgKey').value = cfg.key || '';
  $('cfgName').value = cfg.name || '';
}

function exportCsv() {
  const cols = ['id', 'isbn', 'titolo', 'autore', 'editore', 'anno', 'proprietario', 'ripiano', 'note'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = '﻿' + cols.join(';') + '\n' + data.libri.map(b => cols.map(c => q(b[c])).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'libreria.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------------- avvio ----------------
function bind() {
  document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => showView(b.dataset.view));
  $('scanToggle').onclick = () => scanning ? stopScanner() : startScanner();
  $('manualBtn').onclick = () => {
    if (!prefs.curRipiano) { toast('Prima scegli o crea il ripiano corrente'); return; }
    pauseScanner();
    openSheet({}, { isNew: true });
  };
  $('curRipiano').onchange = e => { prefs.curRipiano = e.target.value; savePrefs(); };
  $('curProprietario').onchange = e => { prefs.curProprietario = e.target.value; savePrefs(); };
  $('autoSave').onchange = e => { prefs.autoSave = e.target.checked; savePrefs(); };
  $('newRipianoBtn').onclick = openShelfSheet;
  $('spineBtn').onclick = () => {
    if (!prefs.curRipiano) { toast('Prima scegli o crea il ripiano corrente'); return; }
    $('spineInput').value = ''; $('spineInput').click();
  };
  $('spineInput').onchange = e => onSpinePhoto(e.target.files && e.target.files[0]);
  $('spineClose').onclick = closeSpineSheet;
  $('spineSave').onclick = onSpineSave;
  $('spineAgain').onclick = () => { closeSpineSheet(); $('spineInput').value = ''; $('spineInput').click(); };
  $('fCoverRead').onclick = () => { $('coverInput').value = ''; $('coverInput').click(); };
  $('coverInput').onchange = e => onCoverPhoto(e.target.files && e.target.files[0]);
  $('zoom').oninput = e => { prefs.zoom = +e.target.value; savePrefs(); applyZoom(e.target.value); };
  $('torchBtn').onclick = toggleTorch;
  $('photoBtn').onclick = () => {
    if (!prefs.curRipiano) { toast('Prima scegli o crea il ripiano corrente'); return; }
    $('photoInput').value = '';
    $('photoInput').click();
  };
  $('photoInput').onchange = e => scanPhoto(e.target.files && e.target.files[0]);
  const quick = async () => {
    const isbn = normalizeIsbn($('isbnQuick').value);
    if (!isValidIsbn13(isbn)) { toast('ISBN non valido: controlla le cifre'); return; }
    $('isbnQuick').value = '';
    $('isbnQuick').blur();
    pauseScanner();
    await handleIsbn(isbn);
  };
  $('isbnQuickBtn').onclick = quick;
  $('isbnQuick').onkeydown = e => { if (e.key === 'Enter') quick(); };

  $('sheetClose').onclick = closeSheet;
  $('fSave').onclick = onSheetSave;
  $('fLookup').onclick = onSheetLookup;
  $('fSearchTitle').onclick = onSearchTitle;
  $('fDelete').onclick = () => {
    if (!editing) return;
    if (confirm('Eliminare "' + (editing.titolo || 'questo libro') + '" dall\'archivio?')) { deleteBook(editing); toast('Eliminato'); closeSheet(); }
  };

  $('shelfClose').onclick = closeShelfSheet;
  $('shelfSave').onclick = onShelfSave;
  ['sStanza', 'sLibreria', 'sRipiano'].forEach(id => $(id).oninput = suggestCode);
  $('sCodice').oninput = () => { $('sCodice').dataset.touched = '1'; };

  $('searchInput').oninput = renderSearch;
  $('filterRipiano').onchange = renderSearch;
  $('filterProprietario').onchange = renderSearch;

  $('syncBtn').onclick = async () => { await flush(); await loadAll(); };
  $('cfgSave').onclick = () => applyCfg($('cfgUrl').value, $('cfgKey').value, $('cfgName').value);
  $('cfgCopy').onclick = async () => {
    if (!cfg.url) { toast('Prima collega l\'app'); return; }
    const code = encodeCfg();
    try { await navigator.clipboard.writeText(code); toast('Codice copiato'); }
    catch (e) { $('cfgPaste').value = code; toast('Copia il codice dal campo qui sotto'); }
  };
  $('cfgApply').onclick = () => {
    try {
      const o = decodeCfg($('cfgPaste').value);
      $('cfgUrl').value = o.u; $('cfgKey').value = o.k;
      toast('Codice letto: inserisci il tuo nome e premi "Salva e collega"', 3500);
    } catch (e) { toast('Codice non valido'); }
  };
  $('exportCsv').onclick = exportCsv;

  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { flush(); loadAll(true); }
    else stopScanner();
  });
}

function init() {
  bind();
  // configurazione da link: index.html#cfg=CODICE
  if (location.hash.startsWith('#cfg=')) {
    try {
      const o = decodeCfg(decodeURIComponent(location.hash.slice(5)));
      cfg.url = o.u; cfg.key = o.k; LS.set('cfg', cfg);
      history.replaceState(null, '', location.pathname);
    } catch (e) { /* ignoro */ }
  }
  fillCfgForm();
  renderAll();
  if (!cfg.url || !cfg.key) { showView('settings'); toast('Collega l\'app all\'archivio per iniziare', 3500); }
  else { loadAll(true); flush(); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.addEventListener('DOMContentLoaded', init);
