import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  TextField,
  Typography,
} from '@mui/material';
import { toast } from 'react-toastify';
import { API_ENDPOINTS } from '../../../utils/api';
import ucLogoUrl from '../../../assets/urbancode-wordmark.png';

export const DEFAULT_URBANCODE_COMPANY = {
  companyKey: 'urbancode',
  displayName: 'Urbancode',
  legalName: 'Urbancode Edutech Solutions Pvt. Ltd.',
  address: '9/29, 5th Street, Kamakoti Nagar,\nPallikaranai, Chennai – 600100',
  cin: 'U46512TN2025PTC175901',
  gstin: '33AADCU7262Q1ZR',
  hrEmail: 'admin@urbancode.in',
  logoUrl: '',
  signatoryName: 'Sivagaminathan',
  signatoryDesignation: 'Founder',
  signatureUrl: '',
  sealUrl: '',
  defaultOffer: {
    probationPeriod: '6 months',
    noticePeriod: '2 months',
    offerValidityDays: 15,
    workingHours: '9:30 AM to 6:30 PM',
    workingDays: 'Monday to Saturday',
    reportingManager: '',
    workLocation: 'Chennai',
    jurisdiction: 'Chennai, Tamil Nadu',
    leaveEntitlement:
      '12 days of Casual Leave and 12 days of Sick Leave per calendar year',
    salaryCreditDay: '5th',
    pfEsiNote:
      "Provident Fund (PF) and Employees' State Insurance (ESI) are not applicable.",
  },
  salaryConfig: {
    basicPercent: 50,
    hraPercent: 25,
    conveyanceMonthly: 1600,
    otherAllowanceMode: 'remainder',
    defaultMonthlyGross: 0,
    defaultAnnualCtc: 0,
  },
};

function mergeCompany(raw, key = 'urbancode') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const merged = { ...DEFAULT_URBANCODE_COMPANY };
  Object.keys(DEFAULT_URBANCODE_COMPANY).forEach((k) => {
    if (k === 'defaultOffer' || k === 'salaryConfig') return;
    if (src[k] !== undefined && src[k] !== null && src[k] !== '') {
      merged[k] = src[k];
    }
  });
  return {
    ...merged,
    companyKey: key,
    defaultOffer: {
      ...DEFAULT_URBANCODE_COMPANY.defaultOffer,
      ...(src.defaultOffer || {}),
    },
    salaryConfig: {
      ...DEFAULT_URBANCODE_COMPANY.salaryConfig,
      ...(src.salaryConfig || {}),
    },
  };
}

const ASSET_SLOTS = [
  { key: 'logo', field: 'logoUrl', label: 'Company Logo (PNG/JPG, max 2MB)' },
  {
    key: 'signature',
    field: 'signatureUrl',
    label: 'Authorised Signature (transparent PNG/JPG, max 2MB)',
  },
  {
    key: 'seal',
    field: 'sealUrl',
    label: 'Company Seal / Stamp (transparent PNG/JPG, max 2MB)',
  },
];

export default function CompanySettingsDialog({
  open,
  onClose,
  initialCompanyKey = 'urbancode',
  companiesMap = null,
  onSaved,
}) {
  const activeKey = 'urbancode';
  const [allCompanies, setAllCompanies] = useState({
    urbancode: mergeCompany(companiesMap?.urbancode, 'urbancode'),
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const token = localStorage.getItem('token');
        const res = await axios.get(API_ENDPOINTS.companySettings, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        const comps = res.data?.companies || {};
        setAllCompanies({
          urbancode: mergeCompany(comps.urbancode, 'urbancode'),
        });
      } catch (err) {
        console.error('Failed to load company settings', err);
        setAllCompanies((prev) => ({
          urbancode: mergeCompany(prev.urbancode, 'urbancode'),
        }));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const current = allCompanies[activeKey] || mergeCompany(null, activeKey);

  const updateField = (field, value) => {
    setAllCompanies((prev) => ({
      ...prev,
      [activeKey]: {
        ...prev[activeKey],
        [field]: value,
      },
    }));
  };

  const updateNested = (section, field, value) => {
    setAllCompanies((prev) => ({
      ...prev,
      [activeKey]: {
        ...prev[activeKey],
        [section]: {
          ...(prev[activeKey]?.[section] || {}),
          [field]: value,
        },
      },
    }));
  };

  const handleAssetUpload = async (assetType, event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      toast.warning('Only PNG or JPG image files are allowed.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.warning('Image must be 2MB or smaller.');
      return;
    }

    setUploadingSlot(assetType);
    try {
      const fd = new FormData();
      fd.append('asset', file);
      fd.append('companyKey', activeKey);
      fd.append('assetType', assetType);

      const token = localStorage.getItem('token');
      const res = await axios.post(API_ENDPOINTS.uploadCompanyAsset, fd, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const comps = res.data?.companies || {};
      const updatedMap = {
        urbancode: mergeCompany(comps.urbancode || allCompanies.urbancode, 'urbancode'),
        jobzenter: mergeCompany(comps.jobzenter || allCompanies.jobzenter, 'jobzenter'),
      };
      setAllCompanies(updatedMap);
      if (onSaved) onSaved(updatedMap);
      toast.success(`${assetType} uploaded for ${current.displayName || activeKey}.`);
    } catch (err) {
      console.error('Asset upload failed', err);
      toast.error(
        err.response?.data?.message ||
          err.response?.data?.error ||
          `Failed to upload ${assetType}.`
      );
    } finally {
      setUploadingSlot('');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      const payload = {
        ...current,
        companyKey: activeKey,
      };
      const res = await axios.put(API_ENDPOINTS.companySettings, payload, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const comps = res.data?.companies || {};
      const updatedMap = {
        urbancode: mergeCompany(comps.urbancode || allCompanies.urbancode, 'urbancode'),
        jobzenter: mergeCompany(comps.jobzenter || allCompanies.jobzenter, 'jobzenter'),
      };
      setAllCompanies(updatedMap);
      if (onSaved) onSaved(updatedMap);
      toast.success(
        `${current.displayName || activeKey} company settings saved.`
      );
      onClose();
    } catch (err) {
      console.error('Save company settings failed', err);
      toast.error(
        err.response?.data?.error || 'Failed to save company settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Urbancode Offer Letter Settings &amp; Assets</DialogTitle>
      <DialogContent dividers>
        <Alert severity="info" sx={{ mb: 2 }}>
          Pre-filled with Urbancode Edutech Solutions Pvt. Ltd. details and default logo from the v6 Offer Letter. You can edit any field or upload a custom Logo, Signature, or Seal below.
        </Alert>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <Box>
            <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.5 }}>
              Company Information (Urbancode)
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2, mb: 3 }}>
              <TextField
                label="Company Legal Name"
                fullWidth
                size="small"
                value={current.legalName}
                onChange={(e) => updateField('legalName', e.target.value)}
              />
              <TextField
                label="HR Contact Email"
                fullWidth
                size="small"
                value={current.hrEmail}
                onChange={(e) => updateField('hrEmail', e.target.value)}
              />
              <TextField
                label="Registered Office Address (multiline allowed)"
                fullWidth
                multiline
                minRows={2}
                size="small"
                value={current.address}
                onChange={(e) => updateField('address', e.target.value)}
                sx={{ gridColumn: { sm: 'span 2' } }}
              />
              <TextField
                label="CIN"
                fullWidth
                size="small"
                value={current.cin}
                onChange={(e) => updateField('cin', e.target.value)}
              />
              <TextField
                label="GSTIN"
                fullWidth
                size="small"
                value={current.gstin}
                onChange={(e) => updateField('gstin', e.target.value)}
              />
              <TextField
                label="Authorised Signatory Name / Label"
                fullWidth
                size="small"
                value={current.signatoryName}
                onChange={(e) => updateField('signatoryName', e.target.value)}
              />
              <TextField
                label="Authorised Signatory Designation"
                fullWidth
                size="small"
                value={current.signatoryDesignation}
                onChange={(e) =>
                  updateField('signatoryDesignation', e.target.value)
                }
              />
            </Box>

            <Divider sx={{ my: 2 }} />

            <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.5 }}>
              Branding Assets (Logo, Signature &amp; Company Seal)
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2, mb: 3 }}>
              {ASSET_SLOTS.map((slot) => {
                const url = current[slot.field] || '';
                const busy = uploadingSlot === slot.key;
                return (
                  <Box
                    key={slot.key}
                    sx={{
                      border: '1px solid #e2e8f0',
                      borderRadius: 1.5,
                      p: 1.5,
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 1,
                    }}
                  >
                    <Typography variant="caption" fontWeight={600}>
                      {slot.label}
                    </Typography>
                    <Box
                      sx={{
                        minHeight: 72,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: '#f8fafc',
                        borderRadius: 1,
                        p: 1,
                      }}
                    >
                      {url ? (
                        <img
                          src={url}
                          alt={slot.key}
                          style={{ maxWidth: '100%', maxHeight: 64, objectFit: 'contain' }}
                        />
                      ) : slot.key === 'logo' ? (
                        <Box sx={{ textAlign: 'center' }}>
                          <img
                            src={ucLogoUrl}
                            alt="Default Urbancode logo"
                            style={{ maxWidth: '100%', maxHeight: 54, objectFit: 'contain' }}
                          />
                          <Typography variant="caption" color="text.secondary" display="block">
                            Default Urbancode logo
                          </Typography>
                        </Box>
                      ) : (
                        <Typography variant="caption" color="text.secondary">
                          Not uploaded
                        </Typography>
                      )}
                    </Box>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <Button
                        variant="outlined"
                        size="small"
                        component="label"
                        disabled={busy}
                        fullWidth
                      >
                        {busy ? 'Uploading...' : url ? 'Replace' : 'Upload'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          hidden
                          onChange={(e) => handleAssetUpload(slot.key, e)}
                        />
                      </Button>
                      {url && (
                        <Button
                          size="small"
                          color="error"
                          onClick={() => updateField(slot.field, '')}
                        >
                          Clear
                        </Button>
                      )}
                    </Box>
                  </Box>
                );
              })}
            </Box>

            <Divider sx={{ my: 2 }} />

            <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.5 }}>
              Default Offer Settings
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2, mb: 3 }}>
              <TextField
                label="Probation Period"
                fullWidth
                size="small"
                value={current.defaultOffer.probationPeriod}
                onChange={(e) =>
                  updateNested('defaultOffer', 'probationPeriod', e.target.value)
                }
              />
              <TextField
                label="Notice Period"
                fullWidth
                size="small"
                value={current.defaultOffer.noticePeriod}
                onChange={(e) =>
                  updateNested('defaultOffer', 'noticePeriod', e.target.value)
                }
              />
              <TextField
                label="Offer Validity (days)"
                type="number"
                fullWidth
                size="small"
                value={current.defaultOffer.offerValidityDays}
                onChange={(e) =>
                  updateNested('defaultOffer', 'offerValidityDays', e.target.value)
                }
              />
              <TextField
                label="Working Hours"
                fullWidth
                size="small"
                value={current.defaultOffer.workingHours}
                onChange={(e) =>
                  updateNested('defaultOffer', 'workingHours', e.target.value)
                }
              />
              <TextField
                label="Working Days"
                fullWidth
                size="small"
                value={current.defaultOffer.workingDays}
                onChange={(e) =>
                  updateNested('defaultOffer', 'workingDays', e.target.value)
                }
              />
              <TextField
                label="Default Reporting Manager"
                fullWidth
                size="small"
                value={current.defaultOffer.reportingManager}
                onChange={(e) =>
                  updateNested('defaultOffer', 'reportingManager', e.target.value)
                }
              />
              <TextField
                label="Default Work Location (City)"
                fullWidth
                size="small"
                value={current.defaultOffer.workLocation}
                onChange={(e) =>
                  updateNested('defaultOffer', 'workLocation', e.target.value)
                }
              />
              <TextField
                label="Jurisdiction"
                fullWidth
                size="small"
                value={current.defaultOffer.jurisdiction}
                onChange={(e) =>
                  updateNested('defaultOffer', 'jurisdiction', e.target.value)
                }
              />
              <TextField
                label="Salary Credit Day"
                fullWidth
                size="small"
                value={current.defaultOffer.salaryCreditDay}
                onChange={(e) =>
                  updateNested('defaultOffer', 'salaryCreditDay', e.target.value)
                }
              />
              <TextField
                label="Leave Entitlement"
                fullWidth
                size="small"
                value={current.defaultOffer.leaveEntitlement}
                onChange={(e) =>
                  updateNested('defaultOffer', 'leaveEntitlement', e.target.value)
                }
                sx={{ gridColumn: { sm: 'span 3' } }}
              />
              <TextField
                label="PF / ESI Note (Annexure A)"
                fullWidth
                size="small"
                value={current.defaultOffer.pfEsiNote}
                onChange={(e) =>
                  updateNested('defaultOffer', 'pfEsiNote', e.target.value)
                }
                sx={{ gridColumn: { sm: 'span 3' } }}
              />
            </Box>

            <Divider sx={{ my: 2 }} />

            <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1.5 }}>
              Salary Breakup Configuration
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2 }}>
              <TextField
                label="Basic Salary (%)"
                type="number"
                fullWidth
                size="small"
                value={current.salaryConfig.basicPercent}
                onChange={(e) =>
                  updateNested('salaryConfig', 'basicPercent', e.target.value)
                }
              />
              <TextField
                label="HRA (%)"
                type="number"
                fullWidth
                size="small"
                value={current.salaryConfig.hraPercent}
                onChange={(e) =>
                  updateNested('salaryConfig', 'hraPercent', e.target.value)
                }
              />
              <TextField
                label="Conveyance (INR / month)"
                type="number"
                fullWidth
                size="small"
                value={current.salaryConfig.conveyanceMonthly}
                onChange={(e) =>
                  updateNested('salaryConfig', 'conveyanceMonthly', e.target.value)
                }
              />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2, mt: 2 }}>
              <TextField
                label="Default Monthly Gross (INR, optional)"
                type="number"
                fullWidth
                size="small"
                value={current.salaryConfig.defaultMonthlyGross}
                onChange={(e) =>
                  updateNested('salaryConfig', 'defaultMonthlyGross', e.target.value)
                }
              />
              <TextField
                label="Default Annual CTC (INR, optional)"
                type="number"
                fullWidth
                size="small"
                value={current.salaryConfig.defaultAnnualCtc}
                onChange={(e) =>
                  updateNested('salaryConfig', 'defaultAnnualCtc', e.target.value)
                }
              />
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={handleSave} disabled={saving || loading}>
          {saving ? 'Saving...' : `Save ${activeKey === 'jobzenter' ? 'Jobzenter' : 'Urbancode'} Settings`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
