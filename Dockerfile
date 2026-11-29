FROM nginx:stable-alpine

COPY --chown=nginx:nginx index.html login.html admin.html supabase-config.js /usr/share/nginx/html/
COPY --chown=nginx:nginx assets/lostfound-domain.js /usr/share/nginx/html/assets/lostfound-domain.js
COPY --chown=nginx:nginx docker/nginx.conf /etc/nginx/nginx.conf

USER nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
