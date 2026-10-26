# ---- build ----
FROM node:22.12-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# mock — мок-бэкенд (MSW); hybrid — VITE_REAL_API в FastAPI, остальное мок; http — всё в FastAPI
ARG VITE_API_MODE=http
ARG VITE_REAL_API=/auth,/products,/companies,/applications,/loans,/bank,/notifications,/demo,/feed,/assistant
ARG VITE_DEMO_MODE=true
ENV VITE_API_MODE=$VITE_API_MODE VITE_REAL_API=$VITE_REAL_API VITE_DEMO_MODE=$VITE_DEMO_MODE
RUN npm run build

# ---- runtime ----
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
