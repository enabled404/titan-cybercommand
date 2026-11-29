# Titan Cyber Command

<p align="center">
  <a href="https://titan-cybercommand.vercel.app">
    <img src="https://img.shields.io/badge/LIVE%20DEMO-titan--cybercommand.vercel.app-00f0ff?style=for-the-badge&logo=vercel" alt="Live Demo" />
  </a>
  <a href="https://github.com/enabled404/titan-cybercommand">
    <img src="https://img.shields.io/badge/Next.js%2016-Turbopack-black?style=for-the-badge&logo=next.js" alt="Next.js 16" />
  </a>
  <a href="https://github.com/enabled404/titan-cybercommand">
    <img src="https://img.shields.io/badge/TypeScript-Strict%20Mode-blue?style=for-the-badge&logo=typescript" alt="TypeScript" />
  </a>
  <a href="https://github.com/enabled404/titan-cybercommand">
    <img src="https://img.shields.io/badge/STIX-2.1%20IoC%20Export-red?style=for-the-badge" alt="STIX 2.1" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="MIT License" />
  </a>
</p>

Titan Cyber Command is an open-source, real-time global cyber warfare and threat intelligence command platform.

[![Titan Cyber Command Live Demo](docs/demo.gif)](https://titan-cybercommand.vercel.app)

**[Watch Master 1080p Briefing Video (MP4)](docs/demo.mp4)** | **[VP9 WebM Master](docs/demo.webm)** | **[Support via Tip Jar](https://saadkhalidhere.gumroad.com/l/tipjar)**

Every sourced breach, actively exploited CVE, live botnet C2 beacon, dark-web extortion claim, phishing campaign, and internet connectivity outage, rendered on one interactive 3D globe in real time. Scan any public domain for DNS/mail/TLS posture and active exposure, inspect live C2 infrastructure with ready-to-use Suricata and STIX 2.1 exports, or run a cascading disaster simulation.

---

## Core Capabilities

- **3D Token-Free Ballistic Globe & Astronomical Solar Terminator (`D`)**: Powered by MapLibre GL, OpenFreeMap vector tiles, NASA Blue Marble relief, and NASA VIIRS Black Marble city lights. Includes a real-time astronomical solar day/night terminator showing sunlit and off-hours SOC hemispheres, global theater quick-jump camera presets (`GLOBAL`, `AMERICAS`, `EUROPE`, `INDO-PAC`, `MENA`, `SUBSEA`), and spherical geodesic ballistic trajectories (`@turf/great-circle`).
- **Botnet C2 Beacon Tracker & Infrastructure Inspector**: Aggregates live Cobalt Strike beacons and Feodo Tracker botnet C2 relays with ASN-based geolocation. Click any C2 node on the 3D globe, in the sidebar, or from the Omnibox to open a full C2 dossier with Suricata IDS rules, firewall egress block entries, STIX 2.1 indicator bundles, and VirusTotal IP deep links.
- **Global Cyber Threat Matrix (`X`)**: Deterministic readiness posture computed from live 24h incident velocity, CISA KEV additions, SANS ISC InfoCon condition, and active outages. Includes a sortable and keyboard-accessible country leaderboard, targeted sector breakdown, live SANS DShield attacking sources, OpenPhish active phishing telemetry (safely defanged), Proofpoint Emerging Threats compromised hosts, state-nexus correlation, and spec-compliant STIX 2.1 report export.
- **Live Threat Radar (`B`)**: Unified real-time feed tracking dark-web ransomware leak sites, CISA emergency alerts and ICS directives, and 8 breaking cybersecurity threat wires (BleepingComputer, The Record, The Hacker News, Dark Reading, SecurityWeek, Krebs on Security, CyberScoop, and SANS ISC Handler Diaries).
- **Target Recon Passive OSINT Scanner (`R`) & Am I Affected? (`A`)**: Enter any public domain to run non-invasive passive DNS reconnaissance (IPv4/IPv6, MX, NS cloud DNS provider fingerprinting, SPF, DMARC enforcement, DNSSEC validation, and CAA TLS policy), cross-reference against live incidents, CISA KEV CVEs, tracked C2 IPs, and optional cached VirusTotal multi-engine verdicts.
- **Orbital Surveillance (`O`) & Subsea Fiber Telemetry (`S`)**: Keplerian orbital tracking for LEO/MEO/GEO reconnaissance constellations alongside physical transoceanic submarine fiber routes (MAREA, Dunant, Grace Hopper, SEA-ME-WE 5, FASTER, 2Africa) with animated packet flow and landing terminal inspection.
- **24-Hour Time-Travel Replay (`Y`) & Live Combat Telemetry (`T`)**: Scrub through the last 24 hours of global incidents in sequence, filter incoming intercepts by severity/exploit/C2, and jump directly to affected regions on the globe.
- **WarGames Cascading Disaster Simulator (`W`)**: Interactive tabletop simulation engine modeling subsea fiber cuts, cloud hypervisor failures, and SCADA grid disruptions with countermeasure response flows.
- **Procedural DEFCON Audio Engine (`M`)**: Synthesized entirely on the Web Audio API with zero external audio assets.
- **Agent Runbooks & Read-Only MCP Server**: One-click remediation runbooks for Claude Code, Codex, and Cursor, plus a hardened Model Context Protocol (MCP) server at `/api/mcp` and `/llms.txt`.

---

## Live Public Threat Intelligence Sources

| Feed | Intelligence Provided |
| :--- | :--- |
| **CISA KEV & Advisories** | Actively exploited vulnerabilities, ICS advisories, and emergency directives |
| **NVD / CVE.org / GitHub GHSA** | Critical CVEs published in the last 72h, CVSS/EPSS scoring, and malicious packages |
| **SANS ISC InfoCon & DShield** | Global internet storm condition, handler diaries, and top live attacking IPv4 sources |
| **OpenPhish** | Live active phishing infrastructure, targeted brand counts, and defanged URL telemetry |
| **Proofpoint Emerging Threats** | Active compromised host IPv4 feed for egress defense and Target Recon cross-checks |
| **Cobalt Strike & Feodo Tracker** | Active botnet command-and-control beacon infrastructure and relay endpoints |
| **RansomLook & SEC EDGAR 8-K** | Unverified leak-site claims kept strictly distinct from confirmed Item 1.05 filings |
| **Georgia Tech IODA** | Country-level internet connectivity disruptions and outage events |
| **Breaking Threat Wire (8 Feeds)** | Real-time security reporting across 8 primary cybersecurity newsrooms |

---

## Tactical Operator Hotkeys

| Key | Operation |
| :--- | :--- |
| `A` | Focus or launch "Am I Affected?" domain exposure scanner |
| `B` | Open Live Threat Radar (cartel claims, CISA alerts, breaking wires) |
| `X` / `G` | Open Global Cyber Threat Matrix, Country Leaderboard & Live IoCs |
| `R` | Launch Target Recon passive OSINT scanner |
| `W` | Launch WarGames cascading disaster simulator |
| `Y` | Toggle 24-hour time-travel attack replay |
| `T` | Toggle Live Combat Intercept Telemetry drawer |
| `O` | Toggle orbital surveillance constellation layer |
| `S` | Toggle subsea fiber optic cables & packet telemetry |
| `D` | Toggle live astronomical solar day/night terminator |
| `P` / `C` | Toggle Cinematic Auto-Patrol camera |
| `V` | Watch Master Demo Briefing Video |
| `M` | Toggle procedural DEFCON audio engine |
| `J` / `K` / `Space` | Step forward or backward through live incident dossiers |
| `+` / `-` / `0` / `3` | Zoom globe, reset North alignment, toggle 3D pitch |
| `/` or `Cmd/Ctrl+K` | Focus Omnibox search (incidents, CVEs, actors, domains, C2 IPs) |
| `Esc` | Dismiss active dossier, C2 inspector, satellite lock, or modal |
| `?` | Display Keyboard Shortcuts reference |

---

## Status, Honestly

| Status | Means |
| :--- | :--- |
| Confirmed | Acknowledged by the organisation, a regulator or a filing |
| Reported | Covered by the press, not yet confirmed by the organisation |
| Claimed | Asserted by attackers on a leak site, unverified |
| Precautionary | Systems taken offline as a precaution, no compromise stated |
| Disputed | Reported, and denied by the organisation |

*An absent result is never proof that you are safe.*

---

## Security & Privacy Hardening

- **Strict Security Headers**: Enforced `Content-Security-Policy` (`object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'`), `Strict-Transport-Security` (2-year preload), `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and `Clear-Site-Data` on session logout.
- **Bounded & Rate-Limited Endpoints**: Every mutable and lookup API route validates strict Zod schemas with bounded body reads, rejects internal/reserved hostnames in passive recon, restricts favicon proxying to bounded raster images (no SVG vectors), and enforces distributed Upstash Redis rate limits failing closed in production.
- **Legal & Governance**:
  - [Security Policy & Safe Harbor](SECURITY.md)
  - [Terms of Service & Safe Harbor](https://titan-cybercommand.vercel.app/terms) ([source](src/app/terms/page.tsx))
  - [Privacy Policy](https://titan-cybercommand.vercel.app/privacy) ([source](src/app/privacy/page.tsx))
  - [Threat Intelligence Disclaimer](DISCLAIMER.md)
  - [Legal Framework](LEGAL.md)

---

## Run Locally

Requires Node 20+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # fill in any optional keys you want to use
pnpm dev
```

Open `http://localhost:3000`.

To build for production:

```bash
pnpm build
pnpm start
```

---

## Quality & Verification

```bash
pnpm exec tsc --noEmit
pnpm exec eslint src
pnpm exec vitest run
```

---

## Acknowledgement & Support

Titan Cyber Command was built upon the design foundation and initial data pipeline architecture of [yorkeccak/globalhackmap](https://github.com/yorkeccak/globalhackmap), extensively re-engineered and expanded with real-time ballistic trajectories, astronomical solar terminator rendering, live botnet C2 tracking and Suricata/STIX 2.1 exports, SANS ISC and OpenPhish sensor telemetry, orbital surveillance, physical subsea infrastructure, interactive disaster simulation, and passive target reconnaissance.

If you find this open-source project valuable, you can support ongoing development via the [Tip Jar](https://saadkhalidhere.gumroad.com/l/tipjar).

---

## License

Code: MIT (see [LICENSE](LICENSE)). Fonts in `src/assets/fonts` are under the SIL Open Font License.
