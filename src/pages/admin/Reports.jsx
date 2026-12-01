import React, { useEffect, useState, useMemo } from "react";
import axios from "axios";
import { API_ENDPOINTS } from "../../utils/api";
import { localDateYMD } from "../../utils/localDate";
import { isForgotPunchLeaveType, isPersonalLeaveType } from "../../utils/leaveTypes";
import { skipsAttendanceReports as isDirectorOrFounder } from "../../utils/skipAttendance";
import { FiRefreshCw, FiHome as WFHIcon } from 'react-icons/fi';
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import html2pdf from 'html2pdf.js';
import { Button } from "@mui/material";


import {
  Box,
  Typography,
  Paper,
  Tooltip,
  Grid,
  Card,
  CardContent,
  Divider,
  Chip,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Avatar,
  Stack,
  CircularProgress,
  InputAdornment,
  List,
  ListItem,
  ListItemText
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import {
  FiCheckCircle as PresentIcon,
  FiXCircle as AbsentIcon,
  FiCalendar as LeaveIcon,
  FiUser as PersonIcon,
  FiBriefcase as WorkDaysIcon,
  FiAlertTriangle as LateIcon,
  FiClock as EarlyIcon,
  FiSearch as SearchIcon,
  FiMessageSquare as CommentIcon,
} from "react-icons/fi";

import { createTheme, ThemeProvider } from '@mui/material/styles';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import Loader from "../../components/admin-dashboard/common/Loader";
import { getPrimaryWork, getUserWorks } from "../../utils/userWorks";
import {
  BRANCH_OPTIONS,
  isPhysicalOfficePresent,
  getUserBranch,
  matchesBranchFilter,
} from "../../utils/branches";
import {
  enrichLogNames,
  getLogTimestamp,
  normalizeLogs,
} from "../../utils/dashboardLogs";

const REPORTS_MIN_DATE = new Date(2024, 0, 1);
const REPORTS_MAX_DATE = new Date(new Date().getFullYear() + 1, 11, 31);

const fetchAllReportLogs = async (headers, users) => {
  // Use recent-dashboard (stable on Render). Avoid /attendance/all — it 500s on large DB.
  try {
    const res = await axios.get(
      `${API_ENDPOINTS.getRecentDashboardLogs}?days=1095&_=${Date.now()}`,
      { headers }
    );
    const rows = enrichLogNames(normalizeLogs(res.data), users);
    if (rows.length > 0) return rows;
  } catch {
    /* fall through */
  }

  try {
    const res = await axios.get(
      `${API_ENDPOINTS.getRecentDashboardLogs}?days=365&_=${Date.now()}`,
      { headers }
    );
    return enrichLogNames(normalizeLogs(res.data), users);
  } catch {
    return [];
  }
};

const logIsInMonth = (log, y, monthIndex0) => {
  const ts = getLogTimestamp(log);
  if (!ts) return false;
  return ts.getFullYear() === y && ts.getMonth() === monthIndex0;
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const normalizeName = (name) => (name || '').trim().toLowerCase();

/** Display name on attendance rows (API often uses user.name, not employeeName). */
const logEmployeeLabel = (log) => {
  if (!log || typeof log !== 'object') return 'Unknown';
  const raw =
    (log.employeeName || '').trim() ||
    (log.user?.name || '').trim() ||
    [log.user?.firstName, log.user?.lastName].filter(Boolean).join(' ').trim();
  return raw || 'Unknown';
};

const logUserId = (log) => {
  if (!log || typeof log !== 'object') return null;
  const id = log.userId ?? log.user?._id ?? log.user?.id;
  return id != null && id !== '' ? String(id) : null;
};

const normalizeLogType = (type) => String(type || '').toLowerCase().replace(/[\s_-]/g, '');

const logTimeMs = (log) => getLogTimestamp(log)?.getTime() ?? 0;

const mergeAttendanceCell = (cell, log) => {
  if (!log || typeof log !== 'object') return cell;
  const t = normalizeLogType(log.type);
  const ts = logTimeMs(log);
  if (!ts) return cell;
  if (t === 'checkin') {
    if (!cell.checkIn || ts < logTimeMs(cell.checkIn)) {
      cell.checkIn = log;
    }
  } else if (t === 'checkout') {
    if (!cell.checkOut || ts > logTimeMs(cell.checkOut)) {
      cell.checkOut = log;
    }
  }
  return cell;
};

/** Index logs by userId, exact display name, and normalized name for report lookups. */
const buildAttendanceIndex = (filteredLogs) => {
  const byUserId = {};
  const byExactName = {};
  const byNormName = {};

  const touch = (bucket, key, dateKey) => {
    if (!bucket[key]) bucket[key] = {};
    if (!bucket[key][dateKey]) bucket[key][dateKey] = { checkIn: null, checkOut: null };
    return bucket[key][dateKey];
  };

  filteredLogs.forEach((log) => {
    const ts = getLogTimestamp(log);
    if (!log || !ts) return;
    const dateKey = ts.toDateString();
    const label = logEmployeeLabel(log);
    const uid = logUserId(log);
    const norm = normalizeName(label);

    if (uid) mergeAttendanceCell(touch(byUserId, uid, dateKey), log);
    if (label && label !== 'Unknown') mergeAttendanceCell(touch(byExactName, label, dateKey), log);
    if (norm) mergeAttendanceCell(touch(byNormName, norm, dateKey), log);
  });

  return { byUserId, byExactName, byNormName };
};

const getDayAttendance = (index, employeeDisplayName, resolvedUserId, dateKey) => {
  if (resolvedUserId && index.byUserId[resolvedUserId]?.[dateKey]) {
    return index.byUserId[resolvedUserId][dateKey];
  }
  if (index.byExactName[employeeDisplayName]?.[dateKey]) {
    return index.byExactName[employeeDisplayName][dateKey];
  }
  const nk = normalizeName(employeeDisplayName);
  if (nk && index.byNormName[nk]?.[dateKey]) {
    return index.byNormName[nk][dateKey];
  }
  return { checkIn: null, checkOut: null };
};

/** Coerce "09:00", "9:00", or ISO datetime → "HH:MM" for Scheduled column. */
const normalizeScheduleTime = (value) => {
  if (value == null || value === '') return '';
  if (typeof value === 'string' && value.includes('T')) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      const hh = String(date.getHours()).padStart(2, '0');
      const mm = String(date.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  }
  const raw = String(value).trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (match) {
    return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
  }
  return raw;
};

const defaultWeeklySchedule = () => ({
  Monday: { start: '09:00', end: '17:00', isLeave: false },
  Tuesday: { start: '09:00', end: '17:00', isLeave: false },
  Wednesday: { start: '09:00', end: '17:00', isLeave: false },
  Thursday: { start: '09:00', end: '17:00', isLeave: false },
  Friday: { start: '09:00', end: '17:00', isLeave: false },
  Saturday: { start: '09:00', end: '17:00', isLeave: false },
  Sunday: { start: '', end: '', isLeave: true },
});

const normalizeWeeklySchedule = (ws) => {
  let source = ws;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }

  const dayMap = {
    sun: 'Sunday', sunday: 'Sunday',
    mon: 'Monday', monday: 'Monday',
    tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday',
    wed: 'Wednesday', wednesday: 'Wednesday',
    thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday',
    fri: 'Friday', friday: 'Friday',
    sat: 'Saturday', saturday: 'Saturday',
  };

  const out = { ...defaultWeeklySchedule() };

  if (source && typeof source === 'object') {
    Object.entries(source).forEach(([day, val]) => {
      if (!val || typeof val !== 'object') return;
      const lower = String(day).trim().toLowerCase();
      const full =
        dayMap[lower] ||
        (day.charAt(0).toUpperCase() + day.slice(1).toLowerCase());
      if (!WEEKDAYS.includes(full)) return;

      const isLeave = Boolean(val.isLeave);
      const start =
        normalizeScheduleTime(val.start) ||
        normalizeScheduleTime(val.startTime) ||
        '';
      const end =
        normalizeScheduleTime(val.end) ||
        normalizeScheduleTime(val.endTime) ||
        '';

      out[full] = {
        start: start || (!isLeave ? '09:00' : ''),
        end: end || (!isLeave ? '17:00' : ''),
        isLeave,
      };
    });
  }

  return out;
};

const scheduleUserIdOf = (sch) => {
  if (!sch) return null;
  const raw = sch.user?._id ?? sch.user?.id ?? sch.userId ?? sch.user;
  return raw != null && raw !== '' ? String(raw) : null;
};

const findScheduleForEmployee = (employeeName, scheduleList, userId) => {
  const list = Array.isArray(scheduleList) ? scheduleList : [];
  if (userId) {
    const uid = String(userId);
    const byId = list.find((sch) => scheduleUserIdOf(sch) === uid);
    if (byId) return byId;
  }
  const key = normalizeName(employeeName);
  if (!key) return null;

  const exact = list.find((sch) => {
    const names = [
      sch.user?.name,
      sch.name,
      sch.employeeName,
      [sch.user?.firstName, sch.user?.lastName].filter(Boolean).join(' '),
    ];
    return names.some((n) => normalizeName(n) === key);
  });
  if (exact) return exact;

  // Partial name match (e.g. "Subhiksha" vs "Subhiksha R")
  return (
    list.find((sch) => {
      const names = [
        sch.user?.name,
        sch.name,
        sch.employeeName,
        [sch.user?.firstName, sch.user?.lastName].filter(Boolean).join(' '),
      ]
        .map((n) => normalizeName(n))
        .filter(Boolean);
      return names.some(
        (n) => n === key || n.startsWith(key) || key.startsWith(n) || n.includes(key) || key.includes(n)
      );
    }) || null
  );
};

const resolveEmployeeContext = (employeeName, schedules, allUsers, logs) => {
  const safeLogs = Array.isArray(logs) ? logs.filter(Boolean) : [];
  const safeUsers = Array.isArray(allUsers) ? allUsers : [];

  const sampleLog = safeLogs.find((l) => {
    const label = logEmployeeLabel(l);
    return normalizeName(label) === normalizeName(employeeName);
  });
  const userIdFromLog = logUserId(sampleLog);

  // Resolve user first (name / log id), then schedule by that user id —
  // fixes Scheduled "— - —" when name on logs doesn't exactly match schedule.user.name
  let user =
    (userIdFromLog && safeUsers.find((u) => String(u._id) === String(userIdFromLog))) ||
    safeUsers.find((u) => normalizeName(u.name) === normalizeName(employeeName)) ||
    null;

  let schedule = findScheduleForEmployee(
    employeeName,
    schedules,
    user?._id || userIdFromLog
  );

  if (!schedule && user?._id) {
    schedule = findScheduleForEmployee(user.name, schedules, user._id);
  }

  const scheduleUserId = scheduleUserIdOf(schedule);
  const resolvedUserId =
    (user?._id != null ? String(user._id) : null) ||
    userIdFromLog ||
    scheduleUserId ||
    null;

  if (!user && scheduleUserId) {
    user = safeUsers.find((u) => String(u._id) === scheduleUserId) || null;
  }
  if (!user && schedule?.user && typeof schedule.user === 'object') {
    user = schedule.user;
  }

  const weeklySchedule = normalizeWeeklySchedule(schedule?.weeklySchedule);

  const primary = getPrimaryWork(user || {});
  return {
    schedule,
    weeklySchedule,
    resolvedUserId,
    position: primary.position || user?.position || schedule?.user?.position,
    company: primary.company || user?.company || schedule?.user?.company,
  };
};

const isScheduledWorkDay = (dateObj, weeklySchedule, isHolidayDate) => {
  if (isHolidayDate) return false;

  const norm = normalizeWeeklySchedule(weeklySchedule);
  const daySchedule = norm[getDayName(dateObj)];
  // Prefer saved schedule (Full-Time and Part-Time day-off choices)
  if (daySchedule && typeof daySchedule === 'object') {
    return !daySchedule.isLeave;
  }

  // Legacy fallback when no day entry: Sunday off, other days working
  if (dateObj.getDay() === 0) return false;
  return true;
};

/** Uses schedule.isLeave when present; otherwise Sunday is the office weekly off. */
const isOfficeLeaveDay = (dateObj, scheduled) => {
  if (scheduled && typeof scheduled === 'object') {
    return !!scheduled.isLeave;
  }
  return dateObj.getDay() === 0;
};

/** Active employee — same rule as All Users (not past / disabled). */
const isActiveEmployee = (user) => {
  if (!user || typeof user !== 'object') return false;
  if (user.isActive === false) return false;
  if (user.dateOfRelieving) return false;
  return true;
};

/** Leadership / Management / Freelancer are not included in monthly attendance reports. */

const findUserForEmployee = (displayName, schedules, allUsers, logs) => {
  const { resolvedUserId, schedule } = resolveEmployeeContext(displayName, schedules, allUsers, logs);

  const byId =
    resolvedUserId &&
    allUsers.find((u) => String(u._id) === String(resolvedUserId));
  if (byId) return byId;

  const byName = allUsers.find(
    (u) => normalizeName(u.name) === normalizeName(displayName)
  );
  if (byName) return byName;

  let schUser = schedule?.user;
  if (typeof schUser === 'string') {
    schUser = allUsers.find((u) => String(u._id) === String(schUser));
  }
  if (schUser && typeof schUser === 'object') return schUser;

  return null;
};

const employeeMatchesBranch = (displayName, schedules, allUsers, logs, filterBranch) => {
  if (!filterBranch || filterBranch === 'All') return true;
  const user = findUserForEmployee(displayName, schedules, allUsers, logs);
  return user ? matchesBranchFilter(user, filterBranch) : false;
};

const canonicalEmployeeName = (user, fallback) =>
  (user?.name || fallback || '').trim().replace(/\s+/g, ' ');

/** One card per person — merge duplicate user rows, log names, and schedule names. */
const uniqueEmployeeNames = (allUsers = [], logs = [], schedules = []) => {
  const seen = new Set();
  const names = [];

  const resolveUser = (rawName, userHint) => {
    const hintId = userHint?._id || userHint?.id;
    if (hintId) {
      const fromList = allUsers.find((u) => String(u._id) === String(hintId));
      if (fromList) return fromList;
    }
    return findUserForEmployee(rawName, schedules, allUsers, logs);
  };

  const consider = (rawName, userHint) => {
    const display = (rawName || '').trim();
    if (!display || display === 'Unknown') return;

    const user = resolveUser(display, userHint);
    if (!user || !isActiveEmployee(user) || isDirectorOrFounder(user)) return;

    const id = user._id != null ? String(user._id) : '';
    const empId = String(user.employeeId || '').trim().toLowerCase();
    const nk = normalizeName(user.name || display);
    const keys = [id && `id:${id}`, empId && `emp:${empId}`, nk && `name:${nk}`].filter(Boolean);

    if (keys.some((k) => seen.has(k))) return;
    keys.forEach((k) => seen.add(k));
    names.push(canonicalEmployeeName(user, display));
  };

  allUsers.forEach((u) => consider(u?.name, u));
  logs.forEach((log) => {
    if (!log) return;
    const uid = logUserId(log);
    const hinted = uid ? allUsers.find((u) => String(u._id) === uid) : log.user;
    consider(logEmployeeLabel(log), hinted && typeof hinted === 'object' ? hinted : null);
  });
  schedules.forEach((sch) => {
    const schUser = sch?.user && typeof sch.user === 'object' ? sch.user : null;
    consider(schUser?.name || sch?.name || sch?.employeeName, schUser);
  });

  return names;
};



const theme = createTheme({
  typography: {
    fontFamily: 'Montserrat, sans-serif',
  },
});




const getDatesInMonth = (year, month) => {
  const date = new Date(year, month, 1);
  const dates = [];
  while (date.getMonth() === month) {
    dates.push(new Date(date));
    date.setDate(date.getDate() + 1);
  }
  return dates;
};

const getDayName = (date) => WEEKDAYS[date.getDay()] || 'Sunday';

const normalizeHolidayList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.holidays)) return data.holidays;
  if (Array.isArray(data?.data)) return data.data;
  return [];
};

const filterHolidaysForMonth = (list, year, monthIndex0) => {
  const month = monthIndex0 + 1;
  return normalizeHolidayList(list).filter((h) => {
    const key = localDateYMD(h.date);
    if (!key) return false;
    const [y, m] = key.split('-').map(Number);
    return y === year && m === month;
  });
};

const eachDateInRange = (from, to) => {
  const dates = [];
  const start = new Date(from);
  const end = new Date(to);
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return dates;
  const cur = new Date(start);
  while (cur <= end) {
    dates.push(new Date(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
};

const Report = () => {
  const [logs, setLogs] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [allHolidays, setAllHolidays] = useState([]);
  const [approvedLeaves, setApprovedLeaves] = useState([]);
  const [openIndex, setOpenIndex] = useState(null);
  /** Bump to refetch without full page reload (replaces localStorage cache for this page). */
  const [dataFetchNonce, setDataFetchNonce] = useState(0);

  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [filterBranch, setFilterBranch] = useState("All");
  const token = localStorage.getItem("token");

  useEffect(() => {
    if (!token) return undefined;

    const fetchData = async () => {
      setLoading(true);
      const headers = { Authorization: `Bearer ${token}` };

      try {
        const [schedulesRes, leavesRes, holidaysRes, usersRes] = await Promise.all([
          axios.get(API_ENDPOINTS.getSchedules, { headers }),
          axios.get(API_ENDPOINTS.getAllLeaves, { headers }),
          axios.get(API_ENDPOINTS.getHolidays, { headers }),
          axios.get(`${API_ENDPOINTS.getUsers}?_=${Date.now()}`, { headers }),
        ]);

        const usersData = Array.isArray(usersRes.data) ? usersRes.data : [];
        const logsData = await fetchAllReportLogs(headers, usersData);

        setAllUsers(usersData);
        setLogs(logsData);
        setSchedules(Array.isArray(schedulesRes.data) ? schedulesRes.data : []);
        setAllHolidays(normalizeHolidayList(holidaysRes.data));
        setApprovedLeaves(Array.isArray(leavesRes.data) ? leavesRes.data : []);
      } catch (err) {
        console.error("Failed to fetch data:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [token, dataFetchNonce]);

  const [year, month] = [selectedMonth.getFullYear(), selectedMonth.getMonth()];

  const holidays = useMemo(
    () => filterHolidaysForMonth(allHolidays, year, month),
    [allHolidays, year, month]
  );

  const holidayDateKeys = useMemo(
    () => new Set(holidays.map((h) => localDateYMD(h.date)).filter(Boolean)),
    [holidays]
  );

  const isHoliday = (date) => holidayDateKeys.has(localDateYMD(date));

  const getHolidayName = (date) => {
    const key = localDateYMD(date);
    const holiday = holidays.find((h) => localDateYMD(h.date) === key);
    return holiday ? holiday.name : null;
  };

  const getApprovedRequestOnDate = (employeeName, dateObj) => {
    const key = localDateYMD(dateObj);
    const empKey = normalizeName(employeeName);
    return approvedLeaves.find((leave) => {
      const name = leave.user?.name || leave.employeeName;
      if (normalizeName(name) !== empKey) return false;
      if ((leave.status || '').toLowerCase() !== 'approved') return false;
      return eachDateInRange(leave.fromDate, leave.toDate).some((d) => localDateYMD(d) === key);
    });
  };

  /** Casual / Sick / Emergency only — Forgot Check-In/Out is Present, not Leave. */
  const getApprovedLeaveOnDate = (employeeName, dateObj) => {
    const leave = getApprovedRequestOnDate(employeeName, dateObj);
    if (!leave || !isPersonalLeaveType(leave.leaveType)) return null;
    return leave;
  };

  const hasForgotPunchOnDate = (employeeName, dateObj) => {
    const leave = getApprovedRequestOnDate(employeeName, dateObj);
    return Boolean(leave && isForgotPunchLeaveType(leave.leaveType));
  };

  const isOnApprovedLeave = (employeeName, dateObj) => !!getApprovedLeaveOnDate(employeeName, dateObj);


  const allDates = getDatesInMonth(year, month);


  const employees = useMemo(() => {
    return uniqueEmployeeNames(allUsers, logs, schedules)
      .filter((employee) => employeeMatchesBranch(employee, schedules, allUsers, logs, filterBranch))
      .filter((employee) => employee.toLowerCase().includes(searchTerm.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
  }, [logs, schedules, allUsers, searchTerm, filterBranch]);
  const monthYearLabel = selectedMonth.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const fitToColumn = (data) => {
    const result = data[0].map((col, i) => {
      const maxLength = data.reduce((acc, row) => {
        const val = row[i] ? row[i].toString() : '';
        return Math.max(acc, val.length);
      }, col ? col.toString().length : 0);
      return { wch: maxLength + 2 }; // Add extra padding
    });
    return result;
  };
  const downloadDetailedExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryData = [
      ['Name', 'Position', 'Company', 'Total Days', 'Present', 'Absent', 'Holidays', 'Leaves', 'Late']
    ];

    // Build Summary Sheet Data
    employees.forEach((employee) => {
      const { weeklySchedule, position, company, resolvedUserId } = resolveEmployeeContext(employee, schedules, allUsers, logs);
      const stats = getEmployeeStats(employee, weeklySchedule, resolvedUserId);

      summaryData.push([
        employee,
        position || 'Position',
        company || 'Company',
        stats.scheduledWorkingDays,
        stats.presentCount,
        stats.absentCount,
        stats.holidayCount,
        stats.leaveCount,
        stats.lateCount
      ]);
    });

    const summaryWS = XLSX.utils.aoa_to_sheet(summaryData);
    summaryWS['!autofilter'] = { ref: "A1:I1" };
    summaryWS['!cols'] = fitToColumn(summaryData);
    XLSX.utils.book_append_sheet(wb, summaryWS, "Summary");

    // Individual Employee Sheets
    employees.forEach((employee) => {
      const wsData = [
        ['Date', 'Day', 'CheckIn', 'CheckOut', 'WorkHours', 'Status', 'Late', 'EarlyLeave']
      ];

      const { weeklySchedule, resolvedUserId } = resolveEmployeeContext(employee, schedules, allUsers, logs);
      const normSchedule = normalizeWeeklySchedule(weeklySchedule);

      allDates.forEach((dateObj) => {
        const dateKey = dateObj.toDateString();
        const dayName = getDayName(dateObj);
        const attendance = getDayAttendance(attendanceIndex, employee, resolvedUserId, dateKey);
        const checkIn = attendance?.checkIn;
        const checkOut = attendance?.checkOut;
        const scheduled = normSchedule[dayName];

        const checkInTime = checkIn
          ? new Date(checkIn.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '';

        const checkOutTime = checkOut
          ? new Date(checkOut.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '';

        const approvedLeave = getApprovedLeaveOnDate(employee, dateObj);
        const forgotPunch = hasForgotPunchOnDate(employee, dateObj);

        let status = '—';
        if (isHoliday(dateObj)) {
          status = getHolidayName(dateObj) || 'Holiday';
        } else if (approvedLeave) {
          status = `Leave (${approvedLeave.leaveType || 'Approved'})`;
        } else if (forgotPunch) {
          status = 'Forgot Check-in';
        } else if (checkIn) {
          status =
            checkIn && !isPhysicalOfficePresent(checkIn.officeName) ? 'WFH' : 'Present';
        } else if (isOfficeLeaveDay(dateObj, scheduled)) {
          status = dateObj.getDay() === 0 ? 'Office Leave' : 'Leave';
        } else if (scheduled && !scheduled.isLeave) {
          status = 'Absent';
        }

        let workHours = '';
        if (checkIn && checkOut) {
          const diff = new Date(checkOut.timestamp) - new Date(checkIn.timestamp);
          const h = Math.floor(diff / (1000 * 60 * 60));
          const m = Math.floor((diff / (1000 * 60)) % 60);
          workHours = `${h}h ${m}m`;
        }

        let isLate = '';
        let isEarly = '';
        if (checkIn && scheduled?.start) {
          const [schInH, schInM] = scheduled.start.split(":").map(Number);
          const schIn = new Date(dateObj);
          schIn.setHours(schInH, schInM, 0, 0);
          const actualIn = new Date(checkIn.timestamp);
          const schInWithGrace = new Date(schIn.getTime() + 10 * 60000);
          if (actualIn > schInWithGrace) isLate = 'Yes';
        }

        if (checkOut && scheduled?.end) {
          const [schOutH, schOutM] = scheduled.end.split(":").map(Number);
          const schOut = new Date(dateObj);
          schOut.setHours(schOutH, schOutM, 0, 0);
          const actualOut = new Date(checkOut.timestamp);
          if (actualOut < schOut) isEarly = 'Yes';
        }

        wsData.push([
          dateObj.toLocaleDateString(),
          dayName,

          checkInTime,
          checkOutTime,
          workHours,
          status,
          isLate,
          isEarly,
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(wsData);
      ws['!autofilter'] = { ref: "A1:H1" };
      ws['!cols'] = fitToColumn(wsData);
      XLSX.utils.book_append_sheet(wb, ws, employee.substring(0, 31));
    });

    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const dataBlob = new Blob([wbout], { type: 'application/octet-stream' });
    saveAs(dataBlob, `Attendance_Report_${selectedMonth.getFullYear()}_${selectedMonth.getMonth() + 1}.xlsx`);
  };





  const filteredLogs = useMemo(
    () => logs.filter((log) => log && logIsInMonth(log, year, month)),
    [logs, year, month]
  );

  const attendanceIndex = useMemo(
    () => buildAttendanceIndex(filteredLogs),
    [filteredLogs]
  );

  const getEmployeeStats = (employee, weeklySchedule, resolvedUserId) => {
    let presentCount = 0;
    let absentCount = 0;
    let holidayCount = 0;
    let leaveCount = 0;
    let wfhCount = 0;
    let lateCount = 0;
    let earlyCount = 0;
    let scheduledWorkingDays = 0;

    let incompleteDays = 0; // ✅ NEW

    allDates.forEach((dateObj) => {
      const dateKey = dateObj.toDateString();
      const today = new Date();
      const isFuture = dateObj > today;
      const dayName = getDayName(dateObj);
      const normSchedule = normalizeWeeklySchedule(weeklySchedule);
      const scheduled = normSchedule[dayName];
      const isHolidayDate = isHoliday(dateObj);
      const workDay = isScheduledWorkDay(dateObj, weeklySchedule, isHolidayDate);

      if (isFuture) return;

      if (workDay) {
        scheduledWorkingDays++;
      }

      const attendance = getDayAttendance(attendanceIndex, employee, resolvedUserId, dateKey);
      const checkIn = attendance?.checkIn;
      const checkOut = attendance?.checkOut;

      if (isHolidayDate) {
        holidayCount++;
      }
      else if (isOnApprovedLeave(employee, dateObj)) {
        leaveCount++;
      }
      else if (hasForgotPunchOnDate(employee, dateObj)) {
        presentCount++;
      }
      else if (isOfficeLeaveDay(dateObj, scheduled)) {
        // Sunday / scheduled weekly off — not personal leave, not absent
      }
      else if (checkIn && !checkOut) {
        // ✅ CHECK-IN WITHOUT CHECK-OUT
        incompleteDays++;
        presentCount++; // still counts as present (optional – you can change)
      }
      else if (checkIn) {
        presentCount++;

        const isWFH = checkIn.officeName && !isPhysicalOfficePresent(checkIn.officeName);

        if (isWFH) wfhCount++;

        if (scheduled?.start) {
          const [h, m] = scheduled.start.split(":").map(Number);
          const schIn = new Date(dateObj);
          schIn.setHours(h, m, 0, 0);
          const actualIn = new Date(checkIn.timestamp);
          if (actualIn > new Date(schIn.getTime() + 10 * 60000)) {
            lateCount++;
          }
        }

        if (checkOut && scheduled?.end) {
          const [h, m] = scheduled.end.split(":").map(Number);
          const schOut = new Date(dateObj);
          schOut.setHours(h, m, 0, 0);
          if (new Date(checkOut.timestamp) < schOut) {
            earlyCount++;
          }
        }
      }
      else if (
        workDay &&
        !isOnApprovedLeave(employee, dateObj) &&
        !hasForgotPunchOnDate(employee, dateObj) &&
        !scheduled?.isLeave
      ) {
        absentCount++;
      }
    });

    return {
      presentCount,
      absentCount,
      holidayCount,
      leaveCount,
      wfhCount,
      lateCount,
      earlyCount,
      scheduledWorkingDays,
      incompleteDays, // ✅ RETURN IT
    };
  };



  if (loading) {
    return (
      <Loader />
      // <Box display="flex" justifyContent="center" alignItems="center" minHeight="80vh">
      //   <CircularProgress />
      // </Box>
    );
  }

  return (
    <ThemeProvider theme={theme}>
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <Box sx={{ p: 3, maxWidth: "1800px", mx: "auto" }}>


          <Grid container spacing={3} mb={4}>
            <Grid size={{ xs: 12, md: 6 }}>
              <DatePicker
                views={["year", "month"]}
                openTo="month"
                label="Select Month"
                minDate={REPORTS_MIN_DATE}
                maxDate={REPORTS_MAX_DATE}
                value={selectedMonth}
                onChange={(newValue) => {
                  if (newValue) {
                    setSelectedMonth(new Date(newValue.getFullYear(), newValue.getMonth(), 1));
                  }
                }}
                slotProps={{ textField: { fullWidth: true } }}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField
                fullWidth
                label="Search Employee"
                variant="outlined"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon />
                    </InputAdornment>
                  ),
                }}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 2 }}>
              <TextField
                select
                fullWidth
                label="Branch"
                value={filterBranch}
                onChange={(e) => setFilterBranch(e.target.value)}
                SelectProps={{ native: true }}
              >
                <option value="All">All Branches</option>
                {BRANCH_OPTIONS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>

              <Button variant="contained" color="primary" onClick={downloadDetailedExcel}>
                Download Detailed Excel
              </Button>&nbsp;
              <Button  variant="contained" color="primary" onClick={() => {
                try {
                  for (let i = localStorage.length - 1; i >= 0; i -= 1) {
                    const k = localStorage.key(i);
                    if (k && (k.startsWith('attendanceCache') || k.startsWith('attendanceCacheTime'))) {
                      localStorage.removeItem(k);
                    }
                  }
                } catch {
                  /* ignore */
                }
                setDataFetchNonce((n) => n + 1);
              }}><FiRefreshCw style={{ marginRight: 6 }} />
                Refresh Data
                
              </Button>
            </Grid>
          </Grid>

          <Box id="report-content" >
            <Stack direction="row" alignItems="center" spacing={2} mb={2} flexWrap="wrap">
              <h1 className="text-2xl font-bold text-gray-600">
                {monthYearLabel} User wise Attendance Report
              </h1>
              <Chip label={`${employees.length} Active${filterBranch !== 'All' ? ` · ${filterBranch}` : ''}`} color="success" size="small" variant="outlined" />
              <Chip label={`${holidays.length} Holidays`} color="secondary" size="small" variant="outlined" />
              <Chip
                label={`${approvedLeaves.filter((l) => (l.status || '').toLowerCase() === 'approved' && isPersonalLeaveType(l.leaveType) && new Date(l.fromDate).getFullYear() === year && new Date(l.fromDate).getMonth() === month).length} Approved Leaves`}
                color="info"
                size="small"
                variant="outlined"
              />
            </Stack>



            {employees.length === 0 ? (
              <Paper elevation={3} sx={{ p: 3, textAlign: "center" }}>
                <Typography variant="h6">
                  {searchTerm ? "No matching active employees found" : "No active employees for this month"}
                </Typography>
              </Paper>
            ) : (
              employees.map((employee, index) => {
                const { weeklySchedule, position: role, company: org, resolvedUserId } = resolveEmployeeContext(
                  employee,
                  schedules,
                  allUsers,
                  logs
                );
                const {
                  presentCount,
                  absentCount,
                  holidayCount,
                  leaveCount,
                  wfhCount,
                  lateCount,
                  earlyCount,
                  scheduledWorkingDays,
                  incompleteDays
                } = getEmployeeStats(employee, weeklySchedule, resolvedUserId);

                const reportUser = findUserForEmployee(employee, schedules, allUsers, logs);
                const branchLabel = getUserBranch(reportUser);
                const position = role || "Position not specified";
                const company = org || "Company not specified";
                const attendanceDenominator = scheduledWorkingDays || presentCount + absentCount;
                const attendancePercentage = attendanceDenominator > 0
                  ? Math.min(100, Math.round((presentCount / attendanceDenominator) * 100))
                  : 0;

                return (
                  <div key={resolvedUserId || employee} id={`employee-section-${index}`} style={{ marginBottom: "20px" }}>
                    <Card elevation={3} sx={{ mb: 4, border: '1px solid #ddd' }}>
                      <CardContent>
                        <Stack spacing={2} mb={4}>
                          <Stack direction="row" spacing={3} alignItems="center">
                            <Avatar sx={{ width: 60, height: 60 }}>
                              <PersonIcon size={36} />
                            </Avatar>
                            <Box>
                              <Typography variant="h5">{employee}</Typography>
                              <Typography variant="body2" color="text.secondary">
                                {position}
                              </Typography>
                              <Typography variant="body2" color="text.secondary">
                                {company}
                              </Typography>
                              {branchLabel && (
                                <Chip
                                  label={branchLabel}
                                  size="small"
                                  sx={{ mt: 0.5 }}
                                  color={
                                    branchLabel === 'Chennai Velachery'
                                      ? 'primary'
                                      : branchLabel === 'Chennai Pallikarani'
                                        ? 'success'
                                        : 'warning'
                                  }
                                  variant="outlined"
                                />
                              )}
                            </Box>
                          </Stack>

                          <Box
                            sx={{
                              display: 'grid',
                              gridTemplateColumns: {
                                xs: 'repeat(2, minmax(0, 1fr))',
                                sm: 'repeat(3, minmax(0, 1fr))',
                                md: 'repeat(5, minmax(0, 1fr))',
                              },
                              gap: 2,
                              alignItems: 'stretch',
                            }}
                          >
                            {[
                              {
                                label: 'Scheduled Work Days',
                                value: scheduledWorkingDays,
                                icon: <WorkDaysIcon color="#757575" size={22} />,
                              },
                              { label: 'Absent Days', value: absentCount, color: 'error' },
                              { label: 'Present Days', value: presentCount, color: 'primary' },
                              { label: 'Holidays', value: holidayCount, sx: { color: '#7c3aed' } },
                              { label: 'Leaves', value: leaveCount, color: 'info.main' },
                              { label: 'WFH Days', value: wfhCount, color: 'success.main' },
                              {
                                label: 'Attendance',
                                value: `${attendancePercentage}%`,
                                color: attendancePercentage >= 90 ? 'success.main' : 'warning.main',
                              },
                              { label: 'Late Arrivals', value: lateCount, color: 'warning.main' },
                              { label: 'Early Departures', value: earlyCount, color: 'warning.main' },
                              { label: 'Missing Check-Out', value: incompleteDays, color: 'warning.main' },
                            ].map((item) => (
                              <Paper
                                key={item.label}
                                elevation={1}
                                sx={{
                                  p: 2,
                                  height: '100%',
                                  minHeight: 88,
                                  border: '1px solid #ddd',
                                  textAlign: 'center',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Stack direction="row" alignItems="center" justifyContent="center" spacing={1}>
                                  {item.icon}
                                  <Typography variant="h6" color={item.color} sx={item.sx}>
                                    {item.value}
                                  </Typography>
                                </Stack>
                                <Typography variant="body2">{item.label}</Typography>
                              </Paper>
                            ))}
                          </Box>
                        </Stack>
                        <Button
                          variant="outlined"
                          onClick={() => setOpenIndex(openIndex === index ? null : index)}
                          sx={{ mb: 2 }}
                        >
                          {openIndex === index ? "Hide Detailed Log" : "View Detailed Log"}
                        </Button>

                        <Divider sx={{ my: 2 }} />

                        {/* Calendar View */}
                        {openIndex === index && (
                          <Box sx={{ overflowX: "auto" }}>
                            <Table size="small">
                              <TableHead>
                                <TableRow>
                                  <TableCell>Date</TableCell>
                                  <TableCell align="center">Day</TableCell>
                                  <TableCell align="center">Check-In</TableCell>
                                  <TableCell align="center">Check-Out</TableCell>
                                  <TableCell align="center">Scheduled</TableCell>
                                  <TableCell align="center">Work Hours</TableCell>
                                  <TableCell align="center">Status</TableCell>
                                </TableRow>
                              </TableHead>
                              <TableBody>
                                {allDates.map((dateObj, idx) => {
                                  const dateKey = dateObj.toDateString();
                                  const today = new Date();
                                  const isFuture = dateObj > today;
                                  const dayName = getDayName(dateObj);
                                  const scheduled = normalizeWeeklySchedule(weeklySchedule)[dayName];
                                  const isHolidayDate = isHoliday(dateObj);
                                  const workDay = isScheduledWorkDay(dateObj, weeklySchedule, isHolidayDate);
                                  const holidayName = getHolidayName(dateObj);

                                  const attendance = getDayAttendance(attendanceIndex, employee, resolvedUserId, dateKey);
                                  const checkIn = attendance?.checkIn;
                                  const checkOut = attendance?.checkOut;

                                  const checkInTime = checkIn
                                    ? new Date(checkIn.timestamp).toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })
                                    : "—";
                                  const checkOutTime = checkOut
                                    ? new Date(checkOut.timestamp).toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })
                                    : "—";

                                  let workHours = "—";
                                  if (checkIn && checkOut) {
                                    const start = new Date(checkIn.timestamp);
                                    const end = new Date(checkOut.timestamp);
                                    const diff = end - start;
                                    const h = Math.floor(diff / (1000 * 60 * 60));
                                    const m = Math.floor((diff / (1000 * 60)) % 60);
                                    workHours = `${h}h ${m}m`;
                                  }

                                  const approvedLeave = getApprovedLeaveOnDate(employee, dateObj);
                                  const forgotPunch = hasForgotPunchOnDate(employee, dateObj);

                                  let status = "—";
                                  let statusColor = "default";
                                  let late = false;
                                  let early = false;
                                  let isWFH = false;
                                  if (isFuture) {
                                    status = "";
                                  } else if (isHolidayDate) {
                                    status = holidayName || "Holiday";
                                    statusColor = "info";
                                  } else if (approvedLeave) {
                                    status = `Leave (${approvedLeave.leaveType || 'Approved'})`;
                                    statusColor = "info";
                                  } else if (forgotPunch) {
                                    status = "Forgot Check-in";
                                    statusColor = "warning";
                                  } else if (checkIn && checkOut) {
                                    isWFH = checkIn.officeName && !isPhysicalOfficePresent(checkIn.officeName);

                                    status = isWFH ? "Remote" : "Present";
                                    statusColor = isWFH ? "secondary" : "success";

                                    // Check for late arrival or early departure
                                    if (scheduled?.start) {
                                      const [schInH, schInM] = scheduled.start.split(":").map(Number);
                                      const schIn = new Date(dateObj);
                                      schIn.setHours(schInH, schInM, 0, 0);
                                      const actualIn = new Date(checkIn.timestamp);
                                      const schInWithGrace = new Date(schIn.getTime() + 10 * 60000);
                                      if (actualIn > schInWithGrace) late = true;
                                    }

                                    if (checkOut && scheduled?.end) {
                                      const [schOutH, schOutM] = scheduled.end.split(":").map(Number);
                                      const schOut = new Date(dateObj);
                                      schOut.setHours(schOutH, schOutM, 0, 0);
                                      const actualOut = new Date(checkOut.timestamp);
                                      if (actualOut < schOut) early = true;
                                    }
                                  }
                                  else if (checkIn && !checkOut) {
                                    status = "Incomplete";
                                    statusColor = "warning";
                                  }
                                  else if (isOfficeLeaveDay(dateObj, scheduled)) {
                                    status = dateObj.getDay() === 0 ? "Office Leave" : "Scheduled Leave";
                                    statusColor = "info";
                                  }
                                  else if (
                                    workDay &&
                                    !isOnApprovedLeave(employee, dateObj) &&
                                    !forgotPunch
                                  ) {
                                    status = "Absent";
                                    statusColor = "error";
                                  }

                                  if (isFuture) return null;



                                  return (
                                    <TableRow key={idx} hover>
                                      <TableCell>
                                        {dateObj.toLocaleDateString("en-US", {
                                          month: "short",
                                          day: "numeric",
                                        })}
                                      </TableCell>
                                      <TableCell align="center">{dayName}</TableCell>
                                      <TableCell align="center">
                                        <Stack direction="row" alignItems="center" spacing={1} justifyContent="center">
                                          {late && <LateIcon color="#ed6c02" size={18} />}

                                            {/* Show check-in time and tooltip if comment exists */}
                                            {checkIn?.comment ? (
                                              <>
                                                <Tooltip title={checkIn.comment} arrow>
                                                  <Typography sx={{ fontSize: "0.9rem" }}>{checkInTime}</Typography>
                                                </Tooltip>
                                                <Tooltip title={checkIn.comment} arrow>
                                                  <span style={{ display: 'inline-flex', marginLeft: 4 }}>
                                                    <CommentIcon size={16} color="#757575" />
                                                  </span>
                                                </Tooltip>
                                              </>
                                            ) : (
                                              <Typography sx={{ fontSize: "0.9rem" }}>{checkInTime}</Typography>
                                            )}
                                        </Stack>
                                      </TableCell>
                                      <TableCell align="center">
                                        <Stack direction="row" alignItems="center" spacing={1} justifyContent="center">
                                          {early && <EarlyIcon color="#ed6c02" size={18} />}

                                            {/* Show check-out time and tooltip if comment exists */}
                                            {checkOut?.comment ? (
                                              <>
                                                <Tooltip title={checkOut.comment} arrow>
                                                  <Typography sx={{ fontSize: "0.9rem" }}>{checkOutTime}</Typography>
                                                </Tooltip>
                                                <Tooltip title={checkOut.comment} arrow>
                                                  <span style={{ display: 'inline-flex', marginLeft: 4 }}>
                                                    <CommentIcon size={16} color="#757575" />
                                                  </span>
                                                </Tooltip>
                                              </>
                                            ) : (
                                              <Typography sx={{ fontSize: "0.9rem" }}>{checkOutTime}</Typography>
                                            )}
                                        </Stack>
                                      </TableCell>
                                      <TableCell align="center">
                                        {isHolidayDate
                                          ? (holidayName || 'Holiday')
                                          : approvedLeave
                                            ? `Leave (${approvedLeave.leaveType || 'Approved'})`
                                            : forgotPunch
                                              ? 'Forgot Check-in'
                                              : isOfficeLeaveDay(dateObj, scheduled)
                                                ? (dateObj.getDay() === 0 ? 'Office Leave' : 'Scheduled Leave')
                                                : `${scheduled?.start || '09:00'} - ${scheduled?.end || '17:00'}`}
                                      </TableCell>
                                      <TableCell align="center">{workHours}</TableCell>
                                      <TableCell align="center">
                                        <Chip
                                          label={status}
                                          color={statusColor}
                                          size="small"
                                          variant="outlined"
                                          sx={{
                                            minWidth: status === 'Forgot Check-in' ? '130px' : '100px',
                                            justifyContent: 'left',
                                          }}
                                          icon={
                                            status === "Remote" ? (
                                              <WFHIcon size={16} />
                                            ) : status === "Forgot Check-in" ? (
                                              <LeaveIcon size={16} />
                                            ) : status === "Present" ? (
                                              <PresentIcon size={16} />
                                            ) : status === "Absent" ? (
                                              <AbsentIcon size={16} />
                                            ) : (
                                              <LeaveIcon size={16} />
                                            )
                                          }
                                        />
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </Box>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                );
              })
            )}
          </Box>
        </Box>
      </LocalizationProvider>
    </ThemeProvider>
  );
};

export default Report;