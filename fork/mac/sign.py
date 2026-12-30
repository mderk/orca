import json, os, re, subprocess as sp, sys, tempfile
from pathlib import Path

os.umask(0o077)


def require(ok, msg):
    if not ok:
        raise SystemExit(msg)


def codesign(*args):
    return sp.check_output(["/usr/bin/codesign", *args], stderr=sp.STDOUT, text=True)


folder, identity = Path(sys.argv[1]), sys.argv[2]
require(re.fullmatch("[A-F0-9]{40}", identity), "Expected certificate SHA1")
require(
    folder.resolve() == folder
    and folder.parent.parent == Path.home() / ".cache/orca-fork"
    and re.fullmatch("[0-9a-f]{40}", folder.name),
    "Unexpected build path",
)
(original,) = (folder / "mac").glob("*.app")
target = folder / "development"
require(
    original.resolve() == original and not target.exists() and not target.is_symlink(),
    "Unexpected stage",
)
meta = json.loads((original / "Contents/Resources/orca-local-build.json").read_text())
require(
    (meta["appId"], meta["commit"], meta["version"])
    == ("io.github.mderk.orca", folder.name, folder.parent.name),
    "Wrong build",
)
identities = sp.check_output(
    ["/usr/bin/security", "find-identity", "-v", "-p", "codesigning"], text=True
)
require(
    identity + ' "Apple Development: ' in identities,
    "Expected valid Apple Development identity",
)
codesign("--verify", "--deep", "--strict", original)
require("Signature=adhoc" in codesign("-dv", original), "Expected ad hoc intermediate")
stage = Path(tempfile.mkdtemp(prefix="sign.", dir=folder))
app = stage / original.name
sp.run(["/bin/cp", "-cR", original, app], check=True)
contents = app / "Contents"
daemon = contents / "Helpers/Orca Agents.app"
host = daemon / "Contents/MacOS/orca-terminal-host"
pty = daemon / "Contents/Resources/daemon/node_modules/node-pty/build/Release"
helpers = sorted((contents / "Frameworks").glob(app.stem + " Helper*.app"))
require(len(helpers) == 4, "Check Electron helper layout")
parts = [
    pty / "pty.node",
    pty / "spawn-helper",
    daemon / "Contents/MacOS/orca-process-query",
    host,
    daemon,
    *helpers,
    contents / "Resources/Orca Computer Use.app",
    contents / "Resources/Orca Menu Bar.app",
    *sorted((contents / "MacOS").glob("orca-*")),
    app,
]
leaf = f'=anchor apple generic and certificate leaf = H"{identity}"'
for part in parts:
    require(
        part.resolve() == part and part.is_relative_to(app), "Unexpected component path"
    )
    detail = codesign("-dv", part)
    require("Signature=adhoc" in detail, f"Unexpected input signature for {part.name}")
    entitlements = codesign("-d", "--entitlements", "-", part)
    print("Signing", part.name, flush=True)
    sp.run(
        [
            "/usr/bin/codesign",
            "--force",
            "--sign",
            identity,
            "--timestamp=none",
            "--preserve-metadata=identifier,entitlements,flags",
            part,
        ],
        check=True,
    )
    codesign("--verify", "--strict", "-R", leaf, part)
    require(
        codesign("-d", "--entitlements", "-", part) == entitlements,
        f"Entitlements changed for {part.name}",
    )
codesign("--verify", "--deep", "--strict", app)
rule = codesign("-d", "-r-", app).partition("designated => ")[2].strip()
require(
    "anchor apple" in rule and "cdhash" not in rule and "io.github.mderk.orca" in rule,
    "Unstable app identity",
)
for part in [app, daemon, host]:
    codesign("--verify", "--strict", "-R", "=" + rule, part)
print("UI, daemon and PTY share requirement:", rule)
print(codesign("-dvvv", app))
stage.rename(target)
