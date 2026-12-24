import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { FiCheck, FiTrash2, FiX } from 'react-icons/fi';
import { API_ENDPOINTS } from '../../utils/api';
import { confirmToast } from '../../utils/interactiveToast';
import Loader from '../../components/admin-dashboard/common/Loader';

function formatUtcDate(value) {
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

function getEmployeeDisplay(item) {
  const isDeleted = item.employeeDeleted === true || !item.user;
  const name =
    item.user?.name ||
    item.employeeSnapshot?.name ||
    (isDeleted ? 'Deleted Employee' : 'Unknown');
  const email = item.user?.email || item.employeeSnapshot?.email || '';
  const employeeId = item.user?.employeeId || item.employeeSnapshot?.employeeId || '-';
  return { name, email, employeeId, isDeleted };
}

function getReviewerDisplay(item) {
  return item.reviewedBy?.name || item.reviewedByName || '';
}

const CompOffRequests = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const getAuthHeaders = () => ({
    Authorization: `Bearer ${localStorage.getItem('token')}`,
  });

  const fetchRequests = async () => {
    try {
      const res = await axios.get(API_ENDPOINTS.getAllCompOff, {
        headers: getAuthHeaders(),
      });
      setRequests(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to fetch Comp Off requests:', err);
      toast.error(err.response?.data?.error || 'Failed to load Comp Off requests.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStatusChange = async (reqItem, nextStatus) => {
    if (reqItem.status !== 'Pending') return;
    const emp = getEmployeeDisplay(reqItem);
    const confirmed = await confirmToast({
      title: `${nextStatus === 'Approved' ? 'Approve' : 'Reject'} Comp Off request?`,
      text: `${emp.name} — Worked ${formatUtcDate(reqItem.workedDate)}, Comp Off ${formatUtcDate(reqItem.compOffDate)}. This action is final.`,
      confirmText: nextStatus === 'Approved' ? 'Approve' : 'Reject',
      tone: nextStatus === 'Approved' ? 'success' : 'danger',
    });
    if (!confirmed) return;

    try {
      setBusyId(reqItem._id);
      const res = await axios.patch(
        API_ENDPOINTS.updateCompOffStatus(reqItem._id),
        { status: nextStatus },
        { headers: getAuthHeaders() }
      );
      const updated = res.data?.request;
      setRequests((prev) =>
        prev.map((item) => (item._id === reqItem._id ? updated || { ...item, status: nextStatus } : item))
      );
      toast.success(`Comp Off request ${nextStatus.toLowerCase()}.`);
    } catch (err) {
      console.error('Failed to update Comp Off status:', err);
      toast.error(err.response?.data?.error || 'Failed to update Comp Off request.');
      if (err.response?.status === 409) {
        fetchRequests();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (reqItem) => {
    if (reqItem.status === 'Approved') {
      toast.warning('Approved Comp Off requests cannot be deleted.');
      return;
    }
    const emp = getEmployeeDisplay(reqItem);
    const confirmed = await confirmToast({
      title: 'Delete Comp Off request?',
      text: `Remove ${reqItem.status.toLowerCase()} Comp Off request for ${emp.name}?`,
      confirmText: 'Delete',
      tone: 'danger',
    });
    if (!confirmed) return;

    try {
      setBusyId(reqItem._id);
      await axios.delete(API_ENDPOINTS.deleteCompOff(reqItem._id), {
        headers: getAuthHeaders(),
      });
      setRequests((prev) => prev.filter((item) => item._id !== reqItem._id));
      toast.success('Comp Off request deleted.');
    } catch (err) {
      console.error('Failed to delete Comp Off request:', err);
      toast.error(err.response?.data?.error || 'Failed to delete Comp Off request.');
      if (err.response?.status === 409) {
        fetchRequests();
      }
    } finally {
      setBusyId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return requests.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      const emp = getEmployeeDisplay(item);
      return (
        emp.name.toLowerCase().includes(q) ||
        emp.email.toLowerCase().includes(q) ||
        emp.employeeId.toLowerCase().includes(q) ||
        (item.reason || '').toLowerCase().includes(q)
      );
    });
  }, [requests, searchTerm, statusFilter]);

  const counts = useMemo(
    () => ({
      total: requests.length,
      pending: requests.filter((r) => r.status === 'Pending').length,
      approved: requests.filter((r) => r.status === 'Approved').length,
      rejected: requests.filter((r) => r.status === 'Rejected').length,
    }),
    [requests]
  );

  if (loading) return <Loader />;

  return (
    <div className="uc-users-wrap">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
        <h1 className="uc-page-title" style={{ margin: 0 }}>Comp Off Requests</h1>
      </div>

      <div className="uc-users-stats">
        <div className="uc-stat-card uc-stat-slate">
          <p className="uc-stat-label">Total</p>
          <p className="uc-stat-value">{counts.total}</p>
        </div>
        <div className="uc-stat-card uc-stat-indigo">
          <p className="uc-stat-label">Pending</p>
          <p className="uc-stat-value">{counts.pending}</p>
        </div>
        <div className="uc-stat-card uc-stat-green">
          <p className="uc-stat-label">Approved</p>
          <p className="uc-stat-value">{counts.approved}</p>
        </div>
        <div className="uc-stat-card uc-stat-red">
          <p className="uc-stat-label">Rejected</p>
          <p className="uc-stat-value">{counts.rejected}</p>
        </div>
      </div>

      <div className="uc-users-toolbar">
        <input
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search by employee name, ID, email, or reason"
          className="uc-input uc-users-search"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="uc-select uc-users-filter-select"
        >
          <option value="All">All Status</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      <div className="uc-users-table-wrap">
        {filtered.length === 0 ? (
          <p className="uc-table-empty" style={{ padding: '2rem', textAlign: 'center', color: '#6b7280' }}>
            No Comp Off requests found.
          </p>
        ) : (
          <table className="uc-users-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>ID</th>
                <th>Worked Date</th>
                <th>Comp Off Date</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const emp = getEmployeeDisplay(item);
                const reviewerName = getReviewerDisplay(item);
                const isBusy = busyId === item._id;
                const isPending = item.status === 'Pending';
                const canDelete = item.status === 'Pending' || item.status === 'Rejected';
                const statusColor =
                  item.status === 'Approved'
                    ? { bg: '#dcfce7', color: '#166534' }
                    : item.status === 'Rejected'
                      ? { bg: '#fee2e2', color: '#991b1b' }
                      : { bg: '#fef3c7', color: '#92400e' };
                return (
                  <tr key={item._id}>
                    <td>
                      <div style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span>{emp.name}</span>
                        {emp.isDeleted && (
                          <span
                            style={{
                              fontSize: '0.68rem',
                              fontWeight: 600,
                              padding: '0.1rem 0.45rem',
                              borderRadius: '999px',
                              background: '#f3f4f6',
                              color: '#4b5563',
                              border: '1px solid #d1d5db',
                            }}
                          >
                            Deleted Employee
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#6b7280' }}>{emp.email}</div>
                    </td>
                    <td>{emp.employeeId}</td>
                    <td>{formatUtcDate(item.workedDate)}</td>
                    <td>{formatUtcDate(item.compOffDate)}</td>
                    <td style={{ maxWidth: '20rem', whiteSpace: 'normal' }}>{item.reason}</td>
                    <td>
                      <div>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '0.2rem 0.65rem',
                            borderRadius: '999px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            background: statusColor.bg,
                            color: statusColor.color,
                          }}
                        >
                          {item.status}
                        </span>
                      </div>
                      {!isPending && reviewerName && (
                        <div style={{ fontSize: '0.72rem', color: '#6b7280', marginTop: '0.2rem' }}>
                          by {reviewerName}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'inline-flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        {isPending && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              className="uc-btn uc-btn-primary"
                              style={{ padding: '0.3rem 0.6rem', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                              onClick={() => handleStatusChange(item, 'Approved')}
                            >
                              <FiCheck size={14} /> Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              className="uc-btn uc-btn-outline"
                              style={{ padding: '0.3rem 0.6rem', fontSize: '0.78rem', color: '#dc2626', borderColor: '#fecaca', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                              onClick={() => handleStatusChange(item, 'Rejected')}
                            >
                              <FiX size={14} /> Reject
                            </button>
                          </>
                        )}
                        {canDelete ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            className="uc-btn uc-btn-outline"
                            title="Delete request"
                            style={{ padding: '0.3rem 0.5rem', fontSize: '0.78rem', color: '#6b7280' }}
                            onClick={() => handleDelete(item)}
                          >
                            <FiTrash2 size={14} />
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>Finalized</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default CompOffRequests;
