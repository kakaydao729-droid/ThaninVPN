import { useCallback, useEffect, useState } from 'react';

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


export default function ProfileManager({ theme, onSelect }) {
  const [profiles, setProfiles] = useState([]);
  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState('WireGuard');
  const [endpoint, setEndpoint] = useState('');
  const [port, setPort] = useState('51820');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadProfiles = useCallback(async ({ initial = false } = {}) => {
    if (!initial) {
      setLoading(true);
      setError('');
    }

    try {
      const response = await apiFetch(`${API}/api/vpn/profiles`, {
        cache: 'no-store'
      });
      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
    } catch (err) {
      setError(`Cannot load profiles: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    apiFetch(`${API}/api/vpn/profiles`, {
      cache: 'no-store'
    })
      .then(async (response) => {
        const data = await response.json();

        if (!response.ok || data.success !== true) {
          throw new Error(data.error || `HTTP ${response.status}`);
        }

        return data;
      })
      .then((data) => {
        if (!cancelled) {
          setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(`Cannot load profiles: ${err.message}`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    try {
      const response = await apiFetch(`${API}/api/vpn/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          protocol,
          endpoint: endpoint.trim(),
          port: Number(port)
        })
      });

      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      setName('');
      setEndpoint('');
      setMessage('Profile saved. VPN is not connected.');
      await loadProfiles();
    } catch (err) {
      setError(`Cannot save profile: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (profile) => {
    if (!window.confirm(`Delete profile "${profile.name}"?`)) return;

    setError('');
    setMessage('');

    try {
      const response = await apiFetch(
        `${API}/api/vpn/profiles/${encodeURIComponent(profile.id)}`,
        { method: 'DELETE' }
      );
      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(data.error || `HTTP ${response.status}`);
      }

      if (selectedId === profile.id) {
        setSelectedId('');
      }

      setMessage('Profile deleted.');
      await loadProfiles();
    } catch (err) {
      setError(`Cannot delete profile: ${err.message}`);
    }
  };

  const panel = {
    background: theme.cardBg,
    border: `1px solid ${theme.border}`,
    borderRadius: 12,
    padding: 18,
    minWidth: 0
  };

  const input = {
    width: '100%',
    boxSizing: 'border-box',
    padding: 11,
    borderRadius: 7,
    border: `1px solid ${theme.border}`,
    background: 'rgba(0,0,0,0.3)',
    color: theme.text,
    fontFamily: 'inherit',
    minWidth: 0
  };

  const actionButton = {
    padding: '9px 13px',
    borderRadius: 7,
    border: `1px solid ${theme.primary}`,
    background: 'transparent',
    color: theme.primary,
    fontWeight: 'bold',
    cursor: 'pointer'
  };

  return (
    <section style={{ ...panel, gridColumn: '1 / -1' }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        marginBottom: 16
      }}>
        <strong style={{ color: theme.primary }}>
          ◈ VPN PROFILE MANAGER
        </strong>
        <button
          type="button"
          onClick={loadProfiles}
          disabled={loading}
          style={actionButton}
        >
          {loading ? 'LOADING...' : '↻ REFRESH'}
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 10,
          marginBottom: 18
        }}
      >
        <input
          aria-label="Profile name"
          placeholder="Profile name"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={64}
          required
          style={input}
        />

        <select
          aria-label="Protocol"
          value={protocol}
          onChange={e => setProtocol(e.target.value)}
          style={input}
        >
          <option value="WireGuard">WireGuard</option>
          <option value="OpenVPN">OpenVPN</option>
          <option value="Shadowsocks">Shadowsocks</option>
          <option value="IKEv2">IKEv2</option>
        </select>

        <input
          aria-label="Server endpoint"
          placeholder="Server hostname or IP"
          value={endpoint}
          onChange={e => setEndpoint(e.target.value)}
          maxLength={253}
          required
          style={input}
        />

        <input
          aria-label="Server port"
          type="number"
          placeholder="Port"
          min="1"
          max="65535"
          value={port}
          onChange={e => setPort(e.target.value)}
          required
          style={input}
        />

        <button
          type="submit"
          disabled={saving}
          style={{
            ...actionButton,
            background: theme.primary,
            color: '#07111c',
            opacity: saving ? 0.6 : 1
          }}
        >
          {saving ? 'SAVING...' : '+ ADD PROFILE'}
        </button>
      </form>

      {error && (
        <div role="alert" style={{ color: '#fb7185', marginBottom: 12 }}>
          {error}
        </div>
      )}

      {message && (
        <div role="status" style={{ color: '#4ade80', marginBottom: 12 }}>
          {message}
        </div>
      )}

      {profiles.length === 0 && !loading ? (
        <div style={{
          padding: 18,
          textAlign: 'center',
          opacity: 0.7,
          border: `1px dashed ${theme.border}`,
          borderRadius: 8
        }}>
          No VPN profiles saved.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {profiles.map(profile => {
            const selected = selectedId === profile.id;

            return (
              <div
                key={profile.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  padding: 13,
                  borderRadius: 8,
                  border: `1px solid ${selected ? theme.primary : theme.border}`,
                  background: selected
                    ? 'rgba(56,189,248,0.08)'
                    : 'rgba(0,0,0,0.15)'
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong>{profile.name}</strong>
                  <div style={{ fontSize: '0.78rem', opacity: 0.75 }}>
                    {profile.protocol} · {profile.endpoint}:{profile.port}
                  </div>
                  <div style={{
                    fontSize: '0.72rem',
                    color: '#facc15',
                    marginTop: 4
                  }}>
                    SAVED · NOT CONNECTED
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    style={actionButton}
                    onClick={() => {
                      setSelectedId(profile.id);
                      onSelect?.(profile);
                    }}
                  >
                    {selected ? 'SELECTED' : 'SELECT'}
                  </button>

                  <button
                    type="button"
                    style={{
                      ...actionButton,
                      borderColor: '#fb7185',
                      color: '#fb7185'
                    }}
                    onClick={() => handleDelete(profile)}
                  >
                    DELETE
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p style={{ fontSize: '0.72rem', opacity: 0.6, marginTop: 14 }}>
        Profile storage only. Saving or selecting a profile does not create
        a VPN tunnel. No private keys or passwords are collected here.
      </p>
    </section>
  );
}
