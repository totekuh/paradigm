SHELL := bash
NVM_SOURCE := export NVM_DIR="$$HOME/.nvm" && [ -s "$$NVM_DIR/nvm.sh" ] && . "$$NVM_DIR/nvm.sh";

build: client-install client-build agent stager agent-linux stager-linux

agent:
	@echo "[agent] Compiling native agent..."
	mkdir -p build
	x86_64-w64-mingw32-gcc -O2 -s -o build/agent_x64.exe src/paradigm/server/stagers/agent.c -lwinhttp
	i686-w64-mingw32-gcc   -O2 -s -o build/agent_x86.exe src/paradigm/server/stagers/agent.c -lwinhttp
	@echo "[agent] Built build/agent_x64.exe + build/agent_x86.exe"

stager:
	@echo "[stager] Assembling x64 stager..."
	mkdir -p build
	nasm -f bin -o build/stager.bin src/paradigm/server/stagers/stager.asm
	@echo "[stager] Built build/stager.bin ($$(wc -c < build/stager.bin) bytes)"

agent-linux:
	@echo "[agent-linux] Compiling Linux agent..."
	mkdir -p build
	gcc -O2 -s -o build/agent_linux src/paradigm/server/stagers/agent_linux.c
	@echo "[agent-linux] Built build/agent_linux ($$(stat -c%s build/agent_linux) bytes)"

stager-linux:
	@echo "[stager-linux] Assembling Linux stager..."
	mkdir -p build
	nasm -f bin -o build/stager_linux.bin src/paradigm/server/stagers/stager_linux.asm
	@echo "[stager-linux] Built build/stager_linux.bin ($$(wc -c < build/stager_linux.bin) bytes)"

install: build
	@echo "[1/8] Installing Python package..."
	pipx install --force .
	pipx inject paradigm cryptography
	pipx inject paradigm snaffler-ng
	pipx inject paradigm impacket
	pipx inject paradigm donut-shellcode
	@echo "[2/8] Deploying web UI + agent binaries..."
	mkdir -p ~/.local/share/paradigm/dist
	cp -f build/agent_x64.exe ~/.local/share/paradigm/ 2>/dev/null || true
	cp -f build/agent_x86.exe ~/.local/share/paradigm/ 2>/dev/null || true
	cp -f build/stager.bin ~/.local/share/paradigm/ 2>/dev/null || true
	cp -f build/agent_linux ~/.local/share/paradigm/ 2>/dev/null || true
	cp -f build/stager_linux.bin ~/.local/share/paradigm/ 2>/dev/null || true
	rm -f ~/.local/share/paradigm/dist/index.html
	rm -f ~/.local/share/paradigm/dist/vite.svg
	rm -rf ~/.local/share/paradigm/dist/assets
	cp -r client/dist/. ~/.local/share/paradigm/dist/
	@echo "[3/8] Installing config to ~/.config/paradigm..."
	mkdir -p ~/.config/paradigm
	@if [ ! -f ~/.config/paradigm/paradigm.conf ]; then \
		cp etc/paradigm.conf ~/.config/paradigm/paradigm.conf; \
		chmod 644 ~/.config/paradigm/paradigm.conf; \
	else \
		printf "  config exists, preserving\n"; \
	fi
	@echo "[4/8] Creating upload directory ~/.local/share/paradigm/uploads..."
	mkdir -p ~/.local/share/paradigm/uploads
	@echo "[5/8] Installing systemd user unit..."
	mkdir -p ~/.config/systemd/user
	cp systemd/paradigm.service ~/.config/systemd/user/paradigm.service
	chmod 644 ~/.config/systemd/user/paradigm.service
	@echo "[6/8] Initializing operator account..."
	@paradigm server init --config ~/.config/paradigm/paradigm.conf
	@echo "[7/8] Reloading systemd..."
	systemctl --user daemon-reload
	@echo "[8/8] Restarting paradigm..."
	systemctl --user restart paradigm.service
	@sleep 1
	@systemctl --user is-active --quiet paradigm.service \
		&& echo "[OK] paradigm is running" \
		|| { echo "[ERR] paradigm failed to start"; journalctl --user -u paradigm --no-pager -n 10; exit 1; }

uninstall:
	@echo "[1/4] Stopping paradigm service..."
	systemctl --user stop paradigm.service || true
	systemctl --user disable paradigm.service || true
	@echo "[2/4] Removing systemd unit..."
	rm -f ~/.config/systemd/user/paradigm.service
	@echo "[3/4] Removing web UI + Python package..."
	rm -f ~/.local/share/paradigm/dist/index.html
	rm -f ~/.local/share/paradigm/dist/vite.svg
	rm -rf ~/.local/share/paradigm/dist/assets
	rmdir ~/.local/share/paradigm/dist 2>/dev/null || true
	pipx uninstall paradigm || true
	@echo "[4/4] Done (config + data preserved in ~/.config/paradigm and ~/.local/share/paradigm)."

purge: uninstall
	@echo "[PURGE] Removing config: ~/.config/paradigm..."
	rm -f ~/.config/paradigm/paradigm.conf
	rmdir ~/.config/paradigm 2>/dev/null || true
	@echo "[PURGE] Removing data: ~/.local/share/paradigm..."
	rm -f ~/.local/share/paradigm/paradigm.db
	find ~/.local/share/paradigm/uploads -type f -delete 2>/dev/null || true
	rmdir ~/.local/share/paradigm/uploads 2>/dev/null || true
	rmdir ~/.local/share/paradigm 2>/dev/null || true
	@echo "[PURGE] Done — config, database, and uploads removed."

enable:
	systemctl --user daemon-reload
	systemctl --user enable paradigm.service
	systemctl --user start paradigm.service
	systemctl --user status paradigm.service

test:
	python3 -m pytest tests/ -v -m "not e2e"

test-e2e:
	python3 -m pytest tests/ -v -m e2e

test-all: test test-client

# Web client targets
client-install:
	$(NVM_SOURCE) cd client && npm install

client-dev:
	$(NVM_SOURCE) cd client && npm run dev

client-build:
	$(NVM_SOURCE) cd client && npm run build

client-deploy: client-build
	@echo "[1/1] Deploying web UI to ~/.local/share/paradigm/dist..."
	mkdir -p ~/.local/share/paradigm/dist
	rm -f ~/.local/share/paradigm/dist/index.html
	rm -f ~/.local/share/paradigm/dist/vite.svg
	rm -rf ~/.local/share/paradigm/dist/assets
	cp -r client/dist/. ~/.local/share/paradigm/dist/
	@echo "[OK] Web UI deployed (no restart needed)"

test-client:
	$(NVM_SOURCE) cd client && npm test

setup-node:
	@echo "[1/2] Installing nvm..."
	wget -qO- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.4/install.sh | bash
	@echo "[2/2] Installing Node.js v22.22.0..."
	$(NVM_SOURCE) nvm install 22.22.0 && nvm use 22.22.0 && echo "[OK] node $$(node --version) / npm $$(npm --version)"

clean:
	rm -rf build/
	rm -rf src/paradigm.egg-info/
	rm -rf client/dist/
	rm -rf node_modules/
	rm -rf client/node_modules/
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	rm -rf .pytest_cache/
	rm -rf tests/.pytest_cache/

.PHONY: build agent stager agent-linux stager-linux install uninstall purge enable test test-e2e test-all client-install client-dev client-build client-deploy test-client setup-node clean
