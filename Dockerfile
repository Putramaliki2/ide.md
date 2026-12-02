FROM nginx:stable-alpine

COPY --chown=nginx:nginx index.html login.html admin.html /usr/share/nginx/html/
COPY --chown=nginx:nginx assets/lostfound-domain.js assets/api-client.js assets/index-app.js assets/login-app.js assets/admin-app.js /usr/share/nginx/html/assets/
COPY --chown=nginx:nginx docker/nginx.conf /etc/nginx/nginx.conf

USER nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
