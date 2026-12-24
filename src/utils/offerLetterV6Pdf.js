import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import poppinsRegularUrl from '../assets/fonts/Poppins-Regular.ttf';
import poppinsBoldUrl from '../assets/fonts/Poppins-Bold.ttf';
import {
  formatIndianCurrency,
  formatOrdinalDate,
  parseNumericAmount,
  rupeesInWordsIndian,
} from './salaryBreakup';
import { sanitizeTextForStandardFonts } from './pdfTextSanitizer';

export const A4_WIDTH = 595.0;
export const A4_HEIGHT = 841.9;
export const TOTAL_PAGES = 9;

const MARGIN_LEFT = 57;
const MARGIN_RIGHT = 57;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_LEFT - MARGIN_RIGHT; // 481pt
const CONTENT_TOP_Y = 740;
const CONTENT_BOTTOM_Y = 66;

const COLOR_BLACK = rgb(0, 0, 0);
const COLOR_TEXT = rgb(26 / 255, 26 / 255, 26 / 255);
const COLOR_MUTED = rgb(85 / 255, 85 / 255, 85 / 255);
const COLOR_RULE = rgb(154 / 255, 154 / 255, 154 / 255);
const COLOR_TABLE_BG = rgb(242 / 255, 242 / 255, 242 / 255);

async function fetchBinaryAsset(urlOrBytes) {
  if (!urlOrBytes) return null;
  if (ArrayBuffer.isView(urlOrBytes)) {
    return new Uint8Array(
      urlOrBytes.buffer,
      urlOrBytes.byteOffset,
      urlOrBytes.byteLength
    );
  }
  if (urlOrBytes instanceof ArrayBuffer) return new Uint8Array(urlOrBytes);
  if (typeof urlOrBytes === 'string') {
    const resp = await fetch(urlOrBytes);
    if (!resp.ok) {
      throw new Error(`Failed to fetch asset (${resp.status}): ${urlOrBytes}`);
    }
    return new Uint8Array(await resp.arrayBuffer());
  }
  return null;
}

async function convertImageBytesToPng(bytes) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  const blob = new Blob([bytes]);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unsupported or unreadable image format'));
      el.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return null;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) return null;
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function embedImageSafe(pdfDoc, rawBytes) {
  if (!rawBytes) return null;
  const bytes = ArrayBuffer.isView(rawBytes)
    ? new Uint8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength)
    : new Uint8Array(rawBytes);
  if (bytes.byteLength < 8) return null;

  // PNG signature: 89 50 4E 47
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  // JPEG signature: FF D8 FF
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

  if (isPng) {
    try {
      return await pdfDoc.embedPng(bytes);
    } catch {
      // Fall through to canvas re-encoding below
    }
  }
  if (isJpg) {
    try {
      return await pdfDoc.embedJpg(bytes);
    } catch {
      // Fall through to canvas re-encoding below
    }
  }

  // Convert WebP, SVG, GIF, AVIF, BMP, or non-standard PNG/JPEG to clean PNG via browser canvas
  const convertedPng = await convertImageBytesToPng(bytes);
  if (convertedPng) {
    return pdfDoc.embedPng(convertedPng);
  }

  // Node / non-browser fallback
  try {
    return await pdfDoc.embedJpg(bytes);
  } catch {
    return pdfDoc.embedPng(bytes);
  }
}

function fitDimensions(img, maxW, maxH) {
  if (!img || !img.width || !img.height) return { width: 0, height: 0 };
  const scale = Math.min(maxW / img.width, maxH / img.height, 1);
  return {
    width: img.width * scale,
    height: img.height * scale,
  };
}

/**
 * Parse inline **bold** segments into word tokens.
 */
function tokenizeRuns(text, clean) {
  const safe = clean(text);
  const segments = [];
  const regex = /\*\*(.+?)\*\*/g;
  let last = 0;
  let match;
  while ((match = regex.exec(safe)) !== null) {
    if (match.index > last) {
      segments.push({ text: safe.slice(last, match.index), bold: false });
    }
    segments.push({ text: match[1], bold: true });
    last = match.index + match[0].length;
  }
  if (last < safe.length) {
    segments.push({ text: safe.slice(last), bold: false });
  }

  const words = [];
  let prevEndedWithSpace = true;
  for (const seg of segments) {
    const startsWithSpace = /^\s/.test(seg.text);
    const endsWithSpace = /\s$/.test(seg.text);
    const parts = seg.text.split(/\s+/).filter(Boolean);
    const attachFirst = !prevEndedWithSpace && !startsWithSpace && words.length > 0;
    for (let idx = 0; idx < parts.length; idx += 1) {
      words.push({
        text: parts[idx],
        bold: seg.bold,
        attachPrev: idx === 0 && attachFirst,
      });
    }
    if (parts.length > 0) {
      prevEndedWithSpace = endsWithSpace;
    } else if (startsWithSpace || endsWithSpace) {
      prevEndedWithSpace = true;
    }
  }
  return words;
}

function wrapWords(words, maxWidth, fontSize, fontRegular, fontBold) {
  const spaceW = fontRegular.widthOfTextAtSize(' ', fontSize);
  // Group attached tokens (e.g., bold word + trailing punctuation) so they never split across lines
  const clusters = [];
  for (const w of words) {
    const font = w.bold ? fontBold : fontRegular;
    const ww = font.widthOfTextAtSize(w.text, fontSize);
    if (w.attachPrev && clusters.length > 0) {
      const prev = clusters[clusters.length - 1];
      prev.tokens.push(w);
      prev.width += ww;
    } else {
      clusters.push({ tokens: [w], width: ww });
    }
  }

  const lines = [];
  let current = [];
  let width = 0;

  for (const cl of clusters) {
    const extra = current.length > 0 ? spaceW : 0;
    if (current.length > 0 && width + extra + cl.width > maxWidth) {
      lines.push({ clusters: current, width });
      current = [cl];
      width = cl.width;
    } else {
      current.push(cl);
      width += extra + cl.width;
    }
  }
  if (current.length > 0) {
    lines.push({ clusters: current, width });
  }
  return lines;
}

function drawJustifiedRuns(
  page,
  text,
  {
    x = MARGIN_LEFT,
    y,
    maxWidth = CONTENT_WIDTH,
    fontSize = 10,
    lineHeight = 14.5,
    justify = true,
    color = COLOR_TEXT,
    fontRegular,
    fontBold,
    clean,
  }
) {
  const words = tokenizeRuns(text, clean);
  const lines = wrapWords(words, maxWidth, fontSize, fontRegular, fontBold);
  const baseSpaceW = fontRegular.widthOfTextAtSize(' ', fontSize);

  let cursorY = y;
  lines.forEach((line, lineIdx) => {
    const isLast = lineIdx === lines.length - 1;
    const gaps = line.clusters.length - 1;
    let spaceW = baseSpaceW;
    if (justify && !isLast && gaps > 0) {
      const extraTotal = maxWidth - line.width;
      // Avoid unsightly stretched lines on very short lines
      if (extraTotal > 0 && extraTotal < maxWidth * 0.35) {
        spaceW = baseSpaceW + extraTotal / gaps;
      }
    }

    let cursorX = x;
    line.clusters.forEach((cl, ci) => {
      cl.tokens.forEach((w) => {
        const font = w.bold ? fontBold : fontRegular;
        page.drawText(w.text, {
          x: cursorX,
          y: cursorY,
          size: fontSize,
          font,
          color,
        });
        cursorX += font.widthOfTextAtSize(w.text, fontSize);
      });
      if (ci < gaps) cursorX += spaceW;
    });
    cursorY -= lineHeight;
  });

  return cursorY;
}

function drawSectionHeading(
  page,
  title,
  { x = MARGIN_LEFT, y, fontSize = 10.5, fontBold, color = COLOR_BLACK, clean }
) {
  page.drawText(clean(title), {
    x,
    y,
    size: fontSize,
    font: fontBold,
    color,
  });
  return y - (fontSize + 5.5);
}

function drawNumberedItem(
  page,
  numberLabel,
  bodyText,
  {
    x = MARGIN_LEFT,
    y,
    labelWidth = 24,
    maxWidth = CONTENT_WIDTH,
    fontSize = 10,
    lineHeight = 14.2,
    justify = true,
    fontRegular,
    fontBold,
    clean,
  }
) {
  page.drawText(clean(numberLabel), {
    x,
    y,
    size: fontSize,
    font: fontRegular,
    color: COLOR_TEXT,
  });
  return drawJustifiedRuns(page, bodyText, {
    x: x + labelWidth,
    y,
    maxWidth: maxWidth - labelWidth,
    fontSize,
    lineHeight,
    justify,
    fontRegular,
    fontBold,
    clean,
  });
}

function drawHeaderAndFooter(
  page,
  {
    pageNumber,
    totalPages = TOTAL_PAGES,
    companyLegalName,
    companyAddressLines,
    companyTaxLine,
    logoImage,
    fontRegular,
    fontBold,
    clean,
  }
) {
  // Top-left company block
  let topY = 812;
  if (companyLegalName) {
    page.drawText(clean(companyLegalName), {
      x: MARGIN_LEFT,
      y: topY,
      size: 9.2,
      font: fontBold,
      color: COLOR_TEXT,
    });
    topY -= 11.5;
  }
  companyAddressLines.slice(0, 3).forEach((line) => {
    page.drawText(clean(line), {
      x: MARGIN_LEFT,
      y: topY,
      size: 7.4,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    topY -= 9.5;
  });
  if (companyTaxLine) {
    page.drawText(clean(companyTaxLine), {
      x: MARGIN_LEFT,
      y: topY,
      size: 7.2,
      font: fontRegular,
      color: COLOR_MUTED,
    });
  }

  // Top-right company logo — size & position measured from Offer_Letter_Urbancode_v6.pdf
  // (logo box 127.69 x 27.56 pt, right edge x=537.75, top edge y=805.83 on every page)
  if (logoImage) {
    const REF_LOGO_MAX_W = 127.69;
    const REF_LOGO_MAX_H = 27.56;
    const REF_LOGO_RIGHT_X = 537.75;
    const REF_LOGO_TOP_Y = 805.83;
    const dims = fitDimensions(logoImage, REF_LOGO_MAX_W, REF_LOGO_MAX_H);
    page.drawImage(logoImage, {
      x: REF_LOGO_RIGHT_X - dims.width,
      y: REF_LOGO_TOP_Y - dims.height,
      width: dims.width,
      height: dims.height,
    });
  }

  // Footer divider rule
  page.drawLine({
    start: { x: MARGIN_LEFT, y: 54 },
    end: { x: A4_WIDTH - MARGIN_RIGHT, y: 54 },
    thickness: 0.6,
    color: COLOR_RULE,
  });

  // Footer right: Page X of 9
  const pageLabel = clean(`Page ${pageNumber} of ${totalPages}`);
  const labelW = fontRegular.widthOfTextAtSize(pageLabel, 7.4);
  page.drawText(pageLabel, {
    x: A4_WIDTH - MARGIN_RIGHT - labelW,
    y: 40.3,
    size: 7.4,
    font: fontRegular,
    color: COLOR_MUTED,
  });
}

function drawCenteredHeading(
  page,
  text,
  { y, fontSize = 12, fontBold, underline = false, color = COLOR_BLACK, clean }
) {
  const safe = clean(text);
  const w = fontBold.widthOfTextAtSize(safe, fontSize);
  const x = MARGIN_LEFT + (CONTENT_WIDTH - w) / 2;
  page.drawText(safe, {
    x,
    y,
    size: fontSize,
    font: fontBold,
    color,
  });
  if (underline) {
    page.drawLine({
      start: { x, y: y - 3 },
      end: { x: x + w, y: y - 3 },
      thickness: 0.9,
      color,
    });
  }
  return y - (fontSize + 9);
}

/**
 * Build default editable text content for all 9 pages of the Offer Letter PDF.
 * Used both by the Offer Content Editor UI and as fallback inside generateOfferLetterV6Pdf.
 */
export function getDefaultOfferLetterV6Content(data = {}) {
  const companyLegalName = String(data.companyLegalName || data.company || '').trim();
  const fullName = String(data.candidateName || '').trim();
  const joiningDateLabel = formatOrdinalDate(data.joiningDate) || '—';
  const offerValidUntilLabel = formatOrdinalDate(data.offerValidUntil) || '—';
  const designation = String(data.designation || '').trim();
  const departmentRaw = String(data.department || '').trim();
  const departmentPhrase = departmentRaw
    ? /department$/i.test(departmentRaw)
      ? departmentRaw
      : `${departmentRaw} Department`
    : 'assigned department';
  const employmentTypeLower = String(data.employmentType || 'Full-Time').trim().toLowerCase();
  const workLocationCity = String(data.workLocationCity || data.workLocation || 'Chennai').trim();
  const reportingManager = String(data.reportingManager || '').trim() || 'your Reporting Manager';
  const probationPeriod = String(data.probationPeriod || '6 months').trim();
  const noticePeriod = String(data.noticePeriod || '2 months').trim();
  const workingHours = String(data.workingHours || '9:30 AM to 6:30 PM').trim();
  const workingDays = String(data.workingDays || 'Monday to Saturday').trim();
  const leaveEntitlement = String(
    data.leaveEntitlement || '12 days of Casual Leave and 12 days of Sick Leave per calendar year'
  ).trim();
  const jurisdiction = String(data.jurisdiction || 'Chennai, Tamil Nadu').trim();
  const hrEmail = String(data.hrEmail || '').trim();
  const salaryCreditDay = String(data.salaryCreditDay || '5th').trim();
  const pfEsiNote = String(
    data.pfEsiNote || "Provident Fund (PF) and Employees' State Insurance (ESI) are not applicable."
  ).trim();

  const monthlyGross = Math.round(parseNumericAmount(data.monthlyGross));
  const annualCtc = Math.round(parseNumericAmount(data.annualCtc || data.salary));
  const annualCtcFormatted = formatIndianCurrency(annualCtc);
  const annualCtcWords = rupeesInWordsIndian(annualCtc) || 'Rupees Zero Only';
  const monthlyGrossFormatted = formatIndianCurrency(monthlyGross);

  const poshChannel = hrEmail
    ? `or through the designated grievance channel at ${hrEmail},`
    : 'or through the Company’s designated grievance channel,';

  return {
    page1Opening: `Following your interview and subject to our discussions, we are pleased to offer you the position of **${designation}** at **${companyLegalName}**. The terms of your employment are set out below.`,
    page1Position: `This is a ${employmentTypeLower} position in the ${departmentPhrase}, based in ${workLocationCity}. You will report to ${reportingManager}.`,
    page1Joining: `You are required to report for duty on or before **${joiningDateLabel}**.`,
    page1Remuneration: `Your Annual Cost to Company (CTC) will be **INR ${annualCtcFormatted}/-** (${annualCtcWords}), i.e. a fixed monthly salary of **INR ${monthlyGrossFormatted}/-**. The break-up of your salary is given in Annexure A. Your compensation details are strictly confidential and should be discussed only with your reporting manager or the Human Resources Department.`,
    page1Probation: `You will be on probation for **${probationPeriod}** from your date of joining. The notice period is **${noticePeriod}**, both during probation and after confirmation.`,
    page1Terms: 'Your appointment will be governed by the General Terms & Conditions of Employment set out in Annexure B, and by the rules, regulations and policies of the Company in force from time to time.',

    page2DocsIntro: 'Please bring the following documents on your date of joining. The originals are required for verification, along with one self-attested photocopy of each:',
    page2RequiredDocs: [
      'Educational certificates and mark sheets (from Class 10 onwards)',
      'Relieving letter and last drawn pay slip from your previous employer, if applicable',
      'Aadhaar card',
      'Permanent Account Number (PAN) card',
      'Two recent passport-size photographs',
      'Bank account details (cancelled cheque or copy of passbook) for payroll processing',
    ].join('\n'),
    page2Conditions: [
      'This offer is subject to satisfactory professional reference checks and background verification.',
      'If you do not join on or before the date of joining stated above, this offer shall stand withdrawn unless extended by the Company in writing.',
      `This offer is valid until **${offerValidUntilLabel}**. Please sign and return a copy of this letter and its annexures by this date to confirm your acceptance.`,
    ].join('\n'),
    page2Closing: hrEmail
      ? `We look forward to welcoming you. For any queries, please write to **${hrEmail}**.`
      : 'We look forward to welcoming you.',
    page2Acceptance: 'I have read and understood the terms of this offer, including Annexures A, B and C, and hereby accept them.',

    page3Notes: [
      `Salary will be credited to your bank account on or before the ${salaryCreditDay} of every month.`,
      'Professional tax will be deducted from the gross salary, as applicable.',
      pfEsiNote,
    ].join('\n'),

    page4Body: [
      `These Terms & Conditions govern the employment relationship between ${companyLegalName} (“the Company”) and the employee. By accepting the offer of employment, the employee agrees to comply with them throughout the period of employment.`,
      '',
      '1. Appointment & Employment',
      '1.1 The employee is appointed in the designation and department stated in the offer letter, with effect from the date of joining.',
      '1.2 The employee will report to the assigned reporting manager, department head or any other person designated by management.',
      '1.3 The employee will perform the responsibilities of the position with professionalism, integrity, accountability and commitment.',
      '1.4 The Company may assign additional responsibilities, change work allocation or transfer the employee to another role, team or location, based on business needs, subject to applicable law.',
      '',
      '2. Probation & Confirmation',
      '2.1 The employee will be on probation for the period stated in the offer letter.',
      '2.2 During probation, the employee’s performance, attendance, punctuality, conduct, quality of work, communication and overall suitability will be evaluated.',
      '2.3 The Company may extend probation based on performance or business needs, subject to applicable law.',
      '2.4 Confirmation will be communicated in writing. Completing the probation period does not by itself amount to confirmation.',
      '',
      '3. Working Hours & Attendance',
      `3.1 Standard working hours are ${workingHours}, ${workingDays}, with a one-hour lunch break, or as prescribed by the Company from time to time.`,
      '3.2 Employees must report on time, maintain regular attendance and record attendance through the Company’s prescribed system.',
      '3.3 Late arrival, early departure or absence must be communicated to, and approved by, the reporting manager in advance wherever possible.',
      '3.4 Employees may occasionally be required to attend meetings, training, client or student interactions, events or other official work beyond regular hours, subject to applicable law and Company policy.',
      '3.5 Repeated attendance violations may lead to disciplinary action.',
      '',
      '4. Salary & Compensation',
      '4.1 Salary and compensation are as stated in the offer letter and Annexure A.',
    ].join('\n'),

    page5Body: [
      '4.2 Incentives, bonuses, reimbursements and other benefits, if any, are governed by the Company’s policies.',
      '4.3 Employees must provide accurate bank account and statutory details required for payroll.',
      '',
      '5. Leave & Holidays',
      `5.1 Employees are entitled to ${leaveEntitlement}, in addition to the holidays declared by the Company.`,
      '5.2 Leave is accrued at the rate of one day of Casual Leave and one day of Sick Leave for every completed month of service, from the date of joining.',
      '5.3 Planned leave must be applied for through the prescribed process and approved by the reporting manager in advance.',
      '5.4 Emergency or unplanned absence must be communicated to the reporting manager as early as reasonably possible.',
      '5.5 Leave will be considered approved only after confirmation from the reporting manager.',
      '5.6 Carry-forward, encashment, weekly offs and public holidays are governed by Company policy and statutory requirements.',
      '5.7 Unauthorised absence will be treated as loss of pay and may lead to disciplinary action.',
      '',
      '6. Roles, Responsibilities & Work Commitment',
      '6.1 Employees must understand and fulfil the duties of their designation and complete assigned tasks, projects and deliverables within agreed timelines.',
      '6.2 Employees must maintain professional standards and ensure the quality and accuracy of their work.',
      '6.3 Any delay or issue affecting assigned work must be communicated promptly to the reporting manager.',
      '6.4 Employees must cooperate with colleagues and other departments, and take part in official meetings, reviews and training as required.',
      '',
      '7. Code of Conduct & Workplace Discipline',
      '7.1 Employees must treat colleagues, clients, students, parents, vendors, business partners and management with respect.',
      '7.2 Bullying, abusive language or disrespectful behaviour will not be tolerated.',
      '7.3 Employees must act with honesty, transparency and ethical conduct, and must not engage in fraud, misrepresentation, manipulation of records or unauthorised financial transactions.',
      '7.4 Employees must not misuse their designation, authority or access privileges for personal benefit.',
      '7.5 Employees must follow the Company’s reporting structure, and raise any grievance through the appropriate internal channel.',
      '',
      '8. Confidentiality & Non-Disclosure',
      '8.1 In the course of employment, employees may have access to confidential information, including business strategies, financial records, client and student information, employee records, pricing, course content, marketing plans, source code, processes and internal documents.',
    ].join('\n'),

    page6Body: [
      '8.2 Employees must protect all confidential information and must not share, copy, publish, distribute or use it for personal gain or for any outside organisation without prior written authorisation.',
      '8.3 Client databases, student enquiries, leads and contact details are confidential Company property.',
      '8.4 These obligations continue after resignation or termination of employment.',
      '',
      '9. Company Property & Resource Usage',
      '9.1 All assets provided by the Company, including laptops, mobile phones, ID and access cards, documents and software accounts, remain Company property.',
      '9.2 Company property must be used responsibly, primarily for official purposes, and protected against loss, damage, theft or unauthorised use.',
      '9.3 Company property must not be handed over to unauthorised persons, and any loss or damage must be reported immediately.',
      '9.4 All assets must be returned on resignation, termination or whenever requested by management.',
      '9.5 Any recovery for loss or damage will be subject to verification, applicable law and due process.',
      '',
      '10. Data Security & Digital Communication',
      '10.1 Employees must follow the Company’s data protection, cybersecurity and information security policies, and the Digital Personal Data Protection Act, 2023 when handling personal data of students, clients or colleagues.',
      '10.2 Passwords, OTPs, login credentials and access permissions must not be shared with anyone.',
      '10.3 Company or client data must not be downloaded, transferred or stored on personal devices, personal email or unauthorised cloud platforms.',
      '10.4 Employees must not install unauthorised software or access restricted systems without approval.',
      '10.5 Any suspected data leak, unauthorised disclosure, cyber incident or phishing attempt must be reported to management immediately.',
      '',
      '11. Conflict of Interest & Outside Employment',
      '11.1 Employees must disclose any actual or potential conflict of interest that could affect their duties or the Company’s business.',
      '11.2 Employees must not take up any other employment, consultancy, freelance work or business without prior written approval from management.',
      '11.3 Employees must not use Company resources, confidential information or working hours for outside activities.',
      '11.4 During employment and for 12 months after it ends, employees must not solicit the Company’s clients, students, vendors or employees for any personal or competing business using Company information.',
    ].join('\n'),

    page7Body: [
      '12. Performance Evaluation & Career Development',
      '12.1 Performance will be reviewed periodically on work quality, productivity, targets, attendance, communication, teamwork, initiative and conduct.',
      '12.2 Employees are expected to accept constructive feedback and work towards continuous improvement.',
      '12.3 Promotions, role changes, salary revisions and additional responsibilities are based on performance, capability, organisational needs and management approval.',
      '',
      '13. Intellectual Property & Ownership of Work',
      '13.1 All work created by employees in the course of employment, or for Company assignments, belongs to the Company. This includes software, source code, course and training material, documents, designs, presentations, marketing content, databases and business processes.',
      '13.2 Employees must not sell, reproduce, distribute or commercially use Company-owned work without written authorisation.',
      '13.3 Employees must respect third-party intellectual property, copyrights and licences, and must disclose in writing any pre-existing intellectual property they propose to use in Company work.',
      '13.4 Employees will sign any documents reasonably needed to record or protect the Company’s ownership of such work, during or after employment.',
      '',
      '14. Social Media & External Communication',
      '14.1 Employees must not make official announcements, commitments or representations on behalf of the Company without authorisation.',
      '14.2 Official communications, promotional material, photographs, videos or client and student information may be published only with prior approval.',
      '',
      '15. Resignation & Notice Period',
      '15.1 An employee wishing to resign must submit a written resignation to the reporting manager or the Human Resources Department.',
      '15.2 The notice period is as stated in the offer letter.',
      '15.3 Employees must continue to perform their duties and complete handovers, documentation and pending work during the notice period.',
      '15.4 The Company may waive or reduce the notice period at its discretion. Any shortfall in notice may be adjusted against salary, in line with applicable law.',
      '',
      '16. Termination of Employment',
      'The Company may terminate employment, in accordance with applicable law and due procedure, for reasons including:',
      '16.1 Serious misconduct or material violation of Company policies;',
      '16.2 Breach of confidentiality or unauthorised disclosure of information;',
      '16.3 Fraud, dishonesty, falsification of records or misrepresentation, including false information given at the time of joining;',
      '16.4 Continued unsatisfactory performance despite reasonable opportunity to improve;',
    ].join('\n'),

    page8Body: [
      '16.5 Repeated unauthorised absence, including absence without prior notice for 3 or more consecutive working days;',
      '16.6 Misuse of Company assets, resources or information;',
      '16.7 Other legitimate business or organisational reasons.',
      'Any applicable notice, payment or statutory entitlement will be provided as per the employment terms and applicable law.',
      '',
      '17. Exit Formalities & Full and Final Settlement',
      'On resignation or termination, the employee must:',
      '17.1 Hand over all assigned responsibilities, work files, records and project information through approved Company channels.',
      '17.2 Ensure no Company or client information is retained on personal accounts or devices.',
      '17.3 Complete the exit formalities with the Human Resources Department and the reporting manager.',
      'Wages due will be paid within two working days of the last working day, as required under the Code on Wages, 2019. Any other dues will be settled as per applicable law. The relieving letter will be issued on completion of the exit formalities.',
      '',
      '18. Prevention of Sexual Harassment & Workplace Safety',
      '18.1 The Company is committed to a safe, respectful and inclusive workplace.',
      '18.2 Sexual harassment, discrimination, intimidation or any inappropriate conduct is strictly prohibited.',
      `18.3 Complaints may be raised with the Internal Committee (or, where applicable, the Local Committee constituted by the District Officer), ${poshChannel} as provided under the Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013.`,
      '18.4 All complaints will be handled confidentially and as per the applicable legal procedure.',
      '',
      '19. Company Policies & Management Instructions',
      '19.1 Employees must comply with all Company policies, standard operating procedures and official instructions communicated by management.',
      '19.2 The Company may introduce, revise or update its policies based on business needs, subject to applicable law. Employees are responsible for staying informed about them.',
      '19.3 Any material change to an individual’s employment terms will be communicated in writing.',
      '19.4 In case of any inconsistency, applicable law and the signed offer letter will prevail.',
      '',
      '20. Governing Law & Jurisdiction',
      `These Terms & Conditions are governed by the laws of India and the applicable employment laws of Tamil Nadu. Any dispute arising out of the employment will be subject to the exclusive jurisdiction of the competent courts at ${jurisdiction}.`,
    ].join('\n'),

    page9Intro: `I, **${fullName || '______________________'}**, hereby confirm that:`,
    page9Declarations: [
      'I understand that compliance with these terms is a condition of my employment, and I will perform my responsibilities with honesty, professionalism, integrity, accountability and commitment.',
      'All information and documents I have provided during recruitment and onboarding are true and accurate to the best of my knowledge.',
      'I am not bound by any agreement with a previous employer that prevents me from joining or working for the Company.',
      'I consent to the Company verifying my background and processing my personal data for employment purposes.',
    ].join('\n'),
  };
}

/**
 * Generate the complete 9-page Offer Letter PDF matching Offer_Letter_Urbancode_v6.pdf.
 *
 * @param {object} data - Dynamic employee, employment, salary, and company data
 * @param {object} [options] - Optional preloaded font/image byte buffers for Node tests
 * @returns {Promise<{ pdfBytes: Uint8Array, pageCount: number, fontUsed: string, warnings: string[] }>}
 */
export async function generateOfferLetterV6Pdf(data = {}, options = {}) {
  const warnings = [];
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const companyLegalName = String(data.companyLegalName || data.company || '').trim();
  const fullName = String(data.candidateName || '').trim();
  const firstName =
    String(data.firstName || '').trim() ||
    (fullName ? fullName.split(/\s+/)[0] : '');

  pdfDoc.setTitle(`Offer Letter - ${fullName || 'Candidate'}`);
  pdfDoc.setCreator('InOut HR Management System');

  // Embed Poppins Regular & Bold (OFL TTF) with controlled fallback reporting
  let fontRegular;
  let fontBold;
  let fontUsed = 'Poppins';
  let usingStandardFallback = false;

  try {
    const regBytes = await fetchBinaryAsset(
      options.regularFontBytes || poppinsRegularUrl
    );
    const boldBytes = await fetchBinaryAsset(
      options.boldFontBytes || poppinsBoldUrl
    );
    if (!regBytes || !boldBytes) {
      throw new Error('Poppins TTF font buffers unavailable');
    }
    fontRegular = await pdfDoc.embedFont(regBytes, { subset: true });
    fontBold = await pdfDoc.embedFont(boldBytes, { subset: true });
  } catch (fontErr) {
    usingStandardFallback = true;
    fontUsed = 'Helvetica (fallback)';
    warnings.push(
      `Poppins font could not be loaded (${fontErr?.message || 'unknown error'}); fell back to standard Helvetica.`
    );
    fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  }

  const clean = (txt) => {
    const str = String(txt == null ? '' : txt);
    if (!usingStandardFallback) return str;
    return sanitizeTextForStandardFonts(str, [fontRegular, fontBold]);
  };

  // Embed company logo, signature, seal once each and reuse across pages
  let logoImage = null;
  let signatureImage = null;
  let sealImage = null;

  if (data.logoBytes || data.logoUrl) {
    try {
      const bytes = await fetchBinaryAsset(data.logoBytes || data.logoUrl);
      logoImage = await embedImageSafe(pdfDoc, bytes);
    } catch (err) {
      warnings.push(`Company logo could not be embedded: ${err?.message || err}`);
    }
  }
  if (data.signatureBytes || data.signatureUrl) {
    try {
      const bytes = await fetchBinaryAsset(data.signatureBytes || data.signatureUrl);
      signatureImage = await embedImageSafe(pdfDoc, bytes);
    } catch (err) {
      warnings.push(`Signature image could not be embedded: ${err?.message || err}`);
    }
  }
  if (data.sealBytes || data.sealUrl) {
    try {
      const bytes = await fetchBinaryAsset(data.sealBytes || data.sealUrl);
      sealImage = await embedImageSafe(pdfDoc, bytes);
    } catch (err) {
      warnings.push(`Company seal image could not be embedded: ${err?.message || err}`);
    }
  }

  // Normalize all dynamic fields
  const addressLines = String(data.companyAddress || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const taxParts = [];
  if (String(data.cin || '').trim()) taxParts.push(`CIN: ${String(data.cin).trim()}`);
  if (String(data.gstin || '').trim()) taxParts.push(`GSTIN: ${String(data.gstin).trim()}`);
  const companyTaxLine = taxParts.join(' | ');

  const offerDateLabel = formatOrdinalDate(data.offerDate) || formatOrdinalDate(new Date().toISOString().slice(0, 10));
  const joiningDateLabel = formatOrdinalDate(data.joiningDate) || '—';
  const offerValidUntilLabel = formatOrdinalDate(data.offerValidUntil) || '—';

  const designation = String(data.designation || '').trim();
  const departmentRaw = String(data.department || '').trim();
  const departmentPhrase = departmentRaw
    ? /department$/i.test(departmentRaw)
      ? departmentRaw
      : `${departmentRaw} Department`
    : 'assigned department';
  const employmentTypeLower = String(data.employmentType || 'Full-Time')
    .trim()
    .toLowerCase();
  const workLocationCity = String(data.workLocationCity || data.workLocation || 'Chennai').trim();
  const reportingManager = String(data.reportingManager || '').trim() || 'your Reporting Manager';
  const probationPeriod = String(data.probationPeriod || '6 months').trim();
  const noticePeriod = String(data.noticePeriod || '2 months').trim();
  const workingHours = String(data.workingHours || '9:30 AM to 6:30 PM').trim();
  const workingDays = String(data.workingDays || 'Monday to Saturday').trim();
  const leaveEntitlement = String(
    data.leaveEntitlement ||
      '12 days of Casual Leave and 12 days of Sick Leave per calendar year'
  ).trim();
  const jurisdiction = String(data.jurisdiction || 'Chennai, Tamil Nadu').trim();
  const hrEmail = String(data.hrEmail || '').trim();
  const salaryCreditDay = String(data.salaryCreditDay || '5th').trim();
  const pfEsiNote = String(
    data.pfEsiNote ||
      "Provident Fund (PF) and Employees' State Insurance (ESI) are not applicable."
  ).trim();
  const signatoryName = String(data.signatoryName || 'Authorised Signatory').trim();
  const signatoryDesignation = String(data.signatoryDesignation || 'Human Resources').trim();

  // Salary values (never confuse Annual CTC with Monthly Gross)
  const monthlyGross = Math.round(parseNumericAmount(data.monthlyGross));
  const annualCtc = Math.round(parseNumericAmount(data.annualCtc || data.salary));
  const basicMonthly = Math.round(parseNumericAmount(data.basic));
  const hraMonthly = Math.round(parseNumericAmount(data.hra));
  const conveyanceMonthly = Math.round(parseNumericAmount(data.conveyance));
  const otherMonthly = Math.round(parseNumericAmount(data.otherAllowance));

  const annualCtcFormatted = formatIndianCurrency(annualCtc);
  const annualCtcWords = rupeesInWordsIndian(annualCtc) || 'Rupees Zero Only';
  const monthlyGrossFormatted = formatIndianCurrency(monthlyGross);

  const defaultContent = getDefaultOfferLetterV6Content(data);
  const ov = data.contentOverrides && typeof data.contentOverrides === 'object' ? data.contentOverrides : {};
  const C = { ...defaultContent, ...ov };
  const splitLines = (str) =>
    String(str || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

  const headerCtx = {
    companyLegalName,
    companyAddressLines: addressLines,
    companyTaxLine,
    logoImage,
    fontRegular,
    fontBold,
    clean,
  };

  const addBrandedPage = (pageNumber) => {
    const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    drawHeaderAndFooter(page, { ...headerCtx, pageNumber, totalPages: TOTAL_PAGES });
    return page;
  };

  const checkOverflow = (pageNumber, finalY) => {
    if (finalY < CONTENT_BOTTOM_Y) {
      warnings.push(
        `Page ${pageNumber} content reached y=${finalY.toFixed(1)}pt (below footer margin ${CONTENT_BOTTOM_Y}pt).`
      );
    }
  };

  // ============================================================================
  // PAGE 1 — OFFER LETTER
  // ============================================================================
  {
    const page = addBrandedPage(1);
    let y = CONTENT_TOP_Y;

    // Date line (right-aligned, matching top-right style)
    const dateText = clean(`Date: ${offerDateLabel}`);
    const dateW = fontRegular.widthOfTextAtSize(dateText, 10);
    page.drawText(dateText, {
      x: A4_WIDTH - MARGIN_RIGHT - dateW,
      y,
      size: 10,
      font: fontRegular,
      color: COLOR_TEXT,
    });
    y -= 28;

    // Title
    y = drawCenteredHeading(page, 'OFFER LETTER', {
      y,
      fontSize: 13.5,
      fontBold,
      underline: true,
      clean,
    });
    y -= 10;

    // Subject
    y = drawJustifiedRuns(
      page,
      `**Subject: Offer of Employment – ${designation}**`,
      {
        y,
        fontSize: 10.5,
        lineHeight: 15,
        justify: false,
        color: COLOR_BLACK,
        fontRegular,
        fontBold,
        clean,
      }
    );
    y -= 10;

    // Greeting
    y = drawJustifiedRuns(page, `Dear ${firstName || fullName},`, {
      y,
      fontSize: 10.5,
      lineHeight: 15,
      justify: false,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 6;

    // Opening paragraph
    y = drawJustifiedRuns(page, C.page1Opening, {
      y,
      fontSize: 10.2,
      lineHeight: 15.2,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 12;

    // Position & Location
    y = drawSectionHeading(page, 'Position & Location', { y, fontSize: 10.8, fontBold, clean });
    y = drawJustifiedRuns(page, C.page1Position, {
      y,
      fontSize: 10.2,
      lineHeight: 15.2,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 12;

    // Date of Joining
    y = drawSectionHeading(page, 'Date of Joining', { y, fontSize: 10.8, fontBold, clean });
    y = drawJustifiedRuns(page, C.page1Joining, {
      y,
      fontSize: 10.2,
      lineHeight: 15.2,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 12;

    // Remuneration
    y = drawSectionHeading(page, 'Remuneration', { y, fontSize: 10.8, fontBold, clean });
    y = drawJustifiedRuns(page, C.page1Remuneration, {
      y,
      fontSize: 10.2,
      lineHeight: 15.2,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 12;

    // Probation & Notice Period
    y = drawSectionHeading(page, 'Probation & Notice Period', { y, fontSize: 10.8, fontBold, clean });
    y = drawJustifiedRuns(page, C.page1Probation, {
      y,
      fontSize: 10.2,
      lineHeight: 15.2,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 12;

    // Terms of Employment
    y = drawSectionHeading(page, 'Terms of Employment', { y, fontSize: 10.8, fontBold, clean });
    y = drawJustifiedRuns(page, C.page1Terms, {
      y,
      fontSize: 10.2,
      lineHeight: 15.2,
      fontRegular,
      fontBold,
      clean,
    });

    checkOverflow(1, y);
  }

  // ============================================================================
  // PAGE 2 — DOCUMENTS REQUIRED, CONDITIONS OF OFFER, SIGNATORY & ACCEPTANCE
  // ============================================================================
  {
    const page = addBrandedPage(2);
    let y = CONTENT_TOP_Y;

    y = drawSectionHeading(page, 'Documents Required on Joining', {
      y,
      fontSize: 10.8,
      fontBold,
      clean,
    });
    y = drawJustifiedRuns(page, C.page2DocsIntro, {
      y,
      fontSize: 10,
      lineHeight: 14.5,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 6;

    const requiredDocs = splitLines(C.page2RequiredDocs);
    requiredDocs.forEach((item, idx) => {
      y = drawNumberedItem(page, `${idx + 1}.`, item, {
        y,
        labelWidth: 20,
        fontSize: 10,
        lineHeight: 14.2,
        fontRegular,
        fontBold,
        clean,
      });
      y -= 3;
    });

    y -= 10;

    y = drawSectionHeading(page, 'Conditions of Offer', {
      y,
      fontSize: 10.8,
      fontBold,
      clean,
    });

    const offerConditions = splitLines(C.page2Conditions);
    offerConditions.forEach((item, idx) => {
      y = drawNumberedItem(page, `${idx + 1}.`, item, {
        y,
        labelWidth: 20,
        fontSize: 10,
        lineHeight: 14.5,
        fontRegular,
        fontBold,
        clean,
      });
      y -= 4;
    });

    y -= 10;

    y = drawJustifiedRuns(page, C.page2Closing, {
      y,
      fontSize: 10,
      lineHeight: 14.5,
      justify: false,
      fontRegular,
      fontBold,
      clean,
    });

    // Signatory (left) & Candidate Acceptance (right) — clean two-column layout
    const blockTopY = Math.min(y - 24, 305);

    // Left column: Yours sincerely, For <Company>, Signature stacked above Seal, then 4-line signatory block
    let leftY = blockTopY;
    page.drawText(clean('Yours sincerely,'), {
      x: MARGIN_LEFT,
      y: leftY,
      size: 10,
      font: fontRegular,
      color: COLOR_TEXT,
    });
    leftY -= 16;
    const forPrefix = clean('For ');
    const forPrefixW = fontRegular.widthOfTextAtSize(forPrefix, 10);
    page.drawText(forPrefix, {
      x: MARGIN_LEFT,
      y: leftY,
      size: 10,
      font: fontRegular,
      color: COLOR_TEXT,
    });
    page.drawText(clean(companyLegalName), {
      x: MARGIN_LEFT + forPrefixW,
      y: leftY,
      size: 10,
      font: fontBold,
      color: COLOR_BLACK,
    });

    // Stacked Signature (top) + Company Seal (below)
    const sigZoneTop = leftY - 12;
    const sigZoneBottom = sigZoneTop - 118;

    if (signatureImage && sealImage) {
      const sigDims = fitDimensions(signatureImage, 118, 38);
      const sealDims = fitDimensions(sealImage, 70, 70);
      const sigY = sigZoneTop - sigDims.height;
      page.drawImage(signatureImage, {
        x: MARGIN_LEFT,
        y: sigY,
        width: sigDims.width,
        height: sigDims.height,
      });
      page.drawImage(sealImage, {
        x: MARGIN_LEFT + 2,
        y: sigY - 6 - sealDims.height,
        width: sealDims.width,
        height: sealDims.height,
      });
    } else if (signatureImage) {
      const dims = fitDimensions(signatureImage, 136, 98);
      page.drawImage(signatureImage, {
        x: MARGIN_LEFT,
        y: sigZoneTop - dims.height,
        width: dims.width,
        height: dims.height,
      });
    } else if (sealImage) {
      const dims = fitDimensions(sealImage, 86, 86);
      page.drawImage(sealImage, {
        x: MARGIN_LEFT + 2,
        y: sigZoneTop - dims.height,
        width: dims.width,
        height: dims.height,
      });
    } else {
      page.drawLine({
        start: { x: MARGIN_LEFT, y: sigZoneBottom + 24 },
        end: { x: MARGIN_LEFT + 140, y: sigZoneBottom + 24 },
        thickness: 0.7,
        color: COLOR_RULE,
      });
    }

    const sigBlockStartY = sigZoneBottom - 8;
    let sigTextY = sigBlockStartY;
    const hasCustomSignatoryName =
      signatoryName && signatoryName.toLowerCase() !== 'authorised signatory';

    page.drawText(clean('Authorised Signatory'), {
      x: MARGIN_LEFT,
      y: sigTextY,
      size: 10,
      font: fontBold,
      color: COLOR_BLACK,
    });
    sigTextY -= 15;

    if (hasCustomSignatoryName) {
      page.drawText(clean(signatoryName), {
        x: MARGIN_LEFT,
        y: sigTextY,
        size: 10,
        font: fontBold,
        color: COLOR_BLACK,
      });
      sigTextY -= 15;
    }

    if (signatoryDesignation) {
      page.drawText(clean(signatoryDesignation), {
        x: MARGIN_LEFT,
        y: sigTextY,
        size: 9.8,
        font: fontRegular,
        color: COLOR_TEXT,
      });
      sigTextY -= 15;
    }

    const shortCompanyName = companyLegalName
      .replace(/\s*Pvt\.?\s*Ltd\.?$/i, '')
      .trim();
    if (shortCompanyName) {
      page.drawText(clean(shortCompanyName), {
        x: MARGIN_LEFT,
        y: sigTextY,
        size: 9.8,
        font: fontRegular,
        color: COLOR_TEXT,
      });
    }

    // Right column: Clean borderless ACCEPTANCE section aligned with left column
    const accX = 310;
    const accW = A4_WIDTH - MARGIN_RIGHT - accX;
    let accY = blockTopY;

    page.drawText(clean('ACCEPTANCE'), {
      x: accX,
      y: accY,
      size: 10.2,
      font: fontBold,
      color: COLOR_BLACK,
    });
    accY -= 16;
    drawJustifiedRuns(page, C.page2Acceptance, {
      x: accX,
      y: accY,
      maxWidth: accW,
      fontSize: 9.8,
      lineHeight: 15,
      justify: false,
      fontRegular,
      fontBold,
      clean,
    });

    // Align Signature & Date lines with Authorised Signatory block on the left
    const accSigLabel = clean('Signature: ');
    const accSigLabelW = fontBold.widthOfTextAtSize(accSigLabel, 10);
    page.drawText(accSigLabel, {
      x: accX,
      y: sigBlockStartY,
      size: 10,
      font: fontBold,
      color: COLOR_BLACK,
    });
    page.drawLine({
      start: { x: accX + accSigLabelW, y: sigBlockStartY - 1 },
      end: { x: accX + accSigLabelW + 108, y: sigBlockStartY - 1 },
      thickness: 0.75,
      color: COLOR_TEXT,
    });

    const accDateY = sigBlockStartY - 18;
    const accDateLabel = clean('Date: ');
    const accDateLabelW = fontRegular.widthOfTextAtSize(accDateLabel, 10);
    page.drawText(accDateLabel, {
      x: accX,
      y: accDateY,
      size: 10,
      font: fontRegular,
      color: COLOR_TEXT,
    });
    page.drawLine({
      start: { x: accX + accDateLabelW, y: accDateY - 1 },
      end: { x: accX + accDateLabelW + 108, y: accDateY - 1 },
      thickness: 0.75,
      color: COLOR_TEXT,
    });

    checkOverflow(2, Math.min(sigTextY, accDateY));
  }

  // ============================================================================
  // PAGE 3 — ANNEXURE - A (SALARY STRUCTURE)
  // ============================================================================
  {
    const page = addBrandedPage(3);
    let y = CONTENT_TOP_Y - 4;

    y = drawCenteredHeading(page, 'ANNEXURE – A', { y, fontSize: 12, fontBold, clean });
    y = drawCenteredHeading(page, 'SALARY STRUCTURE', {
      y: y + 2,
      fontSize: 11.5,
      fontBold,
      underline: true,
      clean,
    });
    y -= 14;

    const metaRows = [
      ['Name', fullName || '—'],
      ['Designation', designation || '—'],
      ['Effective From', 'Date of joining'],
    ];
    metaRows.forEach(([label, value]) => {
      page.drawText(clean(label), {
        x: MARGIN_LEFT,
        y,
        size: 10.2,
        font: fontBold,
        color: COLOR_BLACK,
      });
      page.drawText(clean(':'), {
        x: MARGIN_LEFT + 92,
        y,
        size: 10.2,
        font: fontBold,
        color: COLOR_BLACK,
      });
      page.drawText(clean(value), {
        x: MARGIN_LEFT + 104,
        y,
        size: 10.2,
        font: fontRegular,
        color: COLOR_TEXT,
      });
      y -= 18;
    });

    y -= 14;

    // 4-column table matching reference PDF dimensions: [51, 190.5, 117.5, 122] = 481pt, rowHeight = 30pt
    const colWidths = [51, 190.5, 117.5, 122];
    const rowHeight = 30;
    const tableRows = [
      {
        isHeader: true,
        bold: true,
        fill: COLOR_TABLE_BG,
        cells: ['S. No.', 'Heads of Salary', 'Per Month (INR)', 'Per Annum (INR)'],
      },
      {
        cells: [
          '1',
          'Basic Salary',
          formatIndianCurrency(basicMonthly),
          formatIndianCurrency(basicMonthly * 12),
        ],
      },
      {
        cells: [
          '2',
          'House Rent Allowance (HRA)',
          formatIndianCurrency(hraMonthly),
          formatIndianCurrency(hraMonthly * 12),
        ],
      },
      {
        cells: [
          '3',
          'Conveyance Allowance',
          formatIndianCurrency(conveyanceMonthly),
          formatIndianCurrency(conveyanceMonthly * 12),
        ],
      },
      {
        cells: [
          '4',
          'Other Allowance',
          formatIndianCurrency(otherMonthly),
          formatIndianCurrency(otherMonthly * 12),
        ],
      },
      {
        bold: true,
        fill: COLOR_TABLE_BG,
        cells: [
          '5',
          'Gross Salary (1 to 4)',
          formatIndianCurrency(monthlyGross),
          formatIndianCurrency(monthlyGross * 12),
        ],
      },
      {
        bold: true,
        fill: COLOR_TABLE_BG,
        cells: [
          '6',
          'Cost to Company (CTC)',
          formatIndianCurrency(monthlyGross),
          formatIndianCurrency(annualCtc),
        ],
      },
    ];

    let tableTopY = y;
    tableRows.forEach((row) => {
      const rowBottomY = tableTopY - rowHeight;
      let colX = MARGIN_LEFT;
      colWidths.forEach((cw, ci) => {
        page.drawRectangle({
          x: colX,
          y: rowBottomY,
          width: cw,
          height: rowHeight,
          color: row.fill || rgb(1, 1, 1),
          borderColor: COLOR_RULE,
          borderWidth: 0.75,
        });

        const cellText = clean(row.cells[ci]);
        const usedFont = row.bold ? fontBold : fontRegular;
        const fs = row.isHeader ? 9.8 : 10;
        const tw = usedFont.widthOfTextAtSize(cellText, fs);
        let textX = colX + 8;
        if (ci === 0) {
          // Center S. No.
          textX = colX + (cw - tw) / 2;
        } else if (ci >= 2) {
          // Right-align numbers (center header labels)
          textX = row.isHeader ? colX + (cw - tw) / 2 : colX + cw - tw - 10;
        }
        const textY = rowBottomY + (rowHeight - fs) / 2 + 1.5;
        page.drawText(cellText, {
          x: textX,
          y: textY,
          size: fs,
          font: usedFont,
          color: row.bold ? COLOR_BLACK : COLOR_TEXT,
        });

        colX += cw;
      });
      tableTopY = rowBottomY;
    });

    y = tableTopY - 26;

    y = drawSectionHeading(page, 'Notes:', { y, fontSize: 10.5, fontBold, clean });
    const salaryNotes = splitLines(C.page3Notes);
    salaryNotes.forEach((note, idx) => {
      y = drawNumberedItem(page, `${idx + 1}.`, note, {
        y,
        labelWidth: 20,
        fontSize: 10,
        lineHeight: 14.5,
        fontRegular,
        fontBold,
        clean,
      });
      y -= 4;
    });

    checkOverflow(3, y);
  }

  // ============================================================================
  // PAGES 4 TO 8 — ANNEXURE - B (GENERAL TERMS & CONDITIONS OF EMPLOYMENT)
  // Exact 20 clauses preserved verbatim from Offer_Letter_Urbancode_v6.pdf
  // ============================================================================
  const drawClauseItem = (page, num, text, y, opts = {}) =>
    drawNumberedItem(page, num, text, {
      y,
      labelWidth: 26,
      fontSize: opts.fontSize || 9.4,
      lineHeight: opts.lineHeight || 13.3,
      justify: true,
      fontRegular,
      fontBold,
      clean,
    });

  const drawStructuredAnnexurePage = (page, bodyText, startY, { itemGap = 2.5, sectionGap = 8 } = {}) => {
    let y = startY;
    const rawLines = String(bodyText || '').split(/\r?\n/);
    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i].trim();
      if (!line) {
        y -= sectionGap;
        continue;
      }
      const subMatch = line.match(/^(\d+\.\d+)\s+(.+)$/);
      if (subMatch) {
        y = drawClauseItem(page, subMatch[1], subMatch[2], y) - itemGap;
        continue;
      }
      if (/^\d+\.\s+.+$/.test(line)) {
        y = drawSectionHeading(page, line, { y, fontSize: 10.2, fontBold, clean });
        continue;
      }
      y = drawJustifiedRuns(page, line, {
        y,
        fontSize: 9.4,
        lineHeight: 13.3,
        fontRegular,
        fontBold,
        clean,
      }) - itemGap;
    }
    return y;
  };

  // --- PAGE 4: Annexure B intro + Clauses 1, 2, 3, 4.1 ---
  {
    const page = addBrandedPage(4);
    let y = CONTENT_TOP_Y - 2;

    y = drawCenteredHeading(page, 'ANNEXURE – B', { y, fontSize: 12, fontBold, clean });
    y = drawCenteredHeading(page, 'GENERAL TERMS & CONDITIONS OF EMPLOYMENT', {
      y: y + 2,
      fontSize: 11,
      fontBold,
      underline: true,
      clean,
    });
    y -= 6;

    y = drawStructuredAnnexurePage(page, C.page4Body, y, { itemGap: 2.5, sectionGap: 6.5 });
    checkOverflow(4, y);
  }

  // --- PAGE 5: Clauses 4.2-4.3, 5, 6, 7, 8.1 ---
  {
    const page = addBrandedPage(5);
    const y = drawStructuredAnnexurePage(page, C.page5Body, CONTENT_TOP_Y, { itemGap: 2.5, sectionGap: 6.5 });
    checkOverflow(5, y);
  }

  // --- PAGE 6: Clauses 8.2-8.4, 9, 10, 11 ---
  {
    const page = addBrandedPage(6);
    const y = drawStructuredAnnexurePage(page, C.page6Body, CONTENT_TOP_Y, { itemGap: 3, sectionGap: 8 });
    checkOverflow(6, y);
  }

  // --- PAGE 7: Clauses 12, 13, 14, 15, 16.1-16.4 ---
  {
    const page = addBrandedPage(7);
    const y = drawStructuredAnnexurePage(page, C.page7Body, CONTENT_TOP_Y, { itemGap: 2.8, sectionGap: 7.5 });
    checkOverflow(7, y);
  }

  // --- PAGE 8: Clauses 16.5-16.7, 17, 18, 19, 20 ---
  {
    const page = addBrandedPage(8);
    const y = drawStructuredAnnexurePage(page, C.page8Body, CONTENT_TOP_Y, { itemGap: 2.5, sectionGap: 7.5 });
    checkOverflow(8, y);
  }

  // ============================================================================
  // PAGE 9 — ANNEXURE - C (EMPLOYEE DECLARATION & ACCEPTANCE)
  // ============================================================================
  {
    const page = addBrandedPage(9);
    let y = CONTENT_TOP_Y - 4;

    y = drawCenteredHeading(page, 'ANNEXURE – C', { y, fontSize: 12, fontBold, clean });
    y = drawCenteredHeading(page, 'EMPLOYEE DECLARATION & ACCEPTANCE', {
      y: y + 2,
      fontSize: 11.5,
      fontBold,
      underline: true,
      clean,
    });
    y -= 18;

    y = drawJustifiedRuns(page, C.page9Intro, {
      y,
      fontSize: 10.3,
      lineHeight: 15,
      justify: false,
      fontRegular,
      fontBold,
      clean,
    });
    y -= 10;

    const declarations = splitLines(C.page9Declarations);
    declarations.forEach((decl, idx) => {
      y = drawNumberedItem(page, `${idx + 1}.`, decl, {
        y,
        labelWidth: 22,
        fontSize: 10.2,
        lineHeight: 15.2,
        justify: true,
        fontRegular,
        fontBold,
        clean,
      });
      y -= 8;
    });

    y -= 28;

    const signRows = [
      ['Signature', '____________________________'],
      ['Name', fullName || '—'],
      ['Date', '____________________________'],
      ['Place', workLocationCity || '—'],
    ];
    signRows.forEach(([label, val]) => {
      page.drawText(clean(label), {
        x: MARGIN_LEFT,
        y,
        size: 10.2,
        font: fontBold,
        color: COLOR_BLACK,
      });
      page.drawText(clean(':'), {
        x: MARGIN_LEFT + 72,
        y,
        size: 10.2,
        font: fontBold,
        color: COLOR_BLACK,
      });
      page.drawText(clean(val), {
        x: MARGIN_LEFT + 84,
        y,
        size: 10.2,
        font: fontRegular,
        color: COLOR_TEXT,
      });
      y -= 24;
    });

    checkOverflow(9, y);
  }

  const pdfBytes = await pdfDoc.save();
  return {
    pdfBytes,
    pageCount: pdfDoc.getPageCount(),
    fontUsed,
    warnings,
  };
}
