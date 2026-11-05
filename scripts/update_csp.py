from pathlib import Path

path = Path("/etc/caddy/Caddyfile")
text = path.read_text()
old = "Content-Security-Policy \"default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data:;\""
new = "Content-Security-Policy \"default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.autonavi.com https://*.is.autonavi.com; connect-src 'self' https://*.autonavi.com https://*.is.autonavi.com ws: wss:; font-src 'self' data:; worker-src 'self' blob:;\""
if new in text:
    print("csp already updated")
elif old in text:
    path.write_text(text.replace(old, new, 1))
    print("csp updated")
else:
    raise SystemExit("CSP line not found")
