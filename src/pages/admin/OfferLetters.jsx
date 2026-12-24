import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { API_ENDPOINTS } from '../../utils/api';
import {
  Alert,
  Box,
  Container,
  Divider,
  Typography,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  Select,
  MenuItem,
  TextField,
  Button,
  FormControl,
  InputLabel,
  CircularProgress,
  Paper,
} from '@mui/material';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import letterheadUrl from '../../assets/letterhead.pdf';
import { toast } from 'react-toastify';
import { shrinkLetterheadPhoneIconOnAllPages } from '../../utils/letterheadFooter';
import { sanitizeTextForStandardFonts } from '../../utils/pdfTextSanitizer';
import { sendDocumentEmailApi } from '../../utils/sendEmail';
import {
  LETTER_OFFICE_ADDRESSES,
  applyMappedFieldsToForm,
  branchToWorkLocationKey,
  mapEmployeeToLetterFields,
} from '../../utils/mapEmployeeToLetterFields';
import {
  addDaysToIsoDate,
  calculateSalaryBreakup,
  formatIndianCurrency,
  normalizeCompanyKey,
  parseNumericAmount,
  rupeesInWordsIndian,
  validateSalaryBreakup,
} from '../../utils/salaryBreakup';
import { generateOfferLetterV6Pdf } from '../../utils/offerLetterV6Pdf';
import CompanySettingsDialog, {
  DEFAULT_URBANCODE_COMPANY,
} from '../../components/admin-dashboard/offers/CompanySettingsDialog';
import OfferContentEditorDialog from '../../components/admin-dashboard/offers/OfferContentEditorDialog';
import ucLogoUrl from '../../assets/urbancode-wordmark.png';

const SIGN_OFF_GAP = 14;
const MIN_PAGE_BOTTOM = 88;

const OFFICE_ADDRESSES = LETTER_OFFICE_ADDRESSES;

const guessWorkLocationBranch = (address) =>
  branchToWorkLocationKey(address) || (address ? 'Other' : '');

const stripSignOffFromBody = (text) => {
  const lines = text.split('\n');
  const signOffIndex = lines.findIndex((line) => /^\s*(\*\*)?warm\s+regards?,?(\*\*)?\s*$/i.test(line.trim()));
  if (signOffIndex >= 0) return lines.slice(0, signOffIndex).join('\n').trimEnd();
  return text;
};

/** Makes the signature's background transparent so it blends into the white
 * letter page regardless of whatever color the uploaded image's background is. */
const removeImageBackground = (file) => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    URL.revokeObjectURL(url);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);

      const { width, height } = canvas;
      const imageData = ctx.getImageData(0, 0, width, height);
      const { data } = imageData;

      const cornerIndexes = [
        0,
        (width - 1) * 4,
        (height - 1) * width * 4,
        ((height - 1) * width + (width - 1)) * 4,
      ];
      let r = 0, g = 0, b = 0;
      cornerIndexes.forEach((idx) => { r += data[idx]; g += data[idx + 1]; b += data[idx + 2]; });
      r /= cornerIndexes.length;
      g /= cornerIndexes.length;
      b /= cornerIndexes.length;

      const tolerance = 38;
      const feather = 22;
      for (let i = 0; i < data.length; i += 4) {
        const dr = data[i] - r;
        const dg = data[i + 1] - g;
        const db = data[i + 2] - b;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist <= tolerance) {
          data[i + 3] = 0;
        } else if (dist <= tolerance + feather) {
          data[i + 3] = Math.round(data[i + 3] * ((dist - tolerance) / feather));
        }
      }
      ctx.putImageData(imageData, 0, 0);

      canvas.toBlob((blob) => {
        if (!blob) { reject(new Error('Canvas toBlob failed')); return; }
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsArrayBuffer(blob);
      }, 'image/png');
    } catch (err) {
      reject(err);
    }
  };
  img.onerror = reject;
  img.src = url;
});

const LETTER_TEMPLATES = {
  Standard: {
    title: 'OFFER LETTER',
    isV6MultiPage: true,
    body: `To,
{{name}},
{{addressLine1}},
{{addressLine2}}.

**Dear {{name}},**`,
  },
  StandardLegacy: {
    title: 'OFFER LETTER',
    body: `To,
{{name}},
{{addressLine1}},
{{addressLine2}}.

**Dear {{name}},**

We are pleased to offer you the position of **{{designation}}** at **{{company}}**. Based on your qualifications, experience, and performance during the selection process, we believe that you will be a valuable addition to our team.

Your employment with **{{company}}** will commence on **{{joiningDate}}**. On your joining date, you will be required to report to your designated reporting manager or management representative. Your annual compensation for this position will be **{{salary}}**, along with other benefits and entitlements as per the company's policies.

Your roles and responsibilities will be communicated in detail by your reporting manager. We expect you to perform your duties with dedication, professionalism, and integrity while adhering to all company policies, rules, and regulations.

This offer of employment is subject to the successful verification of all documents, credentials, and information provided by you during the recruitment process.

During your employment with **{{company}}**, you will be required to maintain strict confidentiality regarding company information, internal processes, client data, and any other proprietary information. Any breach of confidentiality or professional conduct may result in disciplinary action, including termination of employment.

To confirm your acceptance of this offer, please sign and return a copy of this letter or provide your confirmation via email before your joining date.

We are excited to welcome you to the **{{company}}** team and look forward to your contributions and success with us. We wish you a rewarding and successful career journey ahead.

If you have any questions or require further clarification, please feel free to contact the Founder.`,
  },
  Employment: {
    title: 'EMPLOYMENT OFFER LETTER',
    body: `To,
{{name}},
{{addressLine1}},
{{addressLine2}}.

**Dear {{name}},**

We are pleased to extend to you an offer of employment with **{{company}}** for the position of **{{designation}}**. Based on your qualifications, skills, and experience, your Annual Cost to Company (CTC) will be **Rs. {{salary}}**. We are confident that you will be a valuable addition to our team. We are excited to welcome you to our organization and look forward to your contribution towards our continued growth and success.

**Employment Details**
Designation: {{designation}}
Date of Joining: {{joiningDate}}
Employment Type: Full-Time
Work Location: {{workLocation}}

**Roles and Responsibilities**
You will be responsible for performing duties associated with your role and any additional responsibilities assigned by the management from time to time. You are expected to maintain the highest standards of professionalism, integrity, and ethical conduct while representing the organization.

**Terms and Conditions**
1. Your employment will be governed by the policies, rules, and regulations of **{{company}}**.
2. You shall maintain confidentiality of all company information, client data, business strategies, intellectual property, and other proprietary information.
3. Any violation of company policies, code of conduct, or unethical behavior may result in disciplinary action, including termination of employment.
4. The company reserves the right to modify job responsibilities, reporting structures, and operational requirements based on business needs.
5. Either party may terminate the employment relationship by providing notice as per company policy.

We at **{{company}}** look forward to your valuable contribution in shaping confident communicators and future professionals.`,
  },
  Consultant: {
    title: 'OFFER LETTER',
    body: `To,
{{name}},

**Dear {{name}},**

We are pleased to offer you the position of **{{designation}}** at **{{company}}** effective from **{{joiningDate}}**. Based on our discussions and assessment of your profile we have agreed to offer a compensation of **INR {{salary}}/- PA**. We believe that your skills and experience will be valuable in supporting our students and contributing to the growth of our Study Abroad and Language Training services.

**Position & Responsibilities**
As a **{{designation}}**, your key responsibilities will include:
- Counselling students regarding suitable study abroad opportunities, universities, courses, and countries.
- Guiding students through the complete admission and application process.
- Providing support and guidance for documentation, university applications, and related student requirements.
- Assisting students in understanding visa processes and study abroad procedures.
- Conducting and supporting language training programs, including English language and IELTS-related training, as applicable.
- Assessing students' language proficiency and helping them improve their communication and language skills.
- Maintaining professional communication and regular follow-ups with prospective students and parents.
- Supporting student enrolment, counselling activities, seminars, workshops, and promotional events.
- Coordinating with the management and internal teams to ensure a smooth student journey.

**Terms of Employment**
Your employment will be subject to the terms and conditions, policies, procedures, and guidelines of **{{company}}**.

Your date of joining, compensation, working hours, probation period, and other employment terms will be communicated and mutually agreed upon as part of your appointment process. Any applicable incentives, bonuses, or performance-based compensation will be governed by the company's policies and may be based on individual and organizational performance.

We expect you to maintain the highest standards of professionalism, integrity, confidentiality, and commitment while representing the organization and interacting with students, parents, universities, and other stakeholders. We are confident that your contribution will play an important role in helping students achieve their international education goals and strengthening Urbancode's Study Abroad and Language Training services.

We are delighted to welcome you to **{{company}}** and look forward to having you as part of our team.

We wish you a successful and rewarding career with us.`,
    secondSheetTitle: 'URBANCODE EDUTECH',
    secondSheetSubtitle: 'Rules & Regulations – Educational Counsellor',
    secondSheetBody: `This document outlines the key professional responsibilities, performance expectations, workplace conduct, and operational standards applicable to the role of **Educational Counsellor** at **Urbancode Edutech**.

**1. Student Counselling & Professional Communication**
- Provide **accurate and transparent information** about courses, eligibility, fees, duration, curriculum, career pathways, and placement support.
- Understand each student's educational background and career goals before recommending a suitable program.
- Maintain a **professional, polite, and student-focused approach** with students and parents.
- **Do not make false promises or unauthorized guarantees** regarding jobs, salary packages, admissions, visas, or other outcomes.
- Escalate complex queries, complaints, and exceptional cases to the reporting manager.

**2. Lead Management & Follow-Up**
- Record and maintain **all assigned enquiries and follow-up activities** in the approved CRM/lead-management system.
- Ensure timely follow-ups through approved calls, emails, and communication channels.
- Maintain accurate records of counselling sessions, student interests, admission status, and pending actions.
- **No enquiry should be neglected, left untracked, or incorrectly updated.**

**3. Admissions, Fees & Payments**
- Clearly explain approved **course fees, instalment options, discounts, payment deadlines, and refund policies**.
- Process or accept payments **only through officially authorized channels**.
- **Unauthorized discounts, fee waivers, payment extensions, or financial commitments are strictly prohibited.**
- Ensure admission forms, payment records, and required documents are completed accurately.

**4. Performance & Reporting**
- Work towards assigned **enquiry, conversion, admission, counselling, and follow-up targets**.
- Maintain daily activity records and submit **daily, weekly, or monthly reports** as required.
- Participate actively in team meetings, training sessions, and performance reviews.
- Performance will be evaluated based on **counselling quality, student satisfaction, lead discipline, conversions, admissions, and policy compliance**.

**5. Attendance & Workplace Discipline**
- Follow the organization's **working hours, attendance, leave, and break policies**.
- Report on time and inform the reporting manager promptly regarding any absence or delay.
- Maintain **professional behaviour, respectful communication, and appropriate workplace conduct** at all times.
- Follow lawful instructions and approved organizational policies.

**6. Confidentiality & Data Protection**
- Protect all **student information, contact details, academic records, payment information, enquiry data, and company documents**.
- **Do not share, copy, download, transfer, or use institutional data without authorization.**
- Use official systems and communication channels wherever required.
- Return all company assets, documents, and access credentials upon separation.

**7. Ethical Conduct & Professional Integrity**
- Represent **Urbancode Edutech honestly and professionally**.
- **Unauthorized fee collection, personal payments, data manipulation, false reporting, fraud, or misrepresentation are strictly prohibited.**
- Treat all students fairly, respectfully, and without inappropriate pressure.
- Disclose any actual or potential conflict of interest to management.

**8. Coordination & Continuous Improvement**
- Coordinate effectively with **Admissions, Training, Placement, Accounts, and Digital Marketing teams**.
- Participate in product knowledge, counselling, communication, and professional development training.
- Stay updated on course offerings, curriculum changes, institutional policies, and approved procedures.

**9. Policy Compliance**
Failure to comply with these rules may result in **counselling, warnings, performance improvement measures, disciplinary action, or termination**, depending on the seriousness of the violation and applicable law.`,
  },
};

const OfferLetters = ({
  embedded = false,
  forcedTemplate = null,
  externalCandidateId = null,
  onboardingMode = false,
  pendingRegistrationId = '',
} = {}) => {
  const [searchParams] = useSearchParams();
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState('');
  const [offerMeta, setOfferMeta] = useState(null);
  const [pdfOutdated, setPdfOutdated] = useState(false);
  const [detailsDirtyAfterPdf, setDetailsDirtyAfterPdf] = useState(false);
  const [companySettingsMap, setCompanySettingsMap] = useState({
    urbancode: DEFAULT_URBANCODE_COMPANY,
  });
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [contentEditorOpen, setContentEditorOpen] = useState(false);
  const [contentOverrides, setContentOverrides] = useState(null);
  const [pdfMetaInfo, setPdfMetaInfo] = useState(null);
  const [form, setForm] = useState({
    companyKey: 'urbancode',
    candidateName: '',
    firstName: '',
    employeeId: '',
    phone: '',
    designation: '',
    department: '',
    company: 'Urbancode Edutech Solutions Pvt. Ltd.',
    salary: '',
    annualCtc: '',
    monthlyGross: '',
    basic: '',
    hra: '',
    conveyance: '',
    otherAllowance: '',
    addressLine1: '',
    addressLine2: '',
    offerDate: new Date().toISOString().slice(0, 10),
    offerValidUntil: addDaysToIsoDate(new Date().toISOString().slice(0, 10), 15),
    joiningDate: '',
    email: '',
    probationPeriod: '6 months',
    workingHours: '9:30 AM to 6:30 PM',
    workingDays: 'Monday to Saturday',
    workLocation: OFFICE_ADDRESSES['Chennai - Pallikaranai'],
    workLocationCity: 'Chennai',
    workLocationBranch: 'Chennai - Pallikaranai',
    noticePeriod: '2 months',
    reportingManager: '',
    employmentType: 'Full-Time',
    signatoryName: 'Sivagaminathan',
    signatoryDesignation: 'Founder',
    hrEmail: 'admin@urbancode.in',
    founderName: 'Sivagaminathan',
    directorName: '',
    branchHeadName: '',
    signatoryTitle: 'Founder',
  });
  const initialPresetKey =
    forcedTemplate && LETTER_TEMPLATES[forcedTemplate] ? forcedTemplate : 'Standard';
  const [letterTemplate, setLetterTemplate] = useState(initialPresetKey);
  const [titleText, setTitleText] = useState(LETTER_TEMPLATES[initialPresetKey].title);
  const [body, setBody] = useState(LETTER_TEMPLATES[initialPresetKey].body);
  const [secondSheetTitle, setSecondSheetTitle] = useState(
    LETTER_TEMPLATES[initialPresetKey].secondSheetTitle || ''
  );
  const [secondSheetSubtitle, setSecondSheetSubtitle] = useState(
    LETTER_TEMPLATES[initialPresetKey].secondSheetSubtitle || ''
  );
  const [secondSheetBody, setSecondSheetBody] = useState(
    LETTER_TEMPLATES[initialPresetKey].secondSheetBody || ''
  );
  const [pdfUrl, setPdfUrl] = useState(null);
  const [pdfBytesData, setPdfBytesData] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [signatureFile, setSignatureFile] = useState(null);
  const [signatureBytes, setSignatureBytes] = useState(null);
  const [signaturePreview, setSignaturePreview] = useState(null);
  const [sealBytes, setSealBytes] = useState(null);
  const [sealPreview, setSealPreview] = useState(null);

  const isV6Mode = Boolean(LETTER_TEMPLATES[letterTemplate]?.isV6MultiPage);

  const activeCompanySettings = useMemo(() => {
    const key = form.companyKey === 'jobzenter' ? 'jobzenter' : 'urbancode';
    return companySettingsMap?.[key] || null;
  }, [companySettingsMap, form.companyKey]);

  const applyCompanyDefaultsToForm = useCallback((settings, { forceOverwrite = false } = {}) => {
    if (!settings) return;
    const key = settings.companyKey === 'jobzenter' ? 'jobzenter' : 'urbancode';
    const def = settings.defaultOffer || {};
    setForm((prev) => {
      const offerDate = prev.offerDate || new Date().toISOString().slice(0, 10);
      const validityDays = Number(def.offerValidityDays) || 15;
      return {
        ...prev,
        companyKey: key,
        company: forceOverwrite
          ? (settings.legalName || settings.displayName || '')
          : (prev.company || settings.legalName || settings.displayName || ''),
        hrEmail: forceOverwrite
          ? (settings.hrEmail || '')
          : (prev.hrEmail || settings.hrEmail || ''),
        signatoryName: forceOverwrite
          ? (settings.signatoryName || 'Authorised Signatory')
          : (prev.signatoryName || settings.signatoryName || 'Authorised Signatory'),
        signatoryDesignation: forceOverwrite
          ? (settings.signatoryDesignation || 'Human Resources')
          : (prev.signatoryDesignation || settings.signatoryDesignation || 'Human Resources'),
        probationPeriod: forceOverwrite
          ? (def.probationPeriod || '6 months')
          : (prev.probationPeriod || def.probationPeriod || '6 months'),
        noticePeriod: forceOverwrite
          ? (def.noticePeriod || '2 months')
          : (prev.noticePeriod || def.noticePeriod || '2 months'),
        workingHours: forceOverwrite
          ? (def.workingHours || '9:30 AM to 6:30 PM')
          : (prev.workingHours || def.workingHours || '9:30 AM to 6:30 PM'),
        workingDays: forceOverwrite
          ? (def.workingDays || 'Monday to Saturday')
          : (prev.workingDays || def.workingDays || 'Monday to Saturday'),
        reportingManager: forceOverwrite
          ? (def.reportingManager || '')
          : (prev.reportingManager || def.reportingManager || ''),
        workLocationCity: forceOverwrite
          ? (def.workLocation || 'Chennai')
          : (prev.workLocationCity || def.workLocation || 'Chennai'),
        offerValidUntil: forceOverwrite
          ? addDaysToIsoDate(offerDate, validityDays)
          : (prev.offerValidUntil || addDaysToIsoDate(offerDate, validityDays)),
      };
    });
  }, []);

  // Load company settings (Urbancode & Jobzenter) from backend
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) return;
        const res = await axios.get(API_ENDPOINTS.companySettings, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        const comps = res.data?.companies || null;
        if (comps) {
          setCompanySettingsMap(comps);
          applyCompanyDefaultsToForm(comps.urbancode, { forceOverwrite: false });
        }
      } catch (err) {
        console.error('Failed to fetch company settings', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyCompanyDefaultsToForm]);

  useEffect(() => {
    const fetchCandidates = async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await axios.get(API_ENDPOINTS.getUsers, {
          headers: { Authorization: `Bearer ${token}` }
        });
        let list = (res.data || []).filter((u) => u.role === 'employee');
        if (!onboardingMode) {
          list = list.filter((u) => u.isActive);
        }
        setCandidates(list);
      } catch (err) {
        console.error('Failed to fetch candidates', err);
      } finally {
        setLoading(false);
      }
    };
    fetchCandidates();
  }, [onboardingMode]);

  // Load saved offer details when onboarding
  useEffect(() => {
    if (!onboardingMode || !selected) return;
    let cancelled = false;
    (async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await axios.get(API_ENDPOINTS.getOfferByUserId(selected), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        setOfferMeta(res.data?.offerLetter || null);
        setPdfOutdated(res.data?.offerLetter?.pdfOutdated === true);
        const d = res.data?.offerLetter?.details;
        if (d && typeof d === 'object') {
          setForm((prev) => {
            const merged = { ...prev };
            Object.keys(prev).forEach((k) => {
              if (d[k] !== undefined && d[k] !== null && d[k] !== '') {
                merged[k] = d[k];
              }
            });
            const sb = d.salaryBreakup;
            if (sb && typeof sb === 'object') {
              if (sb.basic != null) merged.basic = String(sb.basic);
              if (sb.hra != null) merged.hra = String(sb.hra);
              if (sb.conveyance != null) merged.conveyance = String(sb.conveyance);
              if (sb.otherAllowance != null) merged.otherAllowance = String(sb.otherAllowance);
              if (sb.monthlyGross != null) merged.monthlyGross = String(sb.monthlyGross);
              if (sb.annualCtc != null) merged.annualCtc = String(sb.annualCtc);
            }
            if (!merged.annualCtc && merged.salary) {
              merged.annualCtc = String(merged.salary);
            }
            if (!merged.firstName && merged.candidateName) {
              merged.firstName = String(merged.candidateName).trim().split(/\s+/)[0] || '';
            }
            return merged;
          });
        }
      } catch (err) {
        console.error('Failed to load offer meta', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onboardingMode, selected]);

  // Lock to hub-selected preset without altering template content
  useEffect(() => {
    if (!forcedTemplate || !LETTER_TEMPLATES[forcedTemplate]) return;
    const preset = LETTER_TEMPLATES[forcedTemplate];
    setLetterTemplate(forcedTemplate);
    setTitleText(preset.title);
    setBody(preset.body);
    setSecondSheetTitle(preset.secondSheetTitle || '');
    setSecondSheetSubtitle(preset.secondSheetSubtitle || '');
    setSecondSheetBody(preset.secondSheetBody || '');
  }, [forcedTemplate]);

  // Sync employee from centralized hub
  useEffect(() => {
    if (!embedded) return;
    setSelected(externalCandidateId || '');
  }, [externalCandidateId, embedded]);

  // Prefill from All Letters → Edit
  useEffect(() => {
    if (embedded) return;
    const userId = searchParams.get('userId');
    const candidateName = searchParams.get('candidateName');
    const email = searchParams.get('email');
    if (userId) setSelected(userId);
    if (candidateName || email) {
      setForm((prev) => ({
        ...prev,
        ...(candidateName ? { candidateName, firstName: candidateName.trim().split(/\s+/)[0] || '' } : {}),
        ...(email ? { email } : {}),
      }));
    }
  }, [searchParams, embedded]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    (async () => {
      let cand = candidates.find((c) => c._id === selected) || null;
      try {
        const token = localStorage.getItem('token');
        const res = await axios.get(API_ENDPOINTS.getUserById(selected), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const full = res.data?.user || res.data;
        if (full && typeof full === 'object') cand = full;
      } catch {
        /* list item fallback */
      }
      if (cancelled || !cand) return;
      const mapped = mapEmployeeToLetterFields(cand);
      const detectedCompanyKey = mapped.companyKey
        ? normalizeCompanyKey(mapped.companyKey)
        : normalizeCompanyKey(mapped.company || form.companyKey);
      const compSettings = companySettingsMap?.[detectedCompanyKey] || null;
      const def = compSettings?.defaultOffer || {};

      setForm((prev) => {
        const next = applyMappedFieldsToForm(prev, mapped);
        next.companyKey = detectedCompanyKey;
        if (compSettings?.legalName) {
          next.company = compSettings.legalName;
        }
        // Keep company defaults when employee profile does not specify offer-only terms
        next.hrEmail = compSettings?.hrEmail || prev.hrEmail || '';
        next.signatoryName = compSettings?.signatoryName || prev.signatoryName || 'Authorised Signatory';
        next.signatoryDesignation =
          compSettings?.signatoryDesignation || prev.signatoryDesignation || 'Human Resources';
        if (!mapped.probationPeriod) {
          next.probationPeriod = def.probationPeriod || prev.probationPeriod || '6 months';
        }
        if (!mapped.noticePeriod) {
          next.noticePeriod = def.noticePeriod || prev.noticePeriod || '2 months';
        }
        if (!mapped.workingHours) {
          next.workingHours = def.workingHours || prev.workingHours || '9:30 AM to 6:30 PM';
        }
        next.workingDays = def.workingDays || prev.workingDays || 'Monday to Saturday';
        if (!mapped.reportingManager) {
          next.reportingManager = def.reportingManager || '';
        }
        if (!mapped.workLocationCity) {
          next.workLocationCity = def.workLocation || prev.workLocationCity || 'Chennai';
        }
        if (!mapped.employmentType) {
          next.employmentType = prev.employmentType || 'Full-Time';
        }
        // Keep salary/annualCtc synced without inventing monthly breakup unless admin calculates or enters it
        if (mapped.annualCtc) {
          next.annualCtc = mapped.annualCtc;
          next.salary = mapped.annualCtc;
        }
        // Ensure work location branch + address stay in sync for the select
        if (mapped.workLocationBranch && mapped.workLocationBranch !== 'Other') {
          next.workLocationBranch = mapped.workLocationBranch;
          next.workLocation =
            mapped.workLocation ||
            OFFICE_ADDRESSES[mapped.workLocationBranch] ||
            next.workLocation;
        } else if (mapped.workLocation) {
          next.workLocation = mapped.workLocation;
          next.workLocationBranch =
            guessWorkLocationBranch(mapped.workLocation) || 'Other';
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [selected, candidates, companySettingsMap]); // eslint-disable-line react-hooks/exhaustive-deps

  const markDirtyIfOnboarding = () => {
    if (onboardingMode && (pdfBytesData || offerMeta?.pdfVersion > 0)) {
      setDetailsDirtyAfterPdf(true);
      setPdfOutdated(true);
    }
  };

  const handleChange = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'candidateName') {
        const autoFirst = String(value || '').trim().split(/\s+/)[0] || '';
        if (!prev.firstName || prev.firstName === String(prev.candidateName || '').trim().split(/\s+/)[0]) {
          next.firstName = autoFirst;
        }
      }
      if (key === 'annualCtc') {
        // Keep legacy salary field representing Annual CTC
        next.salary = value;
      } else if (key === 'salary') {
        next.annualCtc = value;
      }
      if (key === 'offerDate' && value) {
        const validityDays = Number(activeCompanySettings?.defaultOffer?.offerValidityDays) || 15;
        next.offerValidUntil = addDaysToIsoDate(value, validityDays);
      }
      return next;
    });
    markDirtyIfOnboarding();
  };

  const handleAutoCalculateBreakup = () => {
    const gross = parseNumericAmount(form.monthlyGross);
    if (gross <= 0) {
      toast.warning('Enter Monthly Gross Salary before auto-calculating the breakup.');
      return;
    }
    const cfg = activeCompanySettings?.salaryConfig || {};
    const calc = calculateSalaryBreakup({
      monthlyGross: gross,
      basicPercent: cfg.basicPercent ?? 50,
      hraPercent: cfg.hraPercent ?? 25,
      conveyanceMonthly: cfg.conveyanceMonthly ?? 1600,
    });
    setForm((prev) => ({
      ...prev,
      monthlyGross: String(calc.monthlyGross),
      basic: String(calc.basic),
      hra: String(calc.hra),
      conveyance: String(calc.conveyance),
      otherAllowance: String(calc.otherAllowance),
    }));
    markDirtyIfOnboarding();
  };

  const handleSyncAnnualFromMonthly = () => {
    const gross = parseNumericAmount(form.monthlyGross);
    if (gross <= 0) {
      toast.warning('Enter Monthly Gross Salary first.');
      return;
    }
    const annual = String(Math.round(gross * 12));
    setForm((prev) => ({
      ...prev,
      annualCtc: annual,
      salary: annual,
    }));
    markDirtyIfOnboarding();
  };

  const salaryValidation = useMemo(
    () =>
      validateSalaryBreakup({
        monthlyGross: form.monthlyGross,
        basic: form.basic,
        hra: form.hra,
        conveyance: form.conveyance,
        otherAllowance: form.otherAllowance,
      }),
    [form.monthlyGross, form.basic, form.hra, form.conveyance, form.otherAllowance]
  );

  const buildOfferDetailsPayload = () => {
    const annualCtcNum = parseNumericAmount(form.annualCtc || form.salary);
    const monthlyGrossNum = parseNumericAmount(form.monthlyGross);
    const payload = {
      candidateName: form.candidateName,
      email: form.email,
      phone: form.phone || '',
      addressLine1: form.addressLine1,
      addressLine2: form.addressLine2,
      designation: form.designation,
      department: form.department,
      company: form.company,
      salary: form.annualCtc || form.salary,
      joiningDate: form.joiningDate,
      offerDate: form.offerDate,
      probationPeriod: form.probationPeriod,
      noticePeriod: form.noticePeriod,
      workingHours: form.workingHours,
      workLocation: form.workLocation,
      workLocationBranch: form.workLocationBranch,
      reportingManager: form.reportingManager,
      employmentType: form.employmentType,
      letterTemplate: letterTemplate || 'Standard',
    };
    if (isV6Mode) {
      payload.firstName = form.firstName;
      payload.companyKey = form.companyKey;
      payload.offerValidUntil = form.offerValidUntil;
      payload.workingDays = form.workingDays;
      payload.workLocationCity = form.workLocationCity;
      payload.signatoryName = form.signatoryName;
      payload.signatoryDesignation = form.signatoryDesignation;
      payload.hrEmail = form.hrEmail;
      payload.monthlyGross = monthlyGrossNum > 0 ? monthlyGrossNum : null;
      payload.annualCtc = annualCtcNum > 0 ? annualCtcNum : null;
      payload.salaryBreakup = {
        basic: parseNumericAmount(form.basic),
        hra: parseNumericAmount(form.hra),
        conveyance: parseNumericAmount(form.conveyance),
        otherAllowance: parseNumericAmount(form.otherAllowance),
        monthlyGross: monthlyGrossNum,
        annualCtc: annualCtcNum,
      };
    }
    return payload;
  };

  const persistOfferDetails = async () => {
    if (!onboardingMode || !selected) return;
    const token = localStorage.getItem('token');
    const res = await axios.put(
      API_ENDPOINTS.saveOfferDetails(selected),
      { details: buildOfferDetailsPayload() },
      { headers: { Authorization: `Bearer ${token}` } }
    );
    setOfferMeta(res.data?.offerLetter || null);
    setPdfOutdated(res.data?.pdfOutdated === true || res.data?.offerLetter?.pdfOutdated === true);
    return res.data;
  };

  const handleSignatureUpload = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setSignatureFile(file);
    setSignaturePreview(URL.createObjectURL(file));
    removeImageBackground(file)
      .then((bytes) => setSignatureBytes(bytes))
      .catch((err) => {
        console.error('Signature background removal failed, using original image', err);
        const reader = new FileReader();
        reader.onload = () => setSignatureBytes(reader.result);
        reader.readAsArrayBuffer(file);
      });
  };

  const handleSealUpload = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setSealPreview(URL.createObjectURL(file));
    removeImageBackground(file)
      .then((bytes) => setSealBytes(bytes))
      .catch((err) => {
        console.error('Seal background removal failed, using original image', err);
        const reader = new FileReader();
        reader.onload = () => setSealBytes(reader.result);
        reader.readAsArrayBuffer(file);
      });
  };

  const fetchCompanyAssetBytes = async (url) => {
    if (!url) return null;
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(API_ENDPOINTS.companyAssetProxy(url), {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'arraybuffer',
      });
      const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
      if (contentType && !contentType.startsWith('image/')) {
        console.warn('Company asset proxy returned non-image content-type:', contentType, url);
        return null;
      }
      const bytes = new Uint8Array(res.data);
      if (bytes.byteLength < 8) return null;
      return bytes;
    } catch (err) {
      console.warn('Could not load company asset via proxy:', url, err?.message || err);
      return null;
    }
  };

  const formatJoiningDate = (dateStr) => {
    if (!dateStr) return '';
    try {
      const d = new Date(`${dateStr}T12:00:00`);
      if (Number.isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const sanitizeBoldMarkers = (text) => text.replace(/\*\*([^*]*)\*\*/g, (_, inner) => {
    const trimmed = inner.trim();
    if (!trimmed) return '';
    const stripped = trimmed.replace(/[,.\s]/g, '');
    if (!stripped || /^Dear$/i.test(stripped)) {
      return trimmed.toLowerCase().startsWith('dear') ? 'Dear,' : '';
    }
    return `**${trimmed}**`;
  });

  const normalizeLetterLines = (text) =>
    text
      .split('\n')
      .map((line) => line.replace(/,\s*$/, '').trimEnd())
      .filter((line) => {
        const t = line.trim();
        return t !== '' && t !== ',' && t !== '.';
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');

  const replacePlaceholders = (template, data) => {
    const replaced = template
      .replace(/{{\s*name\s*}}/gi, data.candidateName || '')
      .replace(/{{\s*designation\s*}}/gi, data.designation || '')
      .replace(/{{\s*department\s*}}/gi, data.department || '')
      .replace(/{{\s*date\s*}}/gi, formatJoiningDate(data.offerDate || new Date().toISOString().slice(0, 10)))
      .replace(/{{\s*company\s*}}/gi, data.company || '')
      .replace(/{{\s*salary\s*}}/gi, data.salary || '')
      .replace(/{{\s*joiningDate\s*}}/gi, data.joiningDate ? formatJoiningDate(data.joiningDate) : '')
      .replace(/{{\s*probationPeriod\s*}}/gi, data.probationPeriod || '')
      .replace(/{{\s*workingHours\s*}}/gi, data.workingHours || '')
      .replace(/{{\s*workLocation\s*}}/gi, data.workLocation || '')
      .replace(/{{\s*noticePeriod\s*}}/gi, data.noticePeriod || '')
      .replace(/{{\s*addressLine1\s*}}/gi, data.addressLine1 || '')
      .replace(/{{\s*addressLine2\s*}}/gi, data.addressLine2 || '');

    return normalizeLetterLines(sanitizeBoldMarkers(replaced));
  };

  const drawSignOffBlock = async (page, pdfDoc, fontRegular, fontBold, fontSize, startY) => {
    const x = 40;
    const lineHeight = fontSize + 1.5;
    const bodyColor = rgb(60 / 255, 60 / 255, 60 / 255);
    const titleColor = rgb(53 / 255, 53 / 255, 53 / 255);
    const signatoryTitle = form.signatoryTitle?.trim() || 'Founder';
    const signatoryNameByTitle = {
      Founder: form.founderName?.trim() || 'Sivagaminathan',
      Director: form.directorName?.trim() || '',
      'Branch Head': form.branchHeadName?.trim() || '',
    };
    const signatoryName = signatoryNameByTitle[signatoryTitle] || '';
    const company = form.company?.trim() || '';

    let y = startY;

    // 1. Warm Regards,
    page.drawText('Warm Regards,', { x, y, size: fontSize, font: fontRegular, color: bodyColor });
    y -= lineHeight + 4;

    // 2. Signature (right after Warm Regards)
    if (signatureBytes && signatureFile) {
      try {
        const sigUint8 = new Uint8Array(signatureBytes);
        let embeddedSig;
        try {
          embeddedSig = await pdfDoc.embedPng(sigUint8);
        } catch {
          embeddedSig = await pdfDoc.embedJpg(sigUint8);
        }

        const maxSigWidth = 120;
        const maxSigHeight = 48;
        const scale = Math.min(1, maxSigWidth / (embeddedSig.width || 1), maxSigHeight / (embeddedSig.height || 1));
        const sigDims = embeddedSig.scale(scale);

        page.drawImage(embeddedSig, {
          x,
          y: y - sigDims.height,
          width: sigDims.width,
          height: sigDims.height,
        });
        y -= sigDims.height + 6;
      } catch (sigErr) {
        console.error('Signature embed error', sigErr);
        page.drawText('Signature', { x, y, size: fontSize, font: fontRegular, color: bodyColor });
        y -= lineHeight + 6;
      }
    } else {
      page.drawText('Signature', { x, y, size: fontSize, font: fontRegular, color: bodyColor });
      y -= lineHeight + 6;
    }

    // 3. Signatory name (bold)
    page.drawText(signatoryName, { x, y, size: fontSize, font: fontBold, color: titleColor });
    y -= lineHeight;

    // 4. Designation and company (normal weight)
    page.drawText(signatoryTitle, { x, y, size: fontSize, font: fontRegular, color: bodyColor });
    y -= lineHeight;

    if (company) {
      page.drawText(company, { x, y, size: fontSize, font: fontRegular, color: bodyColor });
      y -= lineHeight;
    }
  };

  const generatePdf = async () => {
    if (!form.candidateName?.trim() || !form.company?.trim() || !form.designation?.trim()) {
      toast.warning('Missing details: Select a candidate and ensure name, company, and designation are filled before generating.');
      return;
    }

    if (isV6Mode) {
      const monthlyGrossNum = parseNumericAmount(form.monthlyGross);
      const annualCtcNum = parseNumericAmount(form.annualCtc || form.salary);
      if (monthlyGrossNum <= 0 && annualCtcNum <= 0) {
        toast.warning('Please enter Monthly Gross Salary and Annual CTC before generating the 9-page Offer Letter.');
        return;
      }
      if (monthlyGrossNum > 0) {
        const check = validateSalaryBreakup({
          monthlyGross: form.monthlyGross,
          basic: form.basic,
          hra: form.hra,
          conveyance: form.conveyance,
          otherAllowance: form.otherAllowance,
        });
        if (!check.valid) {
          toast.warning(check.message || 'Salary breakup does not match Monthly Gross Salary.');
          return;
        }
      }
    }

    setGenerating(true);
    try {
      if (isV6Mode) {
        const comp = activeCompanySettings || DEFAULT_URBANCODE_COMPANY;
        const compDefaults = comp.defaultOffer || DEFAULT_URBANCODE_COMPANY.defaultOffer;
        const [uploadedLogoBytes, savedSigBytes, savedSealBytes] = await Promise.all([
          fetchCompanyAssetBytes(comp.logoUrl),
          signatureBytes ? Promise.resolve(null) : fetchCompanyAssetBytes(comp.signatureUrl),
          sealBytes ? Promise.resolve(null) : fetchCompanyAssetBytes(comp.sealUrl),
        ]);

        let logoAssetBytes = uploadedLogoBytes;
        if (!logoAssetBytes) {
          try {
            const defaultLogoResp = await fetch(ucLogoUrl);
            if (defaultLogoResp.ok) {
              logoAssetBytes = new Uint8Array(await defaultLogoResp.arrayBuffer());
            }
          } catch (logoErr) {
            console.warn('Could not load bundled Urbancode default logo', logoErr);
          }
        }

        const effectiveSigBytes = signatureBytes ? new Uint8Array(signatureBytes) : savedSigBytes;
        const effectiveSealBytes = sealBytes ? new Uint8Array(sealBytes) : savedSealBytes;

        const monthlyGrossNum = parseNumericAmount(form.monthlyGross);
        const annualCtcNum = parseNumericAmount(form.annualCtc || form.salary);

        const result = await generateOfferLetterV6Pdf({
          candidateName: form.candidateName,
          firstName: form.firstName || String(form.candidateName || '').trim().split(/\s+/)[0] || '',
          email: form.email,
          phone: form.phone,
          employeeId: form.employeeId,
          addressLine1: form.addressLine1,
          addressLine2: form.addressLine2,
          designation: form.designation,
          department: form.department,
          employmentType: form.employmentType,
          workLocationCity: form.workLocationCity,
          workLocationBranch: form.workLocationBranch,
          workLocation: form.workLocation,
          reportingManager: form.reportingManager,
          offerDate: form.offerDate,
          joiningDate: form.joiningDate,
          offerValidUntil: form.offerValidUntil,
          probationPeriod: form.probationPeriod,
          noticePeriod: form.noticePeriod,
          workingHours: form.workingHours,
          workingDays: form.workingDays,
          jurisdiction: compDefaults.jurisdiction || 'Chennai, Tamil Nadu',
          leaveEntitlement:
            compDefaults.leaveEntitlement ||
            '12 days of Casual Leave and 12 days of Sick Leave per calendar year',
          salaryCreditDay: compDefaults.salaryCreditDay || '5th',
          pfEsiNote:
            compDefaults.pfEsiNote ||
            "Provident Fund (PF) and Employees' State Insurance (ESI) are not applicable.",
          companyLegalName: form.company || comp.legalName || '',
          companyAddress: comp.address || '',
          cin: comp.cin || '',
          gstin: comp.gstin || '',
          hrEmail: form.hrEmail || comp.hrEmail || '',
          signatoryName: form.signatoryName || comp.signatoryName || 'Authorised Signatory',
          signatoryDesignation: form.signatoryDesignation || comp.signatoryDesignation || 'Human Resources',
          annualCtc: annualCtcNum,
          monthlyGross: monthlyGrossNum,
          basic: parseNumericAmount(form.basic),
          hra: parseNumericAmount(form.hra),
          conveyance: parseNumericAmount(form.conveyance),
          otherAllowance: parseNumericAmount(form.otherAllowance),
          logoBytes: logoAssetBytes,
          signatureBytes: effectiveSigBytes,
          sealBytes: effectiveSealBytes,
          contentOverrides,
        });

        if (result.pageCount !== 9) {
          toast.error(`Generated PDF has ${result.pageCount} pages instead of 9. Please inspect fields.`);
          return null;
        }
        if (result.warnings && result.warnings.length > 0) {
          result.warnings.forEach((w) => toast.warning(w));
        }

        setPdfMetaInfo({
          pageCount: result.pageCount,
          fontUsed: result.fontUsed,
          warnings: result.warnings || [],
        });
        setPdfBytesData(result.pdfBytes);
        const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
        setPdfUrl(URL.createObjectURL(blob));

        if (onboardingMode && selected) {
          try {
            await persistOfferDetails();
            setPdfOutdated(false);
            setDetailsDirtyAfterPdf(false);
            toast.success('9-page Offer Letter preview ready — Download to save in All Letters');
          } catch (persistErr) {
            console.error('Offer generate persist failed', persistErr);
            toast.warning(
              persistErr.response?.data?.error ||
                'PDF preview ready, but saving offer details failed. You can retry Generate.'
            );
          }
        } else {
          toast.success('9-page Offer Letter preview ready');
        }
        return result.pdfBytes;
      }

      setPdfMetaInfo(null);
      const resp = await fetch(letterheadUrl);
      const arrayBuffer = await resp.arrayBuffer();
      const srcPdf = await PDFDocument.load(arrayBuffer);
      const pdfDoc = await PDFDocument.create();
      const [copiedFirst] = await pdfDoc.copyPages(srcPdf, [0]);
      pdfDoc.addPage(copiedFirst);
      const page = pdfDoc.getPage(0);
      const { width, height } = page.getSize();

      const margins = { top: 132, left: 40, right: 50 };
      const contentTop = height - margins.top;
      const contentWidth = width - margins.left - margins.right;
      const dateSize = 10;
      const dateY = contentTop - dateSize;
      const titleSize = 14;
      const titleY = dateY - titleSize - 10;
      const bodyStartY = titleY - 10;
      const signOffReserve = signatureBytes ? 167 : 119;
      const maxBodyHeight = bodyStartY - MIN_PAGE_BOTTOM - signOffReserve - SIGN_OFF_GAP;

      const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
      let fontBold = fontRegular;
      try {
        fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
      } catch {
        fontBold = fontRegular;
      }

      const finalBody = stripSignOffFromBody(sanitizeTextForStandardFonts(replacePlaceholders(body, form), [fontRegular, fontBold]));
      const sourceLines = finalBody.split('\n');

      const titleColor = rgb(53 / 255, 53 / 255, 53 / 255);
      const bodyColor = rgb(60 / 255, 60 / 255, 60 / 255);
      const letterSpacing = 0.15;

      const tokenizeLineForBold = (line) => {
        const parts = [];
        const pattern = /\*\*(.+?)\*\*/g;
        let lastIndex = 0;
        let match;
        while ((match = pattern.exec(line)) !== null) {
          if (match.index > lastIndex) {
            parts.push({ text: line.slice(lastIndex, match.index), bold: false });
          }
          parts.push({ text: match[1], bold: true });
          lastIndex = match.index + match[0].length;
        }
        if (lastIndex < line.length) parts.push({ text: line.slice(lastIndex), bold: false });
        return parts;
      };

      const HEADER_LINE_GAP = 11;
      const isHeaderLine = (line) => {
        const trimmed = line.trim();
        return /^\*{0,2}dear\b/i.test(trimmed) || /^\*\*[^*]+\*\*$/.test(trimmed);
      };

      const buildLayout = (fontSize) => {
        const lineHeight = fontSize + 1.5;
        const paragraphGap = 3;
        const spaceWidth = fontRegular.widthOfTextAtSize(' ', fontSize) + letterSpacing;

        const measureWord = (text, font) => {
          if (!text) return 0;
          return font.widthOfTextAtSize(text, fontSize) + letterSpacing * Math.max(0, text.length - 1);
        };

        const visualLines = [];

        for (const rawLine of sourceLines) {
          const isHeader = isHeaderLine(rawLine);

          if (isHeader && visualLines.length > 0) {
            visualLines.push({ words: [], isParagraphBreak: true, gap: HEADER_LINE_GAP });
          }

          const segments = tokenizeLineForBold(rawLine);
          const words = [];
          segments.forEach(seg => {
            seg.text.split(/\s+/).filter(Boolean).forEach(w => {
              words.push({ text: w, bold: !!seg.bold });
            });
          });

          if (words.length === 0) {
            visualLines.push({ words: [], isParagraphBreak: true });
            continue;
          }

          let lineWords = [];
          let lineWidth = 0;

          const pushLine = () => {
            if (lineWords.length === 0) return;
            visualLines.push({ words: lineWords, isParagraphBreak: false });
            lineWords = [];
            lineWidth = 0;
          };

          for (const wobj of words) {
            const usedFont = wobj.bold ? fontBold : fontRegular;
            const wordWidth = measureWord(wobj.text, usedFont);
            const extra = lineWords.length > 0 ? spaceWidth : 0;
            if (lineWidth + extra + wordWidth > contentWidth) pushLine();
            lineWords.push(wobj);
            lineWidth = lineWidth + (lineWords.length > 1 ? spaceWidth : 0) + wordWidth;
          }
          pushLine();
          visualLines.push({ words: [], isParagraphBreak: true, gap: isHeader ? HEADER_LINE_GAP : undefined });
        }

        let totalHeight = 0;
        visualLines.forEach((vl, idx) => {
          if (vl.isParagraphBreak) {
            if (idx > 0 && idx < visualLines.length - 1) totalHeight += (vl.gap ?? paragraphGap);
            return;
          }
          totalHeight += lineHeight;
        });

        return { visualLines, totalHeight, lineHeight, paragraphGap, fontSize, spaceWidth, measureWord };
      };

      let layout = buildLayout(11);
      for (let size = 11; size >= 9 && layout.totalHeight > maxBodyHeight; size -= 0.5) {
        layout = buildLayout(size);
      }

      const { visualLines, lineHeight, paragraphGap, fontSize, spaceWidth, measureWord } = layout;

      const dateStr = formatJoiningDate(form.offerDate) || new Date().toLocaleDateString('en-GB');
      const dateWidth = fontBold.widthOfTextAtSize(dateStr, dateSize);
      const dateX = margins.left + (contentWidth - dateWidth);
      page.drawText(dateStr, { x: dateX, y: dateY, size: dateSize, font: fontBold, color: titleColor });

      const title = titleText || '';
      const titleWidth = fontBold.widthOfTextAtSize(title, titleSize);
      const titleX = margins.left + (contentWidth - titleWidth) / 2;
      page.drawText(title, { x: titleX, y: titleY, size: titleSize, font: fontBold, color: titleColor });

      let cursorY = bodyStartY;

      for (const vl of visualLines) {
        if (vl.isParagraphBreak) {
          cursorY -= (vl.gap ?? paragraphGap);
          continue;
        }
        if (vl.words.length === 0) continue;

        let x = margins.left;
        for (let i = 0; i < vl.words.length; i++) {
          const wobj = vl.words[i];
          const usedFont = wobj.bold ? fontBold : fontRegular;
          let cx = x;
          for (let ci = 0; ci < wobj.text.length; ci++) {
            const ch = wobj.text[ci];
            page.drawText(ch, {
              x: cx,
              y: cursorY,
              size: fontSize,
              font: usedFont,
              color: wobj.bold ? titleColor : bodyColor
            });
            cx += usedFont.widthOfTextAtSize(ch, fontSize) + letterSpacing;
          }
          x += measureWord(wobj.text, usedFont);
          if (i !== vl.words.length - 1) x += spaceWidth;
        }
        cursorY -= lineHeight;
      }

      await drawSignOffBlock(page, pdfDoc, fontRegular, fontBold, fontSize, cursorY - SIGN_OFF_GAP);

      if (secondSheetBody?.trim()) {
        const sheet2TopMargin = 54;
        const sheet2BottomMargin = 48;
        const bulletIndent = 14;
        const sheet2LetterSpacing = 0.05;
        const sheet2Source = sanitizeTextForStandardFonts(
          replacePlaceholders(secondSheetBody, form),
          [fontRegular, fontBold]
        ).split('\n');

        const isBulletLine = (line) => /^\s*[-•]\s+/.test(line);
        const isSectionHeader = (line) => {
          const trimmed = line.trim();
          return /^\*\*\d+\.\s+[^*]+\*\*$/.test(trimmed) || /^\d+\.\s+/.test(trimmed);
        };

        const buildSheet2Layout = (fs) => {
          const lh = fs + 3;
          const pGap = 4;
          const sw = fontRegular.widthOfTextAtSize(' ', fs) + sheet2LetterSpacing;
          const measure = (text, font) => {
            if (!text) return 0;
            return font.widthOfTextAtSize(text, fs) + sheet2LetterSpacing * Math.max(0, text.length - 1);
          };
          const lines = [];
          for (const rawLine of sheet2Source) {
            const trimmedRaw = rawLine.trim();
            const header = isSectionHeader(rawLine) || isHeaderLine(rawLine);
            const bullet = isBulletLine(rawLine);
            if (header && lines.length > 0) {
              lines.push({ words: [], isParagraphBreak: true, gap: 12 });
            }

            const textForTokens = bullet
              ? trimmedRaw.replace(/^[-•]\s+/, '')
              : trimmedRaw;
            const segments = tokenizeLineForBold(textForTokens);
            const words = [];
            if (bullet) words.push({ text: '-', bold: false });
            segments.forEach((seg) => {
              seg.text.split(/\s+/).filter(Boolean).forEach((w) => {
                words.push({ text: w, bold: !!seg.bold || header });
              });
            });
            if (words.length === 0) {
              lines.push({ words: [], isParagraphBreak: true, gap: 6 });
              continue;
            }

            const indent = bullet ? bulletIndent : 0;
            const usableWidth = contentWidth - indent;
            let lineWords = [];
            let lineWidth = 0;
            let isFirstWrapped = true;
            const pushLine = () => {
              if (lineWords.length === 0) return;
              lines.push({
                words: lineWords,
                isParagraphBreak: false,
                indent: isFirstWrapped ? indent : indent + (bullet ? 10 : 0),
                isHeader: header && isFirstWrapped,
              });
              isFirstWrapped = false;
              lineWords = [];
              lineWidth = 0;
            };
            for (const wobj of words) {
              const usedFont = wobj.bold ? fontBold : fontRegular;
              const wordWidth = measure(wobj.text, usedFont);
              const extra = lineWords.length > 0 ? sw : 0;
              if (lineWidth + extra + wordWidth > usableWidth) pushLine();
              lineWords.push(wobj);
              lineWidth = lineWidth + (lineWords.length > 1 ? sw : 0) + wordWidth;
            }
            pushLine();
            lines.push({
              words: [],
              isParagraphBreak: true,
              gap: header ? 5 : (bullet ? 2 : 4),
            });
          }
          return { lines, lineHeight: lh, paragraphGap: pGap, fontSize: fs, spaceWidth: sw, measure };
        };

        let sheet2Layout = buildSheet2Layout(10.5);
        const pageBodyHeight = height - sheet2TopMargin - sheet2BottomMargin - 70;
        for (
          let size = 10.5;
          size >= 9 && sheet2Layout.lines.filter((l) => !l.isParagraphBreak).length * sheet2Layout.lineHeight > pageBodyHeight * 2.4;
          size -= 0.5
        ) {
          sheet2Layout = buildSheet2Layout(size);
        }

        const addPlainPage = () => {
          pdfDoc.addPage([width, height]);
          return pdfDoc.getPage(pdfDoc.getPageCount() - 1);
        };

        let sheet2Page = addPlainPage();
        let sheet2Y = height - sheet2TopMargin;
        const s2Title = sanitizeTextForStandardFonts((secondSheetTitle || '').trim(), [fontRegular, fontBold]);
        const s2Subtitle = sanitizeTextForStandardFonts((secondSheetSubtitle || '').trim(), [fontRegular, fontBold]);

        if (s2Title) {
          const s2TitleSize = 14;
          const s2TitleWidth = fontBold.widthOfTextAtSize(s2Title, s2TitleSize);
          sheet2Page.drawText(s2Title, {
            x: margins.left + (contentWidth - s2TitleWidth) / 2,
            y: sheet2Y - s2TitleSize,
            size: s2TitleSize,
            font: fontBold,
            color: titleColor,
          });
          sheet2Y -= s2TitleSize + 10;
        }
        if (s2Subtitle) {
          const s2SubSize = 12;
          const s2SubWidth = fontBold.widthOfTextAtSize(s2Subtitle, s2SubSize);
          sheet2Page.drawText(s2Subtitle, {
            x: s2SubWidth > contentWidth
              ? margins.left
              : margins.left + (contentWidth - s2SubWidth) / 2,
            y: sheet2Y - s2SubSize,
            size: s2SubSize,
            font: fontBold,
            color: titleColor,
          });
          sheet2Y -= s2SubSize + 16;
        }

        const {
          lines: sheet2Lines,
          lineHeight: s2Lh,
          paragraphGap: s2Gap,
          fontSize: s2Fs,
          spaceWidth: s2Sw,
          measure: s2Measure,
        } = sheet2Layout;

        for (const vl of sheet2Lines) {
          if (vl.isParagraphBreak) {
            sheet2Y -= (vl.gap ?? s2Gap);
            continue;
          }
          if (vl.words.length === 0) continue;

          if (sheet2Y - s2Lh < sheet2BottomMargin) {
            sheet2Page = addPlainPage();
            sheet2Y = height - sheet2TopMargin;
          }

          let x = margins.left + (vl.indent || 0);
          for (let i = 0; i < vl.words.length; i++) {
            const wobj = vl.words[i];
            const usedFont = wobj.bold ? fontBold : fontRegular;
            let cx = x;
            for (let ci = 0; ci < wobj.text.length; ci++) {
              const ch = wobj.text[ci];
              sheet2Page.drawText(ch, {
                x: cx,
                y: sheet2Y,
                size: s2Fs,
                font: usedFont,
                color: wobj.bold ? titleColor : bodyColor,
              });
              cx += usedFont.widthOfTextAtSize(ch, s2Fs) + sheet2LetterSpacing;
            }
            x += s2Measure(wobj.text, usedFont);
            if (i !== vl.words.length - 1) x += s2Sw;
          }
          sheet2Y -= s2Lh;
        }
      }

      // Letterhead is only on page 1; still safe to run footer cleanup on all pages
      await shrinkLetterheadPhoneIconOnAllPages(pdfDoc);

      const pdfBytes = await pdfDoc.save();
      setPdfBytesData(pdfBytes);
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      setPdfUrl(URL.createObjectURL(blob));

      // Onboarding: save form details only. All Letters save happens on Download.
      if (onboardingMode && selected) {
        try {
          await persistOfferDetails();
          setPdfOutdated(false);
          setDetailsDirtyAfterPdf(false);
          toast.success('Offer Letter preview ready — Download to save in All Letters');
        } catch (persistErr) {
          console.error('Offer generate persist failed', persistErr);
          toast.warning(
            persistErr.response?.data?.error ||
              'PDF preview ready, but saving offer details failed. You can retry Generate.'
          );
        }
      } else {
        toast.success('Offer Letter preview ready');
      }

      return pdfBytes;
    } catch (err) {
      console.error('PDF generation error', err);
      toast.error('Failed: Failed to generate PDF. See console for details.');
      return null;
    } finally {
      setGenerating(false);
    }
  };

  const [sendingMail, setSendingMail] = useState(false);

  const handleSendMail = async () => {
    if (!form.email || !form.email.trim()) {
      toast.warning('Please enter a recipient email ID.');
      return;
    }

    if (onboardingMode) {
      if (!selected) {
        toast.warning('No employee linked for this offer.');
        return;
      }
      if (!pdfBytesData || !pdfUrl) {
        toast.warning('Generate and preview the Offer Letter PDF before sending.');
        return;
      }
      if (pdfOutdated || detailsDirtyAfterPdf) {
        toast.warning(
          'Offer details changed after the last PDF. Regenerate the Offer Letter before sending.'
        );
        return;
      }
      const confirmed = window.confirm(
        `Send the latest Offer Letter PDF to ${form.email.trim()} with a secure Accept Offer link?\n\nConfirm you have reviewed the preview.`
      );
      if (!confirmed) return;

      setSendingMail(true);
      try {
        await persistOfferDetails();
        const { uint8ArrayToBase64 } = await import('../../utils/sendEmail');
        const token = localStorage.getItem('token');
        const companyName = form.company || (form.companyKey === 'jobzenter' ? 'Jobzenter' : 'Urbancode Edutech Solutions Pvt. Ltd.');
        await axios.post(
          API_ENDPOINTS.sendOfferLetter(selected),
          {
            pdfBase64: uint8ArrayToBase64(pdfBytesData),
            filename: `${form.candidateName || 'offer-letter'}.pdf`,
            subject: `Your Official Offer Letter – ${companyName}`,
          },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        toast.success(`Offer Letter sent successfully to ${form.email.trim()}`);
        setOfferMeta((prev) => ({
          ...(prev || {}),
          status: 'Sent',
          sentAt: new Date().toISOString(),
        }));
      } catch (err) {
        console.error('Failed to send onboarding offer:', err);
        toast.error(err.response?.data?.error || err.message || 'Failed to send email');
      } finally {
        setSendingMail(false);
      }
      return;
    }

    setSendingMail(true);
    try {
      let bytes = pdfBytesData;
      if (!bytes) {
        bytes = await generatePdf();
      }
      if (!bytes) {
        toast.error('Could not generate PDF for email.');
        return;
      }
      const candidateName = form.candidateName || 'Candidate';
      const companyName = form.company || (form.companyKey === 'jobzenter' ? 'Jobzenter' : 'Urbancode Edutech Solutions Pvt. Ltd.');
      await sendDocumentEmailApi({
        toEmail: form.email.trim(),
        subject: `Offer Letter – ${candidateName}`,
        text: `Dear ${candidateName},\n\nPlease find attached your Offer Letter from ${companyName} for your review.\n\nKindly go through the details mentioned in the letter.\n\nIf you have any questions or require further clarification, please feel free to contact the HR / Admin Team.\n\nWe look forward to having you as part of our team.\n\nBest regards,\nAdmin Team\n${companyName}`,
        html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.65;max-width:640px;margin:0 auto;padding:24px;">
  <p style="margin:0 0 14px;">Dear <strong>${candidateName}</strong>,</p>
  <p style="margin:0 0 14px;">Please find attached your Offer Letter from <strong>${companyName}</strong> for your review.</p>
  <p style="margin:0 0 14px;">Kindly go through the details mentioned in the letter.</p>
  <p style="margin:0 0 14px;">If you have any questions or require further clarification, please feel free to contact the HR / Admin Team.</p>
  <p style="margin:0 0 22px;">We look forward to having you as part of our team.</p>
  <p style="margin:0;">Best regards,<br/><strong>Admin Team</strong><br/>${companyName}</p>
</div>`,
        pdfBytes: bytes,
        filename: `${candidateName || 'offer-letter'}.pdf`,
      });
      toast.success(`Offer Letter sent successfully to ${form.email.trim()}`);
    } catch (err) {
      console.error('Failed to send mail:', err);
      toast.error(err.response?.data?.error || err.message || 'Failed to send email');
    } finally {
      setSendingMail(false);
    }
  };

  const printPdf = () => {
    if (!pdfUrl) return;
    const win = window.open(pdfUrl, '_blank');
    if (win) {
      win.addEventListener('load', () => {
        win.focus();
        win.print();
      });
    }
  };

  const downloadPdf = () => {
    if (!pdfUrl) return;
    const uploadAndDownload = async () => {
      // Always download locally first so the file is never blocked by upload errors
      const a = document.createElement('a');
      a.href = pdfUrl;
      a.download = `${form.candidateName || 'offer-letter'}.pdf`;
      a.click();

      if (!pdfBytesData) {
        toast.warning('PDF downloaded, but nothing to save — regenerate preview first.');
        return;
      }

      try {
        const { uploadLetterBytes } = await import('../../utils/uploadLetter');
        const uploadRes = await uploadLetterBytes(
          pdfBytesData,
          `${titleText || 'Offer Letter'}.pdf`,
          {
            candidateId: selected || undefined,
            candidateName: form.candidateName || '',
            letterName: titleText || 'Offer Letter',
            letterType: 'offer',
          }
        );
        const savedPdfUrl =
          uploadRes?.url ||
          uploadRes?.letter?.url ||
          uploadRes?.letterCopy?.url ||
          '';

        // Record generation metadata only while offer is still mutable (not Accepted/Declined)
        const offerStatus = String(offerMeta?.status || '').toLowerCase();
        const canRecordMeta =
          onboardingMode &&
          selected &&
          savedPdfUrl &&
          !offerStatus.includes('accept') &&
          !offerStatus.includes('declin');

        if (canRecordMeta) {
          try {
            const token = localStorage.getItem('token');
            const rec = await axios.post(
              API_ENDPOINTS.recordOfferGenerated(selected),
              {
                pdfUrl: savedPdfUrl,
                pdfFilename: `${titleText || 'Offer Letter'}.pdf`,
                details: buildOfferDetailsPayload(),
              },
              { headers: { Authorization: `Bearer ${token}` } }
            );
            setOfferMeta(rec.data?.offerLetter || null);
            setPdfOutdated(false);
            setDetailsDirtyAfterPdf(false);
          } catch (metaErr) {
            console.error('Offer metadata record failed', metaErr);
            // Letter is already in All Letters via upload — do not fail the save toast
          }
        }

        toast.success('Downloaded and saved to All Letters — refresh All Letters to see it');
      } catch (err) {
        console.error('Upload failed', err);
        const serverMsg =
          err.response?.data?.error ||
          err.response?.data?.message ||
          err.message;
        toast.warning(
          serverMsg
            ? `PDF downloaded, but All Letters save failed: ${serverMsg}`
            : 'PDF downloaded, but could not save to All Letters.'
        );
      }
    };
    uploadAndDownload();
  };

  const annualCtcWordsPreview = useMemo(() => {
    const n = parseNumericAmount(form.annualCtc || form.salary);
    return n > 0 ? rupeesInWordsIndian(n) : '';
  }, [form.annualCtc, form.salary]);

  return (
    <Container maxWidth="lg" sx={{ py: embedded ? 0 : 4 }} disableGutters={embedded}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
        {!embedded ? (
          <Typography variant="h5">Offer Letters</Typography>
        ) : (
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Offer Letter Configuration</Typography>
        )}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {isV6Mode && (
            <Button
              variant={contentOverrides ? 'contained' : 'outlined'}
              size="small"
              onClick={() => setContentEditorOpen(true)}
            >
              {contentOverrides ? 'Edit 9-Page Content (Edited)' : 'Edit 9-Page Content'}
            </Button>
          )}
          <Button
            variant="outlined"
            size="small"
            onClick={() => setSettingsDialogOpen(true)}
          >
            Urbancode Settings
          </Button>
        </Box>
      </Box>

      {loading ? (
        <CircularProgress />
      ) : (
        <Box sx={{ display: 'flex', gap: 3, flexDirection: { xs: 'column', md: 'row' }, alignItems: 'flex-start' }}>
          <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
            {/* Branch Location & Template Selection */}
            <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>
                Urbancode Branch &amp; Template
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: forcedTemplate ? '1fr' : '1fr 1fr' }, gap: 2 }}>
                <FormControl fullWidth size="small">
                  <InputLabel id="top-branch-location-label">Branch Location</InputLabel>
                  <Select
                    labelId="top-branch-location-label"
                    value={form.workLocationBranch || 'Chennai - Pallikaranai'}
                    label="Branch Location"
                    onChange={(e) => {
                      const branch = e.target.value;
                      const cityFromBranch = branch.includes('-')
                        ? branch.split('-')[0].trim()
                        : branch !== 'Other'
                          ? branch
                          : form.workLocationCity;
                      setForm((prev) => ({
                        ...prev,
                        workLocationBranch: branch,
                        workLocationCity: cityFromBranch || prev.workLocationCity,
                        workLocation: OFFICE_ADDRESSES[branch] || (branch === 'Other' ? '' : prev.workLocation),
                      }));
                      markDirtyIfOnboarding();
                    }}
                  >
                    <MenuItem value="Chennai - Pallikaranai">Chennai - Pallikaranai</MenuItem>
                    <MenuItem value="Chennai - Velachery">Chennai - Velachery</MenuItem>
                    <MenuItem value="Tirunelveli">Tirunelveli</MenuItem>
                    <MenuItem value="Other">Other</MenuItem>
                  </Select>
                </FormControl>
                {!forcedTemplate && (
                  <FormControl fullWidth size="small">
                    <InputLabel id="letter-template-label">Letter Template</InputLabel>
                    <Select
                      labelId="letter-template-label"
                      value={letterTemplate}
                      label="Letter Template"
                      onChange={(e) => {
                        const key = e.target.value;
                        const preset = LETTER_TEMPLATES[key];
                        setLetterTemplate(key);
                        setTitleText(preset.title);
                        setBody(preset.body);
                        setSecondSheetTitle(preset.secondSheetTitle || '');
                        setSecondSheetSubtitle(preset.secondSheetSubtitle || '');
                        setSecondSheetBody(preset.secondSheetBody || '');
                      }}
                    >
                      <MenuItem value="Standard">Standard — Complete 9-Page Offer Letter (v6)</MenuItem>
                      <MenuItem value="StandardLegacy">Standard (Legacy 1-Page Letterhead)</MenuItem>
                      <MenuItem value="Employment">Employment Offer Letter (Edutech wording)</MenuItem>
                      <MenuItem value="Consultant">Consultant Offer Letter</MenuItem>
                    </Select>
                  </FormControl>
                )}
              </Box>
            </Paper>

            {/* Employee Details */}
            <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>
                Employee Details
              </Typography>
              {!embedded && (
                <FormControl fullWidth size="small" sx={{ mb: 2 }}>
                  <InputLabel id="candidate-label">Candidate</InputLabel>
                  <Select
                    labelId="candidate-label"
                    value={selected}
                    label="Candidate"
                    onChange={(e) => setSelected(e.target.value)}
                  >
                    <MenuItem value="">-- Select --</MenuItem>
                    {candidates.map(c => (
                      <MenuItem key={c._id} value={c._id}>{c.name} — {c.position || c.designation || 'Employee'}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}

              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                <TextField size="small" label="Candidate Full Name" fullWidth value={form.candidateName} onChange={(e) => handleChange('candidateName', e.target.value)} />
                <TextField size="small" label="First Name (Salutation)" fullWidth value={form.firstName} onChange={(e) => handleChange('firstName', e.target.value)} />
                <TextField size="small" label="Recipient Email ID" type="email" fullWidth value={form.email} onChange={(e) => handleChange('email', e.target.value)} placeholder="Enter candidate email address" sx={{ gridColumn: { sm: 'span 2' } }} />
                <TextField size="small" label="Phone" fullWidth value={form.phone} onChange={(e) => handleChange('phone', e.target.value)} />
                <TextField size="small" label="Employee ID" fullWidth value={form.employeeId} onChange={(e) => handleChange('employeeId', e.target.value)} />
                <TextField size="small" label="Address Line 1" fullWidth value={form.addressLine1} onChange={(e) => handleChange('addressLine1', e.target.value)} />
                <TextField size="small" label="Address Line 2" fullWidth value={form.addressLine2} onChange={(e) => handleChange('addressLine2', e.target.value)} />
                <TextField size="small" label="Final Designation" fullWidth value={form.designation} onChange={(e) => handleChange('designation', e.target.value)} />
                <TextField size="small" label="Department" fullWidth value={form.department} onChange={(e) => handleChange('department', e.target.value)} />
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2, mt: 2 }}>
                <TextField size="small" label="Employment Type" fullWidth value={form.employmentType} onChange={(e) => handleChange('employmentType', e.target.value)} placeholder="Full-Time / Part-Time / Contract" />
                <TextField size="small" label="Official Joining Date" type="date" fullWidth value={form.joiningDate} onChange={(e) => handleChange('joiningDate', e.target.value)} InputLabelProps={{ shrink: true }} />
                <TextField size="small" label="Offer Date" type="date" fullWidth value={form.offerDate} onChange={(e) => handleChange('offerDate', e.target.value)} InputLabelProps={{ shrink: true }} />
              </Box>
            </Paper>

            {/* Employment Details */}
            <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>
                Employment Details
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                <TextField size="small" label="Company Legal Name" fullWidth value={form.company} onChange={(e) => handleChange('company', e.target.value)} />
                <TextField size="small" label="Work Location City" fullWidth value={form.workLocationCity} onChange={(e) => handleChange('workLocationCity', e.target.value)} placeholder="Chennai" />
                <FormControl fullWidth size="small">
                  <InputLabel id="work-location-branch-label">Branch</InputLabel>
                  <Select
                    labelId="work-location-branch-label"
                    value={form.workLocationBranch}
                    label="Branch"
                    onChange={(e) => {
                      const branch = e.target.value;
                      const cityFromBranch = branch.includes('-') ? branch.split('-')[0].trim() : branch !== 'Other' ? branch : form.workLocationCity;
                      setForm((prev) => ({
                        ...prev,
                        workLocationBranch: branch,
                        workLocationCity: cityFromBranch || prev.workLocationCity,
                        workLocation: OFFICE_ADDRESSES[branch] || (branch === 'Other' ? '' : prev.workLocation),
                      }));
                      markDirtyIfOnboarding();
                    }}
                  >
                    <MenuItem value="Chennai - Pallikaranai">Chennai - Pallikaranai</MenuItem>
                    <MenuItem value="Chennai - Velachery">Chennai - Velachery</MenuItem>
                    <MenuItem value="Tirunelveli">Tirunelveli</MenuItem>
                    <MenuItem value="Other">Other</MenuItem>
                  </Select>
                </FormControl>
                <TextField size="small" label="Reporting Manager" fullWidth value={form.reportingManager} onChange={(e) => handleChange('reportingManager', e.target.value)} />
                {form.workLocationBranch === 'Other' && (
                  <TextField size="small" label="Work Location (custom address)" fullWidth value={form.workLocation} onChange={(e) => handleChange('workLocation', e.target.value)} sx={{ gridColumn: { sm: 'span 2' } }} />
                )}
                <TextField size="small" label="Working Hours" fullWidth value={form.workingHours} onChange={(e) => handleChange('workingHours', e.target.value)} placeholder="9:30 AM to 6:30 PM" />
                <TextField size="small" label="Working Days" fullWidth value={form.workingDays} onChange={(e) => handleChange('workingDays', e.target.value)} placeholder="Monday to Saturday" />
                <TextField size="small" label="Probation Period" fullWidth value={form.probationPeriod} onChange={(e) => handleChange('probationPeriod', e.target.value)} placeholder="6 months" />
                <TextField size="small" label="Notice Period" fullWidth value={form.noticePeriod} onChange={(e) => handleChange('noticePeriod', e.target.value)} placeholder="2 months" />
                <TextField size="small" label="Offer Validity Date" type="date" fullWidth value={form.offerValidUntil} onChange={(e) => handleChange('offerValidUntil', e.target.value)} InputLabelProps={{ shrink: true }} />
              </Box>
            </Paper>

            {/* Salary Details */}
            <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                  Salary Details (Annexure A)
                </Typography>
                {isV6Mode && (
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <Button size="small" variant="outlined" onClick={handleAutoCalculateBreakup}>
                      Auto-Calculate Breakup
                    </Button>
                    <Button size="small" variant="text" onClick={handleSyncAnnualFromMonthly}>
                      Set Annual CTC = 12 × Monthly
                    </Button>
                  </Box>
                )}
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                <TextField
                  size="small"
                  label="Annual CTC (₹)"
                  fullWidth
                  value={form.annualCtc}
                  onChange={(e) => handleChange('annualCtc', e.target.value)}
                  helperText={annualCtcWordsPreview ? `${formatIndianCurrency(form.annualCtc)} — ${annualCtcWordsPreview}` : 'Annual Cost to Company (kept separate from Monthly Gross)'}
                />
                <TextField
                  size="small"
                  label="Monthly Gross Salary (₹)"
                  fullWidth
                  value={form.monthlyGross}
                  onChange={(e) => handleChange('monthlyGross', e.target.value)}
                  helperText={parseNumericAmount(form.monthlyGross) > 0 ? `Annualized Gross: ${formatIndianCurrency(parseNumericAmount(form.monthlyGross) * 12)}` : 'Used to compute Basic / HRA / Conveyance / Other Allowance'}
                />
              </Box>
              {isV6Mode && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }, gap: 2, mt: 2 }}>
                  <TextField
                    size="small"
                    label="Basic (Monthly ₹)"
                    fullWidth
                    value={form.basic}
                    onChange={(e) => handleChange('basic', e.target.value)}
                  />
                  <TextField
                    size="small"
                    label="HRA (Monthly ₹)"
                    fullWidth
                    value={form.hra}
                    onChange={(e) => handleChange('hra', e.target.value)}
                  />
                  <TextField
                    size="small"
                    label="Conveyance (Monthly ₹)"
                    fullWidth
                    value={form.conveyance}
                    onChange={(e) => handleChange('conveyance', e.target.value)}
                  />
                  <TextField
                    size="small"
                    label="Other Allowance (₹)"
                    fullWidth
                    value={form.otherAllowance}
                    onChange={(e) => handleChange('otherAllowance', e.target.value)}
                  />
                </Box>
              )}

              {isV6Mode && parseNumericAmount(form.monthlyGross) > 0 && !salaryValidation.valid && (
                <Alert severity="error" sx={{ mt: 1.5 }}>
                  {salaryValidation.message}
                </Alert>
              )}
              {isV6Mode && parseNumericAmount(form.monthlyGross) > 0 && salaryValidation.valid && (
                <Alert severity="success" sx={{ mt: 1.5 }}>
                  Monthly Breakup Verified: {formatIndianCurrency(salaryValidation.total)} / month ({formatIndianCurrency(salaryValidation.total * 12)} / year)
                </Alert>
              )}
            </Paper>

            {onboardingMode && (
              <Box sx={{ mb: 2, p: 1.5, bgcolor: '#f8fafc', borderRadius: 1, border: '1px solid #e2e8f0' }}>
                <Typography variant="caption" color="text.secondary" display="block">
                  Registration: {pendingRegistrationId || 'linked'} · Offer status:{' '}
                  {offerMeta?.status || 'Not Generated'}
                  {offerMeta?.pdfVersion ? ` · PDF v${offerMeta.pdfVersion}` : ''}
                  {(pdfOutdated || detailsDirtyAfterPdf) ? ' · PDF outdated — regenerate before send' : ''}
                </Typography>
              </Box>
            )}

            {/* Company & Signatory Details */}
            <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>
                Company &amp; Signatory Details
              </Typography>
              {isV6Mode ? (
                <>
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2 }}>
                    <TextField size="small" label="Signatory Name" fullWidth value={form.signatoryName} onChange={(e) => handleChange('signatoryName', e.target.value)} />
                    <TextField size="small" label="Signatory Designation" fullWidth value={form.signatoryDesignation} onChange={(e) => handleChange('signatoryDesignation', e.target.value)} />
                    <TextField size="small" label="HR Contact Email" fullWidth value={form.hrEmail} onChange={(e) => handleChange('hrEmail', e.target.value)} />
                  </Box>
                  <Divider sx={{ my: 1.5 }} />
                  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2, alignItems: 'start' }}>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Company Logo (Urbancode)
                      </Typography>
                      <img
                        src={activeCompanySettings?.logoUrl || ucLogoUrl}
                        alt="Urbancode logo"
                        style={{ maxWidth: 140, maxHeight: 48, objectFit: 'contain', marginTop: 4 }}
                      />
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Authorised Signature (override optional)
                      </Typography>
                      <input type="file" accept="image/png,image/jpeg" onChange={handleSignatureUpload} style={{ fontSize: 12, marginTop: 4, maxWidth: '100%' }} />
                      {(signaturePreview || activeCompanySettings?.signatureUrl) && (
                        <Box sx={{ mt: 0.5 }}>
                          <img
                            src={signaturePreview || activeCompanySettings.signatureUrl}
                            alt="signature preview"
                            style={{ maxWidth: 140, maxHeight: 48, objectFit: 'contain' }}
                          />
                        </Box>
                      )}
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Company Seal (override optional)
                      </Typography>
                      <input type="file" accept="image/png,image/jpeg" onChange={handleSealUpload} style={{ fontSize: 12, marginTop: 4, maxWidth: '100%' }} />
                      {(sealPreview || activeCompanySettings?.sealUrl) && (
                        <Box sx={{ mt: 0.5 }}>
                          <img
                            src={sealPreview || activeCompanySettings.sealUrl}
                            alt="seal preview"
                            style={{ maxWidth: 80, maxHeight: 64, objectFit: 'contain' }}
                          />
                        </Box>
                      )}
                    </Box>
                  </Box>
                </>
              ) : (
                <>
                  <TextField label="Founder Name" fullWidth size="small" sx={{ mb: 2 }} value={form.founderName} onChange={(e) => handleChange('founderName', e.target.value)} />
                  <TextField label="Director Name" fullWidth size="small" sx={{ mb: 2 }} value={form.directorName} onChange={(e) => handleChange('directorName', e.target.value)} />
                  <TextField label="Branch Head Name" fullWidth size="small" sx={{ mb: 2 }} value={form.branchHeadName} onChange={(e) => handleChange('branchHeadName', e.target.value)} />
                  <FormControl fullWidth size="small" sx={{ mb: 2 }}>
                    <InputLabel id="signatory-title-label">Designation</InputLabel>
                    <Select
                      labelId="signatory-title-label"
                      value={form.signatoryTitle}
                      label="Designation"
                      onChange={(e) => handleChange('signatoryTitle', e.target.value)}
                    >
                      <MenuItem value="Founder">Founder</MenuItem>
                      <MenuItem value="Director">Director</MenuItem>
                      <MenuItem value="Branch Head">Branch Head</MenuItem>
                    </Select>
                  </FormControl>
                  <Box sx={{ mb: 1 }}>
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>Signature (upload PNG/JPG)</Typography>
                    <input type="file" accept="image/*" onChange={handleSignatureUpload} />
                    {signaturePreview && (
                      <Box sx={{ mt: 1 }}>
                        <img src={signaturePreview} alt="signature preview" style={{ maxWidth: 200, maxHeight: 80 }} />
                      </Box>
                    )}
                  </Box>
                </>
              )}
            </Paper>

            {/* Legacy / Consultant editable letter body fields */}
            {!isV6Mode && (
              <>
                <TextField
                  label="Title"
                  fullWidth
                  sx={{ mb: 2 }}
                  value={titleText}
                  onChange={(e) => setTitleText(e.target.value)}
                />

                <TextField
                  label="Letter Body"
                  multiline
                  minRows={8}
                  fullWidth
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  sx={{ mb: 2 }}
                />

                {secondSheetBody ? (
                  <>
                    <TextField
                      label="Second Sheet Title"
                      fullWidth
                      sx={{ mb: 2 }}
                      value={secondSheetTitle}
                      onChange={(e) => setSecondSheetTitle(e.target.value)}
                    />
                    <TextField
                      label="Second Sheet Subtitle"
                      fullWidth
                      sx={{ mb: 2 }}
                      value={secondSheetSubtitle}
                      onChange={(e) => setSecondSheetSubtitle(e.target.value)}
                    />
                    <TextField
                      label="Second Sheet Body (Rules & Regulations)"
                      multiline
                      minRows={10}
                      fullWidth
                      value={secondSheetBody}
                      onChange={(e) => setSecondSheetBody(e.target.value)}
                      sx={{ mb: 2 }}
                    />
                  </>
                ) : null}
              </>
            )}

            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
              <Button
                variant="contained"
                onClick={async () => {
                  if (onboardingMode) {
                    if (!form.candidateName?.trim() || !form.email?.trim() || !form.designation?.trim() || !form.joiningDate) {
                      toast.warning('Name, email, designation, and joining date are required before generating.');
                      return;
                    }
                  }
                  await generatePdf();
                }}
                disabled={generating}
              >
                {generating ? 'Generating...' : 'Generate Preview'}
              </Button>
              <Button variant="outlined" onClick={downloadPdf} disabled={!pdfUrl}>Download PDF</Button>
              <Button variant="outlined" onClick={printPdf} disabled={!pdfUrl}>Print</Button>
              <Button
                variant="contained"
                color="secondary"
                onClick={handleSendMail}
                disabled={
                  sendingMail ||
                  (onboardingMode && (!pdfUrl || pdfOutdated || detailsDirtyAfterPdf))
                }
                sx={{ backgroundColor: '#0b2d67', '&:hover': { backgroundColor: '#071d44' } }}
              >
                {sendingMail
                  ? 'Sending...'
                  : onboardingMode
                    ? 'Send Offer Letter'
                    : 'Send Mail'}
              </Button>
            </Box>

            {selected && (candidates.find(c => c._id === selected)?.letterCopies || []).length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="subtitle1" sx={{ mb: 1 }}>Uploaded copies</Typography>
                <List dense>
                  {(candidates.find(c => c._id === selected).letterCopies || []).map((lc, i) => (
                    <ListItem key={i} disableGutters>
                      <ListItemText primary={lc.filename || lc.url?.split('/').pop() || `Letter ${i+1}`} secondary={lc.uploadedAt ? new Date(lc.uploadedAt).toLocaleString() : ''} />
                      <ListItemSecondaryAction>
                        <Button size="small" variant="text" onClick={() => window.open(lc.url, '_blank')}>View</Button>
                        <Button size="small" variant="text" onClick={() => { const a = document.createElement('a'); a.href = lc.url; a.download = lc.filename || ''; a.click(); }}>Download</Button>
                      </ListItemSecondaryAction>
                    </ListItem>
                  ))}
                </List>
              </Box>
            )}
          </Box>

          <Box
            sx={{
              width: { xs: '100%', md: 420 },
              flexShrink: 0,
              minHeight: 553,
              border: '1px solid #eee',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {pdfMetaInfo && (
              <Box sx={{ p: 1, bgcolor: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                <Typography variant="caption" color="text.secondary">
                  Generated PDF: <strong>{pdfMetaInfo.pageCount} pages</strong> · A4 · <strong>{pdfMetaInfo.fontUsed}</strong>
                </Typography>
                {pdfUrl && (
                  <Button size="small" variant="text" onClick={() => window.open(pdfUrl, '_blank')}>
                    Full Screen
                  </Button>
                )}
              </Box>
            )}
            {pdfMetaInfo?.warnings?.length > 0 && (
              <Alert severity="warning" sx={{ borderRadius: 0, py: 0 }}>
                {pdfMetaInfo.warnings.join(' | ')}
              </Alert>
            )}
            {pdfUrl ? (
              <iframe
                title="Offer Letter PDF Preview"
                src={`${pdfUrl}#view=FitH&navpanes=0`}
                width="100%"
                height="553px"
                style={{ border: 0 }}
              />
            ) : (
              <Box sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Preview will appear here after generating.
                </Typography>
              </Box>
            )}
          </Box>
        </Box>
      )}

      <OfferContentEditorDialog
        open={contentEditorOpen}
        onClose={() => setContentEditorOpen(false)}
        offerData={{
          ...form,
          companyLegalName: form.company || activeCompanySettings?.legalName || DEFAULT_URBANCODE_COMPANY.legalName,
          jurisdiction: activeCompanySettings?.defaultOffer?.jurisdiction || DEFAULT_URBANCODE_COMPANY.defaultOffer.jurisdiction,
          leaveEntitlement: activeCompanySettings?.defaultOffer?.leaveEntitlement || DEFAULT_URBANCODE_COMPANY.defaultOffer.leaveEntitlement,
          salaryCreditDay: activeCompanySettings?.defaultOffer?.salaryCreditDay || DEFAULT_URBANCODE_COMPANY.defaultOffer.salaryCreditDay,
          pfEsiNote: activeCompanySettings?.defaultOffer?.pfEsiNote || DEFAULT_URBANCODE_COMPANY.defaultOffer.pfEsiNote,
        }}
        overrides={contentOverrides}
        onApply={(nextOverrides) => {
          setContentOverrides(nextOverrides);
          markDirtyIfOnboarding();
          toast.success('9-page content updated — click Generate Preview to see changes.');
        }}
        onReset={() => {
          setContentOverrides(null);
          markDirtyIfOnboarding();
          toast.info('Reset all 9 pages back to default content.');
        }}
      />

      <CompanySettingsDialog
        open={settingsDialogOpen}
        initialCompanyKey={form.companyKey}
        onClose={() => setSettingsDialogOpen(false)}
        onSaved={(updatedCompanies) => {
          if (updatedCompanies) {
            setCompanySettingsMap(updatedCompanies);
            const active = updatedCompanies[form.companyKey];
            if (active) {
              applyCompanyDefaultsToForm(active, { forceOverwrite: false });
            }
          }
        }}
      />
    </Container>
  );
};

export default OfferLetters;
