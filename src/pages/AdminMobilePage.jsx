import React, { useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppContext } from '../context/AppContext';
import { verifyAdminSession, AUTH_GUARD_CONFIG } from '../utils/adminAuthGuard';
import AdminMobileShell from './admin-mobile/AdminMobileShell';

const AdminMobilePage = () => {
  const { isAdminAuthenticated, logoutAdmin } = useContext(AppContext);
  const navigate = useNavigate();

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem(AUTH_GUARD_CONFIG.SESSION_STORAGE_KEY) : null;
    const valid = isAdminAuthenticated && verifyAdminSession(token);
    if (!valid) {
      if (isAdminAuthenticated) logoutAdmin();
      navigate('/admin/login', { replace: true });
    }
  }, [isAdminAuthenticated, navigate, logoutAdmin]);

  return <AdminMobileShell />;
};

export default AdminMobilePage;
