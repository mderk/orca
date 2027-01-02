"""Sign only the local fork APK. No Gradle task or app code receives release credentials."""
import os
import re
import secrets
import subprocess as sp
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
sdk = Path(os.environ["ANDROID_HOME"]) / "build-tools/36.0.0"
store = Path.home() / "Library/Application Support/Orca Fork Signing"
service = "io.github.mderk.orca.android.release"
alias = "orca-android"
keystore = store / "android.p12"
security = "/usr/bin/security"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def password():
    return sp.check_output(
        [security, "find-generic-password", "-s", service, "-a", alias, "-w"]
    ).strip()


def initialize():
    store.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(
        store.resolve() == store and store.stat().st_mode & 0o077 == 0,
        "Unsafe key directory",
    )
    require(
        not keystore.exists() and not keystore.is_symlink(),
        "Existing signing key will not be overwritten",
    )
    result = sp.run(
        [security, "find-generic-password", "-s", service, "-a", alias],
        capture_output=True,
    )
    require(result.returncode == 44, "Keychain entry exists or is inaccessible")
    secret = secrets.token_hex(32).encode()
    with tempfile.TemporaryDirectory(dir=store) as tmp:
        staged = Path(tmp) / "new.p12"
        sp.run(
            [
                Path(os.environ["JAVA_HOME"]) / "bin/keytool",
                "-genkeypair",
                "-noprompt",
                "-alias",
                alias,
                "-dname",
                "CN=Orca Android Local",
                "-keyalg",
                "RSA",
                "-keysize",
                "3072",
                "-validity",
                "10950",
                "-storetype",
                "PKCS12",
                "-keystore",
                staged,
                "-storepass:env",
                "LOCAL_STORE",
            ],
            env={"LOCAL_STORE": secret.decode(), "PATH": "/bin:/usr/bin"},
            check=True,
        )
        cmd = (
            f"add-generic-password -s {service} -a {alias} -w ".encode()
            + secret
            + b"\n"
        )
        sp.run([security, "-i"], input=cmd, capture_output=True, check=True)
        require(password() == secret, "Keychain verification failed")
        os.link(staged, keystore)
    print("Release keystore created. Password stored in login Keychain.")


def badging(path):
    data = sp.check_output([sdk / "aapt", "dump", "badging", path], text=True)
    match = re.search(
        r"^package: name='io.github.mderk.orca' versionCode='([0-9]+)' versionName='([^']+)'",
        data,
    )
    require(
        match
        and match[2] == "0.1." + match[1]
        and "application-debuggable" not in data,
        "Wrong release package",
    )
    require(
        "'arm64-v8a'" in data and "'x86_64'" in data, "Expected phone and emulator ABIs"
    )
    import zipfile

    with zipfile.ZipFile(path) as archive:
        require(
            archive.getinfo("assets/index.android.bundle").file_size > 1000000,
            "Missing bundle",
        )
    return match[2]


def sign(source, target):
    version = badging(source)
    require(
        keystore.is_file() and keystore.resolve() == keystore, "No local release key"
    )
    require(
        not target.exists() and not target.is_symlink(),
        "Refusing to overwrite an existing APK",
    )
    signer = sdk / "apksigner"
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        apk = Path(tmp) / "release.apk"
        sp.run(
            [
                signer,
                "sign",
                "--ks",
                keystore,
                "--ks-key-alias",
                alias,
                "--ks-pass",
                "stdin",
                "--v3-signing-enabled",
                "true",
                "--out",
                apk,
                source,
            ],
            input=password() + b"\n",
            check=True,
        )
        details = sp.check_output(
            [signer, "verify", "--verbose", "--print-certs", apk], text=True
        )
        require(
            "CN=Orca Android Local" in details
            and "Android Debug" not in details
            and "Verified using v2 scheme (APK Signature Scheme v2): true" in details,
            "Unexpected signing identity",
        )
        require(badging(apk) == version, "Changed package version")
        os.link(apk, target)
        print(version, target, target.stat().st_size, "bytes")
        print(
            next(
                line
                for line in details.splitlines()
                if "certificate SHA-256 digest:" in line
            )
        )


if sys.argv[1:] == ["--init"]:
    initialize()
elif len(sys.argv) == 3:
    sign(Path(sys.argv[1]), Path(sys.argv[2]))
else:
    raise SystemExit("sign.py --init | sign.py INPUT.apk OUTPUT.apk")
