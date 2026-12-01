import React, { useContext, useEffect, useState } from 'react';
import { LayoutGrid, ClipboardList, Package, Settings } from 'lucide-react';
import { AppContext } from '../../context/AppContext';
import OverviewTab from './OverviewTab';
import OrdersTab from './OrdersTab';
import ProductsTab from './ProductsTab';
import SettingsTab from './SettingsTab';
import './admin-mobile.css';

const TABS = [
  { id: 'overview', label: 'Tổng quát', icon: LayoutGrid, sub: 'Hôm nay' },
  { id: 'orders', label: 'Đơn hàng', icon: ClipboardList, sub: 'Quản lý đơn' },
  { id: 'products', label: 'Sản phẩm', icon: Package, sub: 'Đang bán' },
  { id: 'settings', label: 'Cài đặt', icon: Settings, sub: 'Vận hành & thanh toán' }
];

const AdminMobileShell = () => {
  const { orders = [], products = [] } = useContext(AppContext);
  const [tab, setTab] = useState('overview');
  const [orderFilter, setOrderFilter] = useState('all');
  const [openOrderId, setOpenOrderId] = useState(null);



  useEffect(() => { window.scrollTo(0, 0); }, [tab]);

  const today = new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  const current = TABS.find((t) => t.id === tab) || TABS[0];
  const sub = tab === 'overview' ? `Hôm nay, ${today}`
    : tab === 'orders' ? `${orders.length} đơn`
    : tab === 'products' ? `${products.length} sản phẩm`
    : current.sub;

  return (
    <div className="am-shell">
      <header className="am-head">
        <div>
          <h1 className="am-title">{current.label}</h1>
          <div className="am-sub">{sub}</div>
        </div>
        <div className="am-avatar">T</div>
      </header>

      <main className="am-main">
        {tab === 'overview' && (
          <OverviewTab
            onOpenOrder={(id) => { setOrderFilter('all'); setOpenOrderId(id); setTab('orders'); }}
            onGoOrders={(f) => { setOrderFilter(f || 'all'); setOpenOrderId(null); setTab('orders'); }}
          />
        )}
        {tab === 'orders' && (
          <OrdersTab initialFilter={orderFilter} openOrderId={openOrderId} onConsumeOpen={() => setOpenOrderId(null)} />
        )}
        {tab === 'products' && <ProductsTab />}
        {tab === 'settings' && <SettingsTab />}
      </main>

      <nav className="am-nav">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} type="button" className={`am-tab ${tab === t.id ? 'on' : ''}`} onClick={() => { setTab(t.id); if (t.id === 'orders') setOpenOrderId(null); }}>
              <Icon size={22} strokeWidth={1.8} />
              {t.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default AdminMobileShell;
