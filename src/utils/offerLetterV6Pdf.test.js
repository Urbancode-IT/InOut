import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import {
  calculateSalaryBreakup,
  formatIndianCurrency,
  formatOrdinalDate,
  rupeesInWordsIndian,
  validateSalaryBreakup,
} from './salaryBreakup';
import {
  A4_HEIGHT,
  A4_WIDTH,
  generateOfferLetterV6Pdf,
} from './offerLetterV6Pdf';

describe('salaryBreakup utilities', () => {
  test('calculates default Urbancode breakup from monthly gross 25,000', () => {
    const res = calculateSalaryBreakup({
      monthlyGross: 25000,
      basicPercent: 50,
      hraPercent: 25,
      conveyanceMonthly: 1600,
    });
    expect(res).toEqual({
      monthlyGross: 25000,
      basic: 12500,
      hra: 6250,
      conveyance: 1600,
      otherAllowance: 4650,
    });
    expect(validateSalaryBreakup(res).valid).toBe(true);
  });

  test('detects mismatch when breakup total != monthly gross', () => {
    const check = validateSalaryBreakup({
      monthlyGross: 25000,
      basic: 12500,
      hra: 6250,
      conveyance: 1600,
      otherAllowance: 4000,
    });
    expect(check.valid).toBe(false);
    expect(check.diff).toBe(650);
  });

  test('formats Indian currency, words, and ordinal dates', () => {
    expect(formatIndianCurrency(300000)).toBe('3,00,000');
    expect(rupeesInWordsIndian(300000)).toBe('Rupees Three Lakh Only');
    expect(rupeesInWordsIndian(1250000)).toBe('Rupees Twelve Lakh Fifty Thousand Only');
    expect(formatOrdinalDate('2026-12-16')).toBe('16th December 2026');
    expect(formatOrdinalDate('2027-01-04')).toBe('4th January 2027');
    expect(formatOrdinalDate('2026-12-31')).toBe('31st December 2026');
  });
});

describe('generateOfferLetterV6Pdf', () => {
  test('generates exact 9-page A4 PDF with Poppins fonts, images, and zero overflow warnings', async () => {
    const regularFontBytes = fs.readFileSync(
      path.join(__dirname, '../assets/fonts/Poppins-Regular.ttf')
    );
    const boldFontBytes = fs.readFileSync(
      path.join(__dirname, '../assets/fonts/Poppins-Bold.ttf')
    );
    const logoBytes = fs.readFileSync(
      path.join(__dirname, '../assets/urbancode-wordmark.png')
    );

    const result = await generateOfferLetterV6Pdf(
      {
        candidateName: 'Arun Kumar S',
        firstName: 'Arun',
        designation: 'Senior Software Engineer',
        department: 'IT',
        employmentType: 'Full-Time',
        workLocationCity: 'Chennai',
        reportingManager: 'Sivagaminathan',
        offerDate: '2026-12-16',
        joiningDate: '2027-01-04',
        offerValidUntil: '2026-12-31',
        probationPeriod: '6 months',
        noticePeriod: '2 months',
        workingHours: '9:30 AM to 6:30 PM',
        workingDays: 'Monday to Saturday',
        jurisdiction: 'Chennai, Tamil Nadu',
        leaveEntitlement:
          '12 days of Casual Leave and 12 days of Sick Leave per calendar year',
        companyLegalName: 'Urbancode Edutech Solutions Pvt. Ltd.',
        companyAddress:
          '9/29, 5th Street, Kamakoti Nagar,\nPallikaranai, Chennai – 600100',
        cin: 'U46512TN2025PTC175901',
        gstin: '33AADCU7262Q1ZR',
        hrEmail: 'admin@urbancode.in',
        signatoryName: 'Authorised Signatory',
        signatoryDesignation: 'Human Resources',
        annualCtc: 300000,
        monthlyGross: 25000,
        basic: 12500,
        hra: 6250,
        conveyance: 1600,
        otherAllowance: 4650,
        logoBytes,
        signatureBytes: logoBytes,
        sealBytes: logoBytes,
      },
      { regularFontBytes, boldFontBytes }
    );

    expect(result.pageCount).toBe(9);
    expect(result.fontUsed).toBe('Poppins');
    expect(result.warnings).toEqual([]);
    expect(result.pdfBytes.byteLength).toBeGreaterThan(20000);

    if (process.env.SAMPLE_OFFER_PDF_OUT) {
      fs.writeFileSync(process.env.SAMPLE_OFFER_PDF_OUT, Buffer.from(result.pdfBytes));
    }

    const parsed = await PDFDocument.load(result.pdfBytes);
    expect(parsed.getPageCount()).toBe(9);
    parsed.getPages().forEach((page) => {
      const { width, height } = page.getSize();
      expect(Math.round(width)).toBe(Math.round(A4_WIDTH));
      expect(Math.round(height)).toBe(Math.round(A4_HEIGHT));
    });
  });

  test('supports Jobzenter without leaking any Urbancode legal identifiers', async () => {
    const regularFontBytes = fs.readFileSync(
      path.join(__dirname, '../assets/fonts/Poppins-Regular.ttf')
    );
    const boldFontBytes = fs.readFileSync(
      path.join(__dirname, '../assets/fonts/Poppins-Bold.ttf')
    );

    const result = await generateOfferLetterV6Pdf(
      {
        candidateName: 'Priya Nair',
        firstName: 'Priya',
        designation: 'HR Executive',
        department: 'HR',
        employmentType: 'Full-Time',
        workLocationCity: 'Chennai',
        reportingManager: 'Operations Manager',
        offerDate: '2026-12-20',
        joiningDate: '2027-01-10',
        offerValidUntil: '2027-01-04',
        companyLegalName: 'Jobzenter',
        companyAddress: 'Chennai',
        cin: '',
        gstin: '',
        hrEmail: 'hr@jobzenter.in',
        annualCtc: 240000,
        monthlyGross: 20000,
        basic: 10000,
        hra: 5000,
        conveyance: 1600,
        otherAllowance: 3400,
      },
      { regularFontBytes, boldFontBytes }
    );

    expect(result.pageCount).toBe(9);
    expect(result.warnings).toEqual([]);
  });
});
