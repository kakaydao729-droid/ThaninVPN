import { useState, useEffect, useCallback } from 'react';
import ProfileManager from './ProfileManager.jsx';
import VpnGateExplorer from './VpnGateExplorer.jsx';
import { 
  Server, ShieldCheck, ShieldAlert, Cpu, HardDrive, 
  Palette, BarChart3, Wifi, Terminal, Power, Globe, Lock,
  MapPin, Radio
} from 'lucide-react';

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


export default function App() {
  const [theme, setTheme] = useState('cyber');
  const [protocol, setProtocol] = useState('WireGuard');
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [uptime, setUptime] = useState(0);
  const [virtualIp, setVirtualIp] = useState('Disconnected');
  const [activeNodeId, setActiveNodeId] = useState('');

  const protocolsList = [
    { id: 'WireGuard', name: 'WireGuard', speed: 'Ultra Fast', security: 'ChaCha20' },
    { id: 'OpenVPN', name: 'OpenVPN (UDP)', speed: 'High Speed', security: 'AES-256' },
    { id: 'Shadowsocks', name: 'Shadowsocks', speed: 'Stealth Mode', security: 'AEAD' },
    { id: 'IKEv2', name: 'IKEv2/IPsec', speed: 'Mobile Fast', security: 'AES-256' }
  ];

  const [nodesList, setNodesList] = useState([]);
  const [nodesLoading, setNodesLoading] = useState(false);
  const [nodesError, setNodesError] = useState('');
  const [nodesUpdatedAt, setNodesUpdatedAt] = useState('');

  const activeNode = nodesList.find(n => n.id === activeNodeId)
    || nodesList[0]
    || {
      id: '',
      country: '—',
      city: '—',
      code: '—',
      ip: '—'
    };

  const loadVpnGateNodes = useCallback(async () => {
    setNodesLoading(true);
    setNodesError('');

    try {
      const response = await apiFetch(
        `${API}/api/vpngate/servers`,
        { cache: 'no-store' }
      );

      const data = await response.json().catch(() => ({}));

      if (
        !response.ok ||
        data.success !== true ||
        !Array.isArray(data.servers)
      ) {
        throw new Error(
          data.message || `VPN Gate API HTTP ${response.status}`
        );
      }

      const normalized = data.servers
        .filter(server => server && server.hostName)
        .map(server => ({
          id: String(server.hostName),
          code: String(server.hostName),
          country: server.country || 'Unknown',
          countryCode: server.countryCode || '',
          city: server.countryCode || 'VPN Gate',
          ip: server.ip || '—',
          ping: Number.isFinite(Number(server.pingMs))
            ? Number(server.pingMs) : null,
          speed: Number.isFinite(Number(server.speedMbps))
            ? Number(server.speedMbps) : null,
          sessions: Number.isFinite(Number(server.sessions))
            ? Number(server.sessions) : null,
          hasOpenVpnConfig: server.hasOpenVpnConfig === true
        }));

      setNodesList(normalized);

      setActiveNodeId(current =>
        normalized.some(node => node.id === current)
          ? current
          : (normalized[0]?.id || '')
      );

      setNodesUpdatedAt(new Date().toLocaleTimeString());

      if (normalized.length === 0) {
        setNodesError('ไม่พบเซิร์ฟเวอร์จาก VPN Gate');
      }

    } catch (error) {
      setNodesError(
        error?.message || 'ไม่สามารถโหลดรายการ VPN Gate ได้'
      );
    } finally {
      setNodesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVpnGateNodes();
  }, [loadVpnGateNodes]);

  const [trafficData, setTrafficData] = useState(
    Array.from({ length: 10 }, () => ({ in: 0, out: 0 }))
  );

  const [metrics, setMetrics] = useState({
    cpu: 0,
    ram: 0,
    bandwidthIn: 0,
    bandwidthOut: 0,
    latency: 0,
    nodes: 0
  });
  const [metricsAvailable, setMetricsAvailable] = useState(false);

  const [logs, setLogs] = useState([
    "[SYSTEM] Thanin Cyber Virtual Server initialized",
    "[SECURITY] VPN provider not configured",
    "[VPN] Connection Status: DISCONNECTED"
  ]);

  const formatUptime = (totalSeconds) => {
    const hrs = Math.floor(totalSeconds / 3600).toString().padStart(2, '0');
    const mins = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
    const secs = (totalSeconds % 60).toString().padStart(2, '0');
    return `${hrs}:${mins}:${secs}`;
  };

  const handleSelectProtocol = (pName) => {
    if (pName === protocol) return;
    setProtocol(pName);
    const timestamp = new Date().toLocaleTimeString();
    setLogs(prev => [
      `${timestamp} [PROTOCOL] Locally selected ${pName}; no live tunnel configured`,
      ...prev.slice(0, 3)
    ]);
  };

  const handleSelectNode = (node) => {
    if (node.id === activeNodeId) return;
    setActiveNodeId(node.id);
    const timestamp = new Date().toLocaleTimeString();
    setLogs(prev => [
      `${timestamp} [NODE] Selected VPN Gate directory entry ${node.code}; tunnel not started`,
      ...prev.slice(0, 3)
    ]);
  };

  const handleToggleVpn = async () => {
    if (isConnecting) return;

    const timestamp = new Date().toLocaleTimeString();
    setIsConnecting(true);

    try {
      const endpoint = isConnected
        ? "/api/vpn/disconnect"
        : "/api/vpn/connect";

      const actionResponse = await apiFetch(
        `http://127.0.0.1:3002${endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ protocol, nodeId: activeNodeId })
        }
      );

      const actionResult = await actionResponse.json().catch(() => ({}));

      const statusResponse = await apiFetch(
        "http://127.0.0.1:3002/api/vpn/status",
        { cache: "no-store" }
      );

      if (!statusResponse.ok) {
        throw new Error(`VPN status HTTP ${statusResponse.status}`);
      }

      const status = await statusResponse.json();
      const connected =
        status.connected === true && status.tunnelActive === true;

      setIsConnected(connected);
      setVirtualIp(
        connected && status.virtualIp ? status.virtualIp : "Disconnected"
      );

      if (!connected) {
        setUptime(0);
        setLogs(prev => [
          `${timestamp} [VPN] ${actionResult.error || "VPN_NOT_CONFIGURED"}; tunnel inactive`,
          ...prev.slice(0, 3)
        ]);
      } else {
        setLogs(prev => [
          `${timestamp} [VPN] Backend verified active tunnel`,
          ...prev.slice(0, 3)
        ]);
      }
    } catch (error) {
      setIsConnected(false);
      setVirtualIp("Disconnected");
      setUptime(0);
      setLogs(prev => [
        `${timestamp} [VPN] Backend unavailable: ${error.message}`,
        ...prev.slice(0, 3)
      ]);
    } finally {
      setIsConnecting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      try {
        const response = await apiFetch(
          "http://127.0.0.1:3002/api/metrics",
          { cache: "no-store" }
        );

        if (!response.ok) {
          throw new Error(`Metrics HTTP ${response.status}`);
        }

        const data = await response.json();
        if (cancelled) return;

        const cpu = Number(data.cpuLoadPercent);
        const used = Number(data.ramUsedBytes);
        const total = Number(data.ramTotalBytes);
        const ram = total > 0 ? (used / total) * 100 : NaN;

        if (
          Number.isFinite(cpu) &&
          Number.isFinite(ram) &&
          cpu >= 0 &&
          ram >= 0
        ) {
          setMetrics(prev => ({
            ...prev,
            cpu: Math.min(100, cpu),
            ram: Math.min(100, ram)
          }));
          setMetricsAvailable(true);
        } else {
          setMetricsAvailable(false);
        }
      } catch {
        if (!cancelled) setMetricsAvailable(false);
      }

      try {
        const response = await apiFetch(
          "http://127.0.0.1:3002/api/vpn/status",
          { cache: "no-store" }
        );

        if (!response.ok) {
          throw new Error(`VPN status HTTP ${response.status}`);
        }

        const status = await response.json();
        if (cancelled) return;

        const connected =
          status.connected === true && status.tunnelActive === true;

        setIsConnected(connected);
        setVirtualIp(
          connected && status.virtualIp ? status.virtualIp : "Disconnected"
        );

        if (!connected) {
          setUptime(0);
          setMetrics(prev => ({
            ...prev,
            bandwidthIn: 0,
            bandwidthOut: 0,
            latency: 0,
            nodes: 0
          }));
          setTrafficData(prev => prev.map(() => ({ in: 0, out: 0 })));
        } else if (Number.isFinite(Number(status.uptimeSeconds))) {
          setUptime(Number(status.uptimeSeconds));
        }
      } catch {
        if (!cancelled) {
          setIsConnected(false);
          setVirtualIp("Disconnected");
          setUptime(0);
          setMetrics(prev => ({
            ...prev,
            bandwidthIn: 0,
            bandwidthOut: 0,
            latency: 0,
            nodes: 0
          }));
          setTrafficData(prev => prev.map(() => ({ in: 0, out: 0 })));
        }
      }
    };

    setIsConnected(false);
    setIsConnecting(false);
    setVirtualIp("Disconnected");
    setUptime(0);

    refresh();
    const interval = setInterval(refresh, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const themes = {
    cyber: {
      name: 'Cyber Neon',
      bg: '#0a0d14',
      cardBg: 'rgba(15, 23, 42, 0.75)',
      border: 'rgba(56, 189, 248, 0.3)',
      primary: '#38bdf8',
      secondary: '#f43f5e',
      text: '#f8fafc',
      glow: '0 0 20px rgba(56, 189, 248, 0.25)',
      barIn: '#38bdf8',
      barOut: '#f43f5e'
    },
    matrix: {
      name: 'Matrix Emerald',
      bg: '#05130b',
      cardBg: 'rgba(6, 30, 16, 0.8)',
      border: 'rgba(34, 197, 94, 0.35)',
      primary: '#22c55e',
      secondary: '#86efac',
      text: '#f0fdf4',
      glow: '0 0 20px rgba(34, 197, 94, 0.25)',
      barIn: '#22c55e',
      barOut: '#15803d'
    },
    solar: {
      name: 'Solar Flare',
      bg: '#180a03',
      cardBg: 'rgba(36, 16, 7, 0.8)',
      border: 'rgba(249, 115, 22, 0.35)',
      primary: '#f97316',
      secondary: '#facc15',
      text: '#fff7ed',
      glow: '0 0 20px rgba(249, 115, 22, 0.25)',
      barIn: '#f97316',
      barOut: '#eab308'
    }
  };

  const currentTheme = themes[theme];

  return (
    <div style={{
      backgroundColor: currentTheme.bg,
      color: currentTheme.text,
      minHeight: '100vh',
      fontFamily: 'monospace, system-ui',
      padding: '20px',
      boxSizing: 'border-box',
      transition: 'all 0.4s ease'
    }}>
      <header style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '15px',
        marginBottom: '20px',
        paddingBottom: '15px',
        borderBottom: `1px solid ${currentTheme.border}`
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            padding: '10px',
            borderRadius: '12px',
            backgroundColor: 'rgba(255,255,255,0.05)',
            border: `1px solid ${currentTheme.primary}`,
            boxShadow: currentTheme.glow
          }}>
            <Server color={currentTheme.primary} size={28} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.3rem', fontWeight: '800', letterSpacing: '1px' }}>
              THANIN VIRTUAL SERVER
            </h1>
            <div style={{ fontSize: '0.75rem', opacity: 0.7, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{
                width: '8px', height: '8px', borderRadius: '50%',
                backgroundColor: isConnected ? currentTheme.primary : '#f43f5e',
                display: 'inline-block'
              }}></span>
              {isConnected ? `NODE: ${activeNode.code} (${protocol})` : 'VPN DISCONNECTED'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Palette size={18} color={currentTheme.primary} />
          <span style={{ fontSize: '0.8rem', fontWeight: 'bold' }}>THEME:</span>
          {Object.keys(themes).map(key => (
            <button
              key={key}
              onClick={() => setTheme(key)}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: `1px solid ${theme === key ? currentTheme.primary : 'rgba(255,255,255,0.1)'}`,
                backgroundColor: theme === key ? currentTheme.primary : 'rgba(255,255,255,0.05)',
                color: theme === key ? '#000' : currentTheme.text,
                fontWeight: 'bold',
                fontSize: '0.75rem',
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
            >
              {themes[key].name}
            </button>
          ))}
        </div>
      </header>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: '20px'
      }}>
        {/* VPN Control Card */}
        <div style={{
          ...cardStyle(currentTheme),
          gridColumn: '1 / -1',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '20px',
          background: isConnected 
            ? `linear-gradient(135deg, ${currentTheme.cardBg}, rgba(15, 23, 42, 0.95))` 
            : 'rgba(23, 15, 15, 0.85)',
          borderColor: isConnected ? currentTheme.border : '#f43f5e'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            <button
              onClick={handleToggleVpn}
              disabled={isConnecting}
              style={{
                width: '70px',
                height: '70px',
                borderRadius: '50%',
                border: `3px solid ${isConnected ? currentTheme.primary : '#f43f5e'}`,
                backgroundColor: isConnected ? 'rgba(56, 189, 248, 0.15)' : 'rgba(244, 63, 94, 0.15)',
                color: isConnected ? currentTheme.primary : '#f43f5e',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                cursor: isConnecting ? 'wait' : 'pointer',
                boxShadow: isConnected ? currentTheme.glow : '0 0 20px rgba(244, 63, 94, 0.3)',
                transition: 'all 0.3s ease'
              }}
            >
              <Power size={32} />
            </button>

            <div>
              <div style={{ fontSize: '1.2rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {isConnecting ? (
                  <span style={{ color: '#facc15' }}>CONNECTING VIA {protocol.toUpperCase()}...</span>
                ) : isConnected ? (
                  <>
                    <ShieldCheck color={currentTheme.primary} size={22} />
                    <span style={{ color: currentTheme.primary }}>CONNECTED ({activeNode.city}, {activeNode.country})</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert color="#f43f5e" size={22} />
                    <span style={{ color: '#f43f5e' }}>UNPROTECTED / DISCONNECTED</span>
                  </>
                )}
              </div>
              <div style={{ fontSize: '0.8rem', opacity: 0.7, marginTop: '4px', display: 'flex', gap: '15px', flexWrap: 'wrap' }}>
                <span><Globe size={13} style={{ verticalAlign: 'middle' }} /> IP: <strong>{virtualIp}</strong></span>
                <span><MapPin size={13} style={{ verticalAlign: 'middle' }} /> NODE: <strong>{activeNode.code}</strong></span>
                <span><Lock size={13} style={{ verticalAlign: 'middle' }} /> PROTOCOL: <strong>{protocol}</strong></span>
                {isConnected && <span>UPTIME: <strong>{formatUptime(uptime)}</strong></span>}
              </div>
            </div>
          </div>

          <button
            onClick={handleToggleVpn}
            disabled={isConnecting}
            style={{
              padding: '12px 24px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: isConnecting ? '#eab308' : isConnected ? '#f43f5e' : currentTheme.primary,
              color: isConnected ? '#fff' : '#000',
              fontWeight: '800',
              fontSize: '0.9rem',
              cursor: isConnecting ? 'wait' : 'pointer',
              letterSpacing: '1px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
              transition: 'all 0.2s ease'
            }}
          >
            {isConnecting ? 'CONNECTING...' : isConnected ? 'DISCONNECT VPN' : 'CONNECT VPN'}
          </button>
        </div>

        {/* Protocol Selector Section */}
        <div style={{
          ...cardStyle(currentTheme),
          gridColumn: '1 / -1',
          padding: '20px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
              <Radio color={currentTheme.primary} size={20} />
              <span>PROTOCOL SELECTION</span>
            </div>
            <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>Active: {protocol}</span>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '12px'
          }}>
            {protocolsList.map(item => {
              const isSelected = item.id === protocol;
              return (
                <div
                  key={item.id}
                  onClick={() => handleSelectProtocol(item.id)}
                  style={{
                    padding: '14px',
                    borderRadius: '10px',
                    border: `1px solid ${isSelected ? currentTheme.primary : 'rgba(255,255,255,0.1)'}`,
                    backgroundColor: isSelected ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.2)',
                    cursor: 'pointer',
                    boxShadow: isSelected ? currentTheme.glow : 'none',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <span style={{ fontWeight: 'bold', fontSize: '0.95rem' }}>{item.name}</span>
                    {isSelected && (
                      <span style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        backgroundColor: currentTheme.primary
                      }}></span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.7, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Speed: {item.speed}</span>
                    <span>{item.security}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* VPN Gate Explorer */}
        <VpnGateExplorer
          onImported={(profile) => {
            setProtocol("OpenVPN");
            setLogs(prev => [
              `${new Date().toLocaleTimeString()} [PROFILE] Imported ${profile.name}; tunnel not started`,
              ...prev.slice(0, 3)
            ]);
          }}
        />

        {/* VPN Profile Manager */}
        <ProfileManager
          theme={currentTheme}
          onSelect={(profile) => {
            setProtocol(profile.protocol);
            setLogs(prev => [
              `${new Date().toLocaleTimeString()} [PROFILE] Selected ${profile.name}; tunnel not started`,
              ...prev.slice(0, 3)
            ]);
          }}
        />

        {/* Metrics */}
        <div style={cardStyle(currentTheme)}>
          <div style={cardHeaderStyle}>
            <Cpu color={currentTheme.primary} size={18} />
            <span>CPU LOAD</span>
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 'bold', margin: '8px 0' }}>
            {metricsAvailable ? `${metrics.cpu.toFixed(1)}%` : 'N/A'}
          </div>
          <div style={barBackgroundStyle}>
            <div style={{
              height: '100%',
              width: `${metrics.cpu}%`,
              backgroundColor: currentTheme.primary,
              borderRadius: '4px',
              transition: 'width 0.5s ease'
            }}></div>
          </div>
        </div>

        <div style={cardStyle(currentTheme)}>
          <div style={cardHeaderStyle}>
            <HardDrive color={currentTheme.primary} size={18} />
            <span>RAM ALLOCATION</span>
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 'bold', margin: '8px 0' }}>
            {metricsAvailable ? `${metrics.ram.toFixed(1)}%` : 'N/A'}
          </div>
          <div style={barBackgroundStyle}>
            <div style={{
              height: '100%',
              width: `${metrics.ram}%`,
              backgroundColor: currentTheme.secondary,
              borderRadius: '4px',
              transition: 'width 0.5s ease'
            }}></div>
          </div>
        </div>

        <div style={cardStyle(currentTheme)}>
          <div style={cardHeaderStyle}>
            <Wifi color={currentTheme.primary} size={18} />
            <span>NETWORK STATUS</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px' }}>
            <div>
              <div style={{ fontSize: '0.7rem', opacity: 0.7 }}>LATENCY</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 'bold' }}>
                {isConnected ? `${metrics.latency} ms` : 'N/A'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.7rem', opacity: 0.7 }}>ACTIVE NODES</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 'bold' }}>
                {isConnected ? metrics.nodes : '0'}
              </div>
            </div>
          </div>
        </div>

        {/* Proxy Nodes Table */}
        <div style={{
          ...cardStyle(currentTheme),
          gridColumn: '1 / -1',
          padding: '20px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
              <Globe color={currentTheme.primary} size={20} />
              <span>PROXY NODES LIST</span>
            </div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              flexWrap: 'wrap'
            }}>
              <span style={{
                fontSize: '0.72rem',
                opacity: 0.7,
                color: nodesError ? '#fb7185' : currentTheme.text
              }}>
                {nodesError || `${nodesList.length} VPN Gate servers`}
                {nodesUpdatedAt ? ` · ${nodesUpdatedAt}` : ''}
              </span>
              <button
                type="button"
                onClick={loadVpnGateNodes}
                disabled={nodesLoading}
                style={{
                  padding: '7px 12px',
                  borderRadius: '6px',
                  border: `1px solid ${currentTheme.primary}`,
                  background: 'transparent',
                  color: currentTheme.primary,
                  fontWeight: 'bold',
                  cursor: nodesLoading ? 'wait' : 'pointer',
                  opacity: nodesLoading ? 0.6 : 1
                }}
              >
                {nodesLoading ? 'REFRESHING...' : '↻ REFRESH'}
              </button>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
              <thead>
                <tr style={{
                  borderBottom: `1px solid ${currentTheme.border}`,
                  textAlign: 'left',
                  opacity: 0.7
                }}>
                  <th style={{ padding: '10px' }}>LOCATION</th>
                  <th style={{ padding: '10px' }}>HOSTNAME</th>
                  <th style={{ padding: '10px' }}>IP ADDRESS</th>
                  <th style={{ padding: '10px' }}>PING</th>
                  <th style={{ padding: '10px' }}>SPEED</th>
                  <th style={{ padding: '10px' }}>SESSIONS</th>
                  <th style={{ padding: '10px' }}>CONFIG</th>
                  <th style={{ padding: '10px', textAlign: 'center' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {nodesList.map(node => {
                  const isSelected = node.id === activeNodeId;

                  return (
                    <tr
                      key={node.id}
                      onClick={() => handleSelectNode(node)}
                      style={{
                        borderBottom: '1px solid rgba(255,255,255,0.05)',
                        backgroundColor: isSelected
                          ? 'rgba(255,255,255,0.06)'
                          : 'transparent',
                        cursor: 'pointer'
                      }}
                    >
                      <td style={{ padding: '12px 10px', fontWeight: 'bold' }}>
                        🌐 {node.country}
                        {node.countryCode ? ` (${node.countryCode})` : ''}
                      </td>

                      <td style={{ padding: '12px 10px' }}>
                        {node.code}
                      </td>

                      <td style={{
                        padding: '12px 10px',
                        color: '#7dd3fc'
                      }}>
                        {node.ip}
                      </td>

                      <td style={{
                        padding: '12px 10px',
                        color: node.ping === null
                          ? currentTheme.text
                          : node.ping < 50
                            ? currentTheme.primary
                            : node.ping < 150 ? '#facc15' : '#f43f5e'
                      }}>
                        {node.ping === null ? 'N/A' : `${node.ping} ms`}
                      </td>

                      <td style={{ padding: '12px 10px' }}>
                        {node.speed === null ? 'N/A' : `${node.speed} Mbps`}
                      </td>

                      <td style={{ padding: '12px 10px' }}>
                        {node.sessions ?? 'N/A'}
                      </td>

                      <td style={{ padding: '12px 10px' }}>
                        <span style={{
                          color: node.hasOpenVpnConfig ? '#22c55e' : '#facc15',
                          fontSize: '0.7rem'
                        }}>
                          {node.hasOpenVpnConfig
                            ? 'CONFIG AVAILABLE'
                            : 'NO CONFIG'}
                        </span>
                      </td>

                      <td style={{ padding: '12px 10px', textAlign: 'center' }}>
                        <button
                          type="button"
                          onClick={event => {
                            event.stopPropagation();
                            handleSelectNode(node);
                          }}
                          style={{
                            padding: '4px 12px',
                            borderRadius: '6px',
                            border: `1px solid ${
                              isSelected
                                ? currentTheme.primary
                                : 'rgba(255,255,255,0.2)'
                            }`,
                            backgroundColor: isSelected
                              ? currentTheme.primary
                              : 'transparent',
                            color: isSelected ? '#000' : currentTheme.text,
                            fontWeight: 'bold',
                            fontSize: '0.75rem',
                            cursor: 'pointer'
                          }}
                        >
                          {isSelected ? 'SELECTED' : 'SELECT'}
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {nodesList.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      style={{
                        padding: '20px',
                        textAlign: 'center',
                        opacity: 0.7
                      }}
                    >
                      {nodesLoading
                        ? 'Loading VPN Gate servers...'
                        : nodesError || 'No server data'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Real-time Traffic Graph */}
        <div style={{
          ...cardStyle(currentTheme),
          gridColumn: '1 / -1',
          padding: '20px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '15px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
              <BarChart3 color={currentTheme.primary} size={20} />
              <span>REAL-TIME TRAFFIC GRAPH (Mbps)</span>
            </div>
            <div style={{ display: 'flex', gap: '20px', fontSize: '0.8rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', backgroundColor: currentTheme.barIn, borderRadius: '2px' }}></span>
                Inbound: <strong>{isConnected ? `${metrics.bandwidthIn} Mbps` : 'N/A'}</strong>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '10px', height: '10px', backgroundColor: currentTheme.barOut, borderRadius: '2px' }}></span>
                Outbound: <strong>{isConnected ? `${metrics.bandwidthOut} Mbps` : 'N/A'}</strong>
              </span>
            </div>
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            height: '150px',
            gap: '8px',
            paddingTop: '15px',
            borderBottom: `1px dashed ${currentTheme.border}`
          }}>
            {trafficData.map((d, idx) => (
              <div key={idx} style={{
                flex: 1,
                display: 'flex',
                gap: '3px',
                alignItems: 'flex-end',
                height: '100%'
              }}>
                <div style={{
                  flex: 1,
                  height: `${d.in}%`,
                  backgroundColor: currentTheme.barIn,
                  borderRadius: '3px 3px 0 0',
                  boxShadow: currentTheme.glow,
                  transition: 'height 0.4s ease'
                }}></div>

                <div style={{
                  flex: 1,
                  height: `${d.out}%`,
                  backgroundColor: currentTheme.barOut,
                  borderRadius: '3px 3px 0 0',
                  opacity: 0.8,
                  transition: 'height 0.4s ease'
                }}></div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', opacity: 0.5, marginTop: '6px' }}>
            <span>-20s</span>
            <span>-15s</span>
            <span>-10s</span>
            <span>-5s</span>
            <span>LIVE NOW</span>
          </div>
        </div>

        {/* Console Logs */}
        <div style={{
          ...cardStyle(currentTheme),
          gridColumn: '1 / -1'
        }}>
          <div style={{ ...cardHeaderStyle, marginBottom: '10px' }}>
            <Terminal color={currentTheme.primary} size={16} />
            <span>CONSOLE LOGS</span>
          </div>
          <div style={{
            backgroundColor: 'rgba(0,0,0,0.5)',
            padding: '10px',
            borderRadius: '8px',
            fontSize: '0.75rem',
            lineHeight: '1.5',
            border: `1px solid ${currentTheme.border}`
          }}>
            {logs.map((log, index) => (
              <div key={index} style={{ opacity: 1 - index * 0.2 }}>
                {log}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const cardStyle = (theme) => ({
  backgroundColor: theme.cardBg,
  border: `1px solid ${theme.border}`,
  borderRadius: '12px',
  padding: '16px',
  backdropFilter: 'blur(8px)'
});

const cardHeaderStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: '0.75rem',
  fontWeight: 'bold',
  opacity: 0.85
};

const barBackgroundStyle = {
  width: '100%',
  height: '6px',
  backgroundColor: 'rgba(255,255,255,0.1)',
  borderRadius: '3px',
  overflow: 'hidden'
};
