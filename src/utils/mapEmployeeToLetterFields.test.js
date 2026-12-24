import {
  applyMappedFieldsToForm,
  mapEmployeeToLetterFields,
} from './mapEmployeeToLetterFields';

describe('mapEmployeeToLetterFields', () => {
  test('maps a complete existing Urbancode employee', () => {
    const emp = {
      name: 'Priya Dharshini',
      email: 'priya@urbancode.in',
      phone: '9876543210',
      employeeId: 'UC-2026-014',
      position: 'Frontend Developer',
      department: 'Engineering',
      company: 'Urbancode Edutech Solutions Pvt. Ltd.',
      branch: 'Chennai - Pallikaranai',
      employmentType: 'Full-Time',
      dateOfJoining: '2026-12-21T00:00:00.000Z',
      reportingManager: 'Karthik Raj',
      salary: 300000,
      address: '12 Lake View Road, Chennai',
    };

    const mapped = mapEmployeeToLetterFields(emp);
    expect(mapped.candidateName).toBe('Priya Dharshini');
    expect(mapped.firstName).toBe('Priya');
    expect(mapped.email).toBe('priya@urbancode.in');
    expect(mapped.phone).toBe('9876543210');
    expect(mapped.employeeId).toBe('UC-2026-014');
    expect(mapped.designation).toBe('Frontend Developer');
    expect(mapped.department).toBe('Engineering');
    expect(mapped.companyKey).toBe('urbancode');
    expect(mapped.workLocationBranch).toBe('Chennai - Pallikaranai');
    expect(mapped.workLocationCity).toBe('Chennai');
    expect(mapped.employmentType).toBe('Full-Time');
    expect(mapped.joiningDate).toBe('2026-12-21');
    expect(mapped.reportingManager).toBe('Karthik Raj');
    expect(mapped.salary).toBe('300000');
    expect(mapped.annualCtc).toBe('300000');
  });

  test('handles incomplete employee without inventing missing values', () => {
    const mapped = mapEmployeeToLetterFields({
      name: 'Arun',
      email: 'arun@example.com',
      company: 'Jobzenter',
    });

    expect(mapped.candidateName).toBe('Arun');
    expect(mapped.firstName).toBe('Arun');
    expect(mapped.companyKey).toBe('jobzenter');
    expect(mapped.designation).toBe('');
    expect(mapped.department).toBe('');
    expect(mapped.phone).toBe('');
    expect(mapped.salary).toBe('');
    expect(mapped.annualCtc).toBe('');
    expect(mapped.reportingManager).toBe('');
  });

  test('maps PendingUser onboarding style employee with Consultant/Contract type and missing salary', () => {
    const mapped = mapEmployeeToLetterFields({
      name: 'Meera Nair',
      email: 'meera@jobzenter.in',
      phone: '9000011111',
      position: 'Career Counselor',
      company: 'Jobzenter',
      branch: 'Tirunelveli',
      employmentType: 'Contract',
    });

    expect(mapped.companyKey).toBe('jobzenter');
    expect(mapped.workLocationBranch).toBe('Tirunelveli');
    expect(mapped.workLocationCity).toBe('Tirunelveli');
    expect(mapped.employmentType).toBe('Contract');
    expect(mapped.salary).toBe('');
  });

  test('applyMappedFieldsToForm updates mapped fields, clears stale profile fields, and preserves unmapped offer keys', () => {
    const prev = {
      candidateName: 'Old Employee',
      firstName: 'Old',
      reportingManager: 'Stale Manager',
      offerDate: '2026-12-16',
      signatoryName: 'Authorised Signatory',
    };
    const next = applyMappedFieldsToForm(prev, {
      candidateName: 'Suresh Kumar',
      firstName: 'Suresh',
      reportingManager: '',
    });

    expect(next.candidateName).toBe('Suresh Kumar');
    expect(next.firstName).toBe('Suresh');
    expect(next.reportingManager).toBe('');
    expect(next.offerDate).toBe('2026-12-16');
    expect(next.signatoryName).toBe('Authorised Signatory');
  });
});
