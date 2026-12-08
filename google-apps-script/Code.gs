const TABLES = {
  settings: { columns: ['key', 'value_json', 'updated_at'], keys: ['key'], timestamp: 'updated_at' },
  hotels: { columns: ['id', 'name', 'city', 'contact_name', 'contact_phone', 'notes', 'archived', 'created_at', 'updated_at', 'deleted_at'], keys: ['id'], timestamp: 'updated_at' },
  sources: { columns: ['id', 'name', 'kind', 'phone', 'notes', 'base_rate_bp', 'active', 'created_at', 'updated_at', 'deleted_at'], keys: ['id'], timestamp: 'updated_at' },
  source_tiers: { columns: ['id', 'source_id', 'min_bookings', 'rate_bp', 'created_at', 'updated_at', 'deleted_at'], keys: ['id'], timestamp: 'updated_at' },
  bookings: { columns: ['id', 'client_name', 'client_phone', 'hotel_id', 'source_id', 'arrival_date', 'nights', 'rooms', 'guests', 'total_price', 'hotel_cost', 'status', 'notes', 'created_at', 'updated_at', 'deleted_at', 'archived'], keys: ['id'], timestamp: 'updated_at' },
  payments: { columns: ['id', 'kind', 'amount', 'pay_date', 'method', 'booking_id', 'hotel_id', 'source_id', 'month_key', 'note', 'created_at', 'updated_at', 'deleted_at'], keys: ['id'], timestamp: 'updated_at' },
  commission_snapshots: { columns: ['source_id', 'month_key', 'booking_count', 'rate_bp', 'amount', 'closed_at'], keys: ['source_id', 'month_key'], timestamp: 'closed_at' },
  change_log: { columns: ['id', 'entity', 'entity_id', 'op', 'changed_at'], keys: ['id'], timestamp: 'changed_at' },
};

const SCRIPT_PROPERTY_KEYS = {
  password: 'SYNC_PASSWORD',
  spreadsheetId: 'SPREADSHEET_ID',
};

const NULLABLE_COLUMNS = [
  'deleted_at', 'source_id', 'booking_id', 'hotel_id', 'month_key',
];

function doGet() {
  return jsonOutput_({ ok: true, service: 'dalil-google-sheets-sync' });
}

function doPost(event) {
  try {
    if (!event || !event.postData || typeof event.postData.contents !== 'string') {
      return jsonOutput_({ ok: false, error: 'طلب المزامنة فارغ أو غير صالح.' });
    }
    const request = JSON.parse(event.postData.contents);
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      return jsonOutput_({ ok: false, error: 'بيانات طلب المزامنة غير صالحة.' });
    }
    const expectedPassword = getRequiredScriptProperty_(SCRIPT_PROPERTY_KEYS.password);
    if (request.password !== expectedPassword) {
      return jsonOutput_({ ok: false, error: 'كلمة مرور الربط غير صحيحة.' });
    }
    if (request.action !== 'sync') {
      return jsonOutput_({ ok: false, error: 'عملية المزامنة المطلوبة غير مدعومة.' });
    }

    const incoming = validateDataset_(request.data);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) {
      return jsonOutput_({ ok: false, error: 'هناك مزامنة أخرى قيد التنفيذ. حاول بعد قليل.' });
    }
    try {
      const spreadsheet = getConfiguredSpreadsheet_();
      const remote = readDataset_(spreadsheet);
      const merged = mergeDatasets_(remote, incoming);
      writeDataset_(spreadsheet, merged);
      return jsonOutput_({ ok: true, data: merged, syncedAt: new Date().toISOString() });
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error(error);
    return jsonOutput_({ ok: false, error: error instanceof Error ? error.message : 'تعذر تنفيذ المزامنة.' });
  }
}

function getRequiredScriptProperty_(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value || !value.trim()) {
    throw new Error('أضف الخاصية ' + key + ' وقيمتها في Apps Script > Project Settings > Script Properties.');
  }
  return value.trim();
}

function getConfiguredSpreadsheet_() {
  const configuredValue = getRequiredScriptProperty_(SCRIPT_PROPERTY_KEYS.spreadsheetId);
  const urlMatch = configuredValue.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const spreadsheetId = urlMatch ? urlMatch[1] : configuredValue;
  if (!/^[a-zA-Z0-9_-]+$/.test(spreadsheetId)) {
    throw new Error('في خاصية SPREADSHEET_ID ضع رابط ملف Google Sheets كاملاً أو معرّفه فقط.');
  }
  return SpreadsheetApp.openById(spreadsheetId);
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function validateDataset_(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1) {
    throw new Error('نسخة البيانات غير مدعومة.');
  }
  const dataset = { version: 1, exportedAt: String(value.exportedAt || '') };
  Object.keys(TABLES).forEach(function(table) {
    if (!Array.isArray(value[table])) throw new Error('بيانات الجدول غير موجودة: ' + table);
    dataset[table] = value[table].map(function(row) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error('يوجد سجل غير صالح في ' + table);
      }
      const result = {};
      TABLES[table].columns.forEach(function(column) {
        const cell = row[column];
        if (cell !== undefined && cell !== null &&
            typeof cell !== 'string' && typeof cell !== 'number') {
          throw new Error('قيمة غير مدعومة في ' + table + '.' + column);
        }
        result[column] = cell === undefined ? null : cell;
      });
      if (table === 'bookings' && result.archived === null) result.archived = 0;
      return result;
    });
  });
  return dataset;
}

function ensureSheet_(spreadsheet, table) {
  const config = TABLES[table];
  let sheet = spreadsheet.getSheetByName(table);
  if (!sheet) sheet = spreadsheet.insertSheet(table);
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
    sheet.getRange(1, 1, 1, config.columns.length).setValues([config.columns]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  if (sheet.getLastColumn() !== config.columns.length) {
    throw new Error('لا تغيّر عدد أعمدة ورقة ' + table + '. أعد أسماء الأعمدة الأصلية.');
  }
  const headers = sheet.getRange(1, 1, 1, config.columns.length).getDisplayValues()[0];
  if (JSON.stringify(headers) !== JSON.stringify(config.columns)) {
    throw new Error('عناوين أعمدة ورقة ' + table + ' غير مطابقة. لا تغيّر الصف الأول.');
  }
  return sheet;
}

function readCell_(column, value) {
  if (value instanceof Date) {
    const pattern = column === 'arrival_date' || column === 'pay_date'
      ? 'yyyy-MM-dd'
      : "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'";
    return Utilities.formatDate(value, 'UTC', pattern);
  }
  if (value === '' && NULLABLE_COLUMNS.indexOf(column) !== -1) return null;
  return value;
}

function readDataset_(spreadsheet) {
  const dataset = { version: 1, exportedAt: new Date().toISOString() };
  Object.keys(TABLES).forEach(function(table) {
    const config = TABLES[table];
    const sheet = ensureSheet_(spreadsheet, table);
    const lastRow = sheet.getLastRow();
    const rows = lastRow < 2
      ? []
      : sheet.getRange(2, 1, lastRow - 1, config.columns.length).getValues();
    dataset[table] = rows.filter(function(values) {
      return values.some(function(value) { return value !== ''; });
    }).map(function(values) {
      const result = {};
      config.columns.forEach(function(column, index) {
        result[column] = readCell_(column, values[index]);
      });
      return result;
    });
  });
  return dataset;
}

function rowKey_(table, row) {
  return TABLES[table].keys.map(function(column) {
    return String(row[column] === null || row[column] === undefined ? '' : row[column]);
  }).join('\u0000');
}

function rowTime_(table, row) {
  const value = row[TABLES[table].timestamp];
  return typeof value === 'string' ? value : '';
}

function mergeRows_(table, current, incoming) {
  const rows = new Map();
  current.forEach(function(row) { rows.set(rowKey_(table, row), row); });
  incoming.forEach(function(row) {
    const key = rowKey_(table, row);
    const existing = rows.get(key);
    if (!existing || rowTime_(table, row) >= rowTime_(table, existing)) rows.set(key, row);
  });
  return Array.from(rows.values());
}

function mergeDatasets_(current, incoming) {
  const merged = { version: 1, exportedAt: incoming.exportedAt >= current.exportedAt ? incoming.exportedAt : current.exportedAt };
  Object.keys(TABLES).forEach(function(table) {
    merged[table] = mergeRows_(table, current[table], incoming[table]);
  });

  const deletedTiers = new Map();
  merged.change_log.forEach(function(change) {
    if (change.entity !== 'source_tier' || change.op !== 'delete') return;
    const id = String(change.entity_id || '');
    if (rowTime_('change_log', change) > (deletedTiers.get(id) || '')) {
      deletedTiers.set(id, rowTime_('change_log', change));
    }
  });
  merged.source_tiers = merged.source_tiers.filter(function(tier) {
    const deletedAt = deletedTiers.get(String(tier.id || ''));
    return !deletedAt || rowTime_('source_tiers', tier) > deletedAt;
  });
  return merged;
}

function safeCell_(value) {
  if (typeof value === 'string' && /^[=+\-@]/.test(value)) return "'" + value;
  return value;
}

function writeDataset_(spreadsheet, dataset) {
  Object.keys(TABLES).forEach(function(table) {
    const config = TABLES[table];
    const sheet = ensureSheet_(spreadsheet, table);
    sheet.clearContents();
    sheet.getRange(1, 1, 1, config.columns.length).setValues([config.columns]);
    const rows = dataset[table].map(function(row) {
      return config.columns.map(function(column) {
        return safeCell_(row[column] === undefined ? null : row[column]);
      });
    });
    if (rows.length) sheet.getRange(2, 1, rows.length, config.columns.length).setValues(rows);
    sheet.setFrozenRows(1);
  });
}

function onEdit(event) {
  if (!event || !event.range) return;
  const sheet = event.range.getSheet();
  const table = sheet.getName();
  if (!TABLES[table] || table === 'change_log' || event.range.getRow() === 1) return;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const config = TABLES[table];
    const stampColumn = config.columns.indexOf(config.timestamp) + 1;
    const startRow = Math.max(2, event.range.getRow());
    const endRow = event.range.getLastRow();
    const timestamp = new Date().toISOString();
    const changes = [];
    for (let rowNumber = startRow; rowNumber <= endRow; rowNumber += 1) {
      const values = sheet.getRange(rowNumber, 1, 1, config.columns.length).getValues()[0];
      const row = {};
      config.columns.forEach(function(column, index) { row[column] = values[index]; });
      const entityId = config.keys.map(function(column) { return String(row[column] || ''); }).join(':');
      if (!entityId || config.keys.every(function(column) { return !row[column]; })) continue;
      sheet.getRange(rowNumber, stampColumn).setValue(timestamp);
      changes.push([Utilities.getUuid(), table, entityId, 'update', timestamp]);
    }
    if (!changes.length) return;

    const log = ensureSheet_(event.source, 'change_log');
    log.getRange(log.getLastRow() + 1, 1, changes.length, TABLES.change_log.columns.length).setValues(changes);
  } finally {
    lock.releaseLock();
  }
}
