# Build with the extracted, SHA-verified link-workspace kit as the only context.
FROM node:22-alpine3.23@sha256:6868d4695b947ee120bffaa463fecd68cde370d7bfec92955e7c8ac576b4f475 AS node
FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2
RUN apk upgrade --no-cache && apk add --no-cache libstdc++ && adduser -D -u 10001 editor
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /opt/onedit
COPY . .
RUN chmod -R a+rX . && sha256sum -c SHA256SUMS >/dev/null && node --version && mkdir local-runs && chown editor local-runs
ENV ONEDIT_HIDE_OWNER_URL=1
USER editor
CMD ["node","start-workspace.mjs","--new"]
