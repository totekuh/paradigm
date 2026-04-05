# Paradigm

Lightweight command-and-control (C2) framework for authorized penetration testing and red team operations.

## Features

**Agent Management**
- PowerShell in-memory agent with configurable callback interval
- Native C agent (x64/x86) compiled to position-independent shellcode via donut
- x64 assembly stager (~2.5 KB) for staged payload delivery
- Agent registration, heartbeat, and automatic reconnection
- Arbitrary PowerShell command execution on target

**Listeners**
- HTTP/HTTPS listener with self-signed TLS certificate generation and pinning
- SMB named pipe listener (via impacket) for internal pivoting

**Stagers and Payloads**
- PowerShell download cradle with multiple one-liner variants (IEX, encoded command, WMI, schtasks)
- SMB pipe PowerShell stager for lateral movement
- Native shellcode output in multiple formats (base64, hex, C array, Python, PowerShell, C#)
- Staged delivery via x64 ASM stager (PEB walk, djb2 hash API resolution, HTTP or SMB transport)

**Post-Exploitation**
- SAM/SECURITY hive dumping with server-side hash extraction (impacket-secretsdump)
- LSASS process memory dumping with server-side credential parsing (pypykatz)
- NTDS.dit extraction from Domain Controllers via Volume Shadow Copy
- PrintSpoofer privilege escalation (SeImpersonatePrivilege to SYSTEM)
- Snaffler-based file share scanning for sensitive data discovery
- File browser with upload/download, directory traversal, and drive enumeration
- Process listing with security product detection (Defender, CrowdStrike, Cortex, SentinelOne)
- Service enumeration with defensive product highlighting
- Network connection viewer (netstat) with external address flagging
- Scheduled task enumeration with suspicious task detection
- Token privilege enumeration with dangerous privilege highlighting
- Custom PowerShell script upload and execution

**Operations**
- Multi-operator support with authentication and JWT tokens
- Real-time web UI with Socket.IO event streaming
- Operator chat
- Event log with full job history
- OPSEC warnings on high-risk actions (SAM dump, LSASS dump, NTDS dump)
- Systemd service integration for persistent deployment

## Architecture

```
+-----------------+       +-------------------+       +------------------+
|   React Web UI  | <---> | Flask API Server  | <---> |  Windows Agent   |
|  (TypeScript)   |  WS   |  (Python)         | HTTP/ |  (PowerShell or  |
|  Tailwind CSS   |       |  Socket.IO        | SMB   |   Native C)      |
+-----------------+       +-------------------+       +------------------+
                                  |
                          +-------+-------+
                          |               |
                     +---------+   +-----------+
                     | SQLite  |   | impacket  |
                     |   DB    |   | pypykatz  |
                     +---------+   | snaffler  |
                                   +-----------+
```

- **Server**: Python Flask application with Socket.IO for real-time operator communication. Manages listeners, agents, job queues, and credential processing. Persists state to SQLite.
- **Client**: React single-page application built with Vite, Tailwind CSS, and Zustand for state management. Connects to the server via REST API and WebSocket.
- **Agent**: PowerShell script or native C executable running on the target. Communicates over HTTP(S) or SMB named pipes. The PowerShell agent runs entirely in memory; the native agent can be converted to shellcode for process injection.

## Requirements

- Python 3.9+
- Node.js 22+ (for building the web UI)
- pipx (recommended for isolated installation)

**Optional dependencies** (installed automatically via `make install`):
- [impacket](https://github.com/fortra/impacket) -- SAM/NTDS hash extraction
- [pypykatz](https://github.com/skelsec/pypykatz) -- LSASS dump parsing
- [snaffler-ng](https://pypi.org/project/snaffler-ng/) -- file share scanning
- [donut-shellcode](https://github.com/TheWover/donut) -- native agent to shellcode conversion
- [cryptography](https://pypi.org/project/cryptography/) -- TLS certificate generation

**Build tools** (for native agent compilation):
- `x86_64-w64-mingw32-gcc` and `i686-w64-mingw32-gcc` (mingw-w64) -- C agent cross-compilation
- `nasm` -- x64 assembly stager

On Debian/Kali:
```bash
sudo apt install mingw-w64 nasm
```

## Installation

### 1. Set up Node.js (if needed)

```bash
make setup-node
```

### 2. Build everything

```bash
make build
```

This compiles the native agent (x64 + x86), assembles the ASM stager, installs npm dependencies, and builds the React frontend.

### 3. Install

```bash
make install
```

This will:
- Install the Python package and dependencies via pipx
- Deploy the web UI and agent binaries to `~/.local/share/paradigm/`
- Install the default config to `~/.config/paradigm/paradigm.conf`
- Create the initial operator account (credentials displayed once)
- Install and start the systemd user service

## Quick Start

### 1. Start the server

If installed via `make install`, the server runs automatically as a systemd service. To start it manually:

```bash
paradigm server run
```

Or with a config file:

```bash
paradigm server run --config ~/.config/paradigm/paradigm.conf
```

### 2. Log in to the web UI

Open `http://127.0.0.1:5000` in your browser and log in with the credentials displayed during installation.

### 3. Create a listener

In the web UI command input or via the Listeners panel, create an HTTP listener:

```
listener create
```

This opens a dialog to configure the bind address, port, callback host, and TLS settings.

### 4. Generate a stager

Select a listener and open the Payloads tab to view available delivery options:

- PowerShell download cradles (one-click copy)
- Encoded PowerShell commands for blind execution
- WMI and schtasks one-liners for lateral movement
- Native shellcode in multiple output formats

### 5. Deploy the agent

Execute the stager on the target. The agent registers with the server and appears in the Agents panel. Select it to begin issuing commands.

## Usage

### Agent Interaction

Select an agent to enter agent mode. Any input is executed as a PowerShell command on the target. Built-in commands:

| Command | Description |
|---|---|
| `sleep <seconds>` | Set the agent callback interval |
| `kill` | Terminate the agent process |
| `execute-script <url>` | Download and execute a PowerShell script from a URL |

### Credential Dumping

Access credential dumping features through the agent's action tabs:

- **SAM Dump**: Extracts SAM, SYSTEM, and SECURITY hives via `reg.exe save`, uploads them, and parses with impacket-secretsdump. Displays local account NTLM hashes, DCC2 cached credentials, and LSA secrets.
- **LSASS Dump**: Dumps LSASS process memory, uploads the minidump, and parses with pypykatz. Extracts plaintext passwords, NTLM hashes, and Kerberos tickets from logon sessions.
- **NTDS Dump**: Creates a Volume Shadow Copy on a Domain Controller, extracts NTDS.dit and SYSTEM hive, and parses all domain account hashes.

### Privilege Escalation

- **PrintSpoofer**: Exploits SeImpersonatePrivilege to escalate from service accounts to SYSTEM. Available when the Privileges panel shows SeImpersonatePrivilege is enabled.

### File Operations

The File Browser panel provides:
- Directory listing with size, modification time, and attribute columns
- Drive enumeration
- File download (agent uploads file content to the server)
- File upload
- Right-click context menu for Snaffler scanning of directories
- Path navigation with breadcrumbs

### Reconnaissance

- **Processes**: Lists running processes with PID, session, user, and memory usage. Flags known security products.
- **Services**: Enumerates Windows services with status and start type. Highlights defensive products.
- **Netstat**: Displays network connections with protocol, local/foreign address, state, and PID. Flags external addresses.
- **Scheduled Tasks**: Lists scheduled tasks with run-as user and command. Flags suspicious entries.
- **Privileges**: Shows token privileges with enabled/disabled state. Highlights dangerous privileges (SeDebugPrivilege, SeImpersonatePrivilege, etc.).

### Operator Management

```bash
# Create an operator account
paradigm server user create

# Update an operator's password
paradigm server user update

# Delete an operator account
paradigm server user delete
```

### Configuration

Server configuration is stored in `~/.config/paradigm/paradigm.conf`:

```ini
[server]
bind_ip = 127.0.0.1
bind_port = 5000
tls = false
```

Override settings via CLI flags:

```bash
paradigm server run --bind-ip 0.0.0.0 --bind-port 8443 --tls
```

### Uninstall

```bash
# Remove service and package (preserves config and data)
make uninstall

# Remove everything including config, database, and uploads
make purge
```

## Development

```bash
# Run the React dev server with hot reload
make client-dev

# Run Python tests
make test

# Run end-to-end tests (requires Windows VM)
make test-e2e

# Run all tests
make test-all

# Clean build artifacts
make clean
```

## Legal Disclaimer

This software is provided for **authorized penetration testing and security research only**.

You are solely responsible for ensuring that you have explicit, written authorization before using this tool against any system. Unauthorized access to computer systems is illegal under the Computer Fraud and Abuse Act (CFAA), the Computer Misuse Act, and equivalent laws in most jurisdictions.

The authors assume no liability for misuse of this software. By using Paradigm, you agree to use it exclusively in authorized engagements and in compliance with all applicable laws and regulations.

## License

MIT
