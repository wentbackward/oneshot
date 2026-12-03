# No build stage: run scripts/package-oneshot.sh first. It writes
# dist/oneshot/ — the picker, about.html and each sandbox's self-contained
# .html files — and this image only serves that tree.
FROM caddy:latest
COPY dist/oneshot/ /srv/
COPY <<'EOF2' /etc/caddy/Caddyfile
:80 {
    root * /srv
    # The games used to live at the root; keep the old links working.
    redir /bricks.html    /models/qwen3.8-27b/bricks.html    permanent
    redir /asteroids.html /models/qwen3.8-27b/asteroids.html permanent
    redir /fishtank.html  /models/qwen3.8-27b/fishtank.html  permanent
    file_server
    encode gzip
}
EOF2
EXPOSE 80
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile"]
