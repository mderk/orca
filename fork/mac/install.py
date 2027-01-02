import os, sys, json, time, shutil, subprocess as sp
from pathlib import Path

os.umask(0o077)
home = Path.home()
support = home / "Library/Application Support"
root = support / "orca"
import re

if len(sys.argv) != 6 or not all(
    re.fullmatch("[a-f0-9]{40}", value) for value in sys.argv[2:]
):
    raise SystemExit("Expected package directory, old and new SHA, old and new CDHash")
folder, old_sha, new_sha, old_hash, new_hash = sys.argv[1:]
log = Path(folder)
if (
    log.resolve() != log
    or log.name != new_sha
    or log.parent.parent != home / ".cache/orca-fork"
):
    raise SystemExit("Unexpected package directory")
before = json.loads((root / "orca-runtime.json").read_bytes())["pid"]
if type(before) is not int or before < 2:
    raise SystemExit("Invalid application PID")
env = {
    "HOME": str(home),
    "USER": os.environ["USER"],
    "PATH": "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin",
    "ORCA_BACKGROUND_LAUNCH": "1",
}


def running(pid):
    proc = sp.run(
        ["/bin/ps", "-p", str(pid), "-o", "comm="], capture_output=True, text=True
    )
    return proc.stdout.strip()


def info(p):
    return json.loads(p.read_text())


def announce(*args):
    print(*args, flush=True)


def require(cond, why):
    if not cond:
        raise RuntimeError(why)


def process_is_free():
    lock = root / "SingletonLock"
    if lock.is_symlink():
        pid = os.readlink(lock).rsplit("-", 1)[-1]
        if not pid.isdigit() or running(int(pid)):
            return False
    return not running(before)


def launch(app):
    sp.run(
        ["/usr/bin/open", "-g", "-n", "--env", "ORCA_BACKGROUND_LAUNCH=1", str(app)],
        check=True,
        env=env,
        cwd=home,
    )


def terminal_hosts():
    # Detached PTY hosts can outlive their original daemon.
    hosts = {}
    for path in (root / "daemon").glob("pty-host-v*.pid"):
        row = info(path)
        pid = row["pid"]
        endpoint = path.with_suffix(".sock")
        require(type(pid) is int and pid > 1, "Invalid terminal host PID")
        binary = running(pid)
        if not binary:
            continue
        require(
            binary.endswith("/orca-terminal-host")
            and binary == row["binaryPath"]
            and str(endpoint) == row["endpoint"]
            and endpoint.is_socket()
            and endpoint.owner() == home.owner(),
            "Terminal host identity mismatch",
        )
        files = sp.check_output(
            ["/usr/sbin/lsof", "-nP", "-a", "-p", str(pid), "-U", "-Fn"],
            text=True, timeout=10,
        )
        require(f"n{endpoint}" in files.splitlines(), "Terminal host socket mismatch")
        hosts[path.name] = (pid, binary)
    require("pty-host-v2.pid" in hosts, "Expected active terminal host v2")
    return hosts


original_hosts = terminal_hosts()


def daemon_status():
    return running(daemon).endswith("/Orca Agents") and all(
        running(pid) == binary for pid, binary in original_hosts.values()
    )


def live_sessions(app):
    try:
        output = sp.check_output(
            [
                app / "Contents/Resources/bin/orca", "terminal", "list",
                "--environment", "local", "--limit", "200", "--json",
            ],
            env=dict(env, ORCA_USER_DATA_PATH=str(root), ORCA_DISABLE_BUN_AOT_RUNTIME="1"),
            cwd=home, timeout=10, stderr=sp.DEVNULL,
        )
        result = json.loads(output)["result"]
        rows = result["terminals"]
        if result["truncated"] or len(rows) != result["totalCount"]:
            return None
        sessions = {(row["ptyId"], row["incarnationId"]) for row in rows}
        if len(sessions) == len(rows) and all(p and i for p, i in sessions):
            return sessions
    except (OSError, sp.SubprocessError, KeyError, TypeError, ValueError):
        pass
    return None


def remove_verified_previous(sessions, pid):
    if sessions is None:
        return False
    for _ in range(12):
        if not daemon_status() or info(root / "orca-runtime.json")["pid"] != pid:
            return False
        current = live_sessions(fork)
        if current is not None and sessions <= current:
            break
        time.sleep(2)
    else:
        return False
    if (
        not daemon_status()
        or info(root / "orca-runtime.json")["pid"] != pid
        or info(fork / "Contents/Resources/orca-local-build.json")["commit"] != new_sha
        or prev.resolve() != prev
        or prev.stat().st_ino != original_inode
        or info(prev / "Contents/Resources/orca-local-build.json")["commit"] != old_sha
    ):
        return False
    shutil.rmtree(prev)
    prev.parent.rmdir()
    return True


identity = os.environ.get("MDERK_DEV_CERT", "")
require(re.fullmatch("[A-F0-9]{40}", identity), "invalid certificate fingerprint")
executable = Path(running(before))
fork = executable.parent.parent.parent
require(
    fork.parent == home / "Applications"
    and fork.suffix == ".app"
    and fork.stem == executable.name,
    "unexpected app location",
)
new = log / "development" / fork.name
prev = new.parent.parent / "previous" / fork.name
require(running(before) == str(fork / "Contents/MacOS" / fork.stem), "wrong app")
installed = info(fork / "Contents/Resources/orca-local-build.json")
protocol = installed["daemonProtocolVersion"]
require(type(protocol) is int and protocol in (75, 77), "Unsupported daemon protocol")
daemon_path = root / "daemon" / f"daemon-v{protocol}.pid"
daemon = info(daemon_path)["pid"]
require(type(daemon) is int and daemon > 1, "Invalid daemon PID")
require(
    info(root / "orca-runtime.json")["pid"] == before and daemon_status(),
    "current profile changed",
)
require(info(daemon_path)["pid"] == daemon, "daemon changed")
require(
    not prev.exists() and new.is_dir() and not new.is_symlink(),
    "unexpected upgrade paths",
)
require(new.stat().st_dev == fork.stat().st_dev, "different volumes")
meta = info(new / "Contents/Resources/orca-local-build.json")
require(
    meta["daemonProtocolVersion"] == protocol and meta["appId"] == "io.github.mderk.orca",
    "wrong local build",
)
require(
    new.resolve() == new and fork.resolve() == fork and not prev.parent.exists(),
    "unexpected paths",
)
require(
    meta["version"] == log.parent.name and meta["architecture"] == "x64",
    "wrong version or architecture",
)
require(
    info(fork / "Contents/Resources/orca-local-build.json")["daemonProtocolVersion"]
    == meta["daemonProtocolVersion"],
    "daemon protocol changed",
)
require(meta["commit"] == new_sha, "unexpected integration revision")
require(
    (
        new / "Contents/Resources/plugins/mderk/quick-comments/orca-plugin.json"
    ).is_file(),
    "plugin missing",
)
sp.run(["codesign", "--verify", "--deep", "--strict", str(new)], check=True)
rule = f'=anchor apple generic and identifier "io.github.mderk.orca" and certificate leaf = H"{identity}"'
helper = new / "Contents/Helpers/Orca Agents.app"
for part in (fork, new, helper, helper / "Contents/MacOS/orca-terminal-host"):
    sp.run(
        ["/usr/bin/codesign", "--verify", "--strict", "-R", rule, str(part)], check=True
    )
require(
    new_sha != old_sha and re.fullmatch(r"\d+\.\d+\.\d+", meta["version"]),
    "wrong target",
)
require(
    tuple(map(int, meta["version"].split(".")))
    >= tuple(
        map(
            int,
            info(fork / "Contents/Resources/orca-local-build.json")["version"].split(
                "."
            ),
        )
    ),
    "downgrade refused",
)
require(
    info(fork / "Contents/Resources/orca-local-build.json")["commit"] == old_sha,
    "installed revision changed",
)
for app, digest in [(new, new_hash), (fork, old_hash)]:
    require(
        "CDHash=" + digest
        in sp.run(
            ["/usr/bin/codesign", "-dvvv", str(app)],
            capture_output=True,
            text=True,
            check=True,
        ).stderr,
        "signature changed",
    )
if os.environ.get("MDERK_OFFER") == "1":
    offer = dict(
        previous=old_sha,
        commit=new_sha,
        fromHash=old_hash,
        toHash=new_hash,
        certificate=identity,
        release=meta["version"],
    )
    path = log.parent.parent / "pending.json"
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    with tmp.open("x") as out:
        json.dump(offer, out)
    tmp.replace(path)
    announce("Local update ready for confirmation", new_sha)
    sys.exit(0)
if os.environ.get("ORCA_VERIFY_ONLY") == "1":
    announce(
        "Validated staged package and running processes", before, daemon, len(original_hosts)
    )
    sys.exit(0)
original_inode = fork.stat().st_ino
original_sessions = live_sessions(fork)
announce("Graceful quit request for desktop PID", before)
result = sp.run(
    [
        "/usr/bin/osascript",
        "-l",
        "JavaScript",
        "-e",
        f'ObjC.import("AppKit"); var app=$.NSRunningApplication.runningApplicationWithProcessIdentifier({before}); if (ObjC.unwrap(app.bundleIdentifier)!=="io.github.mderk.orca") throw Error("wrong app"); app.terminate',
    ],
    capture_output=True,
    text=True,
    env=env,
)
require(
    result.returncode == 0 and result.stdout.strip() == "true",
    "normal quit not accepted",
)
for _ in range(240):
    if process_is_free():
        break
    time.sleep(0.5)
require(process_is_free(), "still running, no forced termination")
announce("Desktop stopped. Original daemon and PTY host alive:", daemon_status())
try:
    require(process_is_free(), "profile already reopened")

    require(daemon_status(), "daemon changed")
    prev.parent.mkdir(mode=0o700, exist_ok=False)
    require(not fork.is_symlink() and new.resolve() == new, "paths changed")
    sp.run(
        ["/usr/bin/codesign", "--verify", "--deep", "--strict", "-R", rule, str(new)],
        check=True,
    )
    require(
        "CDHash=" + new_hash
        in sp.run(
            ["/usr/bin/codesign", "-dvvv", str(new)],
            capture_output=True,
            text=True,
            check=True,
        ).stderr,
        "stage changed",
    )
    fork.rename(prev)
    new.rename(fork)
    launch(fork)
except Exception:
    if (
        process_is_free()
        and not sp.run(["/usr/bin/pgrep", "-x", fork.stem], capture_output=True).stdout
    ):
        if prev.exists():
            if fork.exists():
                fork.rename(new)
            prev.rename(fork)
        launch(fork)
    raise
announce("Fork launch requested")
for _ in range(480):
    try:
        pid = info(root / "orca-runtime.json")["pid"]
        if pid != before and running(pid) == str(fork / "Contents/MacOS" / fork.stem):
            announce(
                "Fork attached to original profile, pid",
                pid,
                "original daemon and PTY host alive:",
                daemon_status(),
            )
            break
    except (OSError, ValueError, KeyError):
        pass
    time.sleep(0.5)
else:
    raise RuntimeError("No confirmed new runtime yet")
if remove_verified_previous(original_sessions, pid):
    announce("Verified original sessions and removed previous application")
else:
    announce("Continuity unconfirmed. Previous application retained.")
