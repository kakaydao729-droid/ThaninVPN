import { useCallback, useEffect, useMemo, useState } from 'react';

const API = 'http://127.0.0.1:3002';

let nativeRequestCounter = 0;

function apiFetch(url, options = {}) {
  const native = window.ThaninNative;

  if (!native || typeof native.request !== "function") {
    return fetch(url, options);
  }

  let parsed;
  try {
    parsed = new URL(url, window.location.href);
  } catch {
    return fetch(url, options);
  }

  if (parsed.origin !== API) {
    return fetch(url, options);
  }

  const method = String(options.method || "GET").toUpperCase();
  const body = typeof options.body === "string" ? options.body : "";

  return new Promise((resolve, reject) => {
    const requestId = `tvpn_${++nativeRequestCounter}`;
    const pending = window.__thaninNativePending ||
      (window.__thaninNativePending = {});

    pending[requestId] = { resolve, reject };

    if (!window.__thaninNativeResolve) {
      window.__thaninNativeResolve = (id, envelopeText) => {
        const item = window.__thaninNativePending?.[id];
        if (!item) return;

        delete window.__thaninNativePending[id];

        try {
          const envelope = JSON.parse(envelopeText);
          item.resolve(new Response(String(envelope.body || ""), {
            status: Number(envelope.status) || 502,
            headers: {
              "Content-Type": "application/json; charset=utf-8"
            }
          }));
        } catch (error) {
          item.reject(error);
        }
      };
    }

    try {
      native.request(method, parsed.pathname, body, requestId);
    } catch (error) {
      delete pending[requestId];
      reject(error);
    }
  });
}


export default function VpnGateExplorer({ onImported }) {
  const [servers, setServers] = useState([]);
  const [country, setCountry] = useState('');
  const [sort, setSort] = useState('ping');
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');

  const loadServers = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);

    try {
      const response = await apiFetch(`${API}/api/vpngate/servers`, {
        cache: 'no-store'
      });
      setError('');
      setMessage('');
      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      setServers(Array.isArray(data.servers) ? data.servers : []);
      setUpdatedAt(new Date().toLocaleTimeString());
      setMessage(`พบเซิร์ฟเวอร์ OpenVPN ${data.count} รายการ`);
    } catch (err) {
      setError(`โหลด VPN Gate ไม่สำเร็จ: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadServers(false);
    }, 0);

    return () => clearTimeout(timer);
  }, [loadServers]);

  const countries = useMemo(() => {
    return [...new Set(servers.map(item => item.country).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
  }, [servers]);

  const visibleServers = useMemo(() => {
    const result = servers.filter(server =>
      !country || server.country === country
    );

    result.sort((a, b) => {
      if (sort === 'speed') {
        return (b.speedMbps || 0) - (a.speedMbps || 0);
      }
      if (sort === 'sessions') {
        return (b.sessions || 0) - (a.sessions || 0);
      }
      return (a.pingMs ?? Infinity) - (b.pingMs ?? Infinity);
    });

    return result;
  }, [servers, country, sort]);

  const importServer = async (server) => {
    setImporting(server.hostName);
    setError('');
    setMessage('');

    try {
      const response = await apiFetch(`${API}/api/vpngate/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostName: server.hostName,
          name: `${server.country} - ${server.hostName}`
        })
      });

      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      setMessage(`นำเข้า ${data.profile.name} สำเร็จ · ยังไม่เชื่อมต่อ VPN`);
      onImported?.(data.profile);
    } catch (err) {
      setError(`Import ไม่สำเร็จ: ${err.message}`);
    } finally {
      setImporting('');
    }
  };

  const panel = {
    background: 'rgba(10, 20, 35, 0.92)',
    border: '1px solid rgba(56, 189, 248, 0.25)',
    borderRadius: 12,
    padding: 16,
    color: '#e2e8f0',
    minWidth: 0
  };

  const button = {
    border: '1px solid #38bdf8',
    borderRadius: 7,
    padding: '8px 11px',
    color: '#7dd3fc',
    background: 'rgba(14, 165, 233, 0.10)',
    fontWeight: 700,
    cursor: 'pointer'
  };

  return (
    <section style={{ ...panel, marginBottom: 18 }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
        marginBottom: 14
      }}>
        <div>
          <div style={{ fontSize: '1.1rem', fontWeight: 800 }}>
            🌐 VPN GATE EXPLORER
          </div>
          <div style={{ fontSize: '0.75rem', opacity: 0.7 }}>
            Public OpenVPN relay directory
          </div>
        </div>

        <button
          type="button"
          style={button}
          disabled={loading}
          onClick={loadServers}
        >
          {loading ? 'กำลังโหลด...' : '↻ รีเฟรช'}
        </button>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
        gap: 9,
        marginBottom: 12
      }}>
        <label style={{ fontSize: '0.8rem' }}>
          ประเทศ
          <select
            value={country}
            onChange={event => setCountry(event.target.value)}
            style={{
              display: 'block',
              width: '100%',
              marginTop: 5,
              padding: 9,
              borderRadius: 7,
              background: '#111827',
              color: '#e2e8f0',
              border: '1px solid #475569'
            }}
          >
            <option value="">ทุกประเทศ</option>
            {countries.map(item => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: '0.8rem' }}>
          เรียงลำดับ
          <select
            value={sort}
            onChange={event => setSort(event.target.value)}
            style={{
              display: 'block',
              width: '100%',
              marginTop: 5,
              padding: 9,
              borderRadius: 7,
              background: '#111827',
              color: '#e2e8f0',
              border: '1px solid #475569'
            }}
          >
            <option value="ping">Ping ต่ำสุด</option>
            <option value="speed">Speed สูงสุด</option>
            <option value="sessions">Sessions มากสุด</option>
          </select>
        </label>
      </div>

      {error && (
        <div role="alert" style={{ color: '#fb7185', margin: '10px 0' }}>
          {error}
        </div>
      )}

      {message && (
        <div role="status" style={{ color: '#4ade80', margin: '10px 0' }}>
          {message}
        </div>
      )}

      <div style={{
        fontSize: '0.72rem',
        opacity: 0.65,
        marginBottom: 10
      }}>
        {servers.length} servers · Last refresh: {updatedAt || '—'}
      </div>

      <div style={{ display: 'grid', gap: 9 }}>
        {visibleServers.slice(0, 100).map(server => (
          <div
            key={server.hostName}
            style={{
              border: '1px solid #334155',
              borderRadius: 9,
              padding: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
              background: 'rgba(15, 23, 42, 0.65)'
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 180px' }}>
              <strong>{server.country}</strong>
              <div style={{ fontSize: '0.78rem', opacity: 0.8 }}>
                {server.hostName}
              </div>
              <div style={{ fontSize: '0.78rem', color: '#7dd3fc' }}>
                {server.ip}
              </div>
              <div style={{
                fontSize: '0.72rem',
                opacity: 0.7,
                marginTop: 4
              }}>
                Ping: {server.pingMs ?? 'N/A'} ms
                {' · '}
                Speed: {server.speedMbps ?? 'N/A'} Mbps
                {' · '}
                Sessions: {server.sessions ?? 'N/A'}
              </div>
            </div>

            <button
              type="button"
              style={button}
              disabled={Boolean(importing)}
              onClick={() => importServer(server)}
            >
              {importing === server.hostName ? 'กำลังนำเข้า...' : 'IMPORT'}
            </button>
          </div>
        ))}
      </div>

      {visibleServers.length === 0 && !loading && (
        <div style={{ padding: 20, textAlign: 'center', opacity: 0.7 }}>
          ไม่พบเซิร์ฟเวอร์ที่ตรงกับเงื่อนไข
        </div>
      )}

      {visibleServers.length > 100 && (
        <div style={{ fontSize: '0.75rem', opacity: 0.7, marginTop: 10 }}>
          แสดง 100 รายการแรกจากผลการค้นหา
        </div>
      )}

      <p style={{
        fontSize: '0.72rem',
        opacity: 0.65,
        marginTop: 14,
        lineHeight: 1.6
      }}>
        VPN Gate เป็นเครือข่ายสาธารณะของผู้ดูแลอิสระ
        ค่า Ping และ Speed เป็นข้อมูล ณ เวลาที่ดึงรายการ
        ไม่รับประกันว่าเซิร์ฟเวอร์ยังเชื่อมต่อได้
        การ Import ยังไม่ทำให้เกิด VPN tunnel
      </p>
    </section>
  );
}
