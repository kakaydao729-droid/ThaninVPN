# Thaninvpn Backend

Local-only backend for the Thaninvpn dashboard.

## Start

From the project root:

    node backend/server.js

Default address:

    http://127.0.0.1:3002

## API

- GET /api/health
- GET /api/metrics
- GET /api/vpn/status
- POST /api/vpn/connect
- POST /api/vpn/disconnect

VPN control endpoints intentionally return HTTP 501
until a real VPN provider adapter is implemented.

The server binds to loopback only.
Do not expose this service through port forwarding.
