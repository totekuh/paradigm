"""Tests for PowerShell stager generation."""
import pytest

from paradigm.server.stagers import get_ps_stager
from paradigm.server.stagers.powershell import compute_stager_oneliners

_FAKE_THUMBPRINT = "A" * 64


def test_http_url():
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert '"http://10.0.0.1:8080"' in script


def test_https_url():
    script = get_ps_stager("10.0.0.1", 443, use_tls=True, tls_thumbprint=_FAKE_THUMBPRINT)
    assert '"https://10.0.0.1:443"' in script


def test_contains_required_functions():
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "function Register-Agent" in script
    assert "function Check-In" in script
    assert "function Post-Result" in script
    assert "function Invoke-UploadFile" in script


def test_post_result_parameter_name():
    """Regression: $resul typo should be fixed to $result."""
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "Post-Result($id, $ok, $result)" in script
    assert "$resul)" not in script


def test_main_loop_present():
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "while ($true)" in script
    assert "Register-Agent" in script
    assert "/inwards" in script


def test_tls_pinned_block():
    """TLS stager includes pinned cert validation and TLS 1.2 enforcement."""
    script = get_ps_stager("10.0.0.1", 443, use_tls=True, tls_thumbprint=_FAKE_THUMBPRINT)
    assert "PinCheck" in script
    assert "TrustAll" not in script
    assert "ServerCertificateValidationCallback" in script
    assert "SHA256" in script
    assert _FAKE_THUMBPRINT in script
    assert "SecurityProtocol" in script
    assert "Tls12" in script


def test_tls_pinned_thumbprint_embedded():
    """The exact thumbprint hex string appears in the generated script."""
    tp = "DEADBEEF" * 8
    script = get_ps_stager("10.0.0.1", 443, use_tls=True, tls_thumbprint=tp)
    assert tp in script


def test_tls_without_thumbprint_raises():
    """TLS enabled without a thumbprint is a hard error — no fallback."""
    with pytest.raises(ValueError, match="thumbprint"):
        get_ps_stager("10.0.0.1", 443, use_tls=True)

    with pytest.raises(ValueError, match="thumbprint"):
        get_ps_stager("10.0.0.1", 443, use_tls=True, tls_thumbprint=None)


def test_no_tls_code_when_http():
    """HTTP stager must NOT include any TLS or cert code."""
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "TrustAll" not in script
    assert "PinCheck" not in script
    assert "ServerCertificateValidationCallback" not in script


def test_stager_variables():
    """Verify key variables are present in generated script."""
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "$server" in script
    assert "$failCount" in script
    assert "$maxFails" in script
    assert "$agentId" in script


def test_stager_endpoints():
    """Verify all server endpoints are referenced in the stager."""
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "/register" in script
    assert "/checkin" in script
    assert "/inwards" in script
    assert "/outwards" in script
    assert "/upload" in script


def test_stager_error_handling():
    """Verify fail count and max fails logic is present."""
    script = get_ps_stager("10.0.0.1", 8080, use_tls=False)
    assert "$failCount++" in script
    assert "$maxFails" in script
    assert "break" in script


# ── One-liner tests ──────────────────────────────────────────────

def test_oneliners_tls_pinned():
    """TLS one-liners embed the thumbprint in tls_prefix."""
    info = {
        "tls": True,
        "callback_host": "10.0.0.1",
        "callback_port": 443,
        "tls_thumbprint": _FAKE_THUMBPRINT,
    }
    result = compute_stager_oneliners(info)
    assert _FAKE_THUMBPRINT in result["tls_prefix"]
    assert "SHA256" in result["tls_prefix"]
    assert "$true" not in result["tls_prefix"]
    assert result["url"].startswith("https://")


def test_oneliners_http_no_prefix():
    """HTTP one-liners have empty tls_prefix."""
    info = {
        "tls": False,
        "callback_host": "10.0.0.1",
        "callback_port": 8080,
        "tls_thumbprint": None,
    }
    result = compute_stager_oneliners(info)
    assert result["tls_prefix"] == ""
    assert result["url"].startswith("http://")


# ── SMB stager tests ────────────────────────────────────────────

try:
    from paradigm.server.stagers.smb_powershell import get_smb_ps_stager, compute_smb_stager_oneliners
    HAS_SMB_STAGER = True
except ImportError:
    HAS_SMB_STAGER = False


@pytest.mark.skipif(not HAS_SMB_STAGER, reason="smb_powershell stager not available")
class TestSmbStager:
    """Tests for the SMB named pipe stager generation."""

    def test_smb_stager_pipe_host(self):
        """Verify pipe host placeholder is filled."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert '"10.0.0.5"' in script
        assert "__PARADIGM_PIPE_HOST__" not in script

    def test_smb_stager_pipe_name(self):
        """Verify pipe name placeholder is filled."""
        script = get_smb_ps_stager("10.0.0.5", "myc2pipe")
        assert '"myc2pipe"' in script
        assert "__PARADIGM_PIPE_NAME__" not in script

    def test_smb_stager_contains_required_functions(self):
        """Verify all required functions are present in the SMB agent."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "function Register-Agent" in script
        assert "function Check-In" in script
        assert "function Post-Result" in script
        assert "function Invoke-UploadFile" in script
        assert "function Connect-Pipe" in script
        assert "function Send-Message" in script
        assert "function Receive-Message" in script

    def test_smb_stager_no_http(self):
        """SMB stager must NOT contain any HTTP references."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "Invoke-RestMethod" not in script
        assert "Invoke-WebRequest" not in script
        assert "/register" not in script
        assert "/checkin" not in script
        assert "/inwards" not in script
        assert "/outwards" not in script
        assert "/upload" not in script
        assert "http://" not in script
        assert "https://" not in script

    def test_smb_stager_uses_named_pipes(self):
        """Verify the SMB agent uses System.IO.Pipes."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "NamedPipeClientStream" in script
        assert "BinaryReader" in script
        assert "BinaryWriter" in script

    def test_smb_stager_has_length_prefix_protocol(self):
        """Verify the agent uses the 4-byte length-prefix protocol."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "HostToNetworkOrder" in script
        assert "NetworkToHostOrder" in script
        assert "ReadBytes(4)" in script

    def test_smb_stager_variables(self):
        """Verify key variables are present."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "$pipeHost" in script
        assert "$pipeName" in script
        assert "$failCount" in script
        assert "$maxFails" in script
        assert "$agentId" in script
        assert "$sleepTime" in script

    def test_smb_stager_error_handling(self):
        """Verify fail count and max fails logic."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "$failCount++" in script
        assert "$maxFails" in script
        assert "break" in script

    def test_smb_stager_kill_handling(self):
        """Verify __kill__ command is handled."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "__kill__" in script

    def test_smb_stager_sleep_handling(self):
        """Verify __sleep__ command is handled."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "__sleep__" in script

    def test_smb_stager_upload_handling(self):
        """Verify __upload__ command is handled."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert "__upload__" in script

    def test_smb_stager_actions(self):
        """Verify all protocol actions are referenced."""
        script = get_smb_ps_stager("10.0.0.5", "paradigm")
        assert '"register"' in script or "= 'register'" in script or '= "register"' in script
        assert '"checkin"' in script or "= 'checkin'" in script or '= "checkin"' in script
        assert '"inwards"' in script or "= 'inwards'" in script or '= "inwards"' in script
        assert '"outwards"' in script or "= 'outwards'" in script or '= "outwards"' in script
        assert '"upload"' in script or "= 'upload'" in script or '= "upload"' in script

    def test_smb_stager_oneliners(self):
        """Verify SMB one-liner generation."""
        info = {
            "callback_host": "10.0.0.5",
            "pipe_name": "paradigm",
        }
        result = compute_smb_stager_oneliners(info)

        assert result["pipe_path"] == "\\\\10.0.0.5\\pipe\\paradigm"
        assert "encoded_command" in result
        assert result["encoded_command"].startswith("powershell -ep bypass -w hidden -enc ")
        assert "start_process" in result
        assert "wmi_create" in result
        assert "schtasks" in result
        assert result["listener"] is info

    def test_smb_stager_oneliners_custom_pipe(self):
        """Verify one-liners with custom pipe name."""
        info = {
            "callback_host": "dc01.corp.local",
            "pipe_name": "svcpipe",
        }
        result = compute_smb_stager_oneliners(info)
        assert result["pipe_path"] == "\\\\dc01.corp.local\\pipe\\svcpipe"

    def test_smb_stager_oneliners_no_download_cradle(self):
        """SMB one-liners must NOT have download cradle or URL keys."""
        info = {
            "callback_host": "10.0.0.5",
            "pipe_name": "paradigm",
        }
        result = compute_smb_stager_oneliners(info)
        assert "download_cradle" not in result
        assert "invoke_webrequest" not in result
        assert "url" not in result
        assert "tls_prefix" not in result
