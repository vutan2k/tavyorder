import React, { useContext, useMemo } from 'react';
import { AppContext } from '../../context/AppContext';
import { ORDER_STEPS, fmtVnd, fmtDate, startOfDay, depositTime, orderTotal, customerName, maskPhone } from './utils';

const OverviewTab = ({ onOpenOrder, onGoOrders }) => {
  const { orders = [] } = useContext(AppContext);

  const stats = useMemo(() => {
    const now = new Date();
    const todayStart = startOfDay(now);
    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - 6);

    let depositToday = 0;
    let depositWeek = 0;
    let weekDepositOrders = 0;
    let todayDepositOrders = 0;
    let newToday = 0;

    for (const o of orders) {
      const created = o.createdAt?.toDate ? o.createdAt.toDate() : new Date(o.createdAt || 0);
      if (created >= todayStart) newToday += 1;

      const dep = depositTime(o);
      if (!dep) continue;
      if (dep >= weekStart) {
        depositWeek += orderTotal(o);
        weekDepositOrders += 1;
      }
      if (dep >= todayStart) {
        depositToday += orderTotal(o);
        todayDepositOrders += 1;
      }
    }

    const pendingDeposit = orders.filter((o) => ['pending', 'pending_price_check'].includes(String(o.status)));
    const urgent = orders
      .filter((o) => ['pending', 'pending_price_check'].includes(String(o.status)))
      .map((o) => {
        const due = o.paymentDue ? new Date(o.paymentDue) : null;
        const minsLeft = due ? Math.round((due - now) / 60000) : null;
        return { o, minsLeft };
      })
      .sort((a, b) => {
        if (a.minsLeft == null) return 1;
        if (b.minsLeft == null) return -1;
        return a.minsLeft - b.minsLeft;
      })
      .slice(0, 4);

    const counts = {};
    for (const o of orders) counts[String(o.status)] = (counts[String(o.status)] || 0) + 1;

    return { depositToday, depositWeek, weekDepositOrders, todayDepositOrders, newToday, pendingDeposit, urgent, counts, total: orders.length };
  }, [orders]);

  const stepRows = ORDER_STEPS.map((s) => ({ ...s, count: stats.counts[s.key] || 0 }));
  const cancelledCount = stats.counts.cancelled || 0;
  const max = Math.max(1, stats.total);

  return (
    <>
      <div className="am-kpis">
        <div className="am-kpi accent">
          <div className="l">Cọc hôm nay</div>
          <div className="v">{fmtVnd(stats.depositToday)}</div>
          <div className="d">{stats.todayDepositOrders} đơn đã cọc hôm nay</div>
        </div>
        <div className="am-kpi">
          <div className="l">Cọc 7 ngày</div>
          <div className="v">{fmtVnd(stats.depositWeek)}</div>
          <div className="d">{stats.weekDepositOrders} đơn / 7 ngày</div>
        </div>
        <div className="am-kpi">
          <div className="l">Đơn mới hôm nay</div>
          <div className="v">{stats.newToday}</div>
          <div className="d">Tổng {stats.total} đơn</div>
        </div>
        <div className="am-kpi">
          <div className="l">Chờ cọc</div>
          <div className="v">{stats.pendingDeposit.length}</div>
          <div className="d">Cần xác nhận thanh toán</div>
        </div>
      </div>

      <div className="am-sec">Cần xử lý gấp</div>
      <div className="am-card">
        {stats.urgent.length === 0 && <div className="am-empty">Không có đơn cần xử lý.</div>}
        {stats.urgent.map(({ o, minsLeft }) => (
          <button key={o.id} type="button" className="am-row" onClick={() => onOpenOrder?.(o.id)}>
            <div className="am-col">
              <div className="am-t1">{customerName(o)}</div>
              <div className="am-t2">{o.id} · {maskPhone(o.customerPhone)}</div>
            </div>
            <div className="am-right">
              <div className="am-money">{fmtVnd(orderTotal(o))}</div>
              {minsLeft != null && minsLeft <= 60
                ? <span className="am-pill warn" style={{ marginTop: 4 }}><span className="dot" />{minsLeft <= 0 ? 'Quá hạn' : `${minsLeft} phút`}</span>
                : <div className="am-money sm">{fmtDate(o.createdAt)}</div>}
            </div>
          </button>
        ))}
      </div>

      <div className="am-sec">Đơn theo trạng thái</div>
      <div className="am-card" style={{ padding: 14 }}>
        {stepRows.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => onGoOrders?.(s.key)}
            style={{ width: '100%', border: 0, background: 'none', padding: '7px 0', fontFamily: 'inherit', cursor: 'pointer' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: 'var(--am-muted)', marginBottom: 5 }}>
              <span>{s.shortLabel}</span>
              <b style={{ color: 'var(--am-text)' }}>{s.count}</b>
            </div>
            <div style={{ height: 6, borderRadius: 99, background: '#EEF1F5', overflow: 'hidden' }}>
              <div style={{ width: `${(s.count / max) * 100}%`, height: '100%', background: s.count ? 'var(--am-accent)' : 'transparent', borderRadius: 99 }} />
            </div>
          </button>
        ))}
        {cancelledCount > 0 && (
          <div className="am-row" style={{ opacity: .7 }}>
            <div className="am-col"><div className="am-t1">Đã hủy</div></div>
            <div className="am-right"><div className="am-money">{cancelledCount}</div></div>
            <div style={{ width: '100%', height: 4, background: '#EEF0F4', borderRadius: 99, marginTop: 6 }} />
          </div>
        )}
      </div>
    </>
  );
};

export default OverviewTab;
