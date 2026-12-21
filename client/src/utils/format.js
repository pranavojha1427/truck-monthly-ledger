const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * Format a numeric value as Indian Rupees (₹1,23,456 or ₹1,23,456.50).
 */
export function formatINR(value) {
  const num = Number(value) || 0;
  const hasDecimals = Math.abs(num % 1) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * Format plain numeric value with Indian digit grouping.
 */
export function formatNum(value, maxDecimals = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: maxDecimals,
  }).format(num);
}

/**
 * Format YYYY-MM-DD as DD-MMM (e.g., 02-Dec), matching user's Excel format.
 */
export function formatDateShort(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [, m, d] = isoDate.split('-');
  const monthIdx = Number(m) - 1;
  return `${d}-${MONTH_NAMES[monthIdx] || m}`;
}

/**
 * Format YYYY-MM-DD as DD-MMM-YYYY.
 */
export function formatDateFull(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [y, m, d] = isoDate.split('-');
  const monthIdx = Number(m) - 1;
  return `${d}-${MONTH_NAMES[monthIdx] || m}-${y}`;
}

/**
 * Format YYYY-MM as "December 2026".
 */
export function formatMonthLabel(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '';
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  return `${FULL_MONTH_NAMES[idx] || m} ${y}`;
}

/**
 * Return current local YYYY-MM month key.
 */
export function getCurrentMonthKey() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${m}`;
}

/**
 * Default trip date inside a selected YYYY-MM month.
 */
export function getDefaultDateForMonth(monthKey) {
  const current = getCurrentMonthKey();
  if (monthKey === current) {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    return `${monthKey}-${d}`;
  }
  return `${monthKey}-01`;
}

/**
 * Parse ISO or SQLite UTC timestamp safely.
 */
export function parseUtcTimestamp(ts) {
  if (!ts) return new Date();
  const s = String(ts);
  if (s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s)) {
    return new Date(s);
  }
  return new Date(`${s.replace(' ', 'T')}Z`);
}

/**
 * Convert an uploaded browser File object into base64 string.
 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}
