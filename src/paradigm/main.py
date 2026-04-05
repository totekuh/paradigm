#!/usr/bin/env python3
from argparse import ArgumentParser, RawTextHelpFormatter
import configparser, os, sys

from paradigm.server import ParadigmServer


_DEFAULTS = {
    "bind_ip": "127.0.0.1",
    "bind_port": 5000,
    "storage_dir": os.path.expanduser("~/.local/share/paradigm/uploads"),
}


def get_options(args=None):
    parser = ArgumentParser(
        description="Paradigm C2",
        formatter_class=RawTextHelpFormatter,
    )
    top_sub = parser.add_subparsers(dest="command")

    # ── paradigm server ─────────────────────────────────────────────
    server_parser = top_sub.add_parser("server", help="Server commands")
    server_sub = server_parser.add_subparsers(dest="server_command")

    # ── paradigm server run ─────────────────────────────────────────
    run_parser = server_sub.add_parser("run", help="Start the Paradigm server")
    run_parser.add_argument("--config", help="Server config file (INI).")
    run_parser.add_argument("--bind-ip", default=None, help="Bind address (default: 0.0.0.0)")
    run_parser.add_argument("--bind-port", type=int, default=None, help="Port (default: 5000)")
    run_parser.add_argument("--tls", action="store_true", help="Enable HTTPS")
    run_parser.add_argument("--upload-dir", default=None, help="Directory to store uploaded files")
    run_parser.add_argument("--dist-dir", default=None, help="Path to built web UI (client/dist/)")

    # ── paradigm server init ────────────────────────────────────────
    init_parser = server_sub.add_parser("init", help="Initialize operator account (first install)")
    init_parser.add_argument("--config", default=None, help="Server config file (INI).")

    # ── paradigm server user ────────────────────────────────────────
    user_parser = server_sub.add_parser("user", help="Manage operator accounts")
    user_sub = user_parser.add_subparsers(dest="user_command")

    # ── paradigm server user create ─────────────────────────────────
    uc = user_sub.add_parser("create", help="Create an operator account")
    uc.add_argument("--username", default=None, help="Operator username")
    uc.add_argument("--password", default=None, help="Operator password")
    uc.add_argument("--config", default=None, help="Server config file (INI).")

    # ── paradigm server user update ─────────────────────────────────
    uu = user_sub.add_parser("update", help="Update an operator's password")
    uu.add_argument("--username", default=None, help="Operator username")
    uu.add_argument("--password", default=None, help="New password")
    uu.add_argument("--config", default=None, help="Server config file (INI).")

    # ── paradigm server user delete ─────────────────────────────────
    ud = user_sub.add_parser("delete", help="Delete an operator account")
    ud.add_argument("--username", default=None, help="Operator username")
    ud.add_argument("--config", default=None, help="Server config file (INI).")

    opts = parser.parse_args(args)

    # Show help if no subcommand given
    if opts.command is None:
        parser.print_help()
        sys.exit(0)
    if opts.command == "server" and opts.server_command is None:
        server_parser.print_help()
        sys.exit(0)
    if opts.command == "server" and opts.server_command == "user" and getattr(opts, "user_command", None) is None:
        user_parser.print_help()
        sys.exit(0)

    return opts


def _parse_server_config(opts):
    """Parse server config from config file + CLI flags. Returns (bind_ip, bind_port, tls, upload_dir, dist_dir)."""
    bind_ip = _DEFAULTS["bind_ip"]
    bind_port = _DEFAULTS["bind_port"]
    tls = False
    upload_dir = _DEFAULTS["storage_dir"]
    dist_dir = None

    if opts.config:
        if not os.path.isfile(opts.config):
            sys.exit(f"Config file not found: {opts.config}")
        print(f"Parsing config file: {opts.config}")
        cfg = configparser.ConfigParser()
        cfg.read(opts.config)
        s = cfg["server"]

        if s.get("bind_ip"):
            bind_ip = s.get("bind_ip")
        if s.get("bind_port"):
            bind_port = s.getint("bind_port")
        tls = s.getboolean("tls", fallback=tls)
        if s.get("dist_dir"):
            dist_dir = s.get("dist_dir")

    if getattr(opts, "bind_ip", None) is not None:
        bind_ip = opts.bind_ip
    if getattr(opts, "bind_port", None) is not None:
        bind_port = opts.bind_port
    if getattr(opts, "tls", False):
        tls = True
    if getattr(opts, "upload_dir", None) is not None:
        upload_dir = opts.upload_dir
    if getattr(opts, "dist_dir", None) is not None:
        dist_dir = opts.dist_dir

    return bind_ip, bind_port, tls, upload_dir, dist_dir


def _resolve_db_path(opts):
    """Resolve db_path from config and ensure parent dir exists."""
    *_, upload_dir, _ = _parse_server_config(opts)
    data_dir = os.path.dirname(upload_dir)
    os.makedirs(data_dir, exist_ok=True)
    return os.path.join(data_dir, "paradigm.db")


def _print_credentials_banner(password):
    """Print boxed first-install credentials to stdout."""
    from termcolor import colored
    line = "\u2550" * 48
    print(colored(line, "cyan"))
    print(colored("  PARADIGM \u2014 First Install", "cyan", attrs=["bold"]))
    print()
    print(f"  Username:  {colored('paradigm', 'white', attrs=['bold'])}")
    print(f"  Password:  {colored(password, 'white', attrs=['bold'])}")
    print()
    print(colored("  Save this now \u2014 it will NOT be shown again.", "yellow"))
    print(f"  Change it: {colored('paradigm server user update ...', 'white')}")
    print(colored(line, "cyan"))


def _init_server(opts):
    """Initialize operator account on first install."""
    from paradigm.server.auth import AuthManager
    from paradigm.server.db import ParadigmDB

    db_path = _resolve_db_path(opts)
    db = ParadigmDB(db_path)
    auth = AuthManager(db)

    if auth.seeded_password is not None:
        _print_credentials_banner(auth.seeded_password)
    else:
        print("Already initialized \u2014 operator account exists.")

    db.close()


def _create_user(opts):
    """Create an operator account via CLI."""
    import getpass
    from paradigm.server.auth import AuthManager
    from paradigm.server.db import ParadigmDB

    db_path = _resolve_db_path(opts)

    username = opts.username
    password = opts.password

    if not username:
        username = input("Username: ").strip()
        if not username:
            sys.exit("Username cannot be empty")
    if not password:
        password = getpass.getpass("Password: ")
        confirm = getpass.getpass("Confirm password: ")
        if password != confirm:
            sys.exit("Passwords do not match")
        if not password:
            sys.exit("Password cannot be empty")

    db = ParadigmDB(db_path)
    auth = AuthManager(db)
    if auth.create_user(username, password):
        print(f"Operator '{username}' created successfully")
    else:
        sys.exit(f"Username '{username}' already exists")
    db.close()


def _update_user(opts):
    """Update an operator's password via CLI."""
    import getpass
    from paradigm.server.auth import AuthManager
    from paradigm.server.db import ParadigmDB

    db_path = _resolve_db_path(opts)

    username = opts.username
    password = opts.password

    if not username:
        username = input("Username: ").strip()
        if not username:
            sys.exit("Username cannot be empty")
    if not password:
        password = getpass.getpass("New password: ")
        confirm = getpass.getpass("Confirm password: ")
        if password != confirm:
            sys.exit("Passwords do not match")
        if not password:
            sys.exit("Password cannot be empty")

    db = ParadigmDB(db_path)
    auth = AuthManager(db)
    if auth.update_user(username, password):
        print(f"Password updated for '{username}'")
    else:
        sys.exit(f"User '{username}' not found")
    db.close()


def _delete_user(opts):
    """Delete an operator account via CLI."""
    from paradigm.server.auth import AuthManager
    from paradigm.server.db import ParadigmDB

    db_path = _resolve_db_path(opts)

    username = opts.username

    if not username:
        username = input("Username: ").strip()
        if not username:
            sys.exit("Username cannot be empty")

    confirm = input(f"Delete operator '{username}'? [y/N] ").strip().lower()
    if confirm != "y":
        print("Aborted")
        return

    db = ParadigmDB(db_path)
    auth = AuthManager(db)
    if auth.delete_user(username):
        print(f"Operator '{username}' deleted")
    else:
        sys.exit(f"User '{username}' not found")
    db.close()


def main(args=None):
    opts = get_options(args)

    if opts.command == "server":
        if opts.server_command == "run":
            bind_ip, bind_port, tls, upload_dir, dist_dir = _parse_server_config(opts)
            paradigm_server = ParadigmServer(
                bind_ip=bind_ip,
                bind_port=bind_port,
                tls=tls,
                storage_dir=upload_dir,
                dist_dir=dist_dir,
            )
            paradigm_server.run()
        elif opts.server_command == "init":
            _init_server(opts)
        elif opts.server_command == "user":
            if opts.user_command == "create":
                _create_user(opts)
            elif opts.user_command == "update":
                _update_user(opts)
            elif opts.user_command == "delete":
                _delete_user(opts)


def server_main():
    main(["server", "run"] + sys.argv[1:])


if __name__ == "__main__":
    main()
