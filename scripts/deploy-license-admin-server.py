#!/usr/bin/env python3
"""Deploy the Aladdin license service without storing SSH credentials in the repo."""

from __future__ import annotations

import datetime as dt
import os
import pathlib
import secrets
import shlex
import sys
import uuid

import paramiko


HOST = "82.156.227.3"
USER = "ubuntu"
PROJECT_ID = "aladdin-license-admin"
PUBLIC_PATH = f"/{PROJECT_ID}"
INTERNAL_PORT = 18787
PROJECT_ROOT = pathlib.Path(__file__).resolve().parents[1]
REMOTE_ROOT = f"/var/www/codex-sites/{PROJECT_ID}"
REMOTE_SECRETS = f"/etc/{PROJECT_ID}"
REMOTE_DATA = f"/var/lib/{PROJECT_ID}"
SERVICE_NAME = PROJECT_ID
NGINX_SITE = "/etc/nginx/sites-available/aladdin-agent-9090"
NGINX_SNIPPET = f"/etc/nginx/snippets/{PROJECT_ID}-9090.conf"


class Remote:
    def __init__(self, password: str) -> None:
        self.password = password
        self.client = paramiko.SSHClient()
        self.client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        self.client.connect(
            HOST,
            username=USER,
            password=password,
            timeout=20,
            look_for_keys=False,
            allow_agent=False,
        )
        self.sftp = self.client.open_sftp()

    def close(self) -> None:
        self.sftp.close()
        self.client.close()

    def run(self, command: str, *, sudo: bool = False, timeout: int = 180) -> str:
        effective = command
        if sudo:
            effective = f"sudo -S -p '' sh -c {shlex.quote(command)}"
        stdin, stdout, stderr = self.client.exec_command(effective, timeout=timeout)
        if sudo:
            stdin.write(self.password + "\n")
            stdin.flush()
        code = stdout.channel.recv_exit_status()
        output = stdout.read().decode("utf-8", "replace")
        error = stderr.read().decode("utf-8", "replace")
        if code != 0:
            raise RuntimeError(f"Remote command failed ({code}): {command}\n{error or output}")
        return output.strip()

    def upload_bytes(self, remote_path: str, content: bytes, mode: int = 0o600) -> None:
        with self.sftp.open(remote_path, "wb") as stream:
            stream.write(content)
        self.sftp.chmod(remote_path, mode)

    def upload_file(self, local_path: pathlib.Path, remote_path: str, mode: int = 0o644) -> None:
        self.sftp.put(str(local_path), remote_path)
        self.sftp.chmod(remote_path, mode)


def main() -> int:
    password = os.environ.get("DEPLOY_SSH_PASSWORD", "")
    if not password:
        raise RuntimeError("DEPLOY_SSH_PASSWORD is required")

    server_file = PROJECT_ROOT / "license-server" / "server.js"
    private_key = (
        PROJECT_ROOT
        / "release"
        / "license-admin-keys-current"
        / "yuma-license-private-key-DO-NOT-SHARE.pem"
    )
    initial_database = PROJECT_ROOT / "license-server" / "data" / "yuma-license-server.json"
    for required in (server_file, private_key, initial_database):
        if not required.is_file():
            raise RuntimeError(f"Required deployment file missing: {required}")

    timestamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    release_dir = f"{REMOTE_ROOT}/releases/{timestamp}"
    staging = f"/tmp/{PROJECT_ID}-{uuid.uuid4().hex}"
    remote = Remote(password)
    try:
        remote.run(f"mkdir -p {shlex.quote(staging)}")
        remote.upload_file(server_file, f"{staging}/server.js")
        remote.upload_file(private_key, f"{staging}/private-key.pem", 0o600)
        remote.upload_file(initial_database, f"{staging}/initial-database.json", 0o600)

        if not remote.run("command -v node || true"):
            remote.run("apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs", sudo=True, timeout=600)

        remote.run(
            "id -u aladdin-license >/dev/null 2>&1 || "
            "useradd --system --home-dir /var/lib/aladdin-license-admin "
            "--shell /usr/sbin/nologin aladdin-license",
            sudo=True,
        )
        remote.run(
            f"mkdir -p {REMOTE_ROOT}/releases {REMOTE_ROOT}/backups {REMOTE_SECRETS} {REMOTE_DATA} "
            f"&& mkdir -p {release_dir}/license-server",
            sudo=True,
        )
        if remote.run(f"test -L {REMOTE_ROOT}/current && echo yes || true") == "yes":
            remote.run(
                f"cp -aL {REMOTE_ROOT}/current {REMOTE_ROOT}/backups/{timestamp}",
                sudo=True,
            )
        remote.run(
            f"install -m 0644 {staging}/server.js {release_dir}/license-server/server.js",
            sudo=True,
        )

        token_path = f"{REMOTE_SECRETS}/admin-token"
        if remote.run(f"test -s {token_path} && echo yes || true", sudo=True) != "yes":
            admin_token = secrets.token_urlsafe(40)
            remote.upload_bytes(f"{staging}/admin-token", admin_token.encode("utf-8"), 0o600)
            remote.run(f"install -m 0640 -o root -g aladdin-license {staging}/admin-token {token_path}", sudo=True)
        else:
            admin_token = remote.run(f"cat {token_path}", sudo=True)

        private_key_path = f"{REMOTE_SECRETS}/private-key.pem"
        if remote.run(f"test -s {private_key_path} && echo yes || true", sudo=True) != "yes":
            remote.run(
                f"install -m 0640 -o root -g aladdin-license {staging}/private-key.pem {private_key_path}",
                sudo=True,
            )
        database_path = f"{REMOTE_DATA}/license-database.json"
        if remote.run(f"test -s {database_path} && echo yes || true", sudo=True) != "yes":
            remote.run(
                f"install -m 0600 -o aladdin-license -g aladdin-license "
                f"{staging}/initial-database.json {database_path}",
                sudo=True,
            )

        environment = "\n".join(
            [
                f"YUMA_LICENSE_ADMIN_TOKEN={admin_token}",
                f"YUMA_LICENSE_PRIVATE_KEY_FILE={private_key_path}",
                f"YUMA_LICENSE_DB={database_path}",
                "YUMA_LICENSE_HOST=127.0.0.1",
                f"YUMA_LICENSE_PORT={INTERNAL_PORT}",
                "",
            ]
        )
        remote.upload_bytes(f"{staging}/environment", environment.encode("utf-8"), 0o600)
        remote.run(
            f"install -m 0640 -o root -g aladdin-license {staging}/environment {REMOTE_SECRETS}/environment",
            sudo=True,
        )

        service = f"""[Unit]
Description=Aladdin License Administration Service
After=network.target

[Service]
Type=simple
User=aladdin-license
Group=aladdin-license
WorkingDirectory={REMOTE_ROOT}/current
EnvironmentFile={REMOTE_SECRETS}/environment
ExecStart=/usr/bin/node {REMOTE_ROOT}/current/license-server/server.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths={REMOTE_DATA}

[Install]
WantedBy=multi-user.target
"""
        remote.upload_bytes(f"{staging}/service", service.encode("utf-8"), 0o644)
        remote.run(
            f"install -m 0644 {staging}/service /etc/systemd/system/{SERVICE_NAME}.service "
            f"&& ln -sfn {release_dir} {REMOTE_ROOT}/current "
            f"&& chown -R root:root {REMOTE_ROOT} "
            f"&& chown -R aladdin-license:aladdin-license {REMOTE_DATA} "
            "&& systemctl daemon-reload "
            f"&& systemctl enable {SERVICE_NAME} "
            f"&& systemctl restart {SERVICE_NAME}",
            sudo=True,
        )
        remote.run(
            f"for i in $(seq 1 20); do curl -fsS http://127.0.0.1:{INTERNAL_PORT}/health && exit 0; sleep 1; done; exit 1",
            sudo=True,
        )

        snippet = f"""location = {PUBLIC_PATH} {{
    return 302 {PUBLIC_PATH}/admin;
}}

location = {PUBLIC_PATH}/ {{
    return 302 {PUBLIC_PATH}/admin;
}}

location ^~ {PUBLIC_PATH}/ {{
    proxy_pass http://127.0.0.1:{INTERNAL_PORT}/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    client_max_body_size 1m;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
}}
"""
        remote.upload_bytes(f"{staging}/nginx-snippet", snippet.encode("utf-8"), 0o644)
        remote.run(f"install -m 0644 {staging}/nginx-snippet {NGINX_SNIPPET}", sudo=True)
        include_line = f"    include {NGINX_SNIPPET};"
        remote.run(
            f"cp -a {NGINX_SITE} {NGINX_SITE}.backup-{timestamp} "
            f"&& sed -i '\\|include {NGINX_SNIPPET};|d' {NGINX_SITE} "
            f"&& sed -i '/^}}$/i\\{include_line}' {NGINX_SITE}",
            sudo=True,
        )
        remote.run("nginx -t && systemctl reload nginx", sudo=True)
        remote.run(f"rm -rf {shlex.quote(staging)}", sudo=True)

        status = remote.run(f"systemctl is-active {SERVICE_NAME}", sudo=True)
        print(f"DEPLOY_STATUS={status}")
        print(f"PUBLIC_URL=http://{HOST}:9090{PUBLIC_PATH}/admin")
        print(f"LICENSE_SERVER_URL=http://{HOST}:9090{PUBLIC_PATH}")
        print(f"ADMIN_TOKEN={admin_token}")
        print(f"REMOTE_RELEASE={release_dir}")
        return 0
    finally:
        remote.close()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"DEPLOY_ERROR={error}", file=sys.stderr)
        raise
