import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'react-toastify';
import { API_ENDPOINTS } from '../../utils/api';
import './CompOffPage.css';

function formatDisplayDate(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const CompOffPage = () => {
  const navigate = useNavigate();
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [hasAccess, setHasAccess] = useState(false);
  const [workedDate, setWorkedDate] = useState('');
  const [compOffDate, setCompOffDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState([]);
  const [loadingList, setLoadingList] = useState(false);

  const loadMyRequests = useCallback(async (token) => {
    setLoadingList(true);
    try {
      const res = await axios.get(API_ENDPOINTS.getMyCompOff, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setRequests(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      if (err.response?.status === 403) {
        toast.error(err.response?.data?.error || 'Comp Off access is not enabled for your account.');
        navigate('/attendance', { replace: true });
      }
    } finally {
      setLoadingList(false);
    }
  }, [navigate]);

  useEffect(() => {
    let cancelled = false;
    const token = localStorage.getItem('token');
    if (!token) {
      navigate('/login', { replace: true });
      return undefined;
    }

    (async () => {
      try {
        const res = await axios.get(API_ENDPOINTS.getCurrentUser, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cancelled) return;
        const allowed = res.data?.role === 'employee' && res.data?.compOffEnabled === true;
        if (!allowed) {
          navigate('/attendance', { replace: true });
          return;
        }
        setHasAccess(true);
        setCheckingAccess(false);
        await loadMyRequests(token);
      } catch {
        if (!cancelled) {
          navigate('/attendance', { replace: true });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [navigate, loadMyRequests]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!workedDate || !compOffDate || !reason.trim()) {
      toast.warning('Please fill in Worked Date, Comp Off Date, and Reason.');
      return;
    }
    if (workedDate === compOffDate) {
      toast.warning('Worked Date and Comp Off Date cannot be the same day.');
      return;
    }

    const token = localStorage.getItem('token');
    setSubmitting(true);
    try {
      await axios.post(
        API_ENDPOINTS.submitCompOff,
        {
          workedDate,
          compOffDate,
          reason: reason.trim(),
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      toast.success('Comp Off request submitted successfully.');
      setWorkedDate('');
      setCompOffDate('');
      setReason('');
      await loadMyRequests(token);
    } catch (err) {
      const status = err.response?.status;
      const msg = err.response?.data?.error || 'Failed to submit Comp Off request.';
      toast.error(msg);
      if (status === 403) {
        navigate('/attendance', { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (checkingAccess || !hasAccess) {
    return null;
  }

  return (
    <div className="compoff-page">
      <div className="compoff-shell">
        <div className="compoff-card">
          <div className="compoff-head">
            <button
              type="button"
              className="compoff-back-btn"
              onClick={() => navigate('/attendance')}
            >
              ← Back
            </button>
            <h2 className="compoff-title">Comp Off Request</h2>
          </div>

          <p className="compoff-subtitle">
            Submit a compensatory off request by entering the extra day you worked and your requested Comp Off date.
          </p>

          <form onSubmit={handleSubmit} className="compoff-form">
            <div className="compoff-row-2">
              <div className="compoff-field">
                <label className="compoff-label" htmlFor="compoff-worked-date">
                  Worked Date
                </label>
                <input
                  id="compoff-worked-date"
                  type="date"
                  value={workedDate}
                  onChange={(e) => setWorkedDate(e.target.value)}
                  required
                  className="compoff-input"
                />
              </div>

              <div className="compoff-field">
                <label className="compoff-label" htmlFor="compoff-date">
                  Comp Off Date
                </label>
                <input
                  id="compoff-date"
                  type="date"
                  value={compOffDate}
                  onChange={(e) => setCompOffDate(e.target.value)}
                  required
                  className="compoff-input"
                />
              </div>
            </div>

            <div className="compoff-field">
              <label className="compoff-label" htmlFor="compoff-reason">
                Reason
              </label>
              <textarea
                id="compoff-reason"
                rows={3}
                maxLength={1000}
                placeholder="Describe the extra work / holiday duty and reason for Comp Off..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                className="compoff-textarea"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="compoff-submit-btn"
            >
              {submitting ? 'Submitting...' : 'Submit Comp Off Request'}
            </button>
          </form>
        </div>

        <div className="compoff-card compoff-history-card">
          <h3 className="compoff-history-title">My Comp Off Requests</h3>
          {loadingList ? (
            <p className="compoff-empty">Loading requests...</p>
          ) : requests.length === 0 ? (
            <p className="compoff-empty">No Comp Off requests submitted yet.</p>
          ) : (
            <div className="compoff-list">
              {requests.map((item) => {
                const statusLower = String(item.status || 'Pending').toLowerCase();
                return (
                  <div key={item._id} className="compoff-item">
                    <div className="compoff-item-top">
                      <div className="compoff-item-dates">
                        <span>
                          <strong>Worked:</strong> {formatDisplayDate(item.workedDate)}
                        </span>
                        <span>
                          <strong>Comp Off:</strong> {formatDisplayDate(item.compOffDate)}
                        </span>
                      </div>
                      <span className={`compoff-badge is-${statusLower}`}>
                        {item.status}
                      </span>
                    </div>
                    <p className="compoff-item-reason">{item.reason}</p>
                    {item.adminNote ? (
                      <p className="compoff-item-note">
                        <strong>Admin note:</strong> {item.adminNote}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CompOffPage;
