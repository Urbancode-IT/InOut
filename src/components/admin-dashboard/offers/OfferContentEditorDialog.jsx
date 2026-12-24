import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  TextField,
  Typography,
} from '@mui/material';
import { getDefaultOfferLetterV6Content } from '../../../utils/offerLetterV6Pdf';

export default function OfferContentEditorDialog({
  open,
  onClose,
  offerData,
  overrides,
  onApply,
  onReset,
}) {
  const [draft, setDraft] = useState({});

  useEffect(() => {
    if (!open) return;
    const defaults = getDefaultOfferLetterV6Content(offerData || {});
    setDraft({
      ...defaults,
      ...(overrides || {}),
    });
  }, [open, offerData, overrides]);

  const setField = (key, val) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const handleResetAll = () => {
    const defaults = getDefaultOfferLetterV6Content(offerData || {});
    setDraft(defaults);
    if (onReset) onReset();
  };

  const handleApply = () => {
    if (onApply) onApply(draft);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>Edit 9-Page Offer Letter Content</DialogTitle>
      <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Alert severity="info">
          Scroll down to edit any paragraph, document list item, salary note, Annexure B clause, or Annexure C declaration across all 9 pages. Use <strong>**text**</strong> for bold words. Click <strong>Apply Changes</strong> and then <strong>Generate Preview</strong> to update the PDF.
        </Alert>

        {/* PAGE 1 */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Page 1 — Offer Letter
          </Typography>
          <TextField
            label="Opening Paragraph"
            multiline
            minRows={2}
            fullWidth
            size="small"
            value={draft.page1Opening || ''}
            onChange={(e) => setField('page1Opening', e.target.value)}
          />
          <TextField
            label="Position & Location"
            multiline
            minRows={2}
            fullWidth
            size="small"
            value={draft.page1Position || ''}
            onChange={(e) => setField('page1Position', e.target.value)}
          />
          <TextField
            label="Date of Joining"
            fullWidth
            size="small"
            value={draft.page1Joining || ''}
            onChange={(e) => setField('page1Joining', e.target.value)}
          />
          <TextField
            label="Remuneration"
            multiline
            minRows={3}
            fullWidth
            size="small"
            value={draft.page1Remuneration || ''}
            onChange={(e) => setField('page1Remuneration', e.target.value)}
          />
          <TextField
            label="Probation & Notice Period"
            multiline
            minRows={2}
            fullWidth
            size="small"
            value={draft.page1Probation || ''}
            onChange={(e) => setField('page1Probation', e.target.value)}
          />
          <TextField
            label="Terms of Employment"
            multiline
            minRows={2}
            fullWidth
            size="small"
            value={draft.page1Terms || ''}
            onChange={(e) => setField('page1Terms', e.target.value)}
          />
        </Box>

        <Divider />

        {/* PAGE 2 */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Page 2 — Documents Required &amp; Conditions of Offer
          </Typography>
          <TextField
            label="Documents Required — Intro Line"
            multiline
            minRows={2}
            fullWidth
            size="small"
            value={draft.page2DocsIntro || ''}
            onChange={(e) => setField('page2DocsIntro', e.target.value)}
          />
          <TextField
            label="Documents Required (one item per line)"
            multiline
            minRows={6}
            fullWidth
            size="small"
            value={draft.page2RequiredDocs || ''}
            onChange={(e) => setField('page2RequiredDocs', e.target.value)}
          />
          <TextField
            label="Conditions of Offer (one condition per line)"
            multiline
            minRows={4}
            fullWidth
            size="small"
            value={draft.page2Conditions || ''}
            onChange={(e) => setField('page2Conditions', e.target.value)}
          />
          <TextField
            label="Closing Line"
            fullWidth
            size="small"
            value={draft.page2Closing || ''}
            onChange={(e) => setField('page2Closing', e.target.value)}
          />
          <TextField
            label="Candidate Acceptance Text"
            multiline
            minRows={2}
            fullWidth
            size="small"
            value={draft.page2Acceptance || ''}
            onChange={(e) => setField('page2Acceptance', e.target.value)}
          />
        </Box>

        <Divider />

        {/* PAGE 3 */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Page 3 — Annexure A (Salary Notes)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Salary table amounts are calculated automatically from the Salary Details section. Edit the Notes below the table here:
          </Typography>
          <TextField
            label="Annexure A — Salary Notes (one note per line)"
            multiline
            minRows={4}
            fullWidth
            size="small"
            value={draft.page3Notes || ''}
            onChange={(e) => setField('page3Notes', e.target.value)}
          />
        </Box>

        <Divider />

        {/* PAGES 4 TO 8 */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Pages 4–8 — Annexure B (General Terms &amp; Conditions)
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Lines like <strong>1. Heading</strong> render as bold clause headings; lines like <strong>1.1 Text</strong> render as numbered sub-clauses; blank lines add section spacing.
          </Typography>
          <TextField
            label="Page 4 — Annexure B Intro & Clauses 1 to 4.1"
            multiline
            minRows={10}
            fullWidth
            size="small"
            value={draft.page4Body || ''}
            onChange={(e) => setField('page4Body', e.target.value)}
          />
          <TextField
            label="Page 5 — Clauses 4.2 to 8.1"
            multiline
            minRows={10}
            fullWidth
            size="small"
            value={draft.page5Body || ''}
            onChange={(e) => setField('page5Body', e.target.value)}
          />
          <TextField
            label="Page 6 — Clauses 8.2 to 11"
            multiline
            minRows={10}
            fullWidth
            size="small"
            value={draft.page6Body || ''}
            onChange={(e) => setField('page6Body', e.target.value)}
          />
          <TextField
            label="Page 7 — Clauses 12 to 16.4"
            multiline
            minRows={10}
            fullWidth
            size="small"
            value={draft.page7Body || ''}
            onChange={(e) => setField('page7Body', e.target.value)}
          />
          <TextField
            label="Page 8 — Clauses 16.5 to 20"
            multiline
            minRows={10}
            fullWidth
            size="small"
            value={draft.page8Body || ''}
            onChange={(e) => setField('page8Body', e.target.value)}
          />
        </Box>

        <Divider />

        {/* PAGE 9 */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle1" fontWeight={700}>
            Page 9 — Annexure C (Employee Declaration &amp; Acceptance)
          </Typography>
          <TextField
            label="Annexure C — Declaration Intro"
            fullWidth
            size="small"
            value={draft.page9Intro || ''}
            onChange={(e) => setField('page9Intro', e.target.value)}
          />
          <TextField
            label="Declaration Clauses (one item per line)"
            multiline
            minRows={6}
            fullWidth
            size="small"
            value={draft.page9Declarations || ''}
            onChange={(e) => setField('page9Declarations', e.target.value)}
          />
        </Box>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between', px: 3, py: 1.5 }}>
        <Button color="warning" onClick={handleResetAll}>
          Reset to Default
        </Button>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="contained" onClick={handleApply}>
            Apply Changes
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
