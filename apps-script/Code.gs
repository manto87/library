/**
 * Libreria di casa — API per la web app.
 *
 * Installazione (una volta sola):
 * 1. Dal foglio "Libreria di casa": Estensioni > Apps Script, incolla questo file.
 * 2. Esegui la funzione `setup` (menu in alto) e autorizza: nei log trovi la chiave.
 * 3. Esegui il deployment: Distribuisci > Nuovo deployment > App web,
 *    "Esegui come: Me", "Chi ha accesso: Chiunque". Copia l'URL che finisce con /exec.
 */

const SHEET_LIBRI = 'Libri';
const SHEET_RIPIANI = 'Ripiani';
const SHEET_PROPRIETARI = 'Proprietari';

// Ordine delle colonne nel foglio Libri (deve corrispondere alle intestazioni)
const COLS = ['id', 'isbn', 'titolo', 'autore', 'editore', 'anno',
              'proprietario', 'ripiano', 'note', 'copertina', 'aggiuntoIl', 'aggiuntoDa'];

/** Genera la chiave segreta e la salva nelle proprietà dello script. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('API_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    props.setProperty('API_KEY', key);
  }
  Logger.log('Chiave API: ' + key);
}

/** Da eseguire solo se vuoi invalidare la chiave attuale (es. se è finita in mani sbagliate). */
function rigeneraChiave() {
  PropertiesService.getScriptProperties().deleteProperty('API_KEY');
  setup();
}

function doGet() {
  return json_({ ok: true, msg: 'Libreria di casa API attiva' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents || '{}');
    const key = PropertiesService.getScriptProperties().getProperty('API_KEY');
    if (!key || req.key !== key) return json_({ ok: false, error: 'Chiave non valida' });

    switch (req.action) {
      case 'init':        return json_({ ok: true, data: init_() });
      case 'add':         return json_({ ok: true, data: withLock_(() => add_(req.book)) });
      case 'update':      return json_({ ok: true, data: withLock_(() => update_(req.book)) });
      case 'delete':      return json_({ ok: true, data: withLock_(() => remove_(req.id)) });
      case 'addRipiano':  return json_({ ok: true, data: withLock_(() => addRipiano_(req.ripiano)) });
      default:            return json_({ ok: false, error: 'Azione sconosciuta: ' + req.action });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

// ---------- azioni ----------

function init_() {
  return { libri: readLibri_(), ripiani: readRipiani_(), proprietari: readProprietari_() };
}

function add_(book) {
  const sh = sheet_(SHEET_LIBRI);
  const b = clean_(book);
  b.id = nextId_(sh);
  b.aggiuntoIl = new Date();
  sh.getRange(firstEmptyRow_(sh), 1, 1, COLS.length).setValues([toRow_(b)]);
  return toBook_(toRow_(b));
}

function update_(book) {
  const sh = sheet_(SHEET_LIBRI);
  const r = findRow_(sh, book.id);
  if (!r) throw new Error('Libro non trovato: ' + book.id);
  const current = toBook_(sh.getRange(r, 1, 1, COLS.length).getValues()[0]);
  const b = Object.assign(current, clean_(book), { id: current.id, aggiuntoIl: current.aggiuntoIl });
  // aggiuntoIl torna come stringa ISO: la riconverto in data
  b.aggiuntoIl = b.aggiuntoIl ? new Date(b.aggiuntoIl) : '';
  sh.getRange(r, 1, 1, COLS.length).setValues([toRow_(b)]);
  return toBook_(toRow_(b));
}

function remove_(id) {
  const sh = sheet_(SHEET_LIBRI);
  const r = findRow_(sh, id);
  if (!r) throw new Error('Libro non trovato: ' + id);
  sh.deleteRow(r);
  return { id: id };
}

function addRipiano_(rp) {
  const codice = String(rp.codice || '').trim().toUpperCase();
  if (!codice) throw new Error('Codice ripiano mancante');
  const existing = readRipiani_().find(x => x.codice === codice);
  if (existing) return existing;
  const sh = sheet_(SHEET_RIPIANI);
  const row = [codice, rp.stanza || '', rp.libreria || '', rp.ripiano || '', rp.note || ''];
  sh.getRange(firstEmptyRow_(sh), 1, 1, 5).setValues([row]);
  return { codice: codice, stanza: row[1], libreria: row[2], ripiano: row[3], note: row[4] };
}

// ---------- lettura ----------

function readLibri_() {
  const sh = sheet_(SHEET_LIBRI);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, COLS.length).getValues()
    .filter(r => r[0] !== '')
    .map(toBook_);
}

function readRipiani_() {
  const sh = sheet_(SHEET_RIPIANI);
  const last = firstEmptyRow_(sh) - 1;
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 5).getValues()
    .filter(r => r[0] !== '')
    .map(r => ({ codice: String(r[0]).trim().toUpperCase(), stanza: String(r[1]),
                 libreria: String(r[2]), ripiano: String(r[3]), note: String(r[4]) }));
}

function readProprietari_() {
  const sh = sheet_(SHEET_PROPRIETARI);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]).trim()).filter(Boolean);
}

// ---------- utilità ----------

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Manca il foglio "' + name + '"');
  return sh;
}

/** Prima riga vuota guardando solo la colonna A (le formule nelle altre colonne non contano). */
function firstEmptyRow_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return 2;
  const colA = sh.getRange(1, 1, last, 1).getValues();
  for (let i = colA.length - 1; i >= 0; i--) {
    if (colA[i][0] !== '') return i + 2;
  }
  return 2;
}

function findRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}

function nextId_(sh) {
  const last = sh.getLastRow();
  let max = 0;
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 1).getValues().forEach(r => {
      const n = parseInt(String(r[0]).replace(/\D/g, ''), 10);
      if (n > max) max = n;
    });
  }
  return 'L' + String(max + 1).padStart(4, '0');
}

function clean_(book) {
  const out = {};
  COLS.forEach(c => {
    if (book && book[c] !== undefined && c !== 'id' && c !== 'aggiuntoIl') {
      out[c] = String(book[c]).trim().slice(0, 1000);
    }
  });
  if (out.isbn !== undefined) out.isbn = out.isbn.replace(/[^0-9X]/gi, '').toUpperCase();
  if (out.ripiano !== undefined) out.ripiano = out.ripiano.toUpperCase();
  return out;
}

function toRow_(b) {
  return COLS.map(c => (b[c] === undefined || b[c] === null) ? '' : b[c]);
}

function toBook_(r) {
  const b = {};
  COLS.forEach((c, i) => {
    const v = r[i];
    b[c] = (v instanceof Date) ? v.toISOString() : String(v);
  });
  return b;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
