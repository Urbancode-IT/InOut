const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigits(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
}

function threeDigits(n) {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (!hundreds) return twoDigits(rest);
  return `${ONES[hundreds]} Hundred${rest ? ` ${twoDigits(rest)}` : ''}`;
}

export function numberToWordsIndian(value) {
  let num = Math.floor(Math.abs(Number(value) || 0));
  if (num === 0) return 'Zero';

  const crore = Math.floor(num / 10000000);
  num %= 10000000;
  const lakh = Math.floor(num / 100000);
  num %= 100000;
  const thousand = Math.floor(num / 1000);
  num %= 1000;
  const hundred = num;

  const parts = [];
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${threeDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${threeDigits(thousand)} Thousand`);
  if (hundred) parts.push(threeDigits(hundred));
  return parts.join(' ');
}

/**
 * Convert numeric INR amount to Indian words, e.g. 300000 -> "Rupees Three Lakh Only".
 */
export function rupeesInWordsIndian(amount) {
  const num = parseNumericAmount(amount);
  if (!Number.isFinite(num) || num <= 0) return '';
  const rupees = Math.floor(num);
  const paise = Math.round((num - rupees) * 100);
  let words = `Rupees ${numberToWordsIndian(rupees)}`;
  if (paise > 0) {
    words += ` and ${numberToWordsIndian(paise)} Paise`;
  }
  return `${words} Only`;
}

export function parseNumericAmount(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value).replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Format integer/number using Indian grouping, e.g. 300000 -> "3,00,000".
 */
export function formatIndianCurrency(value) {
  const num = Math.round(parseNumericAmount(value));
  return num.toLocaleString('en-IN');
}

/**
 * Ordinal day format matching reference PDF: "16th December 2026".
 */
export function formatOrdinalDate(dateInput) {
  if (!dateInput) return '';
  const raw = String(dateInput).trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T12:00:00`)
    : new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;

  const day = d.getDate();
  const mod100 = day % 100;
  let suffix = 'th';
  if (mod100 < 11 || mod100 > 13) {
    if (day % 10 === 1) suffix = 'st';
    else if (day % 10 === 2) suffix = 'nd';
    else if (day % 10 === 3) suffix = 'rd';
  }
  const month = d.toLocaleDateString('en-GB', { month: 'long' });
  const year = d.getFullYear();
  return `${day}${suffix} ${month} ${year}`;
}

export function addDaysToIsoDate(isoDate, days = 15) {
  const base = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
    ? new Date(`${isoDate}T12:00:00`)
    : new Date();
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + Number(days || 0));
  return base.toISOString().slice(0, 10);
}

/**
 * Default Urbancode salary breakup from monthly gross:
 * Basic = basicPercent% of monthly gross (default 50%)
 * HRA = hraPercent% of monthly gross (default 25%)
 * Conveyance = fixed monthly amount (default 1600)
 * Other Allowance = Monthly Gross - Basic - HRA - Conveyance
 */
export function calculateSalaryBreakup({
  monthlyGross,
  basicPercent = 50,
  hraPercent = 25,
  conveyanceMonthly = 1600,
} = {}) {
  const gross = Math.max(0, Math.round(parseNumericAmount(monthlyGross)));
  if (gross <= 0) {
    return {
      monthlyGross: 0,
      basic: 0,
      hra: 0,
      conveyance: 0,
      otherAllowance: 0,
    };
  }

  const basic = Math.round((gross * Number(basicPercent || 0)) / 100);
  const hra = Math.round((gross * Number(hraPercent || 0)) / 100);
  const conveyance = Math.min(
    Math.max(0, Math.round(parseNumericAmount(conveyanceMonthly))),
    Math.max(0, gross - basic - hra)
  );
  const otherAllowance = Math.max(0, gross - basic - hra - conveyance);

  return {
    monthlyGross: gross,
    basic,
    hra,
    conveyance,
    otherAllowance,
  };
}

/**
 * Validate that Basic + HRA + Conveyance + Other Allowance === Monthly Gross.
 */
export function validateSalaryBreakup({
  monthlyGross,
  basic,
  hra,
  conveyance,
  otherAllowance,
} = {}) {
  const gross = Math.round(parseNumericAmount(monthlyGross));
  const b = Math.round(parseNumericAmount(basic));
  const h = Math.round(parseNumericAmount(hra));
  const c = Math.round(parseNumericAmount(conveyance));
  const o = Math.round(parseNumericAmount(otherAllowance));

  if (gross <= 0) {
    return {
      valid: false,
      sum: b + h + c + o,
      diff: gross - (b + h + c + o),
      error: 'Monthly Gross Salary must be greater than 0.',
    };
  }
  if (b < 0 || h < 0 || c < 0 || o < 0) {
    return {
      valid: false,
      sum: b + h + c + o,
      diff: gross - (b + h + c + o),
      error: 'Salary components cannot be negative.',
    };
  }

  const sum = b + h + c + o;
  const diff = gross - sum;
  if (diff !== 0) {
    return {
      valid: false,
      sum,
      diff,
      error: `Salary breakup total (INR ${formatIndianCurrency(sum)}) must equal Monthly Gross (INR ${formatIndianCurrency(gross)}). Difference: INR ${formatIndianCurrency(Math.abs(diff))}.`,
    };
  }

  return {
    valid: true,
    sum,
    diff: 0,
    error: '',
  };
}

export function normalizeCompanyKey(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (!raw) return 'urbancode';
  if (raw === 'jobzenter' || raw.includes('jobzenter') || raw === 'jz') {
    return 'jobzenter';
  }
  return 'urbancode';
}
