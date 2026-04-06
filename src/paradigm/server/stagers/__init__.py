from paradigm.server.stagers.powershell import compute_stager_oneliners, get_ps_stager

# stager name → metadata dict
STAGER_TYPES: dict[str, dict] = {
    "powershell": {
        "get_stager": get_ps_stager,
        "compute_oneliners": compute_stager_oneliners,
        "label": "PowerShell",
        "platform": "windows",
        "description": "In-memory PowerShell agent with download cradle variants",
    },
}

# listener type → list of supported stager names
LISTENER_STAGERS: dict[str, list[str]] = {
    "http": ["powershell"],
}

try:
    from paradigm.server.stagers.smb_powershell import compute_smb_stager_oneliners, get_smb_ps_stager
    STAGER_TYPES["smb_powershell"] = {
        "get_stager": get_smb_ps_stager,
        "compute_oneliners": compute_smb_stager_oneliners,
        "label": "PowerShell (SMB Pipe)",
        "platform": "windows",
        "description": "Named pipe agent over SMB using System.IO.Pipes",
    }
    LISTENER_STAGERS["smb"] = ["smb_powershell"]
except ImportError:
    pass

try:
    from paradigm.server.stagers.shellcode import compute_shellcode_variants, get_shellcode
    STAGER_TYPES["shellcode"] = {
        "get_stager": get_shellcode,
        "compute_oneliners": compute_shellcode_variants,
        "label": "Shellcode (Native)",
        "platform": "windows",
        "description": "Position-independent x64 native agent — inject into any process",
    }
    LISTENER_STAGERS["http"].append("shellcode")
    if "smb" in LISTENER_STAGERS:
        LISTENER_STAGERS["smb"].append("shellcode")
except (ImportError, FileNotFoundError):
    pass

try:
    from paradigm.server.stagers.native_linux import compute_native_linux_variants, get_native_linux
    STAGER_TYPES["native_linux"] = {
        "get_stager": get_native_linux,
        "compute_oneliners": compute_native_linux_variants,
        "label": "Native (Linux)",
        "platform": "linux",
        "description": "x64 ELF agent — download and execute on target",
    }
    LISTENER_STAGERS["http"].append("native_linux")
except (ImportError, FileNotFoundError):
    pass

try:
    from paradigm.server.stagers.shellcode_linux import compute_linux_shellcode_variants, get_linux_shellcode
    STAGER_TYPES["shellcode_linux"] = {
        "get_stager": get_linux_shellcode,
        "compute_oneliners": compute_linux_shellcode_variants,
        "label": "Shellcode (Linux)",
        "platform": "linux",
        "description": "Position-independent x64 Linux agent — fileless execution via memfd",
    }
    LISTENER_STAGERS["http"].append("shellcode_linux")
except (ImportError, FileNotFoundError):
    pass
